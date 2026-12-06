# Local MP4 editor research brief

## Reference case

Open a one-hour recording from local disk. Delete the half-open source interval `[00:23:10, 00:23:20)`. The timeline should read `00:59:50` and accept the next command immediately. At project time `00:23:10` the viewer should see and hear the source at `00:23:20`. Undo restores the original hour. Saving preserves edit decisions and their source reference. Export produces a separately playable file.

## Prototype scope

Target desktop Chromium, a local indexed MP4, one H.264 video track and one AAC audio track, 1–10 GB. Keep source bytes, decoded media, project data and exported media on the device. Use synthetic numbered frames and audio markers to make content errors visible. A cut inside a group of pictures (GOP) is essential because decoding the first retained frame may depend on earlier frames.

## Success criteria

| Outcome | Acceptance evidence |
| --- | --- |
| Timeline ready | Updated duration is visible and a subsequent edit or undo succeeds. Proposed p95 command-to-ready target is 50 ms. |
| Preview correct | The last kept frame is followed by the first intended frame and the audio marker lands in the right place. Proposed p95 excess interruption is at most 100 ms. A fast transition showing removed material fails. |
| Editing memory | During open, edit and preview, sampled peak browser process-tree private memory may rise by up to 1,024 MiB above idle. Track 256 MiB as an optimization target. |
| Project saved | Reopen after a browser restart, reconnect the correct source, reproduce the edit and undo it. Label uncertain source identity in the UI. |
| Standalone export | After finalization, independently decode the MP4. Check it against the boundaries accepted for that export mode. |

These are research targets. A [short headless smoke run](runs/short-native-001/record.md) has been recorded. The [1 GB](runs/hour1-functional-001/record.md) and [10 GB](runs/hour10-functional-001/record.md) functional runs passed the edit round-trip on low-resolution fixtures. The [one-hour 1080p run](runs/1080p-preview-001/record.md) confirmed correct edit and restart behavior. Native preview interruption and process memory exceeded the targets in use at the time. A frame callback reports compositor submission and expected display time. Use capture to verify visible and audible behavior independently. [Chromium frame-callback documentation](https://web.dev/articles/requestvideoframecallback-rvfc)

## Decisions confirmed in the design interview

| Decision | Agreed behavior | Consequence |
| --- | --- | --- |
| What must the first demo deliver? | Demonstrate the workflow at 1 GB first. Repeat the workflow on a real 10 GB file. After the functional demonstration, proceed with standalone export while tracking preview memory separately. | Tests the highest-risk interaction before building a muxer. |
| What may fast export discard? | Expand a deletion only with explicit acceptance of both adjusted boundaries and duration. | Keeps deleted content out but may discard wanted material. Offer Exact for supported frame-aligned cuts. |
| How much verification should block reconnection? | Permit provisional preview on a quick match. Verify a full reference digest before export from a reconnected source. | Requires obtaining and saving a trusted original digest, potentially a full 10 GB read on each side of reconnection. |

The user confirmed this design. Persist the full undo history available at save time, including earlier cuts. If the original digest never completed, require explicit relinking and establishment of a new trusted full digest before export. [Source verification decision](../docs/adr/0001-reconnected-source-verification.md)

See [architecture](architecture.md) for design and scaling, [experiments](experiments.md) for reproducible checks and tolerances, [measurement records](measurements.csv) for observations, and [backlog](backlog.md) for milestone gates.

The [project glossary](../GLOSSARY.md) defines source time, project time, and export boundaries.

Prepared preview passed the 10 GB picture and sound interruption checks on the one-hour 1080p fixture. The [matched editing profiles](runs/settled-preview-001/record.md) satisfy the current editing memory budget at both sizes. [Comparison and evidence](runs/prepared-preview-001/record.md)

## Visual timeline

Click the thumbnail strip to seek or drag to select one deletion range in project time. Load thumbnails for the visible window after the ruler is usable. Zoom around the selection or playhead and fit the whole project on demand. Mark start and end with I and O or enter seconds directly. Moving a handle previews its boundary. Arrow keys step between indexed video frames. The start includes the first removed frame and the end identifies the first retained frame.

Preview cut plays up to two seconds on either side while skipping the proposed deletion. Removing the selection closes the gap, pauses at the join and clears the handles. A clickable mark identifies each interior join. Undo restores the footage and reselects its original project interval.
