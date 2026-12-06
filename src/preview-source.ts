import {byteRange} from './preview-range.js';

const files = new Map<string, {
  file: File;
  stats: {requests: number; bytesOffered: number; largestResponse: number; furthestByte: number; unboundedRequests: number};
}>();
let registration: Promise<void> | undefined;

async function controlPage() {
  await navigator.serviceWorker.register('/preview-worker.js', {type: 'module'});
  await navigator.serviceWorker.ready;
  if (navigator.serviceWorker.controller) return;
  await new Promise<void>((resolve, reject) => {
    const changed = () => {
      if (!navigator.serviceWorker.controller) return;
      clearTimeout(timer);
      navigator.serviceWorker.removeEventListener('controllerchange', changed);
      resolve();
    };
    const timer = setTimeout(() => {
      navigator.serviceWorker.removeEventListener('controllerchange', changed);
      reject(new Error('The local range reader could not take control of this page.'));
    }, 5000);
    navigator.serviceWorker.addEventListener('controllerchange', changed);
    changed();
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', event => {
    if (event.source !== navigator.serviceWorker.controller || event.data?.type !== 'preview-file') return;
    const port = event.ports[0];
    if (!port) return;
    const entry = files.get(event.data.path);
    if (!entry) {
      port.postMessage(null);
    } else {
      const {file, stats} = entry;
      const range = byteRange(event.data.range, file.size);
      let body;
      if (event.data.method === 'GET') {
        stats.requests++;
        if (range) {
          const [start, end] = range;
          body = file.slice(start, end + 1);
          stats.bytesOffered += body.size;
          stats.largestResponse = Math.max(stats.largestResponse, body.size);
          stats.furthestByte = Math.max(stats.furthestByte, end);
        } else if (!event.data.range) stats.unboundedRequests++;
      }
      port.postMessage({size: file.size, range, body});
    }
    port.close();
  });
}

export async function openPreview(file: File) {
  if (!('serviceWorker' in navigator)) throw new Error('Local range preview requires service workers.');
  registration ??= controlPage().catch(error => { registration = undefined; throw error; });
  await registration;
  const path = '/preview-media/' + crypto.randomUUID();
  files.set(path, {file, stats: {requests: 0, bytesOffered: 0, largestResponse: 0, furthestByte: 0, unboundedRequests: 0}});
  return path;
}

export function closePreview(url: string) {
  const entry = files.get(url);
  if (!entry) return;
  files.delete(url);
  performance.clearMarks('cutroom:range-preview');
  performance.mark('cutroom:range-preview', {detail: entry.stats});
}
