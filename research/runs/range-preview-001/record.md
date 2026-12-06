# Range-limited preview on the 10 GB source

Cutroom has an opt-in preview reader at `/#preview=range`. The owning tab gives its service worker a local file slice for each media range request. The largest possible response is 512 KiB. File bytes stay in the browser. Closing or replacing a source removes its URL from the tab's registry. A reopened worker asks the tab for each slice, so worker restarts do not require copying or persisting the source.

## Editing and memory

The input was the one-hour 1920×1080 AVC/AAC fixture `hour10-1080.mp4`, 9,998,874,766 bytes. Each series used a fresh Chromium process for 20 open, cut, scrub, play, undo and close cycles. Verification was either active in the worker or absent during provisional preview. Each cycle sought to four positions including the last minute of the source. Counters below count compressed bytes offered to the media element, including repeat requests. They exclude header inspection and background verification. Cancelled reads can make the bytes actually consumed smaller.

| Reader and verification state | Preview bytes offered per cycle | Peak private bytes above idle | Increase after 30 seconds idle |
| --- | ---: | ---: | ---: |
| Range reader, provisional | 58.5–72.5 MiB | 631.6 MiB | 512.9 MiB |
| Range reader, verification active | 59.5–70.0 MiB | 649.9 MiB | 523.3 MiB |
| Default reader, verification active, earlier build | Unmeasured | 623.2 MiB | 437.2 MiB |

All range responses in these cycles were bounded. The prepared player switched successfully in six of 20 cycles in each profile, where playback began just 300 ms before the cut. Native seek fallback carried playback through the other cycles. With a longer approach to the cut in independent tab capture, all 20 recordings switched players, presented frames 34,749 and 35,000 in order, and retained both expected audio markers. The p95 excess picture delay was 37 ms, pilot silence 60 ms, and absolute calibrated A/V offset 14 ms.

Both transports exceeded 256 MiB. Keep direct file preview as the default. The opt-in reader gives a reproducible way to trace offsets, repeated reads and the total size of compressed source ranges.

## Read-only replay

A separate one-cycle trace recorded 146 ranged GETs offering exactly 73 MiB. A fresh browser repeated their offsets and relative start times for 20 cycles and consumed every response, with the player and verifier idle. Peak memory rose 294.4 MiB above idle, versus 451.1 MiB in the single recorded editing cycle and 631.6 MiB in the 20-cycle provisional editing run. The replay uses the Fetch API and its own consumer buffers. These totals cannot partition native decoder allocations. The next comparison should isolate native demuxing, decoding and presentation while keeping the source and seeks fixed.

## Functional checks

The browser returned the final 16 bytes of the 10 GB file exactly as read from disk. A second tab could not retrieve the source, and the original tab could no longer read it after Close Project. Invalid and unbounded GET requests returned 416. Rapid scrubs on front- and tail-index fixtures settled on the requested frame. A separate 1 GB run passed 20 cut/undo trials, saved, verified the reconnected source in a fresh browser and restored both undo steps.

## Reproduce

Use the [one-hour fixture and recording procedure](../1080p-preview-001/record.md#reproduce). The machine ran Windows 10.0.26300, Chromium 159.0.8154.6 in headless mode with in-process GPU, and an Intel i7-10700KF with 68,611,796,992 bytes of RAM. These sampled process-private peaks are lower bounds. OS cache state was uncontrolled and some workloads overlapped. GPU-only allocations and physical disk reads were unmeasured.

```powershell
$env:EDITOR_URL='http://127.0.0.1:4173/#preview=range'
$fixture='.local/fixtures/hour10-1080.mp4'
$driver='research/runs/1080p-preview-001/profile.cjs'
node research/runs/range-preview-001/browser.cjs $fixture
node $driver $fixture .local/range-measured 20
$env:PROVISIONAL_PROJECT='.local/roundtrip-slice-10/project.json'
$env:TRACE_RANGES='1'
node $driver $fixture .local/range-recorded 1
Remove-Item Env:TRACE_RANGES,Env:PROVISIONAL_PROJECT
$env:REPLAY_PROFILE='.local/range-recorded/profile.json'
node $driver $fixture .local/range-replay 20
```

The provisional input can be any saved project for this fixture. The profiler removes the digest and edits from an in-memory copy. The replay consumes the recorded response bodies with the editor's player and verifier idle. [Raw traces, profiles and tab recordings](evidence.zip) · [Measurements](../../measurements.csv)
