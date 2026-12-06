# One-hour 1080p editing and splice capture

**Decision.** The 1 GB demonstration works. Both fixtures passed cut, immediate undo, project save, full-source verification, restart and persisted undo. The 10 GB acceptance test remains open because native preview and process memory exceeded their budgets.

| Measurement | 1 GB fixture | 10 GB fixture |
| --- | ---: | ---: |
| On-disk bytes | 980,399,665 | 9,998,874,766 |
| Cut-to-ready paint proxy, p95 of 20 | 31.6 ms | 31.4 ms |
| Saved JSON for two cuts | 401 bytes | 403 bytes |
| Peak process-private memory above idle, 20 open/edit/close cycles | 492.1 MiB | 552.7 MiB |
| Increment above idle 30 seconds after the last close | 407.4 MiB | 380.1 MiB |
| Correct boundary and both retained audio markers | 4/4 captures | 20/20 captures |
| Visual excess over a 40 ms frame | 26–45 ms | 123 ms p95 |
| Audio pilot silence around cut | 70–80 ms | 150 ms p95 |
| Absolute calibrated A/V marker error | 12–25 ms | 15 ms p95 |

The 10 GB splice showed frame 34,749 followed by 35,000 in all 20 recordings. The 1200 Hz burst inside the deleted interval was absent and the two retained bursts were present. Their spacing exceeded the ideal 480 ms by 190 ms at p95. Alignment between post-cut sound and picture recovered even when both were delayed. The short 1080p control showed all three markers. Its edited capture showed 174 followed by 425, two markers, 3 ms of visual excess and about 60 ms of pilot silence.

## Reproduce

Use the editor's local server and a Windows fixture directory containing the Consolas font as `fixture.ttf`. Run [the generator](generate.ps1) with `-RateK 2160 -Name hour1-1080` and then `-RateK 22200 -Name hour10-1080`. Both files are one hour of 1920×1080 AVC at 25 fps, with 90,000 burned frame numbers and 48 kHz AAC. The animated region is 320×180 against a padded background. This isolates file size, surface dimensions and timeline length. High-motion camera footage can have a different decode cost. Exact sizes and SHA-256 digests are in the [summary](summary.json).

From the repository root, run the following for the 10 GB case. Use the same procedure with the 1 GB file. Install Python, FFmpeg/ffprobe and Playwright's full Chromium for the tab capture and memory profiler. The round-trip driver uses Chromium headless shell. Set `TEST_PLAYWRIGHT_PATH` when the Playwright module is installed elsewhere.

```powershell
$run = 'research/runs/1080p-preview-001'
$fixture = '.local/fixtures/hour10-1080.mp4'
node "$run/capture.cjs" $fixture .local/repeat-av 20
python "$run/analyze.py" $fixture .local/repeat-av
python "$run/summarize.py" .local/repeat-av 1390
node "$run/profile.cjs" $fixture .local/repeat-memory 20
node research/runs/hour1-functional-001/browser.cjs $fixture .local/repeat-restart
```

The capture driver records the isolated editor tab and its mixed audio in a common timestamped WebM. It crops the view to the actual numbered pixels at native scale. FFmpeg decodes both the recording and source independently of the editor. The analyzer compares thresholded glyph masks, detects the pilot and marker tones in 10 ms windows, and calibrates the sound-to-picture offset with an uncut control. The capture measures browser tab output. Monitor and speaker latency remain outside its scope.

The Windows sampler discovers the isolated browser PID's descendants and sums their private committed bytes about every 100 ms. Its baseline is the median idle-editor sample. All PIDs were readable on the final runs. The peak is a sampled lower bound. After each cycle the editor closed its media and cancelled verification. Process-private bytes remaining above baseline after 30 seconds warrant investigation. These counters alone cannot distinguish live media from reusable browser allocations.

## Implementation findings

- Preserving the running native player across a splice avoids an explicit pause and restart. Repeated independent capture still exceeds the interruption budget on 10 GB. Compare pre-decoding the next segment against this measured baseline.
- Close Project cancels inspection, seeks and background verification, unloads the media and releases the object URL. Cancelling the unsaved-cuts prompt preserves the timeline.
- A whole-file stream verification experiment stalled around 43% of the 10 GB file. The delivered worker reads explicit 4 MiB slices, releases each block after hashing, and terminates on cancellation. A separate Python hash of the entire 10 GB source matched the saved project digest. The fresh browser verified it again and restored both undo steps.
- The pre-worker 1 GB profile recorded a 529.5 MiB peak increase. The delivered build measured 492.1 MiB in a separate run. Both exceed 256 MiB. Isolate renderer, browser and decoder retention before committing to an additional decoder.

Environment was Chromium 159.0.8154.6 in headless mode with in-process GPU, Windows NT 10.0.26300, Intel Core i7-10700KF, 68,611,796,992 bytes of RAM, and FFmpeg 4.4.2. The tests used local storage and an uncontrolled OS cache. Separate browser processes were used for capture, profiling and round-trip tests, with some workloads overlapping on the host. GPU-only allocation and physical disk I/O were unmeasured. Twenty paired cold/warm opens and independent hardware tests remain open. The editor build begins `385b49b2`, and the final digest module begins `cd6cbb89`. The four 1 GB recordings used the same playback implementation after verification had completed, with an earlier digest worker.

[Raw tab recordings, decoded labels and tone intervals, private-byte samples, saved projects and browser traces](evidence.zip) · [Per-trial results](summary.json) · [Measurement table](../../measurements.csv)
