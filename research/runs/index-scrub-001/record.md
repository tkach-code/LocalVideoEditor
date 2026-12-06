# Indexed opening and seek interruption

On 2026-12-05, the editor opened each file in Chromium headless shell 159.0.8154.6 on Windows NT 10.0.26300 (Intel i7-10700KF, 68,611,796,992 bytes RAM). Each row is a single selection in the same browser session. OS cache state was uncontrolled. The editor build SHA-256 starts with `ed70c25e`.

| Fixture | Movie metadata offset | Worker bytes requested | First frame | Selection to first compositor callback |
| --- | ---: | ---: | ---: | ---: |
| 1080p short, index at head | 32 | 422 | 0 | 122.5 ms |
| 1080p short, index at tail | 27,253,627 | 422 | 0 | 55.3 ms |
| One-hour 320×180, 9,998,874,765 bytes | 32 | 422 | 0 | 79.6 ms |

The worker read 51 disjoint ranges per fixture to identify track declarations and inspect the index layout. It skipped the media payload. The separate quick fingerprint samples up to 192 KiB. Full verification starts after opening. Chromium's own demuxer also reads the file. Native read ranges, physical disk reads, actual display time and peak process memory were unavailable in this run. The single timings establish functional behavior and give no basis for ranking head versus tail layouts.

For each input, the driver submitted 61 slider updates in one burst. Chromium received the final seek, then the driver applied Cut while the video element reported an active seek. After the cut, the callback reported source frame 425 for the short fixture and 35000 for the one-hour fixture. Undo returned to frames 175 and 34750 respectively. Another 60 alternating seeks spaced 16 ms apart, followed by a seek to 3 seconds, settled at frame 75 in each case. The playhead and displayed project time remained at 3 seconds on the final check. An invalid replacement file showed a diagnostic and preserved the open 10 GB project.

## Reproduce

Start the editor with `npm start`. Generate the short fixture using the [experiment recipe](../../experiments.md) and its tail-index variant with `ffmpeg -n -i short.mp4 -map 0 -c copy short-tail.mp4`. Use the real [10 GB functional input](../hour10-functional-001/record.md). Place these inputs in the same fixture directory. With Playwright and its Chromium shell available, run the command below. Set `TEST_PLAYWRIGHT_PATH` when using a Playwright module installed outside the project.

```powershell
node research/runs/index-scrub-001/browser.cjs .local/fixtures .local/index-scrub-repeat.json
```

The [observations](observations.json) include every worker range, native seek assignment and final frame check. Source reintegration also passed the short-file save/reopen smoke test and same-size changed-source rejection.
