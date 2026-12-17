# Using NetRewind

[Home](../README.md) · [Downloads](https://github.com/Marwan-verse/NetRewind/releases/tag/v1.0.0) · [Measurement details](build.md#how-measurement-works)

All 22 screenshots show the running interface with **synthetic data**. The device, permission, pause, recovery and desktop settings examples use simulated messages from the Windows host. You can try the same investigation with the [offline demo](https://github.com/Marwan-verse/NetRewind/releases/download/v1.0.0/NetRewind-Demo.html). Save the HTML file and open it in your browser.

## 1. Start a recording

Use the MSI to add a Start menu shortcut or extract the ZIP and open **NetRewind.exe**. Both editions share the same history for your Windows account. Quit a running copy before updating. A missing runtime message points to [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).

**Overview** starts in **Device totals** mode. Give the graph a few seconds. A gap on the left means the app has no measurements for that time. The two rates above the live chart show the latest download and upload speeds. **Total traffic** adds the bytes sent and received across the displayed window.

![Device totals with a gap before recording began and an optional Enable app tracking button](images/device.png)

For individual names, select **Enable app tracking**. Windows requests administrator approval for a separate helper running under the same account. If you cancel, the device graph keeps working. Enabling app tracking later leaves earlier samples under **Device total**. To turn the helper off, open **Settings** and select **Use device totals**.

![Simulated permission cancellation with a message confirming that device totals remain available](images/permission.png)

Use **Pause recording** when you want a break. Existing history stays visible. During a pause the app discards samples, and the optional helper can remain open. **Resume recording** starts a fresh interval. To stop the recorder entirely, choose **Quit NetRewind** in Settings or from the tray.

![Paused recording with zero current rates and the previous history retained](images/paused.png)

## 2. Read the timeline

Choose **Explore sample data** on desktop to follow this example. Your device recorder keeps its previous state while you explore. **Exit sample mode** returns to the device view. The standalone HTML demo runs only the sample.

Green tracks downloads and orange tracks uploads. On this sample day, the tallest green spike happens before the largest orange one. Start by looking at the orange peak near **17:10**.

![A full day of download and upload activity with a large late-afternoon upload](images/overview.png)

| Range | Each plotted interval | Useful for |
| --- | --- | --- |
| 5m | 2 seconds | Watching a transfer start or finish |
| 1h | 30 seconds | Following a short burst |
| 6h | 2 minutes 30 seconds | Comparing sessions |
| 24h | 10 minutes | Finding a spike across the day |

Choose **5m** to see short changes in speed. The graph shows rates in bytes per second. Table entries show the volume transferred. One MB is 1,000,000 bytes.

![Five-minute timeline showing rapid fluctuations in the two rates](images/recent.png)

Return to **24h**. Click the orange peak or drag the slider beneath the graph. The dashed marker pins one interval. **Interval activity** ranks the programs for that interval. Use **View all** in that panel for the complete list.

![Pinned ten-minute interval with OneDrive heading the ranking](images/rewind.png)

Press **Play** to step through the recorded intervals. Pause replay to hold a point. The previous and next buttons also move one interval at a time. With the slider focused, use the left and right arrow keys. **Go live** returns to the latest data. Replay controls only change the view.

## 3. Investigate an alert

Select **Alerts**, then **Unread**. The first example shows OneDrive sending about **818 MB in five minutes**. The configured threshold was 100 MB. The times and values here come from the demonstration in the Europe/Dublin time zone.

![Upload alert history with time, app, observed volume and configured threshold](images/alerts.png)

Open the first entry. This marks it read and selects the interval containing the alert. The example jumps to **17:09:30–17:10:00**. OneDrive leads the list. Its upload amount here covers **30 seconds**. The larger alert amount sums **five minutes**. Step left to see the lead-up.

![Selected thirty seconds at the OneDrive upload spike on the one-hour graph](images/alert-replay.png)

A large upload can be a backup, a sync or a video call. Compare the time with what you were doing. NetRewind measures volume and cannot tell which file was sent or where it went. **Mark all read** clears the unread count while keeping the entries.

## 4. Compare applications

Open **Applications** from the navigation rail. Choose **24h** and click **Upload** to bring the largest senders to the top. Click the same heading again to reverse the order.

![Table showing download, upload, background share, total share and last active time](images/apps.png)

- **Background** estimates the percentage of that app’s bytes transferred while it lacked foreground focus. A sync client can legitimately show 100%. Device-only rows display a dash.
- **Share** compares an entry's combined bytes with the entries in the table. Filtering changes that comparison.
- **Last active** shows the last matching measurement. Older records are grouped in five-minute intervals.

Type `drive` into **Search apps** to isolate OneDrive.

![The application filter matching only OneDrive](images/filter.png)

Click its row. The individual chart separates this program’s activity from the rest. The sample shows two clear upload peaks. Select one to read that interval’s downloaded, uploaded and estimated background bytes.

![OneDrive detail page showing its two upload peaks and window totals](images/application.png)

A blank search result means no recorded name matches the filter in this window. Clear the query, widen the range or check whether app tracking was running at the time.

![Empty application search with guidance to change the filter](images/empty.png)

## 5. Export a report

Open **Reports** and choose **Daily**. The bars show ten-minute transfer totals over a rolling day. Read the **recorded** percentage under the chart before comparing periods. A newly started recorder can have very little coverage.

![Daily report with stacked download and upload bars and a table of app usage](images/daily.png)

Choose **Weekly** for hourly bars over seven days. The arrows move between available periods. For two full weeks of history, set retention to 14 or 30 days before collecting them.

![Weekly report with hourly bars, navigation arrows and Export CSV](images/weekly.png)

Choose **Export CSV** and a save location. In the demo this downloads a sample CSV. Each row contains the reporting window in UTC, app name, downloaded bytes, uploaded bytes, background bytes when available and last recorded time. The window end is exclusive and aligned to the next interval. The screen uses local time. Check the names and timestamps before sharing a report.

## 6. Choose alerts and retention

Open **Settings**. The default rule checks for **100 MB in five minutes**. With app tracking, each program is checked separately. In device mode the combined total is checked. Disable **Windows notifications** to silence tray pop-ups while retaining entries in Alerts.

![Desktop settings with 100 MB in five minutes, notifications enabled and seven-day retention](images/preferences.png)

For frequent large syncs, try a higher threshold. Here the demo uses **750 MB in 15 minutes** with notifications off. Choose **Save settings**. Demo changes are temporary and existing example alerts stay fixed.

![Sample settings adjusted to 750 MB within fifteen minutes](images/settings.png)

**Close to tray** is enabled by default. Double-click the tray icon to restore the window. Right-click for pause, resume or quit. The recorder needs to be running to collect samples. It installs no service or startup task.

Choose **Keep history** for 1, 7, 14 or 30 days. Reducing retention asks for confirmation before removing older records. **Clear history** removes measurements and alerts, keeping your settings. It leaves exported CSV files alone. Uninstalling the app leaves `%LOCALAPPDATA%\NetRewind\usage.db` in place.

## 7. Recognize missing data

When a sample fails, the dashboard displays a warning and retries. Check disk space and whether your network adapter is available. If Windows reports lost events, the recorded total may be low. For repeated app tracking failures, use device totals. Gaps during sleep, pauses and time before launch cannot be reconstructed.

![Simulated failed sample with a visible retry message above the timeline](images/fault.png)

## 8. Use a smaller window

In a compact desktop window, scroll down for the lower panels. All replay controls remain beneath the graph.

![NetRewind overview in a 960 by 720 desktop window](images/window.png)

The **browser demo** also works at narrow widths. Use the icons along the top to switch views. Only the Windows desktop app records traffic.

| Timeline | Applications |
| --- | --- |
| ![Narrow demo with timeline and recent alerts](images/narrow.png) | ![Narrow application table prioritizing download and upload amounts](images/narrow-apps.png) |

| Reports | Settings |
| --- | --- |
| ![Narrow weekly report and export control](images/narrow-reports.png) | ![Narrow settings page with the alert form](images/narrow-settings.png) |

[Back to NetRewind](../README.md) · [Build and test notes](build.md)
