# Scrubbing and process memory on the 10 GB fixture

During a drag, Cutroom now displays the latest requested project time immediately. If a native seek is in progress, it waits for completion and submits only the latest target. Play, cut, undo, close and a new source cancel the pending scrub. The prepared player now requests metadata before seeking to the incoming segment.

## Random scrubbing

Each run submitted 60 alternating near-start and near-end slider updates at 16 ms intervals, then requested 3 seconds. On the one-hour 1080p file, the editor previously submitted all 61 native seeks, including 60 during an active seek. The updated editor submitted 19, with zero assignments during an active seek. Both displayed frame 75 at 3 seconds. The short head-index and tail-index files submitted six and five seeks respectively on the new build. All three inputs also passed the cut-during-seek and undo frame checks.

## Memory investigation

Each profile opened the same 9,998,874,766-byte local H.264/AAC source in a fresh Chromium process, repeated 20 edit, random seek, play, undo and close cycles, and sampled the browser process tree's private committed bytes. Peak increases below use the median idle-editor baseline.

| Configuration | Peak increase | Increase 30 seconds after close |
| --- | ---: | ---: |
| Earlier prepared player with automatic preloading, verification active | 635.2 MiB | 420.2 MiB |
| Same playback, verification paused after open | 601.7 MiB | 407.3 MiB |
| Automatic preload with synchronous worker file reads | 647.0 MiB | 414.1 MiB |
| Metadata preload, verification active, before scrub change | 611.5 MiB | 424.0 MiB |
| Metadata preload, provisional reconnect, no full verification started | 595.9 MiB | 421.3 MiB |

The provisional run opened a project without an original digest, reconnected the file, and checked that explicit trust was still required. On the first cycle, the four random seeks alone reached 329 MiB above idle, before playback or preparation began. The next memory experiment should bound the single-player random-access media path. Changing verifier block reads did not justify adoption. The original asynchronous verifier remains in use.

On the metadata-preload build before the scrub change, all 20 independently decoded splice recordings showed frames 34,749 and 35,000 adjacent and both retained audio markers. The p95 visual interruption above a normal frame was 38 ms, pilot silence was 60 ms and absolute calibrated A/V offset was 14 ms. All 20 recordings switched to the prepared player. Some profiles and captures overlapped other local Chromium runs. The numbers are individual observations on an uncontrolled OS cache. Differences between runs do not establish memory savings from the preload hint.

The delivered build (`52dba618`) measured 623.2 MiB above idle at peak and 437.2 MiB after 30 seconds idle. All 20 cycles completed. The 256 MiB acceptance gate remains open.

## Reproduce

Start the local editor and use the [one-hour 1080p fixtures and environment](../1080p-preview-001/record.md#reproduce). The scrub driver also uses the short front- and tail-index fixtures. For the provisional control, set `PROVISIONAL_PROJECT` to an existing saved project from this fixture when running the profiler. The driver prepares an in-memory copy with an empty edit list and no original digest. Leave the environment variable unset for the normal verification workload.

```powershell
node research/runs/index-scrub-001/browser.cjs .local/fixtures .local/scrub-check.json hour10-1080.mp4
node research/runs/1080p-preview-001/profile.cjs .local/fixtures/hour10-1080.mp4 .local/memory-check 20
```

[Raw profiles, scrub traces and splice recordings](evidence.zip) · [Measurement table](../../measurements.csv)
