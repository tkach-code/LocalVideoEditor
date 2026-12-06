import { readExportIndex, boxes, one, box, words, table, field, lower, runLengths, checkIdr } from './export.js';
import type { Segment } from './timeline.js';

type Index = Awaited<ReturnType<typeof readExportIndex>>;
type Track = Index['v'];
type Bytes = Uint8Array<ArrayBuffer>;

function check(ok: unknown, detail: string): asserts ok {
  if (!ok) throw Error('Exact export: ' + detail);
}
function description(source?: AllowSharedBufferSource): Bytes {
  check(source, 'encoder configuration was unavailable.');
  return ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength).slice()
    : new Uint8Array(source).slice();
}
function same(a: Bytes, b: Bytes) { return a.length === b.length && a.every((v, i) => v === b[i]); }
const usAt = (ticks: number, scale: number) => Math.round(ticks * 1e6 / scale);
function descriptor(tag: number, body: Bytes) {
  check(body.length < 128, 'unexpected AAC configuration length.');
  return Uint8Array.from([tag, body.length, ...body]);
}
function audioEntry(entry: Bytes, asc: Bytes, channels: number) {
  const codec = descriptor(5, asc);
  const decoder = descriptor(4, Uint8Array.from([0x40, 0x15, 0, 0, 0, ...words([128000, 128000]), ...codec]));
  const es = descriptor(3, Uint8Array.from([0, 2, 0, ...decoder, ...descriptor(6, new Uint8Array([2]))]));
  const head = entry.slice(8, 36);
  head.fill(0, 8, 16); // Emit the standard version-zero audio entry, including for QuickTime inputs.
  head.fill(0, 20, 24);
  new DataView(head.buffer).setUint16(16, channels);
  return box('mp4a', head, box('esds', words([0]), es));
}

// A sample is one MP4 chunk. Encoded payloads are drained to the file in batches;
// only sizes, timestamps and file positions survive a batch.
class OutputTrack {
  entries: Bytes[] = [];
  sizes: number[] = []; locations: number[] = []; durations: number[] = [];
  compositions: number[] = []; keys: number[] = []; mapping: number[] = [];
  ticks = 0;
  private lastDescription = 0;
  addDescription(entry: Bytes) {
    const known = this.entries.findIndex(e => same(e, entry));
    if (known >= 0) return known + 1;
    this.entries.push(entry); return this.entries.length;
  }
  add(bytes: number, position: number, duration: number, composition: number, key: boolean, entry: number) {
    check(entry > 0 && duration > 0 && composition >= 0, 'unsupported packet ordering.');
    if (entry !== this.lastDescription) { this.mapping.push(this.sizes.length + 1, 1, entry); this.lastDescription = entry; }
    if (key) this.keys.push(this.sizes.length + 1);
    this.sizes.push(bytes); this.locations.push(position); this.durations.push(duration); this.compositions.push(composition);
    this.ticks += duration;
  }
  build(t: Track, duration: number, origin: number) {
    const positions = new Uint8Array(this.locations.length * 8), view = new DataView(positions.buffer);
    this.locations.forEach((v, i) => view.setBigUint64(i * 8, BigInt(v)));
    const tables = [box('stsd', words([0, this.entries.length]), ...this.entries),
    table('stts', 2, runLengths(this.durations)), table('stsc', 3, this.mapping),
    box('stsz', words([0, 0, this.sizes.length]), words(this.sizes)),
    box('co64', words([0, this.locations.length]), positions)];
    if (t.video) tables.push(table('stss', 1, this.keys));
    if (this.compositions.some(Boolean)) tables.push(table('ctts', 2, runLengths(this.compositions)));
    return box('trak', field(t.tkhd, 28, duration), box('edts', field(field(t.elst, 16, duration), 20, origin)),
      box('mdia', field(t.mdhd, 24, this.ticks), t.hdlr, box('minf', t.head, t.dinf, box('stbl', ...tables))));
  }
}
async function* samples(file: Blob, t: Track, first: number, end: number) {
  for (let i = first; i < end;) {
    const from = t.offsets[i]; let next = i + 1;
    while (next < end && t.offsets[next] + t.sizes[next] - from <= 2 * 1024 * 1024) next++;
    const data = new Uint8Array(await file.slice(from, t.offsets[next - 1] + t.sizes[next - 1]).arrayBuffer());
    for (; i < next; i++)yield { i, data: data.subarray(t.offsets[i] - from, t.offsets[i] - from + t.sizes[i]) };
  }
}
function sourceAudio(t: Track) {
  const entry = one(boxes(t.stsd, 16), 'mp4a').slice();
  const version = new DataView(entry.buffer).getUint16(16);
  check(version <= 1, 'unsupported audio sample description.');
  const children = boxes(entry, version === 1 ? 52 : 36);
  const esds = children.has('esds') ? one(children, 'esds') : one(boxes(one(children, 'wave')), 'esds');
  function tag(at: number, expected: number) {
    check(esds[at++] === expected, 'unsupported AAC descriptor.');
    let size = 0;
    for (let n = 0; n < 4; n++) { const b = esds[at++]; size = size * 128 + (b & 127); if (!(b & 128)) return { at, size }; }
    throw Error('Invalid AAC descriptor.');
  }
  const es = tag(12, 3);
  check(esds[es.at + 2] === 0, 'unsupported AAC descriptor flags.');
  const decoder = tag(es.at + 3, 4), specific = tag(decoder.at + 13, 5);
  const asc = esds.slice(specific.at, specific.at + specific.size);
  const channels = (asc[1] >> 3) & 15;
  const frequencyIndex = (asc[0] & 7) * 2 + (asc[1] >> 7);
  const rate = frequencyIndex === 3 ? 48000 : frequencyIndex === 4 ? 44100 : 0;
  check((asc[0] >> 3) === 2 && rate === t.scale && [1, 2].includes(channels),
    'requires 44.1 or 48 kHz mono or stereo AAC-LC.');
  return { entry, channels, config: { codec: 'mp4a.40.2', sampleRate: t.scale, numberOfChannels: channels, description: asc } };
}
function plane(data: AudioData, channel: number, offset = 0, count = data.numberOfFrames) {
  const out = new Float32Array(count);
  data.copyTo(out, { format: 'f32-planar', planeIndex: channel, frameOffset: offset, frameCount: count });
  return out;
}

