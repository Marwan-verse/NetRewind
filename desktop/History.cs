using Microsoft.Data.Sqlite;
using System.Text;
using System.Text.Json;

namespace NetRewind;

internal sealed record Settings(int Threshold = 100, int Minutes = 5, bool Alerts = true,
    bool Notify = true, bool Tray = true, int Days = 7)
{
    internal Settings Checked() => this with
    {
        Threshold = Math.Clamp(Threshold, 1, 100000),
        Minutes = Minutes is 1 or 5 or 15 or 60 ? Minutes : 5,
        Days = Days is 1 or 7 or 14 or 30 ? Days : 7
    };
}

internal record Flow(string Name, long Down, long Up, long Background);
internal record Row(string Name, long Down, long Up, long Background, long Last);
internal record PointSample(long Time, long Down, long Up, int Seconds);
internal record Warning(long Id, long Time, string Name, long Bytes, int Minutes, int Threshold, bool Seen);
internal record Selection(int Key, int Range, long? Anchor, long? Slot, string? App);
internal record Snapshot(int Key, long Start, long End, int Step, List<PointSample> Points, List<Row> Apps);
internal static class Buckets
{
    internal static (long Start, long End, int Step) Bounds(Selection selection, long now)
    {
        int step = selection.Range switch
        {
            300 => 2,
            3600 => 30,
            21600 => 150,
            86400 => 600,
            604800 => 3600,
            _ => throw new ArgumentOutOfRangeException(nameof(selection))
        };
        long last = Math.Clamp(selection.Anchor ?? now, 0, now);
        long end = last / step * step + step;
        return (end - selection.Range, end, step);
    }
}

// One writer. All persisted times are Unix seconds. There are no connection endpoints in the schema.
internal sealed class History : IDisposable
{
    private readonly SqliteConnection db;
    private readonly object gate = new();
    private long maintenance;
    private long nextAlertCheck;
    public Settings Preferences { get; private set; }
    public const string Device = "Device total";

