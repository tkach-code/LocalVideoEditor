import { sampledFingerprint } from './source-digest.js';
import { createStrip } from './visual-timeline.js';
import { frameTimes } from './mp4.js';
import { Timeline, openProject, saveProject, type Source, type SegmentChange } from './timeline.js';

import { createExportPanel } from './export-panel.js';
import { button, element, input } from './dom.js';
import type { Inspection } from './mp4.js';

const status = element('status'), seek = input('seek');
const us = (seconds: number) => Math.round(seconds * 1_000_000);
const clock = (time: number) => {
  const ms = Math.floor(time / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return two(Math.floor(ms / 3600000)) + ':' + two(Math.floor(ms / 60000) % 60) +
    ':' + two(Math.floor(ms / 1000) % 60) + '.' + String(ms % 1000).padStart(3, '0');
};

let video = element<HTMLVideoElement>('video');
let source: Source | undefined, timeline = new Timeline([]);
let savedCuts = '[]';
let mediaURL = '', position = 0, loadRevision = 0, playbackRevision = 0;
let callback = 0, boundaryTimer = 0, playing = false, reconnect = false;

let verification: AbortController | undefined;
let attachedFile: File | undefined;
let relinkTrust: 'required' | 'accepted' | undefined;
let verifiedFile: File | undefined;

// A saved digest identifies the expected content. Eligibility belongs to this attachment.
export function sourceForExport(): File | undefined {
  return verifiedFile === attachedFile ? verifiedFile : undefined;
}

const { cancelExport, exportAvailability } = createExportPanel({
  sourceForExport, sourceDuration: () => source?.durationUs, timeline: () => timeline, clock
});

function showTrust(text: string, action?: string) {
  exportAvailability();
  element('verification').hidden = !text;
  element('trust').textContent = text;
  button('verify').hidden = !action;
  button('verify').textContent = action ?? '';
}

async function verifySource() {
  const identity = source, file = attachedFile;
  if (!identity || !file || relinkTrust === 'required') return;
  verifiedFile = undefined;
  const controller = new AbortController();
  verification?.abort();
  verification = controller;
  let bytesHashed = 0;
  let completed = false;
  const started = performance.now();
  try {
    showTrust('Verifying source… 0%', 'Pause verification');
    const digest = await readSource('verify', file, controller.signal, (percent, bytes) => {
      bytesHashed = bytes;
      element('trust').textContent = 'Verifying source… ' + percent + '%';
    });
    controller.signal.throwIfAborted();
    completed = true;
    if (identity.blockDigestV1 && identity.blockDigestV1 !== digest) {
      release();
      showTrust('Full verification failed. Reconnect the original file.');
      render();
      status.textContent = 'Source content differs from the saved project.';
      return;
    }
    identity.blockDigestV1 = digest;
    if (relinkTrust === 'accepted') identity.retrusted = true;
    relinkTrust = undefined;
    verifiedFile = file;
    showTrust(identity.retrusted ? 'Verified against the newly trusted source.' : 'Source verified.');
  } catch (error) {
    if (!controller.signal.aborted) showTrust('Verification failed. ' + String(error), 'Retry verification');
  } finally {
    performance.clearMeasures('cutroom:verification');
    performance.measure('cutroom:verification', {start: started, detail: {
      bytesHashed, sourceBytes: file.size, cancelled: !completed && controller.signal.aborted
    }});
    if (verification === controller) verification = undefined;
  }
}
button('verify').onclick = () => {
  if (verification) {
    verification.abort();
    verification = undefined;
    showTrust('Verification paused. Preview is provisional.', 'Restart verification');
    return;
  }
  if (relinkTrust === 'required') relinkTrust = 'accepted';
  void verifySource();
};

let pendingOpen: AbortController | undefined;
function beginOpen() {
  pendingOpen?.abort();
  pendingOpen = new AbortController();
  return pendingOpen;
}

function readSource(operation: 'inspect', file: File, signal: AbortSignal): Promise<Inspection>;
function readSource(operation: 'verify', file: File, signal: AbortSignal, progress: (percent: number, bytesHashed: number) => void): Promise<string>;
function readSource(operation: 'inspect' | 'verify', file: File, signal: AbortSignal,
                    progress?: (percent: number, bytesHashed: number) => void): Promise<Inspection | string> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./inspect-worker.js', import.meta.url), {type: 'module'});
    const cleanup = () => {
      worker.terminate();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => { cleanup(); reject(signal.reason); };
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, {once:true});
    worker.onmessage = ({data}) => {
      if (typeof data.percent === 'number') { progress?.(data.percent, data.bytesHashed); return; }
      cleanup();
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = () => { cleanup(); reject(new Error('The source worker failed during ' + operation + '.')); };
    worker.postMessage({operation, file});
  });
}

