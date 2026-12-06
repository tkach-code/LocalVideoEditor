interface Box {
  type: string;
  start: number;
  data: number;
  end: number;
}

export interface Inspection {
  frameTables?: { timing: Box; composition?: Box; header: Box; edits?: Box };
  moovOffset: number;
  mediaOffset: number;
  video: string;
  audio: string;
  ranges: [number, number][];
  bytesRead: number;
}

function required(boxes: Box[], type: string) {
  const box = boxes.find(box => box.type === type);
  if (!box) throw new Error('Missing MP4 box: ' + type);
  return box;
}

const nameAt = (v: DataView, at: number) => String.fromCharCode(
  v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

function isAac(esds: DataView) {
  function descriptor(at: number, tag: number, limit: number) {
    if (at >= limit || esds.getUint8(at++) !== tag) throw new Error('Invalid MP4 audio descriptor.');
    let size = 0;
    for (let i = 0; i < 4 && at < limit; i++) {
      const byte = esds.getUint8(at++);
      size = size * 128 + (byte & 127);
      if (!(byte & 128) && size <= limit - at) return {at, end: at + size};
      if (!(byte & 128)) break;
    }
    throw new Error('Truncated MP4 audio descriptor.');
  }
  const es = descriptor(4, 3, esds.byteLength);
  if (es.end - es.at < 3) throw new Error('Truncated MP4 audio descriptor.');
  const flags = esds.getUint8(es.at + 2);
  let at = es.at + 3;
  if (flags & 128) at += 2;
  if (flags & 64) at += 1 + esds.getUint8(at);
  if (flags & 32) at += 2;
  const config = descriptor(at, 4, es.end);
  if (config.end - config.at < 13) throw new Error('Incomplete audio decoder configuration.');
  const type = esds.getUint8(config.at);
  if ([0x66, 0x67, 0x68].includes(type)) return true;
  if (type !== 0x40) return false;
  const audio = descriptor(config.at + 13, 5, config.end);
  return audio.end > audio.at && [1, 2, 3, 4, 5, 17, 23, 29, 39].includes(esds.getUint8(audio.at) >> 3);
}

/** Inspect container headers and codec declarations. Native playback reads its own sample tables. */
export async function inspectMp4(file: Blob): Promise<Inspection> {
  const ranges: [number, number][] = [];
  let bytesRead = 0;
  async function read(start: number, length: number, limit: number) {
    if (start < 0 || length < 0 || length > limit - start) throw new Error('Truncated MP4 box.');
    if (ranges.length >= 16384) throw new Error('MP4 has too many metadata boxes for this prototype.');
    const data = await file.slice(start, start + length).arrayBuffer();
    if (data.byteLength !== length) throw new Error('Incomplete file read.');
    ranges.push([start, start + length]);
    bytesRead += length;
    return new DataView(data);
  }
  async function boxes(start: number, end: number) {
    const found: Box[] = [];
    while (start < end) {
      const header = await read(start, 8, end);
      let size = header.getUint32(0), data = start + 8;
      if (size === 1) {
        size = Number((await read(data, 8, end)).getBigUint64(0));
        data += 8;
      } else if (size === 0) size = end - start;
      if (!Number.isSafeInteger(size) || size < data - start || size > end - start)
        throw new Error('Invalid MP4 box length.');
      found.push({type: nameAt(header, 4), start, data, end: start + size});
      start += size;
    }
    return found;
  }
  const top = await boxes(0, file.size);
  const movie = required(top, 'moov'), media = required(top, 'mdat');
  const movieBoxes = await boxes(movie.data, movie.end);
  if (movieBoxes.some(b => b.type === 'mvex') || top.some(b => b.type === 'moof'))
    throw new Error('Choose a non-fragmented, indexed MP4.');
  let frameTables: Inspection['frameTables'];
  const video: string[] = [], audio: string[] = [];
  for (const track of movieBoxes.filter(b => b.type === 'trak')) {
    const trackBoxes = await boxes(track.data, track.end);
    const mdia = required(trackBoxes, 'mdia');
    const children = await boxes(mdia.data, mdia.end);
    const handler = required(children, 'hdlr');
    const kind = nameAt(await read(handler.data + 8, 4, handler.end), 0);
    if (kind !== 'vide' && kind !== 'soun') continue;
    const minf = required(children, 'minf');
    const stbl = required(await boxes(minf.data, minf.end), 'stbl');
    const tables = await boxes(stbl.data, stbl.end);
    const offsets = tables.find(b => b.type === 'co64' || b.type === 'stco');
    if (!offsets) throw new Error('The track has no chunk index.');
    const chunks = (await read(offsets.data + 4, 4, offsets.end)).getUint32(0);
    const width = offsets.type === 'co64' ? 8 : 4;
    if (!chunks || chunks * width !== offsets.end - offsets.data - 8)
      throw new Error('Invalid MP4 chunk index.');
    const timing = required(tables, 'stts');
    const header = children.find(box => box.type === 'mdhd');
    if (kind === 'vide' && header) {
      const edts = trackBoxes.find(box => box.type === 'edts');
      const edits = edts && (await boxes(edts.data, edts.end)).find(box => box.type === 'elst');
      frameTables = {timing, header, edits, composition: tables.find(box => box.type === 'ctts')};
    }
    required(tables, 'stsc');
    if (!tables.some(box => box.type === 'stsz' || box.type === 'stz2'))
      throw new Error('Missing MP4 sample sizes.');
    const stsd = required(tables, 'stsd');
    const count = (await read(stsd.data + 4, 4, stsd.end)).getUint32(0);
    const entries = await boxes(stsd.data + 8, stsd.end);
    if (!entries.length || entries.length !== count) throw new Error('Invalid MP4 sample descriptions.');
    for (const entry of entries) {
      if (kind === 'vide') {
        if (!['avc1', 'avc3'].includes(entry.type)) throw new Error('Choose a video with an H.264 track.');
      } else {
        if (entry.type !== 'mp4a') throw new Error('Choose a video with an AAC audio track.');
        const version = (await read(entry.data + 8, 2, entry.end)).getUint16(0);
        if (version > 1) throw new Error('Unsupported QuickTime audio sample description version.');
        // QuickTime version 1 appends four packet-layout fields before the child boxes.
        const headerBytes = version === 1 ? 44 : 28;
        if (entry.end - entry.data < headerBytes) throw new Error('Truncated audio sample description.');
        const descriptors = await boxes(entry.data + headerBytes, entry.end);
        const wave = descriptors.find(box => box.type === 'wave');
        const esds = descriptors.find(box => box.type === 'esds') ??
          required(wave ? await boxes(wave.data, wave.end) : [], 'esds');
        const length = esds.end - esds.data;
        if (length > 65536 || !isAac(await read(esds.data, length, esds.end)))
          throw new Error('Unsupported MP4 audio configuration. Choose an AAC track.');
      }
    }
    (kind === 'vide' ? video : audio).push(entries[0].type);
  }
  if (video.length !== 1 || audio.length !== 1) throw new Error('Choose an MP4 with one H.264 video track and one AAC audio track.');
  return {frameTables, moovOffset: movie.start, mediaOffset: media.start, video: video[0], audio: audio[0], ranges, bytesRead};
}

/** Source presentation timestamps for keyboard stepping and snapping. */
export async function frameTimes(file: Blob, tables: Inspection['frameTables']) {
  if (!tables) return;
  async function data(box: Box) {
    if (box.end - box.data > 32_000_000) throw Error('Frame timing table exceeds the index limit.');
    return new DataView(await file.slice(box.data, box.end).arrayBuffer());
  }
  const header = await data(tables.header);
  const scale = header.getUint32(header.getUint8(0) === 1 ? 20 : 12);
  if (!scale) return;
  let origin = 0;
  if (tables.edits) {
    const edits = await data(tables.edits);
    if (edits.getUint32(4) !== 1) return;
    const wide = edits.getUint8(0) === 1;
    origin = wide ? Number(edits.getBigInt64(16)) : edits.getInt32(12);
    if (origin < 0 || edits.getInt32(wide ? 24 : 16) !== 65536) return;
  }
  const timing = await data(tables.timing);
  function runs(table: DataView) {
    const n = table.getUint32(4);
    if (8 + 8 * n !== table.byteLength) throw Error('Invalid video timing table.');
    return n;
  }
  const count = runs(timing);
  let length = 0;
  for (let i = 0; i < count; i++) length += timing.getUint32(8 + i * 8);
  if (!length || length > 2_000_000) return;
  const times = new Float64Array(length);
  let tick = -origin, index = 0;
  for (let i = 0; i < count; i++) {
    const n = timing.getUint32(8 + i * 8), step = timing.getUint32(12 + i * 8);
    for (let j = 0; j < n; j++) { times[index++] = tick; tick += step; }
  }
  if (tables.composition) {
    const offsets = await data(tables.composition), count = runs(offsets);
    index = 0;
    for (let i = 0; i < count; i++) {
      const end = index + offsets.getUint32(8 + i * 8);
      if (end > length) return;
      const offset = offsets.getUint8(0) === 1 ? offsets.getInt32(12 + i * 8) : offsets.getUint32(12 + i * 8);
      while (index < end) times[index++] += offset;
    }
    if (index !== length) return;
    times.sort();
  }
  for (let i = 0; i < length; i++) times[i] = Math.round(times[i] * 1e6 / scale);
  return times;
}
