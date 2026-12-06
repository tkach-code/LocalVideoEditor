# Indexed AVC seek experiment

On the 10 GB fixture, a reader using the MP4 sample tables located and read the encoded frames for five random seeks with a 36.4 MiB sampled increase in process-private memory. The lowest observed peak for a working display path was 314.0 MiB. Keep the existing editor preview while the 256 MiB acceptance gate is open.

## What ran in the browser

The reader inspects the MP4, reads its movie metadata, and maps each requested presentation time to an AVC sample and the preceding sync sample. It handles chunk offsets above 4 GiB, composition offsets for B frames and the fixture's single unit-rate edit. It reads nearby packets together, submits them in decode order and closes each decoded frame. The experiment accepts the indexed AVC layout and exact sample times used by the fixtures. It is a paused-frame benchmark with audio, hashing and native video playback idle.

| Source time | First source byte needed for video | Video packets from sync sample | Source reads |
| ---: | ---: | ---: | ---: |
| 1 s | 3,227,376 | 27 | 2 |
| 1800 s | 4,992,918,138 | 71 | 4 |
| 3599 s | 9,982,880,723 | 121 | 7 |
| 1390 s | 3,855,599,892 | 64 | 4 |
| 1400 s | 3,884,035,689 | 58 | 4 |

An open requested 3,227,758 bytes of metadata including inspection. The largest grouped media read in this workload was 2,055,635 bytes. The decoder input queue stayed at or below four chunks. For every display mode, the first cycle's rendered labels matched the expected FFmpeg frames more closely than either adjacent frame. Every decode also checked the returned presentation timestamp. The decoder receives the AVC configuration from the source file. [WebCodecs AVC registration](https://www.w3.org/TR/webcodecs-avc-codec-registration/) · [WebCodecs decoder lifecycle](https://www.w3.org/TR/webcodecs/)

## Process memory

Each mode used a fresh browser and repeated open, five seeks and release 20 times. The sampler sums Windows private committed bytes over the browser process tree. Each peak below is an increase over that mode's idle-editor baseline.

| Operation | Peak increase | Cycles with a memory sample |
| --- | ---: | ---: |
| Read compressed samples | 36.4 MiB | 20/20 |
| Decode with a new decoder per seek | 884.3 MiB | 20/20 |
| Draw with a new decoder per seek | 634.9 MiB | 20/20 |
| Draw using a CPU-oriented canvas | 653.0 MiB | 20/20 |
| Decode with one decoder per worker/file | 458.1 MiB | 20/20 |
| Transfer the target frame from that worker and draw | 314.0 MiB | 20/20 |
| Transfer and draw with low-delay hint | 316.1 MiB | 20/20 |
| Transfer and draw with software and low-delay hints | 493.9 MiB | 19/20 |
| Transfer a bitmap and present it | 364.1 MiB | 18/20 |
| Copy RGBA pixels and present them | 648.7 MiB | 20/20 |
| Terminate a separate decode-only worker after each seek | 239.6 MiB | 19/20 |
| Transfer and draw from a separate worker per seek | 323.1 MiB | 20/20 |
| Transfer and draw with a hardware preference | 314.6 MiB | 20/20 |
| Convert to a half-size SDR still in a worker per seek, then display | 743.5 MiB | 19/20 |

Separate browser runs can produce different allocation peaks. These results establish that bounded compressed reads alone fit the budget and the tested display paths still exceed it. A worker per seek that discarded every output frame recorded a 239.6 MiB peak in the sampled cycles. The corresponding visible preview recorded 323.1 MiB. The counters cover whole processes and cannot give additive decoder, canvas or GPU allocation sizes. Samples missed some short cycles. Timings overlapped large fixture copies on the same host and include contention. No timing here establishes a latency improvement over native playback.

## Reproduce

Use the editor's local server, full Playwright Chromium, FFmpeg and the [matched fixtures](../matched-fixtures-001/record.md). The measured source was 9,998,874,766 bytes. Chromium 159.0.8154.6 ran with in-process GPU on Windows 10.0.26300, an Intel i7-10700KF, and an NVIDIA Quadro P620 with driver 32.0.15.8270. A separate native playback check reported D3D11VideoDecoder. Exact decoder selection for each WebCodecs hint was unmeasured.

```powershell
$probe='research/runs/indexed-seek-001/browser.cjs'
$file='.local/fixtures/hour10-1080.mp4'
node $probe $file .local/indexed-page 20 main
node $probe $file .local/indexed-worker 20 worker
node $probe $file .local/indexed-hints 20 hints
node $probe $file .local/indexed-pixels 20 transfer
node $probe $file .local/indexed-isolated 20 isolated
node $probe $file .local/indexed-hardware 20 hardware
node $probe $file .local/indexed-still 20 still
```

[Per-mode summary](summary.json) · [Raw process samples, per-seek bytes, label comparisons and graphics metadata](evidence.zip)
