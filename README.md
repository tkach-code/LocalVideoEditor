# Cutroom

A local, single-source MP4 editor for desktop Chromium. Open a file, enter a start and end in project seconds, and select **Remove selection**. The project keeps the retained intervals and undo history. Use the timeline slider to seek and **Play** to preview.

## Run locally

From the repository root with Node.js 22 or later and npm installed:

```sh
npm ci
npm start
```

Open [the local editor](http://127.0.0.1:4173). The server binds to loopback and serves only application files. The browser opens your MP4 directly. This prototype accepts non-fragmented, indexed MP4s with one H.264 video track and one AAC audio track. **Save project** downloads a small JSON file. After reopening it, choose **Reconnect source** to enable playback. Reconnection checks file size, duration and a sampled fingerprint. A sampled match permits provisional preview while the full file is checked in 4 MiB blocks. Save after verification to retain the digest. **Close project** releases the video and stops verification. A full mismatch disconnects the file and preserves the edits. If the saved project has no completed digest, choose **Trust this file as the new source** to establish one.

## Run with Docker

Use Docker with Linux containers and GNU Make. Development watch mode requires Docker Compose 2.32.2 or newer. Both modes serve the editor at [localhost port 3002](http://127.0.0.1:3002).

| Command | Action |
| --- | --- |
| `make dev` | Start development in the foreground. Compose syncs edits and recompiles TypeScript. Refresh the browser to see changes. |
| `make prod` | Build and start the production container in the background. The image contains the server and compiled browser assets. |
| `make down` | Stop and remove the local editor container. |
| `make build` | Build and load the development and production images for both architectures. Requires the containerd image store. Use `make build-dev` or `make build-prod` for one image. |
| `make push` | Build and publish both multi-platform tags directly to Docker Hub. Use `make push-prod` for just the Portainer image or `make push-dev` for development. |

With Compose alone, run `docker compose up --build -d` for production. Development uses an override file and Compose Watch. [Docker Compose Watch documentation](https://docs.docker.com/compose/how-tos/file-watch/)

Each published tag includes `linux/amd64` for Intel and AMD hosts and `linux/arm64` for Raspberry Pi hosts running a 64-bit OS. On the build machine, run `docker buildx inspect --bootstrap` and check that **Platforms** lists both. If you need a multi-platform builder, create one with `docker buildx create --name cutroom-builder --driver docker-container --use`. Docker Desktop includes emulation. [Docker multi-platform builds](https://docs.docker.com/build/building/multi-platform/)

The default tags are `latest` and `latest-dev`. To publish a versioned pair and verify the platforms in the production tag, run:

```sh
docker login
make push TAG=0.1.0
docker buildx imagetools inspect andreytkach/local-cut-editor:0.1.0
```

### Deploy with Portainer

Use the same production tag on Intel and Raspberry Pi. Docker selects the image for the host architecture when Portainer pulls it.

On a Docker Standalone environment, select **Stacks → Add stack → Web editor**, name the stack `cutroom`, and paste [compose.portainer.yaml](compose.portainer.yaml). Under **Environment variables**, set `TAG` to the production tag you pushed (for example, `0.1.0`). Plain `make push` uses `latest` by default, which is also the stack default. Select **Deploy the stack** and check that the editor container becomes healthy. [Portainer stack documentation](https://docs.portainer.io/user/docker/stacks/add)

The stack binds to `127.0.0.1:3002` on the Docker host. For remote editing, point a host-based HTTPS reverse proxy at `http://127.0.0.1:3002` and open the editor through its HTTPS URL so Chromium can access secure-context APIs. For a proxy on another machine, set `BIND_ADDRESS` to the Docker host's private interface address and restrict the port to the proxy. Set `HOST_PORT` if port 3002 is occupied.

For upgrades, publish a new version tag, change `TAG` in the stack, and redeploy. To roll back, redeploy the previous version tag.

### Select a cut on the timeline

Click the thumbnail strip to seek, or drag across it to highlight footage for deletion. Drag either handle to see its boundary in the player. Focus a handle and press a left or right arrow to step one indexed frame. You can also use **I** and **O** to mark the playhead or type the endpoints in seconds. Use **+**, **−** and **Fit whole video** to change the view. When zoomed in, use the project playhead slider to navigate elsewhere.

**Preview cut** plays up to two seconds on each side and skips the selection. **Remove selection** applies the edit and pauses at the join. Click a cut mark to revisit a join. **Undo cut** restores and reselects the removed footage.

### Export a video

After the source shows **Verified**, choose an export mode and select **Export MP4**. Review the ranges and duration, then select **Accept and save MP4** and choose a new, empty file. **Cancel export** discards the pending write and preserves the project. Use desktop Chromium on localhost with enough free disk space for the output.

- **Fast · packet copy** copies retained compressed packets. Internal cuts may expand to a safe video and audio boundary. The review shows how much extra footage would be removed before you accept. [Fast export results](research/runs/fast-export-001/record.md)
- **Exact · re-encode** preserves the requested cut and encodes the retained picture and sound again. Select endpoints on video frames. Audio boundaries use the nearest sample. The worker checks the source layout and codec support before opening the save dialog. Supported sources include constant-rate SDR H.264 up to 60 fps with 44.1 or 48 kHz mono or stereo AAC-LC. If a cut cannot safely use packet copy, the editor offers Exact for review before writing. Exact can decode through open GOPs and preserves a source audio track that ends before the video. Exporting an hour can take minutes. [Exact export results](research/runs/exact-export-001/record.md)

Run `npm test` for the timeline and project regressions, or `npm run build` to compile the browser modules.

The first implementation uses native preview and time-based selections. The [implementation checklist](research/backlog.md) tracks the remaining splice verification and recovery acceptance work. The [first run](research/runs/short-native-001/record.md) records the verified scope.

The [1 GB](research/runs/hour1-functional-001/record.md) and [10 GB](research/runs/hour10-functional-001/record.md) functional runs verified random seeks, editing during hashing, project save/reconnect and full undo after a browser restart. Both used 320×180 fixtures.

The [1080p results](research/runs/1080p-preview-001/record.md) cover one-hour 1 GB and 10 GB files. Editing and reopening passed. Native splice interruption and peak browser memory exceeded the original 10 GB targets.

Playback now prepares one upcoming segment and falls back to native seeking when it is unavailable. On the 10 GB fixture, preparation reduced p95 excess picture delay to 33 ms and pilot silence to 60 ms. The desktop editing budget is now 1,024 MiB above idle, with 256 MiB retained as an optimization target. The measured editing peaks were 599.0 MiB on the 1 GB file and 697.7 MiB on the 10 GB file. [Editing profiles](research/runs/settled-preview-001/record.md) [Prepared preview comparison](research/runs/prepared-preview-001/record.md)

During rapid scrubbing, the editor keeps the latest requested position while the current native seek finishes. The 10 GB test reached the correct final frame with 19 native seeks for 61 slider updates. [Scrub and memory measurements](research/runs/scrub-memory-001/record.md)

For diagnostics, open [range preview](http://127.0.0.1:4173/#preview=range) to limit each local media response to 512 KiB. This mode measures read-ahead and exceeded the original 256 MiB budget on the 10 GB file. [Range and memory results](research/runs/range-preview-001/record.md)

Cold opens and immediate reopens reached all three target frames on both one-hour files in 80 of 80 trials. An indexed seek prototype peaked at 314 MiB above idle when displaying frames from the 10 GB file. [Open and seek timings](research/runs/random-access-001/record.md) · [Indexed seek memory](research/runs/indexed-seek-001/record.md)
