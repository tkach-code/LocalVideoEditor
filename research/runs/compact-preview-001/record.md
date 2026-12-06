# Compressed inputs for paused-frame preview

The one-hour 10 GB constant-bitrate fixture contains AVC filler. An experimental worker now strips filler from length-prefixed samples before submitting them to the decoder. A second mode also omits intermediate non-reference slices from this fixture when the sample contains only those slices, padding and a recognized picture-timing message. Target samples retain their picture data. Both modes operate on temporary input buffers.

| Mode | Packets submitted per five seeks | Encoded bytes submitted | Peak above idle, MiB |
| --- | ---: | ---: | ---: |
| worker-draw-compact | 341 | 2,878,573 | 277.2 |
| worker-draw | 341 | 37,574,950 | 306.9 |
| isolated-draw-references | 233 | 2,127,876 | 324.9 |
| worker-draw-references | 233 | 2,127,876 | 295.9 |

Each mode used a fresh Chromium process for 20 open/seek/close cycles on the same host as the [indexed seek experiment](../indexed-seek-001/record.md). The five seeks read 37,597,049 source bytes per cycle in all modes. Every decoded target timestamp matched. First-cycle rendered frame labels matched the independent FFmpeg reference masks exactly. Browser private memory exceeded 256 MiB in every mode. Audio and background verification were idle. The input's padding and frame structure affect how many bytes and pictures this can save.

Run the indexed seek driver against the same fixture with the groups **compact** and **references**, using a separate output directory for each. The editor continues to use native playback. [Driver and fixture instructions](../indexed-seek-001/record.md#reproduce) · [Raw samples](evidence.zip)
