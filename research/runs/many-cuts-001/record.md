# Editing a project with 2,001 retained segments

Cut and Undo now report the interval of segment rows that changed. The editor removes and inserts just those rows. This preserves DOM identity for untouched segments. Opening or replacing a project still builds its complete list.

| Build and source | Cut p95, ms | Undo p95, ms | Unchanged endpoint rows retained |
| --- | ---: | ---: | ---: |
| before | 2.6 | 2.9 | 0/20 |
| after | 0.2 | 0.3 | 20/20 |
| attached | 1.1 | 1.7 | 20/20 |

The first two series opened a generated one-hour project with 2,000 prior cuts and disconnected media. The third reconnected the real 9,998,874,766-byte fixture on the new build and started full-file verification. Each series performed the same multi-segment cut and undo 20 times and compared every restored row label. The updated browser test also deleted and restored the entire list. The connected series allowed an animation frame after each command. A separate 10 GB scrub regression passed at the join and after undo.

Timings run from synchronous button dispatch to return on Chromium 159.0.8154.6. They exclude paint and decode latency. The source fixture and host match the [10 GB opening run](../random-access-001/record.md). These observations concern timeline work. [Raw observations](evidence.zip)

## Reproduce

Run the following in PowerShell with the local editor and Playwright's full Chromium. Use an existing saved project verified against the selected fixture for the connected run.

~~~powershell
$probe='research/runs/many-cuts-001/browser.cjs'
node $probe .local/many-after.json
$env:MANY_CUTS_MEDIA='.local/fixtures/hour10-1080.mp4'
$env:MANY_CUTS_PROJECT='.local/roundtrip-slice-10/project.json'
node $probe .local/many-attached.json
~~~
