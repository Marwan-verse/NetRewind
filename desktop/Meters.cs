using System.Buffers.Binary;
using System.Diagnostics;
using System.IO.Pipes;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.Json;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Session;
using Microsoft.Win32.SafeHandles;

namespace NetRewind;

internal sealed class AdapterMeter
{
    private Dictionary<string, (long Received, long Sent)> previous = new();
    internal static Dictionary<string, (long, long)> Snapshot(bool includeLoopback = false)
    {
        var result = new Dictionary<string, (long, long)>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up || nic.NetworkInterfaceType == NetworkInterfaceType.Tunnel ||
                (!includeLoopback && nic.NetworkInterfaceType == NetworkInterfaceType.Loopback)) continue;
            try
            {
                var stats = nic.GetIPStatistics();
                result[nic.Id] = (stats.BytesReceived, stats.BytesSent);
            }
            catch (NetworkInformationException) { /* Adapter removed between enumeration and measurement */ }
        }
        return result;
    }
    public Flow Poll(Dictionary<string, (long Received, long Sent)> current)
    {
        long down = 0, up = 0;
        foreach (var (id, value) in current)
            if (previous.TryGetValue(id, out var old))
            {
                down += Math.Max(0, value.Received - old.Received);
                up += Math.Max(0, value.Sent - old.Sent);
            }
        previous = current;
        return new(History.Device, down, up, 0);
    }
}

internal sealed class FlowBuffer
{
    private readonly Dictionary<string, Flow> data = new(StringComparer.OrdinalIgnoreCase);
    public void Add(Flow f)
    {
        lock (data)
        {
            if (!data.TryGetValue(f.Name, out var existing)) data.Add(f.Name, f);
            else data[f.Name] = new(existing.Name, existing.Down + f.Down, existing.Up + f.Up, existing.Background + f.Background);
        }
    }
    public List<Flow> Take()
    {
        lock (data)
        {
            var result = data.Values.ToList();
            data.Clear();
            return result;
        }
    }
}

// Microsoft-Windows-Kernel-Network v0. Only transfer events are counted.
// Addresses are used in memory solely to omit loopback, then discarded.
internal static class Transfer
{
    public static readonly Guid Provider = new("7dd42a49-5329-4832-8dfd-43d979153a88");
    public static bool IsData(int id) => id is 10 or 11 or 26 or 27 or 42 or 43 or 58 or 59;
    public static bool TryRead(int id, ReadOnlySpan<byte> prefix, out int pid, out long size, out bool send)
    {
        pid = 0; size = 0; send = false;
        if (!IsData(id)) return false;
        int n = (id & 16) != 0 ? 16 : 4;
        if (prefix.Length < 8 + 2 * n) return false;
        if (Local(prefix.Slice(8, n)) || Local(prefix.Slice(8 + n, n))) return false;
        pid = BinaryPrimitives.ReadInt32LittleEndian(prefix);
        size = BinaryPrimitives.ReadUInt32LittleEndian(prefix[4..]);
        send = (id & 1) == 0;
        return size > 0;
    }
    private static bool Local(ReadOnlySpan<byte> a)
    {
        if (a.Length == 4) return a[0] == 127;
        return (a[..15].IndexOfAnyExcept((byte)0) < 0 && a[15] == 1) ||
            (a[..10].IndexOfAnyExcept((byte)0) < 0 && a[10] == 255 && a[11] == 255 && a[12] == 127);
    }
}

internal sealed record Batch(List<Flow> Data, int Lost);

internal interface IBatchSource : IDisposable
{
    Batch Drain();
}