type Audition = {start: number; end: number; stop: number};
let audition: Audition | undefined;
const strip = createStrip({
  timeline: () => timeline, media: () => mediaURL, position: () => position, clock, seek: seekTo,
  cancelPreview: () => { if (audition) pause(); },
  preview(start, end) {
    const begin = start === 0 ? end : Math.max(0, start - 2_000_000);
    void playFrom(begin, false, {start, end, stop: Math.min(timeline.length, end + 2_000_000)});
  }
});
function transport() {
  strip.position();
  seek.value = String(position);
  element('clock').textContent = clock(position);
  button('play').textContent = playing ? 'Pause' : 'Play';
}
function render(change?: SegmentChange) {
  exportAvailability();
  element('name').textContent = source?.name ?? 'Local video editor';
  element('length').textContent = clock(timeline.length);
  seek.max = String(timeline.length);
  seek.disabled = !mediaURL || !timeline.length;
  button('play').disabled = seek.disabled;
  button('cut').disabled = !source || !timeline.length;
  button('undo').disabled = !timeline.canUndo;
  button('save').disabled = !source;
  button('close').disabled = !source;
  button('relink').hidden = !source || !!mediaURL;
  const list = element('parts');
  const index = change?.index ?? 0;
  const inserted = change?.insertedCount ?? timeline.segments.length;
  const rows = document.createDocumentFragment();
  for (let i = index; i < index + inserted; i++) {
    const [a, b] = timeline.segments[i];
    const row = document.createElement('li');
    row.textContent = clock(a) + ' – ' + clock(b);
    rows.append(row);
  }
  if (change) {
    const range = document.createRange();
    range.setStart(list, index);
    range.setEnd(list, index + change.removedCount);
    range.deleteContents();
    list.insertBefore(rows, list.children.item(index));
  } else list.replaceChildren(rows);
  strip.draw();
  transport();
}
interface PreparedSegment {
  player: HTMLVideoElement;
  projectStart: number;
}
let prepared: PreparedSegment | undefined;
const previewMode = new URLSearchParams(location.hash.slice(1)).get('preview');
const prepareSplices = previewMode !== 'seek';
let scrubbedSincePlay = false;

function unloadPlayer(player: HTMLVideoElement) {
  player.onloadedmetadata = null;
  player.onerror = null;
  player.pause();
  player.removeAttribute('src');
  player.load();
}
function discardPrepared() {
  if (prepared) unloadPlayer(prepared.player);
  prepared = undefined;
}
function prepareNext(projectStart: number) {
  if (!prepareSplices || prepared || !mediaURL) return;
  const next = timeline.locate(projectStart);
  if (!next) return;
  const player = document.createElement('video');
  prepared = {player, projectStart};
  player.playsInline = true;
  player.preload = 'metadata';
  player.onloadedmetadata = () => { player.currentTime = next.source / 1e6; };
  player.src = mediaURL;
}
function nextPlayerReady(projectStart: number) {
  return prepared?.projectStart === projectStart &&
    !prepared.player.seeking && !prepared.player.error &&
    prepared.player.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA &&
    Math.abs(us(prepared.player.currentTime) - (timeline.locate(projectStart)?.source ?? -1)) <= 1;
}

