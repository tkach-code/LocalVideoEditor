# One-hour functional run on the 10 GB fixture

Chromium edited a real 9,998,874,765-byte file on local disk. FFprobe reported 3,600 seconds, 90,000 H.264 frames and 168,751 AAC access units. SHA-256 was `5b2320d6f415eefb71504524badaf09c608db2b3cc259d6bf506a145d1e35391`. Generate this fixture with the [matched generator](../hour1-functional-001/generate.ps1), passing `-RateK 22200 -Name hour10-functional`. Use the same relative font and FFmpeg build as the 1 GB case.

On 2026-12-05 the [browser driver](../hour1-functional-001/browser.cjs) ran against this file on the same host and browser as the [1 GB run](../hour1-functional-001/record.md). The editor build SHA-256 was `1b423c3d948c7cb596f4fedb2fa73ed9948c20525b6ae9cad45f3bfa78a25db0`. Use the file and output directory as the driver's first and second arguments. The source stayed on disk. Full-file hashing ran in the background.

- Seeks to 1, 1800 and 3599 seconds yielded frame IDs 25, 45000 and 89975. One callback-based timing per position was 28.4, 77.9 and 124.8 ms respectively.
- Twenty cuts of [1390,1400) updated the duration to 59:50 and immediately enabled Undo. The p95 synchronous handler time was 0.3 ms. The two-animation-frame paint proxy had a p95 of 40.6 ms. All 20 trials occurred during verification, with zero observed Blob arrayBuffer bytes within the synchronous cut handler.
- One compositor callback trace crossed from 34749 to 35000. Expected display timestamps briefly reversed at the seek, so this trace cannot establish the visible or audible gap.
- The editor saved two cuts in 409 bytes of JSON. A fresh browser process reopened the project, verified the whole source and undid to 59:50 and then 1:00:00. [Saved project](project.json) · [Raw observations](observations.json)

This is a low-resolution functional run. OS cache state was uncontrolled, native I/O and process/GPU memory were unmeasured, and there was no independent synchronized output capture. The 1080p acceptance protocol and export milestone remain open.
