# One-hour functional run on the 1 GB fixture

On 2026-12-05, Chromium opened a 980,398,222-byte MP4 on local disk. The one-hour H.264/AAC recording contains 90,000 numbered frames at 25 fps. The file SHA-256 is `764d6712be1bbbf2a0fc88c105aceebcee69303baa18ba7b7b77748ee4616e7f`. The functional fixtures use 320×180 video, a 128-frame closed GOP and constant-bitrate filler. These choices make file handling reproducible but reduce decode cost compared with the planned 1080p acceptance fixtures.

## Reproduce

Use the Windows host, Node and local server setup in the [editor guide](../../../README.md). In a fixture directory containing the Consolas font as `fixture.ttf`, run [generate.ps1](generate.ps1) with FFmpeg 4.4.2 on PATH. With the editor running and Playwright's Chromium headless shell installed, run the following from the repository root. Set `TEST_PLAYWRIGHT_PATH` to an installed Playwright or playwright-core module path if it is outside this project.

```powershell
node research/runs/hour1-functional-001/browser.cjs .local/fixtures/hour1-functional.mp4 .local/hour1-repeat
```

The test selects the real file by disk path. It seeks near the beginning, middle and end, cuts [1390,1400), undoes it, repeats the edit during hashing, plays across the splice, makes a second cut and saves. It closes the browser, starts a new process, opens the JSON, reconnects the file, waits for full verification and undoes both edits.

## Observations

The initial baseline submitted the first deleted frame, 34750. After changing the native playback transition to seek on submission of the last retained frame when its observed cadence reaches the outgoing boundary, the callback trace transitioned from 34749 to 35000. The browser restored 59:50, then 1:00:00 on consecutive undo commands after restart. The saved project was 407 bytes. [Baseline trace](before-preview-fix.json) · [Final trace](observations.json) · [Saved project](project.json)

Twenty consecutive cut/undo trials on the same open file gave a nearest-rank p95 of **35.3 ms** from simulated command dispatch to a two-animation-frame paint proxy. Every trial observed zero bytes requested through the instrumented Blob arrayBuffer method during synchronous cut handling. Native browser I/O and GPU memory were unmeasured. Expected-display timestamps could regress immediately after seeking, so they cannot establish physical interruption duration here.

Environment was Chromium headless shell 159.0.8154.6 with in-process GPU and automatic playback, Windows NT 10.0.26300, Intel Core i7-10700KF and 68,611,796,992 bytes RAM. OS cache state was uncontrolled. The larger fixture was being generated during the final run. This was a warm functional test with a provisional timing result. Independent synchronized picture/audio capture, cold-cache repetitions and process-memory acceptance remain open.

A separate short-file regression changed one byte outside all three sampled ranges. Full verification rejected the same-size replacement and disconnected preview. A legacy project without a full digest allowed provisional preview and required an explicit new trust decision. The browser verified that newly trusted source.
