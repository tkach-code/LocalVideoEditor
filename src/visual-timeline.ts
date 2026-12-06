import { button as btn, element as el, input as field } from './dom.js';
import { Timeline } from './timeline.js';

interface Editor {
  timeline(): Timeline;
  position(): number;
  media(): string;
  seek(time: number): void;
  clock(time: number): string;
  cancelPreview(): void;
  preview(start: number, end: number): void;
}
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export function createStrip(editor: Editor) {
  const strip = el('strip'), left = field('from'), right = field('to');
  let start = 0, span = 0, zoom = 1;
  let frames: Float64Array | undefined;
  let stopPictures = () => {};
  let pictureTimer = 0;
  const range = () => [left.valueAsNumber, right.valueAsNumber].map(n => Math.round(n * 1e6));
  const pct = (time: number) => 100 * (time - start) / (span || 1) + '%';
  function valid(a: number, b: number) { return a >= 0 && b > a && b <= editor.timeline().length; }
  function position() {
    const t = editor.position();
    el('needle').hidden = !span || t < start || t > start + span;
    el('needle').style.left = pct(t);
  }
  function selection() {
    const [a,b] = range(), ok = valid(a,b);
    const band = el('selection');
    band.hidden = !ok;
    if (ok) {
      band.style.left = pct(a);
      band.style.width = 100 * (b-a) / span + '%';
    }
    for (const [handle,t] of [[btn('inHandle'),a],[btn('outHandle'),b]] as const) {
      handle.hidden = !ok || t < start || t > start + span;
      handle.style.left = 'clamp(5px,' + pct(t) + ',calc(100% - 5px))';
      handle.title = editor.clock(t);
    }
    el('selectionDuration').textContent = ok ? 'Selected · ' + editor.clock(b-a) : 'No range selected';
    btn('cut').disabled = !ok;
    btn('audition').disabled = !ok || !editor.media() || b-a === editor.timeline().length;
  }
  function set(a: number, b: number) {
    left.value = String(a/1e6); right.value = String(b/1e6);
    selection();
  }
  function step(t: number, direction: -1 | 1) {
    const line = editor.timeline(), grid = frames;
    if (!grid || !line.length) return t;
    const part = line.locate(clamp(direction < 0 ? t-1 : t, 0, line.length-1));
    if (!part) return t;
    const src = t - part.projectStart + part.start;
    let lo = 0, hi = grid.length;
    while (lo < hi) {
      const mid = Math.floor((lo+hi)/2);
      if (grid[mid] < src || (direction > 0 && grid[mid] === src)) lo = mid+1;
      else hi = mid;
    }
    const edge = direction < 0 ? part.start : part.end;
    const next = grid[direction < 0 ? lo-1 : lo] ?? edge;
    return part.projectStart + clamp(next,part.start,part.end)-part.start;
  }
  function snap(t: number) {
    if (!frames || t <= 0 || t >= editor.timeline().length) return t;
    const a = step(t+1,-1), b = step(t-1,1);
    return t-a <= b-t ? a : b;
  }
  function pictures() {
    stopPictures();
    const host = el('thumbs'); host.replaceChildren();
    if (!editor.media() || !span) return;
    const player = document.createElement('video');
    player.muted = true; player.preload = 'auto';
    let index = 0;
    const count = clamp(Math.ceil(strip.clientWidth/110), 2, 12);
    const tiles = Array.from({length:count}, (_,i) => {
      const tile = document.createElement('canvas');
      tile.width = 160; tile.height = 90; host.append(tile);
      const project = Math.min(editor.timeline().length-1,Math.floor(start + (i+0.5)*span/count));
      return {tile, source:editor.timeline().locate(project)!.source};
    });
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true; player.onloadedmetadata = player.onseeked = player.onerror = null;
      player.removeAttribute('src'); player.load();
    };
    stopPictures = close;
    const next = () => {
      if (index === tiles.length) { close(); return; }
      player.currentTime = tiles[index].source / 1e6;
    };
    player.onloadedmetadata = next;
    player.onseeked = () => {
      const {tile} = tiles[index++];
      tile.getContext('2d')?.drawImage(player,0,0,tile.width,tile.height);
      next();
    };
    player.onerror = close;
    player.src = editor.media();
  }
  function draw() {
    const line = editor.timeline();
    span = Math.min(line.length,Math.max(1,Math.round(line.length/zoom)));
    start = clamp(start,0,line.length-span);
    const ruler = el('ruler'); ruler.replaceChildren();
    for (let i=0;i<5;i++) {
      const label = document.createElement('span');
      label.textContent = editor.clock(start+Math.round(i*span/4)).replace(/^00:/,'');
      ruler.append(label);
    }
    const marks = el('joins'); marks.replaceChildren();
    let part = line.locate(start), lastPixel = -9;
    while (part) {
      const join = part.projectStart + part.end-part.start;
      if (join >= line.length || join > start+span) break;
      const pixel = (join-start)*strip.clientWidth/span;
      if (pixel-lastPixel >= 5) {
        const mark = document.createElement('button');
        mark.style.left = pct(join); mark.title = 'Cut at ' + editor.clock(join);
        mark.setAttribute('aria-label',mark.title);
        mark.onclick = () => editor.seek(join);
        marks.append(mark); lastPixel = pixel;
      }
      part = line.locate(join);
    }
    for (const id of ['zoomIn','zoomOut','fit','markIn','markOut']) btn(id).disabled = !line.length;
    btn('zoomOut').disabled = btn('fit').disabled = zoom === 1;
    selection(); position();
    // Coalesce zoom and edit commands before opening a background decoder.
    clearTimeout(pictureTimer);
    stopPictures();
    el('thumbs').replaceChildren();
    pictureTimer = window.setTimeout(pictures, 80);
  }
  function center(t: number) {
    start = Math.round(t - editor.timeline().length / zoom / 2);
    draw();
  }
  function changeZoom(factor: number) {
    const [a,b] = range();
    zoom = clamp(zoom*factor,1,Math.max(1,editor.timeline().length/250000));
    center(valid(a,b) ? Math.round((a+b)/2) : editor.position());
  }
  btn('zoomIn').onclick = () => changeZoom(2);
  btn('zoomOut').onclick = () => changeZoom(0.5);
  btn('fit').onclick = () => { zoom=1; start=0; draw(); };
  for (const input of [left,right]) input.oninput = () => { editor.cancelPreview(); selection(); };
  function mark(side: string) {
    if (!editor.timeline().length) return;
    editor.cancelPreview();
    const t = snap(editor.position()), [a,b] = range();
    if (side === 'in') set(t, b >= t ? b : t);
    else set(a <= t ? a : t,t);
  }
  btn('markIn').onclick = () => mark('in');
  btn('markOut').onclick = () => mark('out');
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input,textarea,select,[contenteditable=true]')) return;
    const key = e.key.toLowerCase();
    if (key === 'i' || key === 'o') { e.preventDefault(); mark(key === 'i' ? 'in' : 'out'); }
  });
  btn('audition').onclick = () => { const [a,b]=range(); if(valid(a,b)) editor.preview(a,b); };
  function handle(side: string,t: number) {
    const [a,b] = range();
    if (side === 'in' && t < b) { set(t,b); editor.seek(t); }
    if (side === 'out' && t > a) { set(a,t); editor.seek(t); }
  }
  for (const [id,side] of [['inHandle','in'],['outHandle','out']]) {
    btn(id).onkeydown = e => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      if (!frames) { el('status').textContent = 'Frame stepping is unavailable until a supported timing index is loaded.'; return; }
      handle(side,step(range()[side === 'in' ? 0 : 1],e.key === 'ArrowLeft' ? -1 : 1));
    };
  }
  const timeAt = (x: number) => {
    const rect = strip.getBoundingClientRect();
    return snap(Math.round(start+span*clamp((x-rect.left)/rect.width,0,1)));
  };
  let drag: {id:number; x:number; anchor:number; side:string; moved:boolean} | undefined;
  strip.onpointerdown = e => {
    if (!span || e.button !== 0 || drag || (e.target as HTMLElement).closest('#joins button')) return;
    const id = (e.target as HTMLElement).id;
    drag = {id:e.pointerId,x:e.clientX,anchor:timeAt(e.clientX),side:id==='inHandle'?'in':id==='outHandle'?'out':'',moved:false};
    strip.setPointerCapture(e.pointerId);
  };
  strip.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId || (!drag.moved && Math.abs(e.clientX-drag.x)<3)) return;
    drag.moved = true;
    const t = timeAt(e.clientX);
    if (drag.side) handle(drag.side,t);
    else { set(Math.min(drag.anchor,t),Math.max(drag.anchor,t)); editor.seek(t); }
  };
  strip.onpointerup = e => {
    if (!drag || drag.id !== e.pointerId) return;
    if (!drag.moved) editor.seek(drag.side ? range()[drag.side==='in'?0:1] : drag.anchor);
    drag = undefined;
  };
  strip.onlostpointercapture = () => { drag = undefined; };
  return {draw, position, set, center, previousFrame: (t: number) => step(t, -1), setFrames(value: Float64Array | undefined) { frames=value; },
    reset() { clearTimeout(pictureTimer); stopPictures(); zoom=1; start=0; frames=undefined; set(0,0); },
    reveal(t: number) { if (zoom>1 && (t<start || t>start+span)) center(t); }};
}
