# Opening and seeking on the one-hour 1 GB and 10 GB fixtures

## Timed operations

The driver measures selection to the compositor callback for source frame 0, then slider input to the callback for frames 25, 45,000 and 89,975. These correspond to 1, 1800 and 3599 seconds. Timing starts inside the page. Display hardware latency is outside the measurement. Each pair starts in a fresh Chromium process, closes the project, and immediately reopens the same file in the same editor. Full source verification starts automatically and is cancelled when the project closes.

| Fixture | Open condition | Successful opens and three seeks | First frame p95, ms | 1 s p95, ms | 1800 s p95, ms | 3599 s p95, ms | Median volume reads, MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 GB | Cold first open | 20/20 | 1013 | 130 | 465 | 447 | 101.1 |
| 1 GB | Immediate reopen | 20/20 | 93 | 32 | 273 | 442 | 8.8 |
| 10 GB | Cold first open | 20/20 | 1186 | 112 | 438 | 327 | 110.5 |
| 10 GB | Immediate reopen | 20/20 | 439 | 31 | 150 | 561 | 19.1 |

Each statistic uses the 19th sorted value from 20 independent pairs per fixture. In the separate 80-open ordinary-cache series, 78 windows recorded zero volume read bytes. Restarting Chromium alone did not establish a cold file. The raw series preserve each observed frame, the three individual seek times, timeouts and metadata ranges.

The independent inspection worker read 422 bytes in each opening. The quick fingerprint also samples up to 192 KiB. File selection to the first presented frame completes while the full-source digest is still background work. A separate range-reader run records the byte offsets requested through each expected-frame callback. Native blob playback manages its own demuxer reads. The range trace belongs to the opt-in reader.

## Cache preparation and storage counters

Each cold pair uses a new, full-length byte copy in a unique directory on the same NTFS volume. Unbuffered destination writes bypass the Windows file data cache. The browser is the first test reader of the copy. A second open reuses the warmed file. This constructs cold fixture data while leaving the rest of the system cache intact. The browser binary, directory metadata, storage-controller cache and unrelated host workloads are uncontrolled. The copy is removed after both opens. Copying is part of the benchmark setup and is excluded from all editor timings. [Windows file buffering](https://learn.microsoft.com/windows/win32/fileio/file-buffering) · [Unbuffered CopyFileEx](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-copyfileexa)

The initial pairs used CopyFileEx with unbuffered input and output. Later pairs used buffered input and unbuffered output to reduce contention on the fixture drive. The aligned writer was independently checked with a SHA-256 comparison on the short fixture, including its partial final sector. The primary browser/OS-cache-uncontrolled series uses the original files. The two series are summarized separately.

The storage counter is the difference of the cumulative raw Windows LogicalDisk read-byte counter for O: from selection to the last seek. It includes all volume users, including the editor verifier. File-specific physical bytes cannot be inferred. Range requests issued by the opt-in browser reader are logical byte ranges. See the [complete timings and failure counts](summary.json) and [raw observations](evidence.zip).

## Process and GPU memory

A separate native-reader profile measured 238.0 and 241.6 MiB above idle for fresh/reopened 1 GB access, and 255.2 and 316.0 MiB for 10 GB. Each point covers one open and three random seeks with verification active. The range reader measured 212.5/216.1 MiB and 332.7/335.5 MiB respectively. Peaks are sampled lower bounds; these one-pair profiles are separate from the timed populations.

Windows GPU Process Memory counters are available for this host. A separately instrumented 10 GB profile of the same three native seeks observed dedicated GPU increases of 43.8/38.1 MiB and shared GPU increases of 81.6/86.2 MiB. A separate 20-cycle native edit run using Chromium's default GPU process layout reached 745.7 MiB in incremental process-private memory, 95.9 MiB incremental dedicated GPU memory, and 120.6 MiB incremental shared GPU memory. These are independent counters. A native playback check identified the D3D11 video decoder. Standalone export remains gated on a passing 10 GB editing run.

## Reproduce

Run the [matched fixtures](../matched-fixtures-001/record.md) on Windows with Python and Playwright's full Chromium. Start the editor first. The default timed series uses 20 pairs per fixture. Cold preparation writes about 220 GB cumulatively and requires space for one temporary fixture of up to 10 GB at a time.

```powershell
$probe='research/runs/random-access-001/browser.cjs'
node $probe .local/fixtures .local/random-primary.json 20
$env:UNCACHED_COPY='1'
node $probe .local/fixtures .local/random-uncached.json 20
Remove-Item Env:UNCACHED_COPY
$env:MEMORY_PROFILE='1'
$env:PROFILE_GPU='1'
node $probe .local/fixtures .local/random-gpu-memory.json 1
$env:EDITOR_URL='http://127.0.0.1:4173/#preview=range'
node $probe .local/fixtures .local/random-range-memory.json 1
python research/runs/random-access-001/summarize.py .local/random-primary.json .local/random-uncached.json
```

Measured with editor build `a8b392d5`, headless Chromium 159.0.8154.6 using in-process GPU, Windows 10.0.26300, an Intel i7-10700KF, 68,611,796,992 bytes RAM, and an NVIDIA Quadro P620 with driver 32.0.15.8270. The host used the High performance power plan and had approximately 95 GB free on the fixture volume before cold preparation. The browser used default zoom and a single foreground page. Display panel refresh rate was unmeasured. Some timed windows overlapped other local profiling work. Results describe this host and fixture pair.

[Per-operation measurements](../../measurements.csv) · [Indexed-frame experiment](../indexed-seek-001/record.md)
