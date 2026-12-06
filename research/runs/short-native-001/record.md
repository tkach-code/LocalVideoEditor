# First native preview run and editor smoke test

On 2026-12-05, the short fixture recipe and HTML probe from [experiments](../../experiments.md) ran on Windows NT 10.0.26300, Intel Core i7-10700KF, 68,611,796,992 bytes RAM. Chromium headless shell 159.0.8154.6 ran with in-process GPU and automatic playback. The display, device output, GPU driver, process memory, storage throughput and physical I/O were unmeasured. Cache state was uncontrolled. The Edge headless attempt failed to start its GPU process, so these results apply to the Chromium shell.

## Input and procedure

FFmpeg 4.4.2 generated the 24-second 1080p fixture in `.local/fixtures/short.mp4`. Its observed size was 27,271,724 bytes, above the 12 MB estimate. FFprobe reported 600 H.264 frames and a 24-second AAC track. File SHA-256 was `f4f293644ffc55c254e43f4e85e35f5878f6e71c973bace4cbd70e60c4af4373`. On the source audio, the documented high-pass and silence detector found marker starts at 6.76004, 8.00004 and 17.24 seconds. Use actual measured sizes when generating the hour pair.

Extract the HTML as described in the experiment plan. Play the uncut control, cut [7,17), play across the join, and undo. This run used one trial per condition. See the [callback log](probe.json) and [measurement rows](../../measurements.csv). The elapsed times for Cut and Undo are the probe's two-animation-frame paint proxies. The excess gap subtracts one nominal 40 ms frame interval. A negative excess means the estimated display interval was shorter than nominal.

## Result

The uncut control reported frame 174 followed by 175. The edited probe reported 174 followed by 425 with no missed callbacks at the join. Independent synchronized screen and audio capture is pending. This run establishes callback behavior only. The preview acceptance result is **inconclusive** and there is no p95 estimate.

Separately, the editor passed a headless browser smoke test on the same input. It opened the MP4, cut [7,17), showed 14 seconds, saved JSON, and undid to 24 seconds. After page reload it opened the saved JSON, reconnected the MP4, played across the splice, and undid to 24 seconds again. This checked the normal UI flow and persisted edit history. A full browser restart, large-file profiling, and independently captured playback remain pending.
