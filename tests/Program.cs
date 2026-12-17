using NetRewind;
using System.Buffers.Binary;
using System.Diagnostics;

if (args is ["--sample-pipe", var token])
{
    Environment.ExitCode = MeterHelper.Run(Guid.Parse(token), () => new SampleSource());
    return;
}

SQLitePCL.Batteries_V2.Init();
int count = 0;
void Check(bool ok, string label)
{
    if (!ok) throw new Exception("FAILED: " + label);
    Console.WriteLine("OK  " + label); count++;
}
foreach (int id in new[] { 10, 11, 26, 27, 42, 43, 58, 59 })
{
    int width = (id & 16) == 0 ? 4 : 16;
    var packet = new byte[8 + width * 2];
    BinaryPrimitives.WriteInt32LittleEndian(packet, 167);
    BinaryPrimitives.WriteUInt32LittleEndian(packet.AsSpan(4), 4242);
    packet[8] = 192; packet[8 + width] = 198;
    bool ok = Transfer.TryRead(id, packet, out var pid, out var n, out var send);
    Check(ok && pid == 167 && n == 4242 && send == (id % 2 == 0), "Transfer " + id + " counts direction, PID and size");
    Array.Clear(packet, 8, width);
    if (width == 4) packet[8] = 127; else packet[23] = 1;
    Check(!Transfer.TryRead(id, packet, out _, out _, out _), "Transfer " + id + " omits loopback");
}
Check(!Transfer.TryRead(14, new byte[65], out _, out _, out _) && !Transfer.TryRead(10, new byte[9], out _, out _, out _), "Reject non-transfer and truncated events");
var meter = new AdapterMeter();
Check(meter.Poll(new() { { "a", (419, 81) } }).Down == 0, "First sample establishes the adapter baseline");
var delta = meter.Poll(new() { { "a", (429, 101) }, { "b", (170, 10) } });
Check(delta.Down == 10 && delta.Up == 20, "Count only deltas on existing adapters");
Check(meter.Poll(new() { { "a", (0, 0) } }).Up == 0, "Reset and removed adapters produce no spikes");
var buffer = new FlowBuffer();
Parallel.For(0, 2000, i => buffer.Add(new(i % 2 == 0 ? "app.exe" : "APP.exe", 0, 10, 5)));
Check(buffer.Take().Single().Background == 10000 && buffer.Take().Count == 0, "Concurrent samples merge exactly once");
using (var appConnection = new AppConnection())
{
    // Both endpoints are the test binary. No Windows trace session or elevation is required.
    var pending = appConnection.Listen(id => new ProcessStartInfo(Environment.ProcessPath!, "--sample-pipe " + id.ToString("N"))
    {
        UseShellExecute = false,
        CreateNoWindow = true
    });
    for (int i = 0; i < 200 && !appConnection.Ready && !pending.IsCompleted; i++) await Task.Delay(50);
    if (pending.IsFaulted) await pending;
    Check(appConnection.Ready && appConnection.Lost == 3 && appConnection.Drain().Single() == new Flow("Sample.exe", 321, 123, 50),
        "Two Windows processes share sample app counters over the production pipe");
    appConnection.Dispose();
    try { await pending.WaitAsync(TimeSpan.FromSeconds(4)); } catch (OperationCanceledException) { }
    Check(pending.IsCompleted, "Stopping app tracking closes the pipe");
}
long now = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 600 * 600 + 240;
string path = Path.Combine(Path.GetTempPath(), "NetRewind-tests-" + Guid.NewGuid().ToString("N") + ".db");
try
{
    using (var h = new History(path))
    {
        h.Save(new(1, 1), now);
        Check(h.Record(now - 120, 2, [new("Sync.exe", 9, 510000, 40)]).Count == 0, "Threshold starts below limit");
        Check(h.Record(now - 110, 2, [new("Sync.exe", 20, 500001, 13), new("Other.exe", 864, 5, 0)]).Count == 1, "Rolling threshold adds an upload alert");
        Check(h.Record(now - 98, 2, [new("Sync.exe", 50, 600000, 0)]).Count == 0, "Alert suppression within a window");
        h.Record(now - 2, 2, [new("=sheet.exe", 1, 2, 0)]);
        var s = h.Read(new(1, 300, null, null, null), now);
        Check(s.Apps.Count == 3 && s.Points.Count == 4 && s.Apps[0].Name == "Sync.exe", "Rank apps with missing intervals");
        Check(s.Points.Sum(x => x.Up) == s.Apps.Sum(x => x.Up), "Timeline matches per-app totals");
        var slot = h.Read(new(5, 300, now, now - 110, null), now);
        Check(slot.Apps.Count == 2 && slot.Apps.Sum(a => a.Down) == 884, "Pinned interval ranking");
        var filtered = h.Read(new(6, 300, null, null, "Other.exe"), now);
        Check(filtered.Points.Sum(x => x.Up) == 5 && filtered.Points.Count == 4, "Single-app chart with zero traffic outside the event");
        Check(History.Csv(s).Contains("\"'=sheet.exe\""), "Spreadsheet formula escaping");
        h.MarkRead(0);
    }
    using (var h = new History(path))
    {
        Check(h.Warnings().Single().Seen && h.Preferences.Threshold == 1, "Preferences, history and alert state survive restart");
        long later = now + 27 * 3600;
        h.Save(new(1, 1, false), later);
        var compact = h.Read(new(7, 604800, null, null, null), later);
        Check(compact.Apps.Sum(x => x.Up) == 1610008 && compact.Points.Sum(x => x.Up) == 1610008, "Five-minute compaction preserves bytes");
        h.Record(later, 2, [new("Sync.exe", 2121, 5300000, 90)]);
        Check(h.Warnings().Count == 1, "Disabled alerts leave usage recording enabled");
        h.Save(new(Days: 1), later);
        Check(h.Read(new(9, 604800, null, null, null), later).Apps.Count == 1 && h.Warnings().Count == 0, "Retention prunes old history and alerts");
        h.Clear();
        Check(h.Read(new(10, 300, null, null, null), later).Points.Count == 0 && h.Preferences.Days == 1, "Clear removes usage and retains settings");
    }
}
finally { File.Delete(path); }
if (args.Contains("--traffic"))
{
    var real = new AdapterMeter();
    real.Poll(AdapterMeter.Snapshot());
    // Known public dependency. No app, interface or local machine information is sent.
    using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(45) };
    var package = await client.GetByteArrayAsync("https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg");
    await Task.Delay(1500);
    var observed = real.Poll(AdapterMeter.Snapshot());
    Check(package.Length > 100_000 && observed.Down >= package.Length * 0.9 && observed.Up > 0, "Live adapter counters captured the test download and upstream traffic");
}
Console.WriteLine($"{count} checks passed.");

internal sealed class SampleSource : IBatchSource
{
    public Batch Drain() => new([new("Sample.exe", 321, 123, 50)], 3);
    public void Dispose() { }
}
