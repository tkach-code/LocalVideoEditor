self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function localSlice(client, path, request) {
  const {port1, port2} = new MessageChannel();
  try {
    return await new Promise(resolve => {
      const timer = setTimeout(() => resolve(null), 3000);
      port1.onmessage = event => {
        clearTimeout(timer);
        resolve(event.data);
      };
      client.postMessage({type:'preview-file', path, method:request.method, range:request.headers.get('Range')}, [port2]);
    });
  } finally { port1.close(); }
}

async function serve(event, path) {
  const client = event.clientId && await self.clients.get(event.clientId);
  const file = client && await localSlice(client, path, event.request);
  if (!file) return new Response(null, {status:404});
  const headers = {'Accept-Ranges':'bytes','Content-Type':'video/mp4','Cache-Control':'no-store'};
  if (event.request.method === 'HEAD') {
    headers['Content-Length'] = String(file.size);
    return new Response(null, {headers});
  }
  // The range-only transport rejects unbounded reads.
  const range = file.range;
  if (!range) return new Response(null, {status:416, headers:{'Content-Range':'bytes */'+file.size}});
  const [start, end] = range;
  headers['Content-Range'] = 'bytes '+start+'-'+end+'/'+file.size;
  headers['Content-Length'] = String(end-start+1);
  return new Response(file.body, {status:206,headers});
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin && url.pathname.startsWith('/preview-media/') &&
      ['GET','HEAD'].includes(event.request.method)) event.respondWith(serve(event,url.pathname));
});