// WebCodecs AAC encoders can report timestamps starting at zero despite encoder
// delay. Measure the active codec with a known pulse before writing the edit list.
async function encoderDelay(config: AudioEncoderConfig) {
  const count = 16384, impulse = 4096, chunks: EncodedAudioChunk[] = [];
  let asc: Bytes | undefined, failure: Error | undefined;
  const encoder = new AudioEncoder({ output(c, m) { chunks.push(c); if (m?.decoderConfig) asc = description(m.decoderConfig.description); }, error: e => { failure = e; } });
  try {
    encoder.configure(config);
    const pcm = new Float32Array(count * config.numberOfChannels);
    for (let ch = 0; ch < config.numberOfChannels; ch++)pcm[ch * count + impulse] = 0.95;
    const packet = new AudioData({ format: 'f32-planar', numberOfFrames: count, numberOfChannels: config.numberOfChannels, sampleRate: config.sampleRate, timestamp: 0, data: pcm });
    try { encoder.encode(packet); } finally { packet.close(); }
    await encoder.flush();
  } finally { if (encoder.state !== 'closed') encoder.close(); }
  check(!failure && asc, 'AAC encoder calibration failed.');
  let at = 0, max = 0, peak = -1;
  const decoder = new AudioDecoder({
    output(data) {
      try {
        for (const v of plane(data, 0)) { if (Math.abs(v) > max) { max = Math.abs(v); peak = at; } at++; }
      } finally { data.close(); }
    }, error: e => { failure = e; }
  });
  try {
    decoder.configure({ ...config, description: asc });
    for (const chunk of chunks) decoder.decode(chunk);
    await decoder.flush();
  } finally { if (decoder.state !== 'closed') decoder.close(); }
  check(!failure && max > 0.1 && peak >= impulse && peak - impulse <= 4096, 'cannot establish AAC encoder priming.');
  return peak - impulse;
}

