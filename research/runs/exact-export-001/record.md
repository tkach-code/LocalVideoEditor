# Exact MP4 export

The editor offers full re-encoding for cuts that must retain the selected endpoints. The comparison used a cut inside two groups of pictures on each source. A hybrid implementation copied complete groups and re-encoded the two partial groups. Both implementations re-encoded retained audio as one stream.

## Worker comparison

Each row is one Chromium 159 trial on Windows, with an Intel i7-10700KF. Elapsed time covers preparing and writing the standalone file through successful close. It excludes identifying the source and transferring the completed test artifact. Peak memory is the sampled browser-process increase over that trial's baseline. Cache state was uncontrolled. The hybrid hour run had one unreadable process sample.

| Input and removal | Method | Frames encoded / copied | Output bytes | Elapsed | Peak increase |
|---|---|---:|---:|---:|---:|
| 24 seconds, 7–17 s | Full | 350 / 0 | 8,603,923 | 2.67 s | 419 MiB |
| Same | Hybrid | 134 / 216 | 29,489,249 | 1.70 s | 397 MiB |
| 9,998,874,766 bytes, 1390–1400 s | Full | 89,750 / 0 | 366,565,492 | 397.29 s | 387 MiB |
| Same | Hybrid | 134 / 89,616 | 10,008,704,059 | 162.37 s | 447 MiB |

The hour fixture is 1080p at 25 fps with largely static imagery and a high source bitrate. Transcoding is lossy. Output size and elapsed time on this fixture should not be extrapolated to camera footage.

## Independent checks

- FFmpeg decoded every retained burned-in frame number in order in all four files. The hour output went directly from source frame 34,749 to 35,000 and ended at 3,590 seconds. The short output went from 174 to 425 and ended at 14 seconds.
- Video presentation timestamps matched the expected frame grid. Audio packet timing was continuous. Both presented tracks ended together. The retained hour audio markers landed at 1389.76 and 1390.24 seconds, with zero measured source-relative offset at the detector's resolution. The marker inside the deletion disappeared.
- Decoded full-picture checksums matched the source for every copied hybrid frame. Chromium nevertheless reported a video decode error at 5.4 seconds on the short output and 1387.8 seconds on the hour output, at the transition into re-encoded video. Full re-encoding passed six native presentation checks per fixture, including both sides of the splice. Only full re-encoding is offered as Exact.
- Editor tests exercised declining the review, rejecting an off-grid endpoint, invalidating a plan after a mode change, cancelling during encoding, exhausting storage, rejecting an occupied destination and successfully retrying. The fast-export regression also exercises the verified-source gate.
- An additional stereo fixture retained three disjoint intervals, including a one-frame tail. All 51 expected frame IDs were present. Both tracks presented 2.040 seconds. Each channel placed the two retained tones at 0.760521 and 1.24052 seconds.

## Editor run on the 10 GB source

After full source verification, the editor declined an initial review without opening the picker. On the second review it showed 59:50.000 in 200 ms. From acceptance through successful close it took 347.246 seconds (5 minutes 47 seconds) and wrote 366,565,286 bytes. This run includes the final AAC padding trim. The review and the write both preserved the project edit. Independent decoding checked all 89,750 source frame IDs, both retained audio markers and both track ends. Native Chromium presented the correct frame at all six seek targets.

## Implementation and limits

The worker reads compressed samples in bounded ranges, decodes retained frames from an IDR anchor, assigns project timestamps and writes newly encoded samples to a staged destination. It clips decoded PCM at sample boundaries, measures the active AAC encoder's priming with an impulse and records the presented end independently of encoder padding. It finalizes a regular MP4 with 64-bit chunk offsets. The sample index scales with track sample count. Success requires committing the destination.

The supported path requires compatible indexed SDR AVC and 48 kHz mono or stereo AAC-LC. Frame rate must be constant and at most 60 fps. Selection endpoints must align to the video and audio grids, and the output duration must be representable in movie ticks. The worker checks active encoder support. Codec availability depends on the browser and the AVC decoder description identifies a length-prefixed stream's configuration. [WebCodecs](https://www.w3.org/TR/webcodecs/) · [AVC registration](https://www.w3.org/TR/webcodecs-avc-codec-registration/)

## Reproduction

Start the local editor with `npm start`. These PowerShell examples assume the matched fixtures, Chromium, Playwright, Python, FFmpeg and ffprobe are available. Set `TEST_PLAYWRIGHT_PATH` when Playwright is installed outside Node's module search path.

```powershell
$run = 'research/runs/exact-export-001'
$src = '.local/fixtures/hour10-1080.mp4'
$out = '.local/repeat-exact.mp4'
node "$run/browser.cjs" $src $out full
python "$run/frames.py" $src $out "$out.frames.json"
python "$run/timing.py" $src $out "$out.timing.json"
node "$run/playback.cjs" $src $out "$out.play.json"
```

Repeat with a fresh destination and `hybrid` to reproduce the compatibility failure. Run `copied.py` with the same three paths as `frames.py` to compare decoded copied pictures. For the editor path, set `$env:EXPORT_MODE='exact'` and run `node research/runs/fast-export-001/browser.cjs $src .local/repeat-editor.mp4 1390 1400`. The harness substitutes a genuine disk-backed Chromium output handle for the interactive save picker.

[Raw measurements and verifier results](evidence.zip)
