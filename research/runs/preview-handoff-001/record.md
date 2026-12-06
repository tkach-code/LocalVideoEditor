# Scrub-to-play handoff on the 10 GB source

The default player keeps its decoder when playback starts after a scrub. The experimental release mode unloads and detaches the scrub player, attaches a fresh element to the existing local source and starts it at the mapped project time. Both modes unload media when the last retained interval is deleted. Undo reattaches it. A playback request can now be paused while its start promise is pending.

The regression removed the first seven seconds, deleted the remaining timeline, checked that the player had no source, then undid the last cut. The compositor reported source frame 175. A scrub to project second one followed immediately by Play and Pause settled at source second eight with the player paused. This passed on short, 1 GB and 10 GB fixtures in both modes.

| Mode | First open through four seeks, MiB | Full editing peak, MiB | After close and 30 s idle, MiB | Prepared switches |
| --- | ---: | ---: | ---: | ---: |
| native | 350.0 | 711.6 | 343.1 | 20/20 |
| release | 340.6 | 741.4 | 342.9 | 20/20 |

All numbers are sampled increases in Chromium process-private memory above the idle editor. The first column ends before playback and includes concurrent source verification. Both modes exceeded the 256 MiB budget by that point. Each full series used a fresh Chromium process for 20 open, cut, scrub, play across the join, undo and close cycles. The release series recorded one sample with an unreadable process. Small regression runs overlapped part of the profiling period. These measurements do not establish a consistent difference between modes.

## Reproduce

Use the [matched fixtures](../matched-fixtures-001/record.md) and [profiler setup](../1080p-preview-001/record.md#reproduce). The editor build was c8d65b8c, with Chromium 159.0.8154.6, the default separate GPU process and an uncontrolled OS cache on the same Windows host. Start the server, then run in PowerShell.

~~~powershell
$fixture='.local/fixtures/hour10-1080.mp4'
node research/runs/preview-handoff-001/browser.cjs $fixture .local/handoff-regression-10.json
$env:DEFAULT_GPU_PROCESS='1'
$env:EDITOR_URL='http://127.0.0.1:4173'
node research/runs/1080p-preview-001/profile.cjs $fixture .local/handoff-native-10 20
$env:EDITOR_URL='http://127.0.0.1:4173/#preview=release'
node research/runs/1080p-preview-001/profile.cjs $fixture .local/handoff-release-10 20
~~~

[Raw profiles and regression observations](evidence.zip)