let disposePreview: (() => void) | undefined;
let queuedScrub = 0;
function pause() {
  audition = undefined;
  discardPrepared();
  video.onseeked = null;
  cancelAnimationFrame(queuedScrub);
  queuedScrub = 0;
  ++playbackRevision;
  window.clearTimeout(boundaryTimer);
  video.cancelVideoFrameCallback(callback);
  video.pause();
  playing = false;
  transport();
}
function seekTo(t: number) {
  pause();
  position = Math.min(timeline.length, Math.max(0, t));
  const frame = timeline.locate(Math.min(position, timeline.length - 1));
  if (mediaURL && !frame && video.hasAttribute('src')) {
    video.removeAttribute('src');
    video.load();
  }
  if (mediaURL && frame) {
    if (!video.hasAttribute('src')) video.src = mediaURL;
    const target = frame.source / 1e6;
    // Assigning currentTime restarts native seeking even at the displayed time.
    if (video.seeking || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.currentTime !== target)
      video.currentTime = target;
  }
  video.style.visibility = frame ? 'visible' : 'hidden';
  transport();
}
async function playFrom(t: number, acrossCut = false, preview?: Audition) {
  const segment = timeline.locate(t);
  if (!segment || !mediaURL) return;
  if (acrossCut) {
    ++playbackRevision;
    window.clearTimeout(boundaryTimer);
    video.cancelVideoFrameCallback(callback);
    if (prepared && nextPlayerReady(t)) {
      const incoming = prepared.player;
      prepared = undefined;
      incoming.onloadedmetadata = null;
      incoming.onerror = video.onerror;
      incoming.id = 'video';
      const outgoing = video;
      outgoing.pause();
      outgoing.replaceWith(incoming);
      video = incoming;
      unloadPlayer(outgoing);
      performance.clearMarks('cutroom:prepared-switch');
      performance.mark('cutroom:prepared-switch');
    } else {
      discardPrepared();
      video.currentTime = segment.source / 1e6;
    }
    position = t;
    transport();
  } else {
    if (previewMode === 'release' && scrubbedSincePlay) {
      // Dispose the scrub decoder before creating the playback decoder.
      pause();
      const next = document.createElement('video');
      next.id = 'video';
      next.playsInline = true;
      next.preload = 'metadata';
      next.onerror = video.onerror;
      unloadPlayer(video);
      video.replaceWith(next);
      video = next;
    }
    scrubbedSincePlay = false;
    seekTo(t);
  }
  const revision = playbackRevision;
  audition = preview;
  const naturalEnd = segment.projectStart + segment.end - segment.start;
  const boundary = preview ? Math.min(naturalEnd, t < preview.start ? preview.start : preview.stop) : naturalEnd;
  const sourceEnd = segment.start + boundary - segment.projectStart;
  const nextProject = preview && boundary === preview.start ? preview.end : boundary;
  const finished = nextProject >= timeline.length || !!preview && nextProject >= preview.stop;
  // Start the audition handoff during the final retained frame. A timer at the
  // excluded frame's timestamp can run after Chromium has already presented it.
  const handoffLead = preview && boundary === preview.start
    ? Math.max(0, boundary - strip.previousFrame(boundary)) / 1e6 : 0;
  const advance = () => {
    if (revision !== playbackRevision) return;
    if (finished) seekTo(boundary);
    else void playFrom(nextProject, true, preview);
  };
  let previousFrameUs: number | undefined;
  let previousPresented: number | undefined;
  const sample: VideoFrameRequestCallback = (_, frame) => {
    if (revision !== playbackRevision) return;
    const time = us(frame.mediaTime);
    if (!video.seeking && time >= segment.start && time < sourceEnd) {
      position = segment.projectStart + time - segment.start;
      transport();
      // On a regular frame cadence, seek when the compositor receives the
      // last retained frame. A media-clock timer alone can fire a frame late.
      const interval = previousFrameUs === undefined ? 0 : time - previousFrameUs;
      if (previousPresented === frame.presentedFrames - 1 && interval > 0 && interval <= 100_000 && !finished
          && time + interval === sourceEnd) {
        if (nextPlayerReady(nextProject)) {
          // Hold the final retained frame for its remaining display interval.
          video.pause();
          window.clearTimeout(boundaryTimer);
          const holdMs = Math.max(0, Math.min(interval / 1000,
            frame.expectedDisplayTime + interval / 1000 - performance.now()));
          boundaryTimer = window.setTimeout(advance, holdMs);
        } else advance();
        return;
      }
      previousFrameUs = time;
      previousPresented = frame.presentedFrames;
    }
    callback = video.requestVideoFrameCallback(sample);
  };
  try {
    playing = true;
    transport();
    if (video.paused) await video.play();
    if (revision !== playbackRevision) return;
    callback = video.requestVideoFrameCallback(sample);
    const check = () => {
      if (revision !== playbackRevision) return;
      const left = sourceEnd / 1e6 - video.currentTime;
      if (left <= 1 && !finished)
        prepareNext(nextProject);
      if (!video.seeking && (left <= handoffLead + 0.002 || video.ended)) advance();
      else boundaryTimer = window.setTimeout(check, Math.min(150, Math.max(2, (left-handoffLead) * 1000)));
    };
    check();
  } catch (error) { if (revision === playbackRevision) { pause(); report(error); } }
}
function report(error: unknown) {
  status.textContent = error instanceof Error ? error.message : String(error);
}
function release() {
  strip.reset();
  cancelExport();
  scrubbedSincePlay = false;
  verification?.abort();
  verification = undefined;
  verifiedFile = undefined;
  attachedFile = undefined;
  relinkTrust = undefined;
  showTrust('');
  pause();
  unloadPlayer(video);
  disposePreview?.();
  disposePreview = undefined;
  mediaURL = '';
  performance.clearMeasures('cutroom:inspect');
}
async function attach(file: File, relink: boolean, revision: number, signal: AbortSignal) {
  const started = performance.now();
  const index = await readSource('inspect', file, signal);
  signal.throwIfAborted();
  const inspectedAt = performance.now();
  const candidate = document.createElement('video');
  const rangeSource = new URLSearchParams(location.hash.slice(1)).get('preview') === 'range'
    ? await import('./preview-source.js') : undefined;
  signal.throwIfAborted();
  const url = rangeSource ? await rangeSource.openPreview(file) : URL.createObjectURL(file);
  const dispose = () => rangeSource ? rangeSource.closePreview(url) : URL.revokeObjectURL(url);
  let adopted = false;
  let cancelMetadata: (() => void) | undefined;
  const abortMetadata = () => cancelMetadata?.();
  try {
    signal.throwIfAborted();
    candidate.preload = 'metadata';
    const metadata = new Promise<void>((resolve, reject) => {
      cancelMetadata = () => reject(signal.reason);
      candidate.onloadedmetadata = () => resolve();
      candidate.onerror = () => reject(new Error('The browser could not open this video.'));
    });
    signal.addEventListener('abort', abortMetadata, {once:true});
    candidate.src = url;
    const [, digest] = await Promise.all([metadata, sampledFingerprint(file)]);
    if (revision !== loadRevision) return;
    const durationUs = us(candidate.duration);
    if (!Number.isSafeInteger(durationUs) || durationUs <= 0) throw new Error('A finite video duration is required.');
    if (relink && (!source || file.size !== source.size || digest !== source.fingerprint || durationUs !== source.durationUs))
      throw new Error('Source mismatch. Choose the original MP4.');
    release();
    performance.measure('cutroom:inspect', {start: started, end: inspectedAt, detail: index});
    candidate.id = 'video';
    candidate.playsInline = true;
    candidate.onloadedmetadata = null;
    candidate.onerror = () => { pause(); report('Media playback failed.'); };
    video.replaceWith(candidate);
    video = candidate;
    mediaURL = url;
    disposePreview = dispose;
    adopted = true;
    if (!relink) {
      source = {name: file.name, size: file.size, durationUs, fingerprint: digest};
      timeline = new Timeline([[0, durationUs]]);
      savedCuts = '[]';
    }
    attachedFile = file;
    void frameTimes(file, index.frameTables).then(times => {
      if (attachedFile === file) strip.setFrames(times);
    }).catch(() => { /* Time entry remains available for unsupported timing metadata. */ });
    relinkTrust = relink && !source?.blockDigestV1 ? 'required' : undefined;
    if (relinkTrust === 'required') showTrust('Provisional preview. The project has no completed source digest.', 'Trust this file as the new source');
    else void verifySource();
    seekTo(0);
    input('from').value = input('to').value = '0';
    status.textContent = relink ? 'Source reconnected. Sampled fingerprint matches provisionally.' : 'Source open on this device.';
    render();
  } finally {
    signal.removeEventListener('abort', abortMetadata);
    if (!adopted) { candidate.removeAttribute('src'); candidate.load(); dispose(); }
  }
}

