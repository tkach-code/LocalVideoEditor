# Prototype milestones

Proposed order. Each milestone produces evidence for a decision. The [brief](brief.md) records the product decisions agreed in the design interview.

| Order | Depends on | Work and expected artifact | Completion criterion |
| --- | --- | --- | --- |
| 1. Challenge native preview | Short numbered long-GOP fixture only | Run the single-element seek probe in [experiments](experiments.md). Keep frame callbacks, independent A/V evidence and a run record. | Classify the interior cut as pass, fail or inconclusive. Record wrong frames, leaked audio and excess interruption. If it fails, compare look-ahead preview before investing in export or large fixtures. |
| 2. Establish timeline semantics | Reference scenario | Implement ordered source intervals, split/delete, undo and timeline-to-source lookup. Save examples as deterministic tests. | The reference duration and both sides of the splice agree with [architecture](architecture.md). Repeat with multiple cuts, reordered segments and undo at the start and end of the sequence. |
| 3. Demonstrate the edit round-trip | 1, 2 and the agreed reconnect policy | Connect the winning preview path, Cut and Undo controls, a duration readout and a local project save/open action. Exercise a 1 GB fixture. | A reviewer can perform the demonstration below. Save a trace showing that the next command needs no export or source scan. |
| 4. Pass 10 GB editing acceptance | 3 | Run matched 1 GB and 10 GB cold/warm cases. Trace range reads, memory, seek cancellation and cleanup. | Pass the [10 GB editing acceptance test](experiments.md#required-10-gb-editing-acceptance-test) and link its run record. A failed or inconclusive result keeps this milestone open. |
| 5. Deliver safe packet-copy export | 2, verified large-file editing, and the agreed outward-snap policy | Build a boundary planner and bounded file writer. Independently validate a compatible fixture, then exercise slow disk, abort and space exhaustion. | Show effective boundaries before writing. Produce a verified playable file or a recoverable failure. Never report success for a partial write. |
| 6. Evaluate exact export | Verified copy path and demonstrated need for arbitrary boundaries | Compare boundary re-encode with full re-encode on the same long-GOP cut. Keep an independent decoded comparison. | Select a supported mode using accuracy, time, disk space and peak memory. Record fallback for unsupported inputs. |

## First demonstration agreed with the user

Open the one-hour 1 GB fixture, cut ten seconds, and immediately issue undo and repeat the cut. Play across the join with the frame number visible and markers audible. Save, restart the browser, reopen the project, reconnect the source if needed and undo to restore the hour. Repeat after saving several edits and verify the full undo history. Deliver the run record with environment, timings, evidence at the join and the observed source-verification state.

## Implementation checklist

**Implementation underway.** The short probe and timeline model are available. The short probe determines which preview to integrate. The timeline model can be built while that measurement is underway. The TypeScript editor and timeline tests run locally. The [short smoke run](runs/short-native-001/record.md) and [1 GB functional run](runs/hour1-functional-001/record.md) cover browser editing. The latter also tests full verification and multi-step undo across a browser restart. The [10 GB functional run](runs/hour10-functional-001/record.md) passed the same workflow on disk. Both used 320×180 fixtures. The [1080p capture and memory run](runs/1080p-preview-001/record.md) completed the 1 GB demo. On the 10 GB file it reproduced excessive native splice delay and process memory. The [prepared preview comparison](runs/prepared-preview-001/record.md) completed task 7. Both preview modes met the splice targets in the repeat run. The [scrub and memory investigation](runs/scrub-memory-001/record.md) found the original 256 MiB budget was already exceeded by single-player random seeks with verification idle. The [cold and warm random-access run](runs/random-access-001/record.md) completed task 12. Both sizes meet the revised desktop editing memory budget. Check off a task when its completion evidence exists.

### First experiment and timeline

- [x] **1. Prepare the short fixture and playback control.** Follow the [fixture recipe](experiments.md#generate-the-inputs) and extract the supplied HTML probe. Record the browser, hardware, fixture hash and tool versions. Confirm uncut playback shows the numbered frames and all three audio markers.
- [x] **2. Test the native preview splice.** After task 1, remove [7,17) and capture the transition. Verify frame 174 leads directly to 425, the deleted beep is absent, and the retained beep occurs at project time 7.24 s. Record excess interruption against uncut playback. If evidence is inconclusive, repeat with synchronized capture. A confirmed failure triggers task 7.
- [x] **3. Establish a runnable TypeScript project.** Add a local editor entry point, a production build and a test command. Document the commands and verify that a clean checkout can open the editor and run the first timeline test.
- [x] **4. Implement timeline lookup, deletion and undo.** After task 3, represent ordered half-open source intervals and map project time to source time. Test the reference cut, both sides of the join, project end, repeated edits, a deletion across segments and reordered segments. Undo each edit and compare with its exact previous state. Run these tests without opening a media file.

### Local editing and the 1 GB demonstration

[Indexed opening and seek-interruption evidence](runs/index-scrub-001/record.md) covers tasks 5 and 6. Native playback reads remain unmeasured.

- [x] **5. Open indexed files and observe reads.** After task 3, connect a local file picker, native preview and counted worker range reads. Test front- and tail-index files, track compatibility and invalid input. Record the first visible frame, ranges requested, and native I/O where observable. Attribute verification reads separately.
- [x] **6. Connect the timeline controls.** After tasks 4–5, implement selection, Cut, Undo, play and seek. Display the updated duration and allow immediate Undo while preview catches up. Test rapid scrubbing and an edit during a pending seek. Only the latest project position may appear once the seek settles.
- [x] **7. Prepare the next segment if native preview fails.** Prepare one upcoming segment in a second native player. Verify picture and audio across the cut, release stale preparation on seek, and measure process memory. The browser manages decoder queues internally. [Implementation and comparison](runs/prepared-preview-001/record.md)
- [x] **8. Save and reopen a project.** After task 4, serialize versioned edit decisions, source identity and full undo history. Reopen after a browser restart with the source unavailable. Reconnect it and undo several edits back to the original sequence. Confirm the saved project contains no source-media payload.
- [x] **9. Enforce reconnection rules.** After tasks 5 and 8, test a correct source, a same-size modified source and an interrupted original digest. Show provisional or verified status, keep hashing cancellable and exercise export eligibility as a state check. Require explicit re-trust when the original digest is missing. [Source verification decision](../docs/adr/0001-reconnected-source-verification.md) · [Eligibility regression](runs/source-eligibility-001/record.md)
- [x] **10. Demonstrate the 1 GB round-trip.** After tasks 2, 6, 8 and 9, using task 7 if needed, run the first demonstration above. Attach the input manifest, timing trace, synchronized splice evidence and reopened undo sequence to the run record.

### 10 GB editing and preview memory acceptance

- [x] **11. Prepare matched fixtures and instrumentation.** Generate both one-hour inputs using the documented settings. Confirm file sizes, duration, frame counts and GOP structure. Record available disk space. Verify that counters distinguish edit, preview and background hashing, and that process-memory measurements include native allocations. [Matched fixture and counter results](runs/matched-fixtures-001/record.md)
- [x] **12. Exercise large-file opening and random access.** After tasks 10–11, run cold and warm opens on each size. Seek to 1, 1800 and 3599 seconds. Record time to the expected frame, read ranges and peak memory. Investigate any full-source scan or copy that blocks interaction. [Cold and warm timings, reads and memory](runs/random-access-001/record.md)
- [ ] **13. Measure cut-and-continue at both sizes.** Use the [10 GB acceptance procedure](experiments.md#required-10-gb-editing-acceptance-test). Repeat the reference cut with background verification active. Require zero source-media bytes attributable to the edit commit. Check the 50 ms p95 edit target, 100 ms p95 excess preview gap and 1,024 MiB incremental process-memory budget, plus correct frames and audio.
- [ ] **14. Confirm recovery and record the 10 GB result.** After tasks 12–13, save, restart, reconnect and undo the full saved history. Repeat scrub and close cycles to detect resource growth. Link per-size results and run artifacts in [measurements.csv](measurements.csv). Resolve failed or inconclusive editing checks and rerun.

### Standalone export

The user prioritized standalone export after the functional 10 GB demonstration. Tasks 13–14 track editing acceptance independently of export. [Packet-copy implementation and verification](runs/fast-export-001/record.md)

- [x] **15. Plan safe export boundaries.** Find eligible H.264 and AAC joins and reject unsupported combinations. Show requested and actual endpoints, extra footage removed and output duration. Test accepting and declining an outward snap. Both paths must preserve the project edit.
- [x] **16. Stream and commit a standalone MP4.** After task 15, interleave retained packets into a separate file with bounded queues and awaited writes. Test a slow sink, cancellation and insufficient disk space. Report success only after finalization and successful close.
- [x] **17. Verify the exported file independently.** After task 16, open it in a second player and apply the [export verification procedure](experiments.md#independent-export-oracle). Record duration, frame order, removed-content checks, audio-marker positions, throughput and peak memory against the accepted boundaries.
- [x] **18. Evaluate exact export.** After task 17, compare boundary re-encoding and full re-encoding on the same interior-GOP cut. Apply the exact-mode tolerances and record the measured cost and compatibility before choosing a supported mode. Full re-encoding passed the independent frame, audio and Chromium playback checks. [Exact export comparison](runs/exact-export-001/record.md)

For task 13, the [range reader comparison](runs/range-preview-001/record.md) measured preview byte requests on the 10 GB fixture. The 512 KiB response cap exceeded the original 256 MiB budget during native playback. The [indexed seek experiment](runs/indexed-seek-001/record.md) reduced the peak to 36 MiB for compressed reads. The lowest peak with a visible frame was 314 MiB.

The [settled-frame regression and editing profiles](runs/settled-preview-001/record.md) verify that Cut and Undo preserve a retained frame without seeking. Across 20 editing cycles per size, the sampled peaks were 599.0 MiB (1 GB) and 697.7 MiB (10 GB) above idle. Both pass the 1,024 MiB acceptance budget. The 256 MiB figure is an optimization target. Task 13 still needs independent splice evidence with background verification active. Task 14 depends on Task 13.

The [many-cut regression](runs/many-cuts-001/record.md) measures localized timeline updates with 2,001 segments. The [compressed paused-preview experiment](runs/compact-preview-001/record.md) reduced decoder input on the 10 GB fixture. All tested display paths exceeded the original 256 MiB budget.

The [scrub-to-play comparison](runs/preview-handoff-001/record.md) found the original 256 MiB budget was exceeded during the first open and seeks, before replacing the scrub player for playback.
