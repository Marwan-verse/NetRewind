using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Runtime.CompilerServices.InternalsVisibleTo("Checks")]
namespace NetRewind;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 2 && args[0] == "--meter" && Guid.TryParseExact(args[1], "N", out var key))
            return MeterHelper.Run(key, () => new AppMeter());
        ApplicationConfiguration.Initialize();
        bool check = args is ["--verify"];
        bool demo = args is ["--demo"];
        using var mutex = new Mutex(true, check || demo ? null : "Local\\NetRewind.Desktop.v1", out bool primary);
        if (!primary)
        {
            using var show = EventWaitHandle.OpenExisting("Local\\NetRewind.Show.v1");
            show.Set();
            return 0;
        }
        try
        {
            SQLitePCL.Batteries_V2.Init();
            string folder = check || demo ? Path.Combine(Path.GetTempPath(), "NetRewind-" + Guid.NewGuid().ToString("N"))
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "NetRewind");
            Directory.CreateDirectory(folder);
            using var history = new History(check || demo ? ":memory:" : Path.Combine(folder, "usage.db"));
            using var signal = new EventWaitHandle(false, EventResetMode.AutoReset, check || demo ? null : "Local\\NetRewind.Show.v1");
            using var window = new MainWindow(history, folder, check, demo, signal);
            Application.Run(window);
            return window.ExitCode;
        }
        catch (Exception ex)
        {
            if (!check) MessageBox.Show("Could not start NetRewind. Check that the local app data folder is writable.\n\n" + ex.Message,
                "NetRewind", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

internal sealed class MainWindow : Form
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(13, 16, 22) };
    private readonly NotifyIcon tray = new();
    private readonly ToolStripMenuItem pause = new("Pause recording");
    private readonly System.Windows.Forms.Timer clock = new() { Interval = 2000 };
    private readonly History history;
    private readonly string folder;
    private readonly bool verify, demo;
    private readonly EventWaitHandle signal;
    private readonly AdapterMeter adapters = new();
    private AppConnection? meter;
    private bool exiting, ready, paused, polling;
    private long previous = Now;
    private double download, upload;
    private string? fault;
    private int latestKey;
    private bool disposed;
    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    internal int ExitCode { get; private set; }

    internal MainWindow(History store, string folder, bool verify, bool demo, EventWaitHandle signal)
    {
        this.history = store; this.folder = folder; this.verify = verify; this.demo = demo; this.signal = signal;
        Text = demo ? "NetRewind • Sample mode" : "NetRewind";
        Icon = Icon.ExtractAssociatedIcon(Environment.ProcessPath!);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(780, 600);
        var bounds = Screen.PrimaryScreen?.WorkingArea ?? new Rectangle(0, 0, 1440, 960);
        Size = new Size(Math.Min(1390, bounds.Width - 40), Math.Min(950, bounds.Height - 40));
        BackColor = web.DefaultBackgroundColor;
        Controls.Add(web);
        if (verify) { Opacity = 0; ShowInTaskbar = false; ExitCode = 10; }
        if (!verify && !demo)
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add("Open NetRewind", null, (_, _) => Restore());
            pause.Click += (_, _) => Toggle();
            menu.Items.Add(pause);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quit NetRewind", null, (_, _) => Quit());
            tray.Icon = Icon;
            tray.ContextMenuStrip = menu;
            tray.Text = "NetRewind";
            tray.DoubleClick += (_, _) => Restore();
            tray.BalloonTipClicked += (_, _) => { Restore(); Send(new { type = "openAlerts" }); };
            tray.Visible = true;
        }
        clock.Tick += (_, _) => Tick();
        Shown += async (_, _) => await LoadDashboard();
    }

    private async Task LoadDashboard()
    {
        try
        {
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(folder, "Browser"));
            await web.EnsureCoreWebView2Async(env);
            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            bool initial = true;
            core.NavigationStarting += (_, e) =>
            {
                if (!initial || !(e.Uri == "about:blank" || e.Uri.StartsWith("data:text/html", StringComparison.OrdinalIgnoreCase)))
                {
                    if (verify) ExitCode = 11;
                    e.Cancel = true;
                }
                initial = false;
            };
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
            core.WebMessageReceived += (_, e) => MessageFromPage(e);
            using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("NetRewind.index.html")!;
            using var reader = new StreamReader(stream);
            string html = reader.ReadToEnd();
            if (!demo)
            {
                adapters.Poll(AdapterMeter.Snapshot());
                previous = Now;
                clock.Start();
            }
            core.NavigateToString(html);
            if (verify)
            {
                for (int i = 0; i < 60 && !disposed; i++)
                {
                    await Task.Delay(250);
                    if (i == 32 && !ready && ExitCode == 10)
                    {
                        ExitCode = await web.ExecuteScriptAsync("!!document.querySelector('.layout')") == "true" ? 12 : 13;
                    }
                    if (!ready || previous == 0) continue;
                    ExitCode = 14;
                    if (await web.ExecuteScriptAsync("!!document.querySelector('[data-loaded]')") == "true" &&
                        history.Read(new(0, 300, null, null, null), Now).Points.Count > 0)
                    { ExitCode = 0; break; }
                }
                Quit();
            }
        }
        catch (Exception ex)
        {
            ExitCode = 2;
            if (!verify) MessageBox.Show("NetRewind needs the Microsoft Edge WebView2 Runtime. Verify that it is installed.\n\n" + ex.Message, Text);
            Quit();
        }
    }

    private void Send(object message)
    {
        if (!disposed && ready) web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(message, Json));
    }
    private void Status()
    {
        string mode = meter == null ? "device" : meter.Ready ? "apps" : "starting";
        Send(new { type = "status", now = Now, mode, paused, download, upload, fault, lost = meter?.Lost ?? 0, settings = history.Preferences });
    }
    private void Alerts() => Send(new { type = "alerts", items = history.Warnings() });
    private void Toast(string message) => Send(new { type = "toast", message });

    private void Tick()
    {
        if (signal.WaitOne(0)) Restore();
        if (polling || disposed) return;
        polling = true;
        try
        {
            long time = Now;
            var flow = adapters.Poll(AdapterMeter.Snapshot());
            var connection = meter;
            var rows = connection?.Ready == true ? connection.Drain() : new List<Flow> { flow };
            long duration = time - previous;
            previous = time;
            if (!paused && duration is >= 1 and <= 10)
            {
                download = rows.Sum(x => x.Down) / (double)duration;
                upload = rows.Sum(x => x.Up) / (double)duration;
                var alerts = history.Record(time, (int)duration, rows);
                if (alerts.Count > 0)
                {
                    Alerts();
                    if (history.Preferences.Notify && tray.Visible)
                    {
                        var first = alerts[0];
                        var title = alerts.Count > 1 ? $"{alerts.Count} upload alerts" : "Upload alert";
                        tray.ShowBalloonTip(6000, title, $"{first.Name} uploaded {first.Bytes / 1e6:N1} MB in the last {first.Minutes} min.", ToolTipIcon.Warning);
                    }
                }
                fault = null;
            }
            else download = upload = 0;
            tray.Text = paused ? "NetRewind • Paused" : $"NetRewind • Down {download / 1e6:F2} MB/s • Up {upload / 1e6:F2} MB/s";
        }
        catch (Exception)
        {
            fault = "Couldn’t save this sample. Check disk space and network adapters. Recording will retry.";
            previous = 0;
        }
        finally { polling = false; Status(); }
    }

    private void Toggle()
    {
        paused = !paused;
        pause.Text = paused ? "Resume recording" : "Pause recording";
        previous = 0; download = upload = 0;
        meter?.Drain();
        Status();
    }
    private void StopMeter()
    {
        var old = meter;
        meter = null;
        old?.Dispose();
        previous = 0;
        Status();
    }

    private async Task StartMeter()
    {
        if (meter != null || demo || verify) return;
        var active = meter = new AppConnection();
        Status();
        try { await active.Listen(); }
        catch (Exception e)
        {
            if (active == meter && !disposed)
                Toast(e is System.ComponentModel.Win32Exception { NativeErrorCode: 1223 } ?
                    "Permission canceled. Device totals are still available." :
                    "App tracking stopped. Windows needs permission to count traffic by app. Using device totals.");
        }
        finally { if (meter == active && !disposed) StopMeter(); }
    }

    private async void MessageFromPage(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (disposed || e.Source != "about:blank") { if (verify) ExitCode = 15; return; }
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var msg = doc.RootElement;
            string? type = msg.GetProperty("type").GetString();
            if (type == "ready")
            {
                ready = true;
                Send(new { type = "init", demo });
                Status(); Alerts();
                return;
            }
            if (demo) return;
            switch (type)
            {
                case "query":
                    var sel = msg.Deserialize<Selection>(Json)!;
                    latestKey = sel.Key;
                    var snap = await Task.Run(() => history.Read(sel, Now));
                    if (!disposed && sel.Key == latestKey) Send(new { type = "data", data = snap });
                    break;
                case "toggle": Toggle(); break;
                case "apps": await StartMeter(); break;
                case "device": StopMeter(); break;
                case "read": history.MarkRead(msg.GetProperty("id").GetInt64()); Alerts(); break;
                case "save":
                    var next = msg.GetProperty("settings").Deserialize<Settings>(Json)!.Checked();
                    if (next.Days < history.Preferences.Days && MessageBox.Show(this,
                        "Older history beyond the new retention period will be removed. Continue?", Text,
                        MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) { Status(); break; }
                    history.Save(next, Now); Status(); Alerts(); Toast("Settings saved"); break;
                case "clear":
                    if (MessageBox.Show(this, "Permanently remove local traffic history and alerts?", Text,
                        MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes)
                    {
                        history.Clear(); previous = 0; meter?.Drain();
                        Alerts(); Status(); Send(new { type = "cleared" }); Toast("History cleared");
                    }
                    break;
                case "export":
                    var report = msg.Deserialize<Selection>(Json)!;
                    if (report.Range is 86400 or 604800)
                    {
                        var export = history.Read(report with { Slot = null, App = null }, Now);
                        using var dialog = new SaveFileDialog { Filter = "CSV files (*.csv)|*.csv", FileName = $"NetRewind-{DateTime.Now:yyyy-MM-dd-HHmm}.csv" };
                        if (dialog.ShowDialog(this) == DialogResult.OK)
                        {
                            File.WriteAllText(dialog.FileName, History.Csv(export), new UTF8Encoding(true));
                            Toast("CSV report saved");
                        }
                    }
                    break;
                case "quit": Quit(); break;
            }
        }
        catch (Exception) { Toast("That action could not be completed. Try again or restart NetRewind."); }
    }

    private void Restore()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate(); Status(); Alerts();
    }
    private void Quit() { exiting = true; Close(); }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!demo && !verify && !exiting && e.CloseReason == CloseReason.UserClosing && history.Preferences.Tray)
        {
            e.Cancel = true; Hide();
            tray.ShowBalloonTip(3000, "NetRewind", "Still running in the tray. Right-click its icon to quit.", ToolTipIcon.Info);
            return;
        }
        base.OnFormClosing(e);
    }
    protected override void Dispose(bool disposing)
    {
        if (disposing && !disposed)
        {
            disposed = true;
            clock.Dispose(); meter?.Dispose(); tray.Visible = false; tray.ContextMenuStrip?.Dispose(); tray.Dispose();
        }
        base.Dispose(disposing);
    }
}