button('open').onclick = () => { reconnect = false; input('mediaFile').click(); };
button('relink').onclick = () => { reconnect = true; input('mediaFile').click(); };
input('mediaFile').onchange = async event => {
  const picker = event.currentTarget as HTMLInputElement, file = picker.files?.[0];
  picker.value = '';
  if (!file) return;
  const revision = ++loadRevision;
  const controller = beginOpen();
  try { await attach(file, reconnect, revision, controller.signal); }
  catch (error) { if (revision === loadRevision) report(error); }
};
button('project').onclick = () => input('projectFile').click();
input('projectFile').onchange = async event => {
  const picker = event.currentTarget as HTMLInputElement, file = picker.files?.[0];
  picker.value = '';
  if (!file) return;
  const revision = ++loadRevision;
  try {
    beginOpen();
    const project = openProject(await file.text());
    if (revision !== loadRevision) return;
    release();
    ({source, timeline} = project);
    savedCuts = JSON.stringify(timeline.history);
    position = 0;
    status.textContent = 'Project opened. Reconnect the original MP4 for preview.';
    render();
  } catch (error) { if (revision === loadRevision) report(error); }
};
button('save').onclick = () => {
  if (!source) return;
  const url = URL.createObjectURL(new Blob([saveProject(source, timeline)], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url; link.download = source.name + '.cutroom.json'; link.click();
  savedCuts = JSON.stringify(timeline.history);
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
button('close').onclick = () => {
  if (JSON.stringify(timeline.history) !== savedCuts && !confirm('Close this project and discard unsaved cuts?')) return;
  ++loadRevision;
  pendingOpen?.abort();
  release();
  source = undefined;
  timeline = new Timeline([]);
  position = 0;
  savedCuts = '[]';
  input('from').value = input('to').value = '0';
  status.textContent = 'Open an MP4 to begin editing.';
  render();
};

function displayEdit(nextPosition: number, change: SegmentChange) {
  cancelExport();
  pause();
  position = Math.min(nextPosition, timeline.length);
  render(change);
  // Let another command supersede this preview before requesting source media.
  const revision = playbackRevision;
  requestAnimationFrame(() => {
    if (revision === playbackRevision) seekTo(position);
  });
}

button('cut').onclick = () => {
  try {
    const a = us(input('from').valueAsNumber), b = us(input('to').valueAsNumber);
    const change = timeline.cut(a, b);
    strip.set(0,0);
    displayEdit(a, change);
    strip.reveal(position);
    status.textContent = 'Selection removed.';
  } catch (error) { report(error); }
};
button('undo').onclick = () => {
  const restored = timeline.lastCut;
  const change = timeline.undo();
  if (!change) return;
  if (restored) strip.set(...restored);
  displayEdit(restored?.[0] ?? position, change);
  strip.reveal(position);
  status.textContent = 'Cut undone.';
};
button('play').onclick = () => { if (playing) pause(); else void playFrom(position === timeline.length ? 0 : position); };
seek.oninput = () => {
  scrubbedSincePlay = true;
  const target = seek.valueAsNumber;
  strip.reveal(target);
  pause();
  position = target;
  transport();
  // Keep the latest pointer position while the decoder finishes its current seek.
  const apply = () => {
    if (video.seeking) video.onseeked = apply;
    else seekTo(target);
  };
  queuedScrub = requestAnimationFrame(apply);
};
function pageList(listId: string, controls: string, previous: string, next: string, counter: string) {
  const list = element(listId), style = document.createElement('style');
  document.head.append(style);
  let page = 0;
  function update() {
    const size = window.innerHeight < 500 ? 2 : 4;
    const pages = Math.ceil(list.children.length / size);
    page = Math.max(0, Math.min(page, pages - 1));
    const first = page * size + 1;
    style.textContent = '#' + listId + ' > li:nth-child(-n+' + (first-1) + '), #' + listId +
      ' > li:nth-child(n+' + (first+size) + ') { display: none }';
    if (list instanceof HTMLOListElement) list.start = first;
    element(controls).hidden = pages <= 1;
    button(previous).disabled = page === 0;
    button(next).disabled = page + 1 >= pages;
    element(counter).textContent = (page + 1) + ' / ' + pages;
  }
  button(previous).onclick = () => { page--; update(); };
  button(next).onclick = () => { page++; update(); };
  new MutationObserver(update).observe(list, {childList:true});
  window.addEventListener('resize', update);
  update();
}
pageList('parts','partPages','prevPart','nextPart','partPage');
pageList('exportChanges','changePages','prevChange','nextChange','changePage');
function showSegments(show: boolean) {
  element('partsPanel').hidden = !show;
  element('cutPanel').hidden = show;
  button('partsTab').setAttribute('aria-pressed',String(show));
  button('selectTab').setAttribute('aria-pressed',String(!show));
}
button('partsTab').onclick = () => showSegments(true);
button('selectTab').onclick = () => showSegments(false);
render();
