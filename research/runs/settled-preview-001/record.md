# Keep the displayed frame when a cut leaves it in place

An edit after a paused playhead used to reassign the same source timestamp twice, once for Cut and once for Undo. Each assignment asked Chromium to seek again. The editor now keeps the loaded frame when the player has current data, its source time matches exactly and no seek is pending. When a cut moves the playhead to different source content, the preview still seeks.

The browser regression reproduced both redundant assignments on the original build. On the updated build it observed zero on a short front-index MP4, a short tail-index MP4 and the one-hour 10 GB MP4. Editing during a pending seek still presented frame 35,000 at the 10 GB splice and frame 34,750 after Undo. Rapid scrubbing settled on the requested frame 75.

## Editing memory

Each series opened the local file, started verification, cut ten seconds, sought to four source positions, played across the splice, undid the cut and closed the project. All 40 cycles restored the one-hour duration and switched to the prepared player. The following increases in process-private memory use the median idle-editor sample as the baseline.

| Fixture | Editing cycles | Sampled peak | Renderer contribution at peak | GPU process contribution at peak | Remaining after 30 s idle |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 GB | 20 | 599.0 MiB | 326.2 MiB | 258.2 MiB | 354.6 MiB |
| 10 GB | 20 | 697.7 MiB | 390.1 MiB | 295.7 MiB | 357.2 MiB |

The renderer and GPU columns use the same two timestamps as the whole-tree delta. GPU process private bytes measure host-side memory. The raw profiles include separate Windows dedicated and shared GPU counters. The [earlier 10 GB run](../random-access-001/record.md) peaked at 745.7 MiB. A single series per build does not establish a repeatable reduction. Both current series exceed the 256 MiB acceptance threshold.

## Independent splice capture

FFmpeg decoded one uncut control and 20 edited tab recordings of the 10 GB fixture. 20 of 20 edited captures showed frame 34,749 directly followed by 35,000 with no deleted frames. 20 contained both retained markers. The p95 absolute excess picture interval was 38 ms (20 trials), the p95 pilot silence was 60 ms (20 trials), and the p95 absolute calibrated audio/video offset was 17 ms (20 trials). Full-source verification had completed before capture. FFmpeg warned about duplicate output timestamps while writing raw pixels. The analyzer uses the captured frame times from FFprobe and checked that every timestamp had a decoded image.

## Reproduce

Use the [matched fixtures](../matched-fixtures-001/record.md), the local editor and the [capture and profiling tools](../1080p-preview-001/record.md#reproduce). The Windows host, Quadro P620 and Chromium 159.0.8154.6 were the same as in the earlier run. The editor build was 3238cf40. Each memory series used a fresh Chromium process, the default separate GPU process and an uncontrolled OS cache.

~~~powershell
$env:DEFAULT_GPU_PROCESS='1'
$env:PROFILE_GPU='1'
$probe='research/runs/1080p-preview-001'
node research/runs/index-scrub-001/browser.cjs .local/fixtures .local/unchanged-after.json hour10-1080.mp4
node "$probe/profile.cjs" .local/fixtures/hour1-1080.mp4 .local/settled-1 20
node "$probe/profile.cjs" .local/fixtures/hour10-1080.mp4 .local/settled-10 20
python research/runs/settled-preview-001/summarize.py .local/settled-1 .local/settled-10
node "$probe/capture.cjs" .local/fixtures/hour10-1080.mp4 .local/settled-av-10 20
python "$probe/analyze.py" .local/fixtures/hour10-1080.mp4 .local/settled-av-10
python "$probe/summarize.py" .local/settled-av-10 1390
~~~

[Process totals](summary.json) · [Raw profiles, recordings and scrub evidence](evidence.zip)
