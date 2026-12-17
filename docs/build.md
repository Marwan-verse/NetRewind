# Build and test NetRewind

[Home](../README.md) · [Illustrated guide](guide.md)

Build on **Windows x64** with Node.js 24, npm, the .NET 10 SDK and the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Version 1.0.0 was packaged with SDK 10.0.405 and WiX 5.0.2. Run the following PowerShell commands from the repository root.

## Run locally

```powershell
npm.cmd ci
npm.cmd run build
dotnet restore desktop/NetRewind.csproj --locked-mode
dotnet run --project desktop/NetRewind.csproj -c Release -- --demo
```

The build produces `ui-build/index.html`, the application icon, license notices and `ui-build/NetRewind-Demo.html`. The desktop project embeds the first two files. Rebuild the dashboard before compiling any interface changes. The HTML demo can also open directly in a modern browser.

- Run without `--demo` for normal device recording. App tracking is always opt-in.
- `--demo` uses simulated data with a temporary browser profile.
- `--verify` opens the embedded dashboard invisibly, waits for a real adapter sample in an in-memory database, then exits. Zero indicates success.

## Run checks

```powershell
npm.cmd test
npx.cmd playwright install chromium
npm.cmd run e2e
dotnet run --project tests/Checks.csproj -c Release
dotnet run --project desktop/NetRewind.csproj -c Release -- --verify
```

The TypeScript tests cover interval boundaries, display formatting, simulated activity and CSV escaping. Playwright runs the compiled demo, drives playback, navigation, search, alerts and export, checks keyboard controls and runs axe on nine screens. It blocks and counts any HTTP requests made by the dashboard. The Windows host messages used by the browser tests are simulated.

The C# checks exercise byte deltas, synthetic TCP and UDP transfer records, two processes communicating across a current-user pipe, concurrent updates to the counter buffer, SQLite history, rollups, alert suppression, retention and CSV output. No test requests administrator privileges. The optional `--traffic` check downloads the pinned WebView2 package from NuGet to verify the real adapter counters on a connected PC.

```powershell
dotnet run --project tests/Checks.csproj -c Release -- --traffic
```

Browser screenshots and test results go to the ignored `test-results` folder. To refresh the walkthrough, run `node scripts/screenshots.mjs` after a successful browser run. Only the named synthetic images are copied into `docs/images`.

## Package the app

```powershell
dotnet tool install wix --version 5.0.2 --tool-path artifacts/wix
./scripts/release.ps1 -Wix ./artifacts/wix/wix.exe
$check = Start-Process -FilePath (Resolve-Path dist/portable/NetRewind.exe) -ArgumentList '--verify' -PassThru -Wait -WindowStyle Hidden
if ($check.ExitCode -ne 0) { throw "Dashboard check failed with code $($check.ExitCode)" }
Get-FileHash -Algorithm SHA256 -LiteralPath dist/NetRewind-Setup-x64.msi
Get-Content dist/SHA256SUMS.txt
```

The script publishes the self-contained Windows executable, collects third-party notices, builds a portable ZIP and per-user MSI, copies the standalone demo and computes SHA-256 checksums. Distribute only those four files from `dist`. The MSI installs to `%LOCALAPPDATA%\NetRewind Desktop` and places a shortcut in the Start menu. Neither package is code-signed.

For 1.0.0 the packaged executable passed `--verify`. The executable, guide and notices were compared byte-for-byte against the files extracted from both archives. Interactive installation, live elevated tracing and delivery of Windows tray notifications were not tested.

## How measurement works

```mermaid
flowchart LR
    A["Adapter byte counters"] --> C{"Active source"}
    B["Optional Windows transfer events"] --> D["Helper groups bytes by app"]
    D --> C
    C --> E["Two-second sample"]
    E --> F["Local SQLite history"]
    F --> G["Timeline and app rankings"]
    F --> H["Rolling upload limits"]
    F --> I["Reports and CSV"]
```

### Data sources

[AdapterMeter](../desktop/Meters.cs) reads [Windows interface statistics](https://learn.microsoft.com/en-us/dotnet/api/system.net.networkinformation.ipinterfacestatistics.bytesreceived?view=net-10.0) approximately every two seconds. New adapters start with a baseline. Negative deltas after resets are discarded. Loopback and tunnel interfaces are excluded. Virtual, bridged and physical adapters can still overlap. LAN transfers can count toward either mode.

The optional helper uses [TraceEvent](https://github.com/microsoft/perfview/tree/main/src/TraceEvent) with the Windows kernel network provider. Windows restricts who can [control tracing sessions](https://learn.microsoft.com/en-us/windows/win32/etw/controlling-event-tracing-sessions). The UI requests approval for the helper only after a click. It keeps reading adapter counters until the helper reports ready. When active, the helper's totals replace the adapter deltas for that interval. Closing the pipe stops the helper.

The decoder accepts version-zero IPv4 and IPv6 TCP and UDP send/receive events. It uses endpoint bytes in memory to exclude loopback. It sends app names, grouped byte counts and a lost-event count over a one-way pipe. Process names are cached briefly. Exited processes may appear as **Unattributed**. The app compares each program's name with a foreground program sampled during activity at most four times a second. Focus changes, process reuse and multi-process apps make this an estimate.

### History, alerts and reports

[History](../desktop/History.cs) stores UTC timestamps in SQLite. Separate tables hold sample totals, per-name counts, alert entries and preferences. The database is local and unencrypted. People who can read the database or exported files may be able to infer app usage. The browser profile is stored separately alongside the database.

Samples older than 25 hours are combined into five-minute rows during periodic maintenance when retention allows. The report queries group these further into ten-minute or hourly totals. The chart distinguishes a missing sample from a measured zero. Rates divide bytes by measured seconds. Long gaps and paused samples are omitted. Retention runs periodically, on startup and when preferences are saved.

Every ten seconds of active recording, the recorder checks bytes uploaded per name in the configured rolling window. It suppresses another alert for that name and rule for one window. The dashboard lists the latest 200 alerts. Settings control local recording preferences, alert creation and Windows notifications independently.

[Program.cs](../desktop/Program.cs) hosts the [embedded HTML dashboard](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/working-with-local-content#loading-local-content-by-navigating-to-an-html-string). Fonts, scripts and styles are bundled. The page uses a content security policy, sends structured messages to the Windows host, and has no external navigation or remote data service. [The sample generator](../ui/demo.ts) runs separately from recorded history.
