# Can a native video seek hide a ten-second cut?

**Status, 2026-12-05.** This is an experiment plan. Figures in the procedures below are fixture specifications, predictions or proposed acceptance targets. The [first short-fixture run](runs/short-native-001/record.md) records observed results separately. Record observations only after a run, in [measurements.csv](measurements.csv). The [architecture](architecture.md) owns the implementation decisions and the [backlog](backlog.md) orders the work.

## First experiment on a desktop

Generate **short.mp4** below, then open the HTML probe in desktop Chromium. Select the local file, press **Cut**, then **Play across cut**. Keep the tab visible and sound on. The 24-second source should become a 14-second project. At 25 fps the last kept source frame before 7 s is **174**, the next is **425** at 17 s, and the post-cut beep starts at project 7.24 s. Press **Undo**, confirm 24 seconds, and play the original sequence across 7 s. Run an uncut playback as a control. Start here because a 24-second file can expose the same seek and decoder-preroll problem as an hour of footage.

The probe measures command-to-paint opportunity, source frame IDs inferred from media timestamps, and expected-display-time gap. Save the log for each trial, including missed callbacks. Capture screen and system audio during a separate validation pass to check the burned IDs, pilot tone and beeps. A callback reports compositor submission and estimated display time. It cannot certify photons or speaker output. A missed callback makes frame-omission evidence inconclusive until the independent capture is checked. [HTML media standard](https://html.spec.whatwg.org/multipage/media.html) · [Video frame callbacks](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)

### Generate the inputs

Run the following PowerShell block from a writable fixture directory on a local disk, with FFmpeg and ffprobe on PATH. Use a build with lavfi, libx264, AAC, drawtext, noise, and the MP4 muxer. On a non-Windows host supply an equivalent font file named fixture.ttf. This recipe copies a system font into the fixture directory. Record its hash and the build flags for regeneration. Run only the short invocation for the first probe. Commands use fresh filenames and refuse to overwrite media.

~~~powershell
ffmpeg -version
ffprobe -version
Copy-Item -LiteralPath "$env:WINDIR\Fonts\consola.ttf" -Destination fixture.ttf
function New-EditorFixture([string]$Name,[int]$Seconds,[int]$RateK,[int]$CutIn,[int]$CutOut) {
    $picture = 'testsrc2=size=1920x1080:rate=25,noise=alls=14:allf=t:all_seed=47,drawtext=fontfile=fixture.ttf:text=%{n}:fontsize=80:fontcolor=white:box=1:boxcolor=black:x=16:y=16'
    $sound = "aevalsrc=0.04*sin(2*PI*400*t)+0.4*sin(2*PI*1200*t)*(between(t\,$CutIn-0.24\,$CutIn-0.16)+between(t\,$CutIn+1\,$CutIn+1.08)+between(t\,$CutOut+0.24\,$CutOut+0.32)):s=48000"
    $video = @('-c:v','libx264','-preset','veryfast','-pix_fmt','yuv420p','-b:v',("{0}k" -f $RateK),
               '-g','128','-bf','2','-x264-params','scenecut=0:open-gop=0','-passlogfile',("$Name-pass"))
    $src = @('-f','lavfi','-i',$picture)
    ffmpeg -hide_banner -n @src -t $Seconds -map 0:v:0 @video -pass 1 -an -f null -
    if ($LASTEXITCODE) { throw 'Video analysis failed' }
    ffmpeg -hide_banner -n @src -f lavfi -i $sound -t $Seconds -map 0:v:0 -map 1:a:0 @video -pass 2 -c:a aac -b:a 64k -movflags +faststart "$Name.mp4"
    if ($LASTEXITCODE) { throw 'Fixture encode failed' }
    Get-Item "$Name.mp4" | Select-Object Name,Length
}
New-EditorFixture short 24 4000 7 17
~~~

For the hour pair, use the same function in the same shell. Budget **35 GB** free for both sources, one near-10 GB export, a possible large temporary output, logs and headroom. More space is required to retain duplicate large exports or raw capture. For the probe alone, allow 100 MB plus capture storage. File sizes below use decimal GB/MB. Memory targets use binary MiB.

~~~powershell
New-EditorFixture hour1 3600 2160 1390 1400
New-EditorFixture hour10 3600 22160 1390 1400
ffmpeg -n -i short.mp4 -map 0 -c copy short-tail.mp4
ffprobe -v error -show_format -show_streams -of json short.mp4 > short.manifest.json
Get-FileHash -Algorithm SHA256 short.mp4
~~~

Estimated sizes are 12 MB, 1.00 GB and 10.00 GB from duration × (target video + 64 kb/s audio) / 8, plus container overhead. Record actual bytes, duration, stream time bases, dimensions, nominal/actual bitrate, frame counts, random-access points, audio packet grid and SHA-256 for each input before testing. Accept ±5% for size comparisons or adjust video bitrate by the measured size ratio and regenerate. Hashing reads the entire file and warms caches. Do it outside timed trials, before the cold reset. The hour pair has the same source pattern, burned numbers, timestamps, track count, GOP structure, segment count and edit. Bitrate/filler, decoded picture quality, compressed bytes per sample, and decoder load can differ. This is a fixed-duration bitrate comparison, not a pure byte-size experiment. Confirm moov before/after mdat on the head/tail pair with ffprobe -v trace -show_format and record top-level atom order. The remux may also change interleave and metadata. [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html) · [FFmpeg options and codecs](https://ffmpeg.org/ffmpeg-all.html) · [MP4 faststart](https://ffmpeg.org/ffmpeg-formats.html#mov_002fmp4_002f3gp) · [ffprobe](https://ffmpeg.org/ffprobe.html)

### Run the native probe

Paste the HTML block into probe.html beside the short fixture, open it in desktop Chromium (Ctrl+O), then select short.mp4 with the file input. Alternatively extract the only HTML block from this document using these PowerShell commands from the repository root and open the resulting file. No web server or installation is required.

~~~powershell
$doc = Get-Content -Raw -LiteralPath research/experiments.md
$html = [regex]::Match($doc, '(?ms)^~~~html\r?\n(.*?)^~~~').Groups[1].Value
Set-Content -LiteralPath probe.html -Encoding utf8 -Value $html
~~~

~~~html
<!doctype html>
<meta charset="utf-8">
<title>Native preview cut probe</title>
<input id="file" type="file" accept="video/mp4">
<button id="edit" disabled>Cut</button>
<button id="play" disabled>Play across cut</button>
<p id="timeline">Choose short.mp4</p>
<video id="video" width="640" playsinline></video>
<pre id="log"></pre>
<script>
const el = id => document.getElementById(id);
const [file, edit, play, timeline, video, log] =
  ['file','edit','play','timeline','video','log'].map(el);
const write = value => log.append(JSON.stringify(value) + '\n');
let edited = false, callback, timer, objectURL;
function stop() {
  clearTimeout(timer);
  if (callback != null) video.cancelVideoFrameCallback(callback);
  callback = null;
  video.pause();
  play.disabled = edit.disabled = video.readyState < 1;
}
file.onchange = () => {
  stop();
  if (objectURL) URL.revokeObjectURL(objectURL);
  edited = false;
  edit.textContent = 'Cut';
  play.disabled = edit.disabled = true;
  log.textContent = '';
  if (file.files.length) video.src = objectURL = URL.createObjectURL(file.files[0]);
};
video.onloadedmetadata = () => {
  timeline.textContent = video.duration + ' seconds';
  play.disabled = edit.disabled = Math.abs(video.duration - 24) > 0.04;
};
edit.onclick = () => {
  const start = performance.now();
  edited = !edited;
  const operation = edited ? 'cut' : 'undo';
  timeline.textContent = edited ? '[0,7) + [17,24) = 14 seconds' : '[0,24) = 24 seconds';
  edit.textContent = edited ? 'Undo' : 'Cut';
  requestAnimationFrame(() => requestAnimationFrame(() =>
    write({operation, paintProxyMs: performance.now() - start})));
};
play.onclick = () => {
  stop();
  play.disabled = edit.disabled = true;
  const cut = edited, endFrame = cut ? 425 : 175;
  const samples = [];
  let previous, jumped = false, measured = false;
  const finish = status => { stop(); write({status, samples}); };
  const frame = (_, m) => {
    const current = {id: Math.round(m.mediaTime * 25),
      display: m.expectedDisplayTime, count: m.presentedFrames};
    samples.push(current);
    if (!measured && current.id >= endFrame && previous &&
        (!cut || jumped)) {
      const before = samples.filter(x => x.id < 175).at(-1);
      if (before) write({cut, before: before.id, after: current.id,
        excessMs: current.display - before.display - 40,
        missedCallbacks: current.count - before.count - 1});
      measured = true;
    }
    if (cut && !jumped && current.id >= 174 && current.id < 425) {
      jumped = true;
      video.currentTime = 17;
    }
    previous = current;
    if (current.id >= endFrame + 14) return finish('done');
    callback = video.requestVideoFrameCallback(frame);
  };
  video.currentTime = 6;
  // Wait for this seek before sampling; a prior trial may have ended past the cut.
  const begin = () => { callback = video.requestVideoFrameCallback(frame); };
  if (video.seeking) video.addEventListener('seeked', begin, {once:true});
  else begin();
  timer = setTimeout(() => finish('timeout'), 8000);
  video.play().catch(error => finish(String(error)));
};
</script>
~~~

When a timeout or source change interrupts a trial, reload the page before retrying. Collect cut and undo separately. The two-animation-frame paint proxy includes refresh scheduling. Check a trace/screen recording before attributing a marginal miss to the model. The probe only exercises one fixture and a single seek policy. The later matrix requires the instrumented prototype.


## Measurements and decision rules

**Proposed research targets.** On the reference desktop, p95 command receipt to updated, enabled timeline ≤50 ms (about three refresh periods at 60 Hz), p95 excess gap over a normal frame interval ≤100 ms (a longer interruption is conspicuous in dialogue), and peak incremental browser process private memory ≤1,024 MiB (1 GiB) above the idle editor baseline during open/edit/preview. The desktop prototype retains 256 MiB as a longer-term optimization target. Report export memory separately. Track GPU allocations separately when the platform exposes them. These are engineering budgets, not documented performance. Independently require correct visible frame IDs, no deleted content, audible markers in the right place and no audible interruption beyond the gap budget. A fast wrong join fails.

| Operation | Clock starts | Clock stops / additional evidence |
| --- | --- | --- |
| Open to first picture | Local selection change handler receives File | First callback for correct displayed content. Log metadata-ready, index-ready and verified screen appearance separately. |
| Source verification / reopen | Project load starts, then source selected separately | Identity verdict available, then first valid timeline frame. Time full hash and sampled checks independently. |
| Cut, undo, reorder | Input handler receives command | New timeline is visible and accepts next command. Use double animation-frame proxy and immediately dispatch an inverse edit in a separate responsiveness test. |
| Seek / scrub | Intent received, including last pointer move | First matching frame callback for latest request. Record old frames presented after newer request, cancelled work and peak queue. |
| Preview readiness | Play requested from paused preroll | First correct moving frame and detected audio onset, with separate timestamps. |
| Join gap | Expected display time of last correct pre-cut frame | Expected display time of first correct post-cut frame minus normal inter-frame period (40 ms here). Record both IDs, raw gap, control median gap, callback skips and missed/extra frames. Measure audio independently from loopback recording. |
| Save project | Save command received, after any destination prompt | Serialization and persistent transaction/write close complete. Measure reopening separately. |
| Export | Export confirmed and destination granted | Last successful sink close/finalization resolves. Also log first output byte, last accepted write, close latency, final bytes, cancellation outcome and independent open/verify time. OS write cache can outlive close. |
| Release | Source closed, export aborted or project replaced | Poll for 30 s, report immediate and final process delta, live URLs, frames and queued bytes. |

**Measurement conditions.** For each primary interactive cell, collect 20 trials (pair cold/warm opens across 20 independent cold sessions). Use nearest-rank p95 (19th sorted value for 20), median, min/max, failure count, individual observations, and counts of timeouts/inconclusive captures. Keep failures in the denominator. For expensive 1/10 GB exports collect three per mode/input, report all values and median/range, defer percentile claims. Randomize fixture/mode order within blocks and alternate paired edit/control order. Record refresh rate, AC/power mode, free disk and background load. Disable extensions, use one foreground window, hold zoom, hardware acceleration and display size constant. Do not mix profiled and unprofiled trials. Cold means browser fully exited and OS file cache cold by reboot or verified cache eviction before the trial. A new tab/profile alone establishes only application-cold. Warm means immediate same-file repeat after releasing the prior editor instance with no cache flush. Mark unknown cache state explicitly.

**Bytes and resources.** Wrap every application slice/read and sink write with offsets, lengths, timestamps and completion/error. Union the read intervals for distinct bytes, keep summed lengths for repeated work. Correlate with OS file-I/O traces filtered by source path and Chromium process family. Distinguish logical reads from physical device reads, which also depend on caching/read-ahead. For native object-URL playback application byte counts omit browser-internal I/O. Use “unavailable” if the OS cannot attribute bytes. Instrument queued packets and frames, peak queued encoded bytes, live VideoFrames and closes. Sample process-tree private memory at 100 ms against the same idle browser session (renderer, browser, utility/media, GPU processes), plus JS heap and dedicated GPU counters where exposed. A sampled peak is a lower bound. Record metric definitions, PIDs and shared-process noise. Do not sum GPU allocations twice or infer native allocation from JS heap. Repeat 20 load/edit/scrub/close cycles to check drift after 30 s idle.

## Required 10 GB editing acceptance test

Run this editing test after the 1 GB demo and repeat it for changes to the preview path. Use the actual one-hour `hour10.mp4` fixture and record its byte length. Use `hour1.mp4` as the matched control and apply the trial counts and cache conditions above. Report each size separately.

1. Open the unedited file and seek to source times 1, 1800 and 3599 seconds. At 25 fps the expected frame IDs are 25, 45000 and 89975. Record time to each correct frame, read ranges and peak process memory. A full-source scan or copy that blocks opening, seeking or editing fails.
2. Remove [1390,1400). Verify the updated duration is 3590 seconds and immediately issue Undo. The edit commit must require zero source-media bytes read or written. Attribute concurrent preview and background verification I/O separately. Repeat with verification in progress to confirm it cannot block the next command.
3. Reapply the cut and play across it. Verify source frame 34749 is followed by 35000 and check the audio markers. Apply the interactive targets above to the 10 GB results, including p95 edit latency, p95 excess playback gap and peak memory.
4. Save, restart, reconnect and undo to the original hour. Repeat with multiple edits to check the saved history. Attach timings, frame and audio evidence, and resource traces to the run record. Mark missing evidence inconclusive and keep the gate open until the workflow passes.

## Comparison matrix for the prototype

| Question | Controlled procedure and predicted discriminator |
| --- | --- |
| Does opening depend on byte size or index placement? | Compare short versus its tail-index remux, and hour1 versus hour10. Cold then warm. Inspect actual offset ranges preceding first frame and index completion, time and memory. Linear full-file reads before first paint would reject the proposed open path. |
| Does timeline cost follow edit count? | On each hour fixture start with one segment. Cut [1390,1400), check 3590 s and source IDs 34749 then 35000. Undo to one [0,3600) segment. Build a second state by deleting one second at source 2,4,…,200 in descending order so earlier timeline intervals remain unchanged. Expect 101 segments, duration 3500 s. Undo all 100; compare saved canonical sequence to initial. Measure every operation and pair 1-versus-10 GB at equal segment count. Reorder first/last retained segments, seek into both and verify numbers against their source ranges. |
| Can native preview cover both joins? | For short compare the same interior [7,17) edit with [5.12,15.36), presumed joint-safe by construction (128/25 s = 240 nominal AAC frames of 1024 samples at 48 kHz). Verify actual IDRs, closed dependencies, edit-list/priming and packet start PTS first. Adjust or reject the safe cell if verification fails. Keep a no-cut control and measure native and prepared-decoder variants with identical output settings. |
| Does rapid input leave stale frames or work? | Seek to project times 1, just before join, join, and duration minus 0.04 s. Alternate near/far positions 60 times at 16 ms intervals, ending at the join. Record time to final correct frame, stale responses, high-water queue, memory and cancellation. Verify the last intent wins. |
| Does saving copy source media? | Save both hour projects after the same edit; compare JSON bytes, writes and elapsed time with export. Restart browser; accept correct source, cancel/retry relink, reject wrong file including a replacement of same length. Include a middle-byte mutation outside sampled ranges and require full verification to detect it before claiming an exact match. For a legacy project missing its original digest, verify provisional preview, explicit user re-trust, then a completed full-file hash before export. The new digest identifies the re-trusted file, without proving historical identity. Save after multiple edits, restart, relink, and undo the entire persisted history to the original single segment. Check each intermediate sequence and duration. |
| How does export scale? | For each supported mode compare hour1/hour10 and safe/interior cuts, checking displayed vs actual boundaries before export. Measure throughput as final bytes / end-to-end time. Also count decoded/encoded frames and copied bytes to distinguish compute from I/O. Reject unsupported modes explicitly. |
| Can a failed export leak resources or publish a broken result? | On a disposable destination throttle sink acknowledgements to 5 MB/s, cancel mid-copy and during finalization, and inject quota/write/close failures. Verify bounded queue, destination visibility, ability to retry, temporary cleanup and retention of any previously valid output. Test with inadequate free space on a disposable bounded volume. |

Run the external recorder on a separate validation pass if capture affects performance. The source has a low continuous 400 Hz pilot with three stronger 1200 Hz bursts. On the short interior cut keep the bursts beginning 6.76 and 17.24 source seconds, remove the burst at 8.00 s. In the edited project the kept onsets are 6.76 and 7.24 s. Measure excess audio silence/stall against an uncut recording on the same output device and compare the marker time to its visible frame. Timestamp audio and screen with the same capture clock, calibrate fixed device delay using an unedited run. A loopback device omits speaker latency. Reconsider single-element playback when repeated p95 excess gap exceeds 100 ms or repeatable wrong frame, removed audio or A/V slip exceeds one 40 ms frame. Confirm with capture before blaming decode for callback loss. If controls also fail, isolate display/capture scheduling first.

## Independent export oracle

Use a separate native FFmpeg/ffprobe process on disk outside the editor. Open the finalized file in a second desktop player as a smoke test. These commands illustrate the short fixture; substitute hour paths for the reference run. Large JSON and frame hashes consume disk. Stream their generation and comparison or redirect to disk outside timing.

~~~powershell
ffprobe -v error -show_format -show_streams -of json export.mp4 > export.manifest.json
ffprobe -v error -show_packets -show_entries packet=stream_index,pts,dts,duration,flags,side_data_list -of compact export.mp4 > export.packets.txt
ffprobe -v error -select_streams v -show_frames -show_entries frame=key_frame,best_effort_timestamp_time,pict_type -of compact short.mp4 > source.frames.txt
ffprobe -v error -select_streams v -show_frames -show_entries frame=best_effort_timestamp_time,pkt_duration_time -of compact export.mp4 > export.frames.txt
ffmpeg -v error -xerror -i export.mp4 -map 0:v -map 0:a -f null -
ffmpeg -n -v error -i short.mp4 -map 0:v -an -vsync 0 -pix_fmt yuv420p -f framehash source.sha256
ffmpeg -n -v error -i export.mp4 -map 0:v -an -vsync 0 -pix_fmt yuv420p -f framehash export.sha256
ffmpeg -n -v error -i export.mp4 -map 0:a -ac 1 -ar 48000 -c:a pcm_s16le marker.wav
ffmpeg -hide_banner -i marker.wav -af "highpass=f=900,highpass=f=900,silencedetect=n=-26dB:d=0.03" -f null - 2> marker.log
~~~

1. Construct the expected frame-ID list from the confirmed export plan in presentation order. For the short exact join it is 0–174, 425–599 (350 frames). For the reference it is 0–34749, 35000–89999 (89750 frames). Match each output frame position against this list. Compare only the hash column for independently decoded copied frames. Decode from the beginning with identical pixel format and no frame-rate conversion. For re-encoded ranges, read burned IDs across the whole range using OCR on the fixed upper-left overlay, resolving ambiguous IDs by visual inspection; verify **every** expected ID and the absence of all removed IDs. In hybrid mode compare hashes on copied spans and IDs on encoded spans. A five-frame contact sheet near a splice alone cannot verify the whole sequence. Exporters that claim a clean random access boundary must verify codec-level recovery (for this controlled closed-GOP fixture inspect H.264 trace_headers for IDR slices) as well as container sync flags.
2. Check both the container-reported duration and the last presented sample end minus first presented sample start per track. Account for edit lists, codec priming, B-frame reordering, and end padding. For each track require monotonic decode times in decode order; compare decoded video PTS in presentation order to the expected 25 fps grid within one track time-base tick. Audio presented intervals must meet without an unadvertised hole/overlap. Do not require video packet PTS monotonic in decode order. Record first/last ten timestamps around every splice.
3. Detect the two retained high-frequency bursts and absence of the removed burst using calibrated silence_end onsets in marker.log. Run the same filter on the source first to confirm the threshold separates pilot and bursts and measure detection offset. When a snap changes boundaries, derive the expected burst list from the actual intervals. Compare output PCM to source using local cross-correlation around the retained bursts if filter transients or AAC pre-echo make the threshold ambiguous; report offset and uncertainty.
4. **Proposed tolerances.** For remux, require zero frame-ID errors and exact copied pixels relative to the *approved snapped* plan. Video duration must match its planned sample grid within one track tick. Audio marker offset and final track-end difference may be at most one AAC access unit (1024/48000 s ≈21.33 ms on this fixture), with no accumulating drift or unexplained packet gap. Reject if a safe joint plan cannot meet the agreed tolerance. For hybrid/full exact export require zero frame-ID errors relative to requested frame boundaries, correct count, exact video duration within one tick, and source-relative audio marker and presented audio duration error ≤5 ms after priming compensation (research target, PCM correlation preferred). The expected reference duration is 3590 s. Container-duration rounding tolerance is one movie-timescale tick, applied to the longest intended presented track. Record the actual time bases and compare as rationals before rounding.
5. For browser failure tests, repeat independent open on the previous valid destination. Inspect temporary and published names after cancellation and after a simulated restart. A reported success with an unreadable or truncated file fails.

**Documented tooling.** Documentation consulted 2026-12-05 for lavfi test sources, drawtext, silencedetect, native decode hashes, muxer flags and ffprobe packet/frame fields. Save exact tool build strings with the run. [Filter reference](https://ffmpeg.org/ffmpeg-filters.html) · [Framehash muxer](https://ffmpeg.org/ffmpeg-formats.html#framehash) · [trace_headers bitstream filter](https://ffmpeg.org/ffmpeg-bitstream-filters.html#trace_005fheaders) · [ffprobe options](https://ffmpeg.org/ffprobe.html)

## Run record

Create research/runs/<run-id>/record.md only when running an experiment. Link it from each corresponding CSV row. Raw logs may live in local storage with hashes and relative paths in the record. One row represents one observed operation in one trial. Use empty cells for inapplicable/unavailable metrics and state the reason. Keep verification time out of the operation being verified.

~~~text
Run ID / UTC date / operator / implementation commit and dirty diff:
Question / hypothesis / operation / mode / approved boundaries:
Browser exact version and flags / OS build / CPU / GPU and driver / RAM:
Screen Hz / acceleration / power / storage model, filesystem and free bytes:
Fixture path / source hash, size and recipe / FFmpeg and ffprobe build / font hash:
Cache state and how established / run order / warm-up / background apps:
Timeline before and after / trial index / timing start, end and clock:
Read ranges and tracing scope / sink counters / PID set / sample interval:
Capture calibration and uncertainty / missing counters / instrumentation overhead:
Raw log, capture, frame/packet manifest and output hash paths:
Expected vs observed IDs, durations, audio onsets, errors / pass, fail or inconclusive:
Per-trial numbers / median, p95, min-max, failure count / architecture consequence:
~~~



## Run the editor against the fixture

From the repository root run `npm ci`, then `npm start` and open <http://127.0.0.1:4173>. Select the generated short MP4, enter 7 and 17 as the cut endpoints, remove the selection, and verify 14 seconds. Save, reopen the JSON, reconnect the MP4 and undo to 24 seconds. Run `npm test` for the one-hour timeline reference and history regressions.

The [one-hour functional procedure](runs/hour1-functional-001/record.md) exercises the actual editor with smaller video dimensions, real on-disk files, background verification and a full browser restart. Use the 1080p fixtures above for decode and memory acceptance.

For measured worker range reads, tail-index opening, and edits during rapid scrubbing, use the [indexed opening run procedure](runs/index-scrub-001/record.md).

For the one-hour 1080p fixtures, synchronized tab capture and 100 ms process-private memory sampler, use the [capture and profiling procedure](runs/1080p-preview-001/record.md). The run includes decoded control evidence and per-trial results.

The [prepared preview comparison](runs/prepared-preview-001/record.md) includes twenty edited tab recordings per mode, uncut controls and repeated open, edit and close profiles on the same 10 GB source. Use the URL fragment `#preview=seek` to reproduce the single-player control.

The [scrub and memory investigation](runs/scrub-memory-001/record.md) records read-ahead, verification and scrub controls. Each cycle includes phase timestamps so the first random-seek period can be examined separately from playback.

The [range preview experiment](runs/range-preview-001/record.md) records compressed source bytes offered, peak process memory, splice capture, and a timed replay of the same byte requests with the player idle.

The [source eligibility regression](runs/source-eligibility-001/record.md) exercises the connected-file check after interruption, mismatch and re-trust. The [matched fixture and counter run](runs/matched-fixtures-001/record.md) verifies both on-disk GOP layouts and compares completed hash counts with exact input sizes.

For matched cold and warm opens, use the [random-access procedure](runs/random-access-001/record.md). The [indexed seek experiment](runs/indexed-seek-001/record.md) isolates compressed reads, AVC decoding and frame presentation on the 10 GB file.

Use the [scrub-to-play regression and profiler commands](runs/preview-handoff-001/record.md#reproduce) to exercise complete deletion, undo, pending playback cancellation and decoder replacement.

Use the [packet-copy export run](runs/fast-export-001/record.md) to reproduce the standalone 1 GB and 10 GB outputs, compare every retained frame and AAC packet, and exercise slow writes, insufficient space, cancellation and retry.

The editor uses continuous full re-encoding for Exact export. The boundary-only prototype preserved frame order in FFmpeg but failed native Chromium decoding at a codec configuration change. [Measured comparison on the short and 10 GB inputs](runs/exact-export-001/record.md)
