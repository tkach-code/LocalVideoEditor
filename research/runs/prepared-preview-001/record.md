# Prepared preview on a 10 GB local MP4

The default preview prepares the first frame of the next retained segment in a second native player. It reuses the open source URL and starts preparation within one second of a cut. If the next player is ready at the requested source time, it takes over after the last retained frame. A seek on the active player handles missed preparation. The editor discards stale preparation on pause, scrub, edit or close.

## Picture and sound at the cut

The one-hour, 25 fps, 1920×1080 H.264/AAC fixture `hour10-1080.mp4` contains 9,998,874,766 bytes. The cut removed source seconds [1390, 1400). Each mode ran an uncut control and 20 edited tab recordings after source verification. FFmpeg decoded the numbered frames, pilot tone and marker bursts independently. Each result below uses the nearest-rank p95.

| Observed at the splice | Native seek | Prepared |
| --- | ---: | ---: |
| Recordings showing frame 34,749 immediately followed by 35,000 and both retained markers | 20/20 | 20/20 |
| Extra time above the normal 40 ms frame duration | 59 ms | 33 ms |
| Pilot silence | 80 ms | 60 ms |
| Absolute calibrated audio-to-picture offset | 16 ms | 26 ms |
| Extra time between retained markers | 110 ms | 70 ms |
| Recorded player swaps | 0/20 | 20/20 |

Both modes met the 100 ms picture and pilot interruption budgets and the 40 ms audio-to-picture tolerance in this repeat. Native seek exceeded the interruption budgets in the [earlier run](../1080p-preview-001/record.md). The prepared run used the same playback code before the comparison URL flag was added. These measurements cover a synthetic fixture with a small animated region and an uncontrolled OS cache.

## Process memory

| Increase above idle editor | Native seek | Prepared |
| --- | ---: | ---: |
| Sampled peak | 557.2 MiB | 635.2 MiB |
| After 30 seconds idle following final close | 367.3 MiB | 420.2 MiB |
| Renderer processes at peak | 388.8 MiB | 415.8 MiB |
| Browser process at peak | 157.4 MiB | 208.8 MiB |

Each series used a fresh browser for 20 open, cut, scrub, play, undo and close cycles with hashing active. Prepared playback switched players in all 20 cycles. The sampled peak rose by 78.0 MiB with preparation. Both paths exceeded 256 MiB. The renderer accounts for the largest increase in both profiles. Private committed bytes include reusable allocations, so their persistence after closing does not establish a leak.

The first prepared profile timed out waiting for a paused frame callback even though the media element had reached the requested time. Both final profiles checked seek completion using the media time and ready state. Picture and audio checks used the separate tab recordings. The sampler encountered an unreadable process in two native-seek samples and one prepared sample. The measured peaks are lower bounds.

## Regression checks

The 1 GB restart run passed random seeks, 20 cut/undo trials, full source verification, and both saved undo steps in a fresh browser. Its frame callback trace did not confirm the adjacent splice frames. The 10 GB results above use independent tab capture. The short lifecycle test exercised two consecutive cuts, native seek fallback, and release on pause, scrub, undo and close. A separate reconnect check rejected a same-size modification outside the fingerprint sample and verified explicit re-trust for a project missing its original digest.

## Reproduce

Use the [fixture generator and capture instructions](../1080p-preview-001/record.md#reproduce). Run capture, analysis, summary and memory profiling twice with distinct output directories. Set `EDITOR_URL` to `http://127.0.0.1:4173/` for preparation and append `#preview=seek` for the single-player control. The fixture SHA-256 is `b9722955851412f22175a21273c298915889b21c2a706c9f477d95cb8431dd9b`. The final editor build starts with `d336b207`.

Run `node research/runs/prepared-preview-001/lifecycle.cjs .local/fixtures/short.mp4` to exercise chained cuts, preparation cancellation and fallback. The capture and profile used Chromium 159.0.8154.6 in headless mode with in-process GPU on Windows 10.0.26300, an Intel i7-10700KF and 68,611,796,992 bytes of RAM. Physical disk I/O, GPU-only allocations and decoder queue sizes were unmeasured.

[Per-mode results](summary.json) · [Tab recordings, decoded labels and tones, and process-memory samples](evidence.zip) · [Measurement table](../../measurements.csv)
