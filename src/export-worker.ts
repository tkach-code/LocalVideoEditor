import { ExactExportRequired, planExport, type ExportPlan } from './export.js';
import type { Segment } from './timeline.js';

export type PlanResponse =
  | { plan: ExportPlan }
  | { error: string; requiresExact: boolean };

self.onmessage = async ({ data }: MessageEvent<{ file: File; segments: Segment[]; duration: number }>) => {
  try {
    const plan = await planExport(data.file, data.segments, data.duration);
    self.postMessage({ plan } satisfies PlanResponse, { transfer: [plan.moov.buffer, plan.ftyp.buffer, plan.mdat.buffer] });
  } catch (error) {
    self.postMessage({
      error: error instanceof Error ? error.message : String(error),
      requiresExact: error instanceof ExactExportRequired
    } satisfies PlanResponse);
  }
};
