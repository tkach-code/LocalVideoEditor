export type Segment = readonly [number, number];
export type Cut = readonly [number, number];

export interface SegmentChange {
  index: number;
  removedCount: number;
  insertedCount: number;
}

export function duration(segments: readonly Segment[]): number {
  return segments.reduce((sum, [start, end]) => sum + end - start, 0);
}

export class Timeline {
  private parts: Segment[];
  private starts: number[] = [];
  private edits: { cut: Cut; index: number; inserted: number; removed: Segment[] }[] = [];
  length = 0;

  constructor(segments: readonly Segment[]) {
    for (const [start, end] of segments) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start)
        throw new Error('Invalid source interval.');
    }
    this.parts = segments.map(([a, b]) => [a, b]);
    this.index();
  }

  private index() {
    this.length = 0;
    this.starts = this.parts.map(([a, b]) => {
      const offset = this.length;
      this.length += b - a;
      return offset;
    });
  }

  get segments(): readonly Segment[] { return this.parts; }
  get history(): readonly Cut[] { return this.edits.map(edit => edit.cut); }
  get lastCut(): Cut | undefined { return this.edits.at(-1)?.cut; }
  get canUndo() { return this.edits.length > 0; }

  locate(time: number) {
    if (!Number.isSafeInteger(time) || time < 0 || time >= this.length) return null;
    let low = 0, high = this.starts.length;
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (this.starts[mid] <= time) low = mid;
      else high = mid;
    }
    const [start, end] = this.parts[low];
    return { source: start + time - this.starts[low], start, end, projectStart: this.starts[low], index: low };
  }

  cut(start: number, end: number): SegmentChange {
    const first = this.locate(start), last = this.locate(end - 1);
    if (!Number.isSafeInteger(end) || !first || !last || start >= end) throw new Error('Select a nonempty interval inside the timeline.');
    const kept: Segment[] = [];
    if (first.source > first.start) kept.push([first.start, first.source]);
    if (last.source + 1 < last.end) kept.push([last.source + 1, last.end]);
    const removed = this.parts.splice(first.index, last.index - first.index + 1, ...kept);
    this.edits.push({cut: [start, end], index: first.index, inserted: kept.length, removed});
    this.index();
    return {index: first.index, removedCount: removed.length, insertedCount: kept.length};
  }

  undo(): SegmentChange | undefined {
    const edit = this.edits.pop();
    if (!edit) return;
    this.parts = [...this.parts.slice(0, edit.index), ...edit.removed,
      ...this.parts.slice(edit.index + edit.inserted)];
    this.index();
    return {index: edit.index, removedCount: edit.inserted, insertedCount: edit.removed.length};
  }
}

export interface Source {
  name: string;
  size: number;
  durationUs: number;
  fingerprint: string;
  blockDigestV1?: string;
  retrusted?: true;
}

export function openProject(text: string): {source: Source; timeline: Timeline} {
  const project = JSON.parse(text);
  const s = project?.source;
  if (project?.version !== 1 || !s || typeof s.name !== 'string' ||
      !Number.isSafeInteger(s.size) || s.size <= 0 ||
      !Number.isSafeInteger(s.durationUs) || s.durationUs <= 0 ||
      typeof s.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(s.fingerprint) ||
      (s.blockDigestV1 !== undefined && (typeof s.blockDigestV1 !== 'string' || !/^[a-f0-9]{64}$/.test(s.blockDigestV1))) ||
      (s.retrusted !== undefined && s.retrusted !== true) || !Array.isArray(project.cuts)) throw new Error('Invalid or unsupported project file.');
  const timeline = new Timeline([[0, s.durationUs]]);
  for (const pair of project.cuts) {
    if (!Array.isArray(pair) || pair.length !== 2) throw new Error('Invalid saved cut.');
    timeline.cut(pair[0], pair[1]);
  }
  return {source: s, timeline};
}

export function saveProject(source: Source, timeline: Timeline) {
  return JSON.stringify({version: 1, source, cuts: timeline.history}, null, 2);
}

