<p align="center"><img src="logo.svg" width="72" alt=""></p>
<h1 align="center">NetRewind</h1>
<p align="center"><strong>Which app was uploading when your connection slowed down?</strong></p>
<p align="center">Rewind the last 24 hours of network activity on your Windows PC. Pick a spike to see which apps were active, how much they sent and how much they received.</p>
<p align="center">
  <a href="https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Setup-x64.msi"><strong>Windows installer</strong></a> ·
  <a href="https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Windows-x64.zip">Portable ZIP</a> ·
  <a href="https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Demo.html">Offline demo</a> ·
  <a href="docs/guide.md">Illustrated guide</a>
</p>

![NetRewind showing a day of sample network activity with app rankings and recent upload alerts](docs/images/overview.png)

**Try the example in a minute.** Download the [HTML demo](https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Demo.html) and open it in a browser. Choose **Alerts** and select the first **OneDrive** upload. The chart jumps to the spike. Press **Play** to follow it, or use the arrow keys on the slider to move one interval at a time. The demo uses simulated data and works offline.

## Start recording on Windows

1. Download the [x64 installer](https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Setup-x64.msi) or extract the [portable ZIP](https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Windows-x64.zip). Both include the .NET runtime and use the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Version 1.0.0 is unsigned. [SHA-256 checksums](https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/SHA256SUMS.txt) are available with the release.
2. Launch **NetRewind**. Device totals start automatically. Leave it running while you use the PC. Only recorded periods can be replayed.
3. For app names, choose **Enable app tracking** and approve the Windows prompt for the helper. This is optional and lasts for the session. Cancel to continue with device totals. Earlier totals stay grouped.
4. Closing the window keeps the recorder in the tray by default. Right-click its icon and select **Quit NetRewind** to stop it.

## Follow an upload

| 1 · Find an alert | 2 · Rewind to that time |
| --- | --- |
| [![List of uploads that crossed the configured limit](docs/images/alerts.png)](docs/images/alerts.png) | [![A spike selected on the one-hour timeline](docs/images/alert-replay.png)](docs/images/alert-replay.png) |
| The alert shows the bytes sent across the whole alert window. | The pinned chart shows one shorter interval and ranks the apps active then. |

| 3 · Sort by upload | 4 · Open one app |
| --- | --- |
| [![Application usage table with sortable columns](docs/images/apps.png)](docs/images/apps.png) | [![An isolated OneDrive timeline with two upload peaks](docs/images/application.png)](docs/images/application.png) |
| Search by app name and compare downloads, uploads and background estimates. | Follow an individual app across the day. Pick a point to narrow the totals. |

| 5 · Compare reports | 6 · Set your limit |
| --- | --- |
| [![Weekly report and app breakdown](docs/images/weekly.png)](docs/images/weekly.png) | [![Settings for upload volume, timing and retention](docs/images/preferences.png)](docs/images/preferences.png) |
| Daily and weekly reports include recording coverage and CSV export. | Start with 100 MB in five minutes. Choose a window of 1, 5, 15 or 60 minutes. |

[See all 22 screenshots and the step-by-step guide →](docs/guide.md)

## What gets recorded

- **Device totals** use changes in adapter counters. **App tracking** uses Windows TCP and UDP transfer events. Each recorded sample uses one source. The two sources can differ, especially with virtual adapters, VPNs and local network traffic.
- **Background** estimates the share of bytes transferred while another program had focus. Apps with the same executable name are grouped. An upload alert only means the volume limit was reached. Routine syncs and backups can trigger it.
- **Local history** lives in `%LOCALAPPDATA%\NetRewind\usage.db`. The app stores timestamps, byte counts, app names when available, alerts and settings. It saves no packet payloads, destination addresses, URLs or window titles. CSV exports contain app names and times.
- **Retention** defaults to seven days. Choose 1, 7, 14 or 30 days in Settings. **Clear history** removes measurements and alerts. Uninstalling leaves the database in place.

## Project

The Windows host uses C# and .NET 10, SQLite and WebView2. The dashboard uses React, TypeScript and Apache ECharts. The desktop app embeds the interface and starts no web server.

[Build, test and package](docs/build.md) · [How measurement works](docs/build.md#how-measurement-works) · [Release files](https://github.com/Marwan-verse/NetRewind/releases/tag/v1.0.0)

All screenshots use synthetic activity. The release checks exercised real adapter counters, the packaged dashboard, simulated app events and the Windows helper communication path. Live elevated app attribution and an interactive MSI installation remain unverified.
