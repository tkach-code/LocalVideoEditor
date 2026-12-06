import { openEmptyOutput } from './export-output.js';
import { encodeExact, prepareExact, type ExactPreparation } from './exact-export.js';
import type { Segment } from './timeline.js';

type Request =
  | { type: 'prepare'; file: File; intervals: Segment[]; durationUs: number }
  | { type: 'write'; handle: FileSystemFileHandle; hybrid: boolean }
  | { type: 'cancel' };

const controller = new AbortController();
let plan: { media: ExactPreparation; file: File; intervals: Segment[] } | undefined;

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  if (data.type === 'cancel') {
    controller.abort();
    return;
  }
  let sink: FileSystemWritableFileStream | undefined;
  try {
    controller.signal.throwIfAborted();
    if (data.type === 'prepare') {
      const media = await prepareExact(data.file, data.intervals, data.durationUs);
      plan = { media, file: data.file, intervals: data.intervals };
      self.postMessage({ ready: true });
      return;
    }
    if (!plan) throw Error('Exact export plan expired.');
    const { file, intervals, media } = plan;
    plan = undefined;
    sink = await openEmptyOutput(data.handle, controller.signal);
    let last = -1;
    const result = await encodeExact(file, intervals, media, sink, data.hybrid, fraction => {
      const percent = Math.min(99, Math.floor(fraction * 100));
      if (percent !== last) self.postMessage({ percent });
      last = percent;
    }, controller.signal);
    controller.signal.throwIfAborted();
    await sink.close();
    self.postMessage({ result });
  } catch (error) {
    await sink?.abort(error).catch(() => {});
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
