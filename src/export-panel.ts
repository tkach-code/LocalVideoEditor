import { button, element } from './dom.js';
import type { ExportPlan } from './export.js';
import type { PlanResponse } from './export-worker.js';
import { openEmptyOutput } from './export-output.js';
import type { Timeline } from './timeline.js';

interface Editor {
  sourceForExport(): File | undefined;
  sourceDuration(): number | undefined;
  timeline(): Timeline;
  clock(time: number): string;
}

export function createExportPanel(editor: Editor) {
  const pickerWindow = window as Window & {showSaveFilePicker?: (options: object) => Promise<FileSystemFileHandle>};
  let exportWorker: Worker | undefined;
  let exportJob: AbortController | undefined;
  let review: { mode: 'fast'; plan: ExportPlan } | { mode: 'exact' } | undefined;
  const exportMode = element<HTMLSelectElement>('exportMode');
  let writing = false;

  function exportAvailability() {
    const verified = !!editor.sourceForExport();
    button('export').disabled = !verified || !editor.timeline().length || !!exportJob;
    exportMode.disabled = writing;
    button('export').title = !verified ? 'Verify the source to export an MP4.' : '';
  }
  function discardReview() {
    exportWorker?.terminate();
    exportWorker = undefined;
    review = undefined;
    button('writeExport').hidden = true;
  }

  function cancelExport() {
    discardReview();
    exportJob?.abort();
    if (writing) {
      element('exportStatus').textContent = 'Cancelling export…';
    } else {
      exportJob = undefined;
      element('exportPanel').hidden = true;
    }
    exportAvailability();
  }
  function finishExport(message: string) {
    discardReview();
    writing = false;
    exportJob = undefined;
    button('cancelExport').textContent = 'Dismiss';
    element('exportStatus').textContent = message;
    exportAvailability();
  }
  exportMode.onchange = cancelExport;
  button('cancelExport').onclick = cancelExport;
  function startExactReview(file: File, durationUs: number, reason = '') {
    element('exportStatus').textContent = 'Checking exact cut boundaries and available encoders…';
    const worker = new Worker(new URL('./exact-worker.js', import.meta.url), {type:'module'});
    exportWorker = worker;
    worker.onmessage = ({data}) => {
      if (worker !== exportWorker) return;
      if (!data.ready) { finishExport(data.error || 'Could not plan exact export.'); return; }
      review = { mode: 'exact' };
      element('exportStatus').textContent = reason + 'Exact output duration ' + editor.clock(editor.timeline().length) +
        '. Video frames and audio from the retained intervals will be re-encoded.';
      button('writeExport').hidden = false;
    };
    worker.onerror = () => { if (worker === exportWorker) finishExport('Could not prepare exact export.'); };
    worker.postMessage({type:'prepare', file, intervals:editor.timeline().segments, durationUs});
  }
  button('export').onclick = () => {
    const file = editor.sourceForExport();
    const durationUs = editor.sourceDuration();
    const timeline = editor.timeline();
    if (!file || durationUs === undefined || !timeline.length || exportJob) return;
    element('exportPanel').hidden = false;
    element('exportChanges').replaceChildren();
    button('cancelExport').textContent = 'Cancel export';
    if (!pickerWindow.showSaveFilePicker) {
      finishExport('Saving a standalone MP4 requires a browser with a local save picker.');
      return;
    }
    exportJob = new AbortController();
    exportAvailability();
    if (exportMode.value === 'exact') {
      startExactReview(file, durationUs);
      return;
    }
    element('exportStatus').textContent = 'Checking packet boundaries…';
    const worker = new Worker(new URL('./export-worker.js', import.meta.url), {type:'module'});
    exportWorker = worker;
    const requestedDuration = timeline.length;
    worker.onmessage = ({data}: MessageEvent<PlanResponse>) => {
      if (worker !== exportWorker) return;
      worker.terminate();
      exportWorker = undefined;
      if ('error' in data) {
        if (data.requiresExact) {
          exportMode.value = 'exact';
          startExactReview(file, durationUs, 'This cut cannot use packet copy. ');
        } else finishExport(data.error || 'Could not plan export.');
        return;
      }
      const exportPlan = data.plan;
      review = { mode: 'fast', plan: exportPlan };
      const seconds = (us: number) => String(us / 1e6) + ' s';
      for (const {requested:[a,b],retained} of exportPlan.adjustments) {
        if (retained && a === retained[0] && b === retained[1]) continue;
        const row = document.createElement('li');
        row.textContent = 'Requested ' + seconds(a) + ' to ' + seconds(b) + '. ' +
          (retained ? 'Export keeps ' + seconds(retained[0]) + ' to ' + seconds(retained[1]) + '.' : 'This whole interval will be omitted.');
        element('exportChanges').append(row);
      }
      element('exportStatus').textContent = 'Output duration ' + seconds(exportPlan.outputUs) +
        '. Extra footage removed for packet alignment: ' + seconds(requestedDuration - exportPlan.outputUs) + '. Choose a new output file.';
      button('writeExport').hidden = false;
    };
    worker.onerror = () => {
      if (worker !== exportWorker) return;
      finishExport('Could not inspect the export sample tables.');
    };
    worker.postMessage({file,segments:timeline.segments,duration: durationUs});
  };
  button('writeExport').onclick = async () => {
    const job = exportJob, accepted = review, file = editor.sourceForExport();
    if (!job || !accepted || !file || writing || !pickerWindow.showSaveFilePicker) return;
    writing = true;
    exportAvailability();
    button('writeExport').hidden = true;
    try {
      const handle = await pickerWindow.showSaveFilePicker({suggestedName:file.name.replace(/\.mp4$/i,'')+'-edited.mp4',
        types:[{description:'MP4 video',accept:{'video/mp4':['.mp4']}}]});
      job.signal.throwIfAborted();
      if (accepted.mode === 'exact') {
        const worker = exportWorker;
        if (!worker) throw Error('Exact export plan expired.');
        exportWorker = undefined;
        const abort = () => worker.postMessage({type:'cancel'});
        try {
          const bytes = await new Promise<number>((resolve,reject) => {
            worker.onmessage = ({data}) => {
              if (data.error) reject(Error(data.error));
              else if (data.result) resolve(data.result.bytes);
              else if (!job.signal.aborted) element('exportStatus').textContent = 'Encoding exact MP4… ' + data.percent + '%';
            };
            worker.onerror = () => reject(Error('The exact export worker stopped.'));
            job.signal.addEventListener('abort',abort,{once:true});
            element('exportStatus').textContent = 'Preparing exact export…';
            worker.postMessage({type:'write',handle,hybrid:false});
          });
          finishExport('Exact MP4 saved. ' + bytes.toLocaleString() + ' bytes.');
        } finally {
          job.signal.removeEventListener('abort',abort);
          worker.terminate();
        }
        return;
      }
      const { plan } = accepted;
      const {writeExport} = await import('./export.js');
      job.signal.throwIfAborted();
      const sink = (await openEmptyOutput(handle, job.signal)).getWriter();
      let last = -1;
      await writeExport(file,plan,sink,job.signal,bytes => {
        const percent = Math.floor(bytes / plan.bytes * 100);
        if (last !== percent) element('exportStatus').textContent = 'Writing MP4… ' + percent + '%';
        last = percent;
      });
      finishExport('MP4 saved. ' + plan.bytes.toLocaleString() + ' bytes.');
    } catch (error) {
      finishExport(job.signal.aborted || (error instanceof DOMException && error.name === 'AbortError')
        ? 'Export cancelled.' : 'Export failed. ' + String(error));
    }
  };

  return { cancelExport, exportAvailability };
}