    public History(string path)
    {
        db = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = path, Pooling = false }.ToString());
        db.Open();
        Run("""
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            PRAGMA busy_timeout=3000;
            CREATE TABLE IF NOT EXISTS frames (ts INTEGER PRIMARY KEY, down INTEGER, up INTEGER, seconds INTEGER);
            CREATE TABLE IF NOT EXISTS flows (ts INTEGER, app TEXT, down INTEGER, up INTEGER, bg INTEGER,
                PRIMARY KEY(ts,app)) WITHOUT ROWID;
            CREATE TABLE IF NOT EXISTS warnings (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER,
                app TEXT, bytes INTEGER, minutes INTEGER, threshold INTEGER, seen INTEGER DEFAULT 0);
            CREATE TABLE IF NOT EXISTS preferences (id INTEGER PRIMARY KEY, settings TEXT NOT NULL);
            """);
        using var cmd = Command("SELECT settings FROM preferences WHERE id=1");
        Preferences = cmd.ExecuteScalar() is string json
            ? (JsonSerializer.Deserialize<Settings>(json) ?? new()).Checked() : new();
        lock (gate) Maintain(DateTimeOffset.UtcNow.ToUnixTimeSeconds());
    }

    private SqliteCommand Command(string sql, params object[] values)
    {
        var cmd = db.CreateCommand();
        cmd.CommandText = sql;
        for (int i = 0; i < values.Length; i++) cmd.Parameters.AddWithValue("@p" + i, values[i]);
        return cmd;
    }
    private void Run(string sql, params object[] values)
    {
        using var cmd = Command(sql, values);
        cmd.ExecuteNonQuery();
    }

    private void Atomic(Action action)
    {
        Run("BEGIN IMMEDIATE");
        try { action(); Run("COMMIT"); }
        catch { Run("ROLLBACK"); throw; }
    }

    public void Save(Settings s, long now)
    {
        lock (gate)
        {
            s = s.Checked();
            Run("INSERT OR REPLACE INTO preferences VALUES (1,@p0)", JsonSerializer.Serialize(s));
            Preferences = s;
            nextAlertCheck = 0;
            Maintain(now);
        }
    }

    public List<Warning> Record(long time, int seconds, IReadOnlyList<Flow> rows)
    {
        lock (gate)
        {
            var created = new List<Warning>();
            Atomic(() =>
            {
                if (time >= maintenance) Maintain(time);
                Run("INSERT OR REPLACE INTO frames VALUES(@p0,@p1,@p2,@p3)", time, rows.Sum(x => x.Down), rows.Sum(x => x.Up), seconds);
                Run("DELETE FROM flows WHERE ts=@p0", time);
                using var add = Command("INSERT INTO flows VALUES (@p0,@p1,@p2,@p3,@p4)", time, "", 0L, 0L, 0L);
                foreach (var f in rows)
                {
                    if (f.Up == 0 && f.Down == 0) continue;
                    add.Parameters[1].Value = f.Name;
                    add.Parameters[2].Value = f.Down;
                    add.Parameters[3].Value = f.Up;
                    add.Parameters[4].Value = f.Background;
                    add.ExecuteNonQuery();
                }
                if (Preferences.Alerts && time >= nextAlertCheck)
                {
                    int period = Preferences.Minutes * 60;
                    using var check = Command("""
                        SELECT app,SUM(up) FROM flows WHERE ts>@p0 AND ts<=@p1 GROUP BY app
                        HAVING SUM(up)>=@p2 AND app NOT IN
                        (SELECT app FROM warnings WHERE ts>@p0 AND ts<=@p1 AND minutes=@p3 AND threshold=@p4)
                        """, time - period, time, Preferences.Threshold * 1_000_000L, Preferences.Minutes, Preferences.Threshold);
                    using (var r = check.ExecuteReader())
                        while (r.Read()) created.Add(new(0, time, r.GetString(0), r.GetInt64(1), Preferences.Minutes, Preferences.Threshold, false));
                    foreach (var w in created)
                        Run("INSERT INTO warnings(ts,app,bytes,minutes,threshold) VALUES (@p0,@p1,@p2,@p3,@p4)",
                            time, w.Name, w.Bytes, w.Minutes, w.Threshold);
                    nextAlertCheck = time + 10;
                }
            });
            return created;
        }
    }

    // Roll up samples older than 25 hours. Work only on whole five-minute intervals.
    private void Maintain(long time)
    {
        long expire = time - Preferences.Days * 86400L;
        Run("DELETE FROM frames WHERE ts<@p0; DELETE FROM flows WHERE ts<@p0; DELETE FROM warnings WHERE ts<@p0", expire);
        long until = (time - 90000) / 300 * 300;
        if (Preferences.Days > 1)
        {
            using var scan = Command("SELECT MIN(ts) FROM frames WHERE ts<@p0 AND ts%300<>0", until);
            if (scan.ExecuteScalar() is long first)
            {
                long from = first / 300 * 300;
                // All four mutations use the same transaction, including during startup.
                Run("""
                    SAVEPOINT compact;
                    CREATE TEMP TABLE compact_frames AS
                        SELECT (ts/300)*300 AS t, SUM(down),SUM(up), SUM(seconds) FROM frames WHERE ts>=@p0 AND ts<@p1 GROUP BY t;
                    CREATE TEMP TABLE compact_flows AS
                        SELECT (ts/300)*300 AS t,app,SUM(down),SUM(up),SUM(bg) FROM flows WHERE ts>=@p0 AND ts<@p1 GROUP BY t,app;
                    DELETE FROM frames WHERE ts>=@p0 AND ts<@p1;
                    DELETE FROM flows WHERE ts>=@p0 AND ts<@p1;
                    INSERT INTO frames SELECT * FROM compact_frames;
                    INSERT INTO flows SELECT * FROM compact_flows;
                    DROP TABLE compact_frames;
                    DROP TABLE compact_flows;
                    RELEASE compact;
                    """, from, until);
            }
        }
        maintenance = time + 3600;
    }

    public Snapshot Read(Selection selection, long now)
    {
        var (start, end, step) = Buckets.Bounds(selection, now);
        var points = new List<PointSample>();
        var apps = new List<Row>();
        lock (gate)
        {
            var sql = string.IsNullOrEmpty(selection.App)
                ? "SELECT (ts/@p2)*@p2 AS t,SUM(down),SUM(up),SUM(seconds) FROM frames WHERE ts>=@p0 AND ts<@p1 GROUP BY t ORDER BY t"
                : """
                  SELECT (f.ts/@p2)*@p2 AS t,COALESCE(SUM(a.down),0),COALESCE(SUM(a.up),0),SUM(f.seconds)
                  FROM frames f LEFT JOIN flows a ON f.ts=a.ts AND a.app=@p3
                  WHERE f.ts>=@p0 AND f.ts<@p1 GROUP BY t ORDER BY t
                  """;
            using var series = Command(sql, start, end, step);
            if (!string.IsNullOrEmpty(selection.App)) series.Parameters.AddWithValue("@p3", selection.App);
            using (var r = series.ExecuteReader())
                while (r.Read()) points.Add(new(r.GetInt64(0), r.GetInt64(1), r.GetInt64(2), r.GetInt32(3)));
            long a = selection.Slot is long t ? Math.Clamp(t / step * step, start, end - step) : start;
            long b = selection.Slot.HasValue ? a + step : end;
            using var ranking = Command("""
                SELECT app,SUM(down),SUM(up),SUM(bg),MAX(ts) FROM flows WHERE ts>=@p0 AND ts<@p1
                GROUP BY app ORDER BY SUM(up+down) DESC,app
                """, a, b);
            using var rows = ranking.ExecuteReader();
            while (rows.Read()) apps.Add(new(rows.GetString(0), rows.GetInt64(1), rows.GetInt64(2), rows.GetInt64(3), rows.GetInt64(4)));
        }
        return new(selection.Key, start, end, step, points, apps);
    }

    public List<Warning> Warnings()
    {
        lock (gate)
        {
            var alerts = new List<Warning>();
            using var cmd = Command("SELECT * FROM warnings ORDER BY id DESC LIMIT 200");
            using var r = cmd.ExecuteReader();
            while (r.Read()) alerts.Add(new(r.GetInt64(0), r.GetInt64(1), r.GetString(2), r.GetInt64(3), r.GetInt32(4), r.GetInt32(5), r.GetInt32(6) != 0));
            return alerts;
        }
    }

    public void MarkRead(long id)
    {
        lock (gate)
            if (id == 0) Run("UPDATE warnings SET seen=1"); else Run("UPDATE warnings SET seen=1 WHERE id=@p0", id);
    }

    public void Clear()
    {
        lock (gate)
        {
            Atomic(() => Run("DELETE FROM frames; DELETE FROM flows; DELETE FROM warnings;"));
            nextAlertCheck = 0;
            Run("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
        }
    }

    public static string Csv(Snapshot s)
    {
        var output = new StringBuilder("Window start UTC,Window end UTC (exclusive),Application,Download bytes,Upload bytes,Background bytes,Last recorded UTC\r\n");
        static string Stamp(long t) => DateTimeOffset.FromUnixTimeSeconds(t).UtcDateTime.ToString("O");
        foreach (var row in s.Apps)
        {
            var raw = row.Name.Replace("\r", " ").Replace("\n", " ");
            if ("=+-@".Contains(raw.TrimStart().FirstOrDefault()) || raw.StartsWith('\t')) raw = "'" + raw;
            output.Append(Stamp(s.Start)).Append(',').Append(Stamp(s.End)).Append(",\"")
                .Append(raw.Replace("\"", "\"\"")).Append("\",").Append(row.Down).Append(',').Append(row.Up).Append(',')
                .Append(row.Name == Device ? "" : row.Background.ToString()).Append(',').Append(Stamp(row.Last)).Append("\r\n");
        }
        return output.ToString();
    }

    public void Dispose() { lock (gate) db.Dispose(); }
}