export async function prepareExact(file: File, intervals: readonly Segment[], durationUs: number) {
  const index = await readExportIndex(file, durationUs), { v, a } = index;
  const entry = one(boxes(v.stsd, 16), 'avc1').slice(), avcc = one(boxes(entry, 86), 'avcC').slice(8);
  const codec = 'avc1.' + Array.from(avcc.slice(1, 4), x => x.toString(16).padStart(2, '0')).join('');
  const head = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
  const width = head.getUint16(32), height = head.getUint16(34);
  const frameTicks = v.decode[1], fps = v.scale / frameTicks;
  check(v.decode.every((t, i) => t === i * frameTicks) && fps > 0 && fps <= 60, 'requires constant frame rate up to 60 fps.');
  const total = intervals.reduce((sum, [s, e]) => sum + e - s, 0);
  check(total > 0 && intervals.every(([s, e], i) => s >= 0 && e > s && e <= durationUs && (!i || intervals[i - 1][1] <= s) &&
    [s, e].every(t => Math.abs(t - Math.round(t * fps / 1e6) * 1e6 / fps) <= 0.50001)), 'choose cut endpoints on a video frame boundary.');
  check(v.sizes.every(size => size <= 8 * 1024 * 1024) && a.sizes.every(size => size <= 1024 * 1024),
    'a compressed sample exceeds the bounded reader capacity.');
  const metadata = boxes(entry, 86);
  const color = metadata.get('colr')?.[0];
  if (color && ['nclx', 'nclc'].includes(String.fromCharCode(...color.subarray(8, 12)))) {
    const transfer = new DataView(color.buffer, color.byteOffset, color.byteLength).getUint16(14);
    check(transfer !== 16 && transfer !== 18, 'HDR transfer functions are unsupported.');
  }
  check([66, 77, 88, 100].includes(avcc[1]), 'requires an 8-bit AVC video profile.');
  const audio = sourceAudio(a);
  const ac = { codec: 'mp4a.40.2', sampleRate: a.scale, numberOfChannels: audio.channels, bitrate: 128000 };
  const vc: VideoEncoderConfig = {
    codec, width, height, bitrate: Math.min(50_000_000, Math.max(3_000_000, Math.round(file.size * 8e6 / durationUs))),
    framerate: fps, latencyMode: 'realtime', avc: { format: 'avc' }
  };
  check(typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined',
    'this browser does not provide video and audio encoding.');
  const [videoSupport, audioSupport] = await Promise.all([
    VideoEncoder.isConfigSupported(vc), AudioEncoder.isConfigSupported(ac)
  ]);
  check(videoSupport.supported && audioSupport.supported, 'required H.264/AAC encoder unavailable.');
  return { index, entry, avcc, codec, width, height, frameTicks, total, audio, ac, vc };
}

export type ExactPreparation = Awaited<ReturnType<typeof prepareExact>>;