internal sealed class AppMeter : IBatchSource
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr handle, out int id);
    private readonly TraceEventSession session;
    private readonly Dictionary<int, string> names = new();
    private readonly FlowBuffer buffer = new();
    private readonly byte[] prefix = new byte[40];
    private long expire, focusRefresh;
    private string? foreground;
    private readonly Task reader;

    internal AppMeter()
    {
        session = new TraceEventSession("NetRewind-Transfers-" + Guid.NewGuid().ToString("N"),
            TraceEventSessionOptions.NoRestartOnCreate);
        try
        {
            session.StopOnDispose = true;
            var source = session.Source;
            source.AllEvents += Handle;
            session.EnableProvider(Transfer.Provider, TraceEventLevel.Verbose);
            reader = Task.Run(() => source.Process());
        }
        catch { session.Dispose(); throw; }
    }

    private string ProcessName(int id)
    {
        if (names.TryGetValue(id, out var current)) return current;
        string result = "Unattributed";
        if (id is 0 or 4) result = "System";
        else
        {
            try
            {
                using var process = Process.GetProcessById(id);
                result = process.ProcessName + ".exe";
            }
            catch (Exception e) when (e is ArgumentException or InvalidOperationException or System.ComponentModel.Win32Exception) { }
        }
        return names[id] = result;
    }

    private void Handle(TraceEvent e)
    {
        var id = (int)e.ID;
        if (e.ProviderGuid != Transfer.Provider || e.Version != 0 || !Transfer.IsData(id)) return;
        int len = Math.Min(e.EventDataLength, 40);
        e.EventData(prefix, 0, 0, len);
        if (!Transfer.TryRead(id, prefix.AsSpan(0, len), out int pid, out long bytes, out bool send)) return;
        var now = Environment.TickCount64;
        if (now >= expire) { names.Clear(); expire = now + 2000; }
        if (now >= focusRefresh)
        {
            GetWindowThreadProcessId(GetForegroundWindow(), out var focused);
            foreground = focused > 0 ? ProcessName(focused) : null;
            focusRefresh = now + 250;
        }
        string name = ProcessName(pid);
        buffer.Add(new(name, send ? 0 : bytes, send ? bytes : 0,
            string.Equals(foreground, name, StringComparison.OrdinalIgnoreCase) ? 0 : bytes));
    }

    public Batch Drain()
    {
        if (reader.IsCompleted) throw new IOException("Windows stopped the network trace.");
        return new(buffer.Take(), session.EventsLost);
    }
    public void Dispose()
    {
        session.Dispose();
        try { reader.Wait(1800); } catch (AggregateException) { }
    }
}

// The elevated process has no UI, storage or command channel. A disconnected pipe ends the trace.
internal static class MeterHelper
{
    [DllImport("kernel32.dll")] private static extern bool GetNamedPipeServerProcessId(SafePipeHandle h, out uint id);
    public static int Run(Guid key, Func<IBatchSource> createMeter)
    {
        try
        {
            using var pipe = new NamedPipeClientStream(".", "NetRewind-" + key.ToString("N"), PipeDirection.Out,
                PipeOptions.Asynchronous, TokenImpersonationLevel.Anonymous);
            pipe.Connect(9000);
            if (!GetNamedPipeServerProcessId(pipe.SafePipeHandle, out var id)) return 3;
            using var parent = Process.GetProcessById((int)id);
            if (!string.Equals(parent.MainModule?.FileName, Environment.ProcessPath, StringComparison.OrdinalIgnoreCase)) return 4;
            using var meter = createMeter();
            using var writer = new StreamWriter(pipe, new UTF8Encoding(false)) { AutoFlush = true };
            while (!parent.HasExited)
            {
                using var cancellation = new CancellationTokenSource(5000);
                writer.WriteLineAsync(JsonSerializer.Serialize(meter.Drain()).AsMemory(), cancellation.Token).GetAwaiter().GetResult();
                Thread.Sleep(1000);
            }
            return 0;
        }
        catch (IOException) { return 1; }
        catch (Exception) { return 2; }
    }
}

internal sealed class AppConnection : IDisposable
{
    [DllImport("kernel32.dll")] private static extern bool GetNamedPipeClientProcessId(SafePipeHandle h, out uint id);
    private readonly Guid key = Guid.NewGuid();
    private readonly CancellationTokenSource cancel = new();
    private readonly FlowBuffer buffer = new();
    public volatile bool Ready;
    public volatile int Lost;
    private static ProcessStartInfo Helper(Guid token) => new(Environment.ProcessPath!, "--meter " + token.ToString("N"))
    {
        UseShellExecute = true,
        Verb = "runas",
        WindowStyle = ProcessWindowStyle.Hidden
    };

    public async Task Listen(Func<Guid, ProcessStartInfo>? startInfo = null)
    {
        var token = cancel.Token;
        using var pipe = new NamedPipeServerStream("NetRewind-" + key.ToString("N"), PipeDirection.In, 1,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
        var launch = (startInfo ?? Helper)(key);
        using var process = await Task.Run(() => Process.Start(launch) ?? throw new IOException("Helper could not start."));
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(token);
        timeout.CancelAfter(15000);
        await pipe.WaitForConnectionAsync(timeout.Token);
        if (!GetNamedPipeClientProcessId(pipe.SafePipeHandle, out var id) || id != process.Id)
            throw new IOException("Unexpected counter process.");
        using var reader = new StreamReader(pipe);
        while (!token.IsCancellationRequested)
        {
            timeout.CancelAfter(10000);
            var line = await reader.ReadLineAsync(timeout.Token) ?? throw new IOException("Helper stopped.");
            var batch = JsonSerializer.Deserialize<Batch>(line) ?? throw new IOException("No counters.");
            foreach (var row in batch.Data) buffer.Add(row);
            Lost = batch.Lost;
            Ready = true;
        }
    }
    public List<Flow> Drain() => buffer.Take();
    public void Dispose() => cancel.Cancel();
}
