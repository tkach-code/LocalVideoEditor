import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';

const modules = [
  'dom', 'editor', 'exact-export', 'exact-worker', 'export', 'export-output',
  'export-panel', 'export-worker', 'inspect-worker', 'mp4', 'preview-range',
  'preview-source', 'source-digest', 'timeline', 'visual-timeline'
];
const routes = new Map([
  ['/', ['index.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']],
  ['/preview-worker.js', ['preview-worker.js', 'text/javascript']]
]);
for (const name of modules) {
  const file = 'dist/' + name + '.js';
  routes.set('/' + file, [file, 'text/javascript']);
}
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
createServer(async (req, res) => {
  const route = routes.get(req.url);
  if (!route || req.method !== 'GET') { res.writeHead(404).end(); return; }
  try {
    const bytes = await readFile(new URL(route[0], import.meta.url));
    res.writeHead(200, {'Content-Type': route[1] + '; charset=utf-8', 'Cache-Control':'no-store'}).end(bytes);
  } catch { res.writeHead(500).end('Build the editor with npm run build.'); }
}).listen(port, host, () => console.log('Editor: http://' + host + ':' + port));
