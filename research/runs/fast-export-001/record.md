# Standalone packet-copy export

The browser wrote complete two-track MP4s for the short fixture and the matched one-hour 1 GB and 10 GB files. It verified the selected source, displayed the effective ranges, and wrote only after acceptance. Declining a proposal opened no destination and left the project intact.

| Fixture | Requested removal | Accepted removal | Output duration | Output bytes | Accept to successful close |
| --- | --- | --- | ---: | ---: | ---: |
| Short, front index | 7–17 s | 5.12–20.48 s | 8.64 s | 26,404,925 | 0.13 s |
| 1 GB, 1080p | 1390–1400 s | 1387.52–1402.88 s | 3584.64 s | 976,928,552 | 2.02 s |
| 10 GB, 1080p | 1390–1400 s | 1387.52–1402.88 s | 3584.64 s | 9,956,206,829 | 77.58 s |
| Short, tail index | 8–9 s | 5.12–10.24 s | 18.88 s | 26,981,490 | 0.20 s |

The reference cut removed 2.48 extra seconds before the requested interval and 2.88 seconds after it. Every accepted range remained in source time. The writer copies encoded packets, builds new sample tables and emits a regular MP4 with 64-bit chunk offsets, a single media-data box and a final movie index. It awaits each write and caps each payload at 4 MiB.

## Supported inputs

The initial writer accepts ordered intervals in ordinary, indexed MP4s with a single AVC1 video description and a single AAC audio description, local media references, supported sample tables and one unit-rate edit per track. It reads at most 32 MiB of movie metadata and accepts up to two million samples per track. It checks retained starts for actual AVC IDR slices, accounts for frame reordering and audio priming, and requires a common movie, video and AAC packet boundary at internal joins. If an interval vanishes during alignment, the proposal identifies it. If nothing survives or a safe join cannot be established, the editor reports the reason.

## Independent verification

FFmpeg 4.4.2 decoded the source and each finalized file from the beginning. All retained frames had matching full-picture checksums in the expected presentation order. Each hour-long output contained 89,616 video frames at 25 fps. FFprobe reported uniform video decode intervals and the expected final duration on both tracks. All 168,031 retained AAC packet hashes, durations and timestamps matched the expected sequence for each large file.

The three reference tones fell inside the accepted removal and were absent from the hour exports. The tail-index test preserved the source marker at 17.2405 s and placed it at 12.1205 s. A prefix-only cut tested audio priming when the beginning of the source was removed. Its retained marker appeared within one PCM sample of the expected time. FFplay independently opened the 10 GB output and played across the splice using dummy audio and video drivers. The final writer reproduced the archived 1 GB and 10 GB outputs byte for byte.

## Failure and resource checks

A real Chromium file-system writer staged the outputs. The automated picker supplied an origin-private file handle so the test could accept and cancel programmatically. The application uses the desktop save picker. The verifier received the committed bytes separately over loopback. Transfer to the verifier, background source hashing and time spent reviewing the proposal are outside the write timings.

The first 10 GB attempt hit the private browser context's storage quota. A disk-backed profile on the fixture volume with sufficient origin quota completed the export at approximately 128 MB/s. A separate profiled run took 0.385 s to plan and 133.33 s to write (about 75 MB/s). Peak process-private memory during planning and writing rose 195.9 MiB above the idle editor in this run. These are individual observations on Windows 10.0.26300, Chromium 159.0.8154.6, an Intel i7-10700KF and 68,611,796,992 bytes of RAM, with uncontrolled OS cache. Independent decoding overlapped the profiling run.

The browser refused a nonempty destination, discarded a stale plan after an edit, blocked export from a provisional relink, and allowed export after explicit trust and full verification. A quota failure and cancellation during a delayed write both left a zero-byte destination. Retrying succeeded. Unit tests cover write backpressure, bounded chunks, failed close and cancellation. The final destination lock and size checks passed the browser failure and retry regression. Exact-boundary exports and the editing preview memory target remain open.

## Reproduce

Start the editor and use the [matched fixtures](../matched-fixtures-001/record.md), full Playwright Chromium, Python, FFmpeg and FFprobe. Use fresh output filenames. The 10 GB experiment needs disk space for the staged browser file and an independent output copy. Set TEST_PLAYWRIGHT_PATH if Playwright is installed outside the project.

~~~powershell
$run='research/runs/fast-export-001'
$src='.local/fixtures/hour10-1080.mp4'
$out='.local/repeat-10.mp4'
node "$run/browser.cjs" $src $out 1390 1400
python "$run/verify.py" $src $out 1387.52 1402.88 .local/repeat-frames.json
python "$run/audio.py" $src $out 1387.52 1402.88 .local/repeat-audio.json
node "$run/compare.mjs" $src $out 3600 1390 1400
node "$run/plans.mjs" .local/fixtures/short.mp4 .local/repeat-plans.json
node "$run/failures.cjs" .local/fixtures/short.mp4 .local/repeat-failures.json
~~~

Set EXPORT_PROFILE=1 for a separate Windows process-memory run. This mode records the successful output size, timings and memory samples and skips the verifier copy. [Raw observations, verifier reports and memory trace](evidence.zip) · [Measurement table](../../measurements.csv)
