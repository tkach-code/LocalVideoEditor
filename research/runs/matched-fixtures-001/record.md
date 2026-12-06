# Matched fixture and read-counter checks

Both on-disk inputs contain one hour of 1920×1080 AVC at 25 fps. FFprobe enumerated 90,000 video packets in each file and confirmed that every 128th presentation frame is marked as a sync frame, from frame 0 through frame 89,984. Each final group contains 16 frames. The fixture volume had 93,929,689,088 bytes free at inspection. [Manifest](manifest.json) · [Encoding settings and fixture hashes](../1080p-preview-001/record.md)

| Counter | 1 GB fixture | 10 GB fixture |
| --- | ---: | ---: |
| On-disk size | 980,399,665 bytes | 9,998,874,766 bytes |
| Bytes hashed at completion | 980,399,665 | 9,998,874,766 |
| Main-thread arrayBuffer bytes requested synchronously by Cut | 0 in all 20 trials | 0 in all 20 trials |
| Saved JSON after two cuts | 401 bytes | 403 bytes |

The verification worker reports the end offset of each completed percentage checkpoint. The latest `cutroom:verification` performance measure records bytes hashed and cancellation status. After cancellation the reported count is a lower bound. Verification, edit-command reads and the optional range reader's preview-byte counter cover different operations. All 40 cut/undo trials updated the timeline and both fresh-browser sessions verified the source and restored both undo steps. The 1 GB compositor callback trace missed the adjacent splice frames. The [independent tab recordings](../range-preview-001/record.md) cover picture and sound in the 10 GB range reader.

In a separate 1 GB open/edit/scrub/play/close cycle, the range reader offered 33,413,316 compressed bytes. The Windows sampler measured a 343.8 MiB peak increase in private committed bytes across Chromium and its child processes. This includes native allocations. GPU-only memory and physical disk reads were unmeasured. The [10 GB profiles](../range-preview-001/record.md) use the same counters. Instrumentation is ready for acceptance testing. The memory budget and controlled cold-cache runs remain open.

## Reproduce

Run the following with the local editor running, Playwright installed and FFprobe on PATH. Use the [existing fixture recipe](../1080p-preview-001/record.md#reproduce). The tests used Chromium 159.0.8154.6 on Windows 10.0.26300, an Intel i7-10700KF and 68,611,796,992 bytes of RAM. Cache state was uncontrolled. The verification module build starts with `e95b15f5`.

```powershell
python research/runs/matched-fixtures-001/check.py .local/fixtures
$env:EDITOR_URL='http://127.0.0.1:4173/#preview=range'
node research/runs/hour1-functional-001/browser.cjs .local/fixtures/hour1-1080.mp4 .local/check-1
node research/runs/hour1-functional-001/browser.cjs .local/fixtures/hour10-1080.mp4 .local/check-10
node research/runs/1080p-preview-001/profile.cjs .local/fixtures/hour1-1080.mp4 .local/check-1-memory 1
```

[Browser observations, saved projects and raw memory samples](evidence.zip) · [Measurement table](../../measurements.csv)