export async function encodeExact(file: File, intervals: readonly Segment[], prepared: ExactPreparation,
  sink: FileSystemWritableFileStream, hybrid: boolean, progress: (fraction: number) => void, signal: AbortSignal) {
  const { index, entry, avcc, codec, width, height, frameTicks, total, audio, ac, vc } = prepared;
  const { v, a } = index;
  const vout = new OutputTrack(), aout = new OutputTrack();
  const original = hybrid ? vout.addDescription(entry) : 0;
  const priming = await encoderDelay(ac);
  const ftyp = box('ftyp', words([0x69736f6d, 512, 0x69736f6d, 0x69736f32, 0x61766331, 0x6d703431]));
  const mdat = box('mdat', new Uint8Array(8));
  new DataView(mdat.buffer).setUint32(0, 1);
  let position = ftyp.length + mdat.length, pending: Bytes[] = [], pendingSize = 0;
  let copied = 0, encoded = 0, problem: Error | undefined;
  const fail = (e: Error) => { problem = e; };
  function healthy() { signal.throwIfAborted(); if (problem) throw problem; }
  async function drain() {
    healthy();
    if (pending.length) {
      const batch = pending; pending = []; pendingSize = 0;
      await sink.write(new Blob(batch));
    }
  }
  function put(track: OutputTrack, bytes: Bytes, ticks: number, cts: number, key: boolean, desc: number) {
    track.add(bytes.length, position, ticks, cts, key, desc);
    pending.push(bytes); pendingSize += bytes.length; position += bytes.length;
  }
  await sink.write(ftyp); await sink.write(mdat);
  let videoEntry = 0, lastConfig: Bytes | undefined;
  const encoder = new VideoEncoder({
    error: fail, output(chunk, meta) {
      try {
        if (meta?.decoderConfig?.description) {
          const cfg = description(meta.decoderConfig.description);
          if (!lastConfig || !same(lastConfig, cfg)) {
            check(!lastConfig || hybrid, 'video encoder changed configuration during export.');
            const children = boxes(entry, 86); children.delete('avcC'); children.delete('btrt');
            videoEntry = vout.addDescription(box('avc1', entry.slice(8, 86), box('avcC', cfg), ...Array.from(children.values()).flat()));
            lastConfig = cfg;
          }
        }
        const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes);
        const pts = Math.round(chunk.timestamp * v.scale / 1e6);
        put(vout, bytes, frameTicks, pts - vout.ticks + v.origin, chunk.type === 'key', videoEntry); encoded++;
      } catch (e) { fail(e as Error); }
    }
  });
  const frameNumber = (us: number) => Math.round(us * v.scale / 1e6 / frameTicks);
  const bounds = intervals.map(([s,e]) => [frameNumber(s),frameNumber(e)] as const);
  const wantedTicks = bounds.reduce((sum,[first,end]) => sum + (end-first)*frameTicks,0);
  const keyPeriod = Math.max(1, Math.round(2*v.scale/frameTicks));
  const keys = [...v.keys, v.sizes.length];
  let projectUs = 0;
  try {
    encoder.configure(vc);
    if (!hybrid) {
      // Keep decoder references across open GOPs and across the parts being removed.
      // Only presentation frames in a retained interval reach the output encoder.
      let part = 0, expected = bounds[0][0], written = 0;
      const decoder = new VideoDecoder({error: fail, output(frame) {
        try {
          const number = frameNumber(frame.timestamp);
          if (part >= bounds.length || number < bounds[part][0]) return;
          check(number === expected, 'decoded frames did not cover the selection in presentation order.');
          const out = new VideoFrame(frame, {timestamp: usAt(written * frameTicks, v.scale)});
          try { encoder.encode(out, {keyFrame: number === bounds[part][0] || written % keyPeriod === 0}); }
          finally { out.close(); }
          written++; expected++;
          if (expected === bounds[part][1] && ++part < bounds.length) expected = bounds[part][0];
        } catch (err) { fail(err as Error); } finally { frame.close(); }
      }});
      try {
        await checkIdr(file, v, 0);
        decoder.configure({codec, description:avcc, codedWidth:width, codedHeight:height});
        for await (const {i,data} of samples(file,v,0,v.sizes.length)) {
          healthy();
          if (part === bounds.length) break;
          while (decoder.decodeQueueSize + encoder.encodeQueueSize >= 12) { healthy(); await new Promise(r=>setTimeout(r,1)); }
          decoder.decode(new EncodedVideoChunk({type:i===0?'key':'delta', timestamp:usAt(v.decode[i]+v.composition[i]-v.origin,v.scale), data}));
          if (pendingSize >= 2*1024*1024) await drain();
          if (i % 96 === 0) progress(0.8*i/v.sizes.length);
        }
        await decoder.flush(); await encoder.flush(); await drain();
        check(part === bounds.length, 'video ended before the last retained frame.');
      } finally { if (decoder.state !== 'closed') decoder.close(); }
    } else {
      for (const [s, e] of intervals) {
        const ticksBefore = vout.ticks;
        for (let k = 0; k + 1 < keys.length; k++) {
          const first = keys[k], end = keys[k + 1];
          const from = usAt(v.decode[first], v.scale), to = usAt(v.decode[end], v.scale);
          if (to <= s || from >= e) continue;
          healthy();
          await checkIdr(file, v, first);
          const entire = hybrid && from >= s && to <= e;
          let submitted = 0;
          const decoder = entire ? undefined : new VideoDecoder({
            error: fail, output(frame) {
              try {
                if (frame.timestamp < s || frame.timestamp >= e) return;
                const output = new VideoFrame(frame, { timestamp: projectUs + frame.timestamp - s });
                try { encoder.encode(output, { keyFrame: submitted++ === 0 }); } finally { output.close(); }
              } catch (err) { fail(err as Error); } finally { frame.close(); }
            }
          });
          try {
            decoder?.configure({ codec, description: avcc, codedWidth: width, codedHeight: height });
            for await (const { i, data } of samples(file, v, first, end)) {
              const pts = usAt(v.decode[i] + v.composition[i] - v.origin, v.scale);
              check(pts >= from && pts < to, 'requires closed, independently presentable GOPs.');
              if (entire) { put(vout, data, frameTicks, v.composition[i], i === first, original); copied++; }
              else {
                while (decoder!.decodeQueueSize + encoder.encodeQueueSize >= 12) { healthy(); await new Promise(r => setTimeout(r, 1)); }
                decoder!.decode(new EncodedVideoChunk({ type: i === first ? 'key' : 'delta', timestamp: pts, data }));
              }
              if (pendingSize >= 2 * 1024 * 1024) await drain();
            }
            if (decoder) { await decoder.flush(); await encoder.flush(); }
            await drain();
          } finally { if (decoder && decoder.state !== 'closed') decoder.close(); }
          progress(0.8 * vout.ticks / v.scale / (total / 1e6));
        }
        check(vout.ticks - ticksBefore === (e - s) * v.scale / 1e6, 'video does not cover the retained interval.');
        projectUs += e - s;
      }
    }
  } finally { if (encoder.state !== 'closed') encoder.close(); }
  check(vout.ticks === wantedTicks, 'unexpected video frame count.');
  const rate = a.scale;
  const audioEnd = Math.min(a.decode[a.sizes.length] - a.origin,
    Math.round(new DataView(a.elst.buffer,a.elst.byteOffset).getUint32(16) * rate / index.scale));
  const audioIntervals = intervals.map(([s,e]) =>
    [Math.min(audioEnd, Math.round(s*rate/1e6)), Math.min(audioEnd, Math.round(e*rate/1e6))] as const);
  const audioFrames = audioIntervals.reduce((sum,[s,e])=>sum+e-s,0);
  check(audioFrames > 0, 'retained intervals have no audio.');
  let audioDesc = 0, pcmFrames = 0;
  const ae = new AudioEncoder({
    error: fail, output(chunk, meta) {
      try {
        if (meta?.decoderConfig?.description) audioDesc = aout.addDescription(audioEntry(audio.entry, description(meta.decoderConfig.description), audio.channels));
        check(audioDesc === 1, 'AAC encoder changed configuration during export.');
        // A final AAC packet can contain padding. Its MP4 duration ends at the
        // requested sample; packets containing only padded silence are omitted.
        const remaining = priming + audioFrames - aout.ticks;
        if (remaining <= 0) return;
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        put(aout, bytes, Math.min(1024, remaining), 0, false, audioDesc);
      } catch (e) { fail(e as Error); }
    }
  });
  function sendPcm(pcm: Float32Array<ArrayBuffer>, n: number) {
    const input = new AudioData({
      format: 'f32-planar', numberOfChannels: audio.channels, numberOfFrames: n, sampleRate: rate,
      data: pcm, timestamp: usAt(pcmFrames, rate)
    });
    try { ae.encode(input); pcmFrames += n; } finally { input.close(); }
  }
  try {
    ae.configure(ac);
    for (const [firstSample,lastSample] of audioIntervals) {
      if (firstSample === lastSample) continue;
      const framesBefore = pcmFrames;
      const decoder = new AudioDecoder({
        error: fail, output(data) {
          try {
            const at = Math.round(data.timestamp * rate / 1e6);
            const lo = Math.max(0, firstSample - at), hi = Math.min(data.numberOfFrames, lastSample - at);
            if (hi <= lo) return;
            const n = hi - lo, pcm = new Float32Array(audio.channels * n);
            for (let c = 0; c < audio.channels; c++) pcm.set(plane(data, c, lo, n), c * n);
            sendPcm(pcm, n);
          } catch (err) { fail(err as Error); } finally { data.close(); }
        }
      });
      try {
        decoder.configure(audio.config);
        const begin = Math.max(0, lower(a.decode, firstSample + a.origin) - 4);
        const end = lower(a.decode, lastSample + a.origin);
        for await (const { i, data } of samples(file, a, begin, end)) {
          while (decoder.decodeQueueSize + ae.encodeQueueSize >= 24) { healthy(); await new Promise(r => setTimeout(r, 1)); }
          decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: usAt(a.decode[i] - a.origin, rate), data }));
          if (pendingSize >= 256 * 1024) await drain();
          if (i % 256 === 0) progress(0.8 + 0.19 * pcmFrames / (audioFrames));
        }
        await decoder.flush(); healthy();
        check(pcmFrames - framesBefore === lastSample - firstSample, 'audio does not cover the retained interval.');
      } finally { if (decoder.state !== 'closed') decoder.close(); }
    }
    check(pcmFrames === audioFrames, 'decoded audio does not cover the retained intervals.');
    const pad = priming + 1024;
    sendPcm(new Float32Array(pad * audio.channels), pad);
    await ae.flush(); await drain();
  } finally { if (ae.state !== 'closed') ae.close(); }
  check(aout.ticks >= priming + audioFrames, 'AAC encoder returned insufficient audio.');
  const movieTicks = Math.round(wantedTicks * index.scale / v.scale);
  const moov = box('moov', field(index.mvhd, 24, movieTicks), vout.build(v, movieTicks, v.origin), aout.build(a, Math.min(movieTicks, Math.round(audioFrames * index.scale / rate)), priming));
  const mediaBytes = position - ftyp.length;
  await sink.write(moov);
  new DataView(mdat.buffer).setBigUint64(8, BigInt(mediaBytes));
  await sink.seek(ftyp.length); await sink.write(mdat); healthy();
  return { bytes: position + moov.length, copied, encoded, priming, videoDescriptions: vout.entries.length };
}
