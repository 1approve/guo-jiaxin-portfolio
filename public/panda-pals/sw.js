'use strict';
// The release hash and URL list are inserted by build-offline.py.
const CACHE = 'panda-pals-offline-4c0ba399a86624f7a';
const PREFIX = 'panda-pals-offline-';
const FILES = ["./", "offline.js", "manifest.webmanifest", "icon-192.png", "icon-512.png"];
const ROOT = new URL('./', self.location).href;
const urls = FILES.map(path => new URL(path, ROOT).href);
const MARKER = new URL('__offline_complete__', ROOT).href;
const known = new Set(urls);
let completed = 0;
let repairing;

async function broadcast(data) {
  const clients = await self.clients.matchAll({includeUncontrolled:true, type:'window'});
  for (const client of clients) client.postMessage({app:'panda-offline', ...data});
}
async function status() {
  const cache = await caches.open(CACHE);
  const marker = await cache.match(MARKER);
  const keys = new Set((await cache.keys()).map(key => key.url));
  const saved = urls.filter(url => keys.has(url)).length;
  return {ready:!!marker && saved===urls.length, saved, total:urls.length};
}
async function download() {
  const cache = await caches.open(CACHE);
  completed = 0;
  let next = 0;
  await broadcast({state:'saving',saved:0,total:urls.length});
  async function lane() {
    while(next < urls.length) {
      const url = urls[next++];
      if(!(await cache.match(url))) {
        const response = await fetch(new Request(url, {cache:'reload',credentials:'same-origin'}));
        if(!response.ok || response.redirected) throw Error('Download failed');
        const type = response.headers.get('Content-Type') || '';
        if(url===ROOT) {
          const content = await response.clone().text();
          if(!content.includes('id="offlineStatus"')) throw Error('Unexpected page');
        } else if(!url.endsWith('.html') && type.includes('text/html')) throw Error('Unexpected resource');
        await cache.put(url,response);
      }
      completed++;
      await broadcast({state:'saving',saved:completed,total:urls.length});
    }
  }
  // Await every lane before writing the completion record or reporting failure.
  const results = await Promise.allSettled(Array.from({length:4}, lane));
  if(results.some(result=>result.status==='rejected')) throw Error('Incomplete download');
  await cache.put(MARKER,new Response('complete'));
}
self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    try {
      await download();
      await self.skipWaiting();
    } catch(error) {
      await broadcast({state:'error'});
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    if(!(await status()).ready) throw Error('Incomplete offline cache');
    await self.clients.claim();
    for(const key of await caches.keys()) {
      if(key.startsWith(PREFIX) && key!==CACHE) await caches.delete(key);
    }
    await broadcast({state:'ready',...(await status())});
  })());
});
self.addEventListener('message', event => {
  if(event.data?.type==='OFFLINE_REPAIR') {
    if(!repairing) repairing=(async()=>{
      try {
        await download();
        await broadcast({state:'ready',...(await status())});
      } catch {
        await broadcast({state:'error'});
      } finally { repairing=null; }
    })();
    event.waitUntil(repairing);
  }
  if(event.data?.type==='OFFLINE_STATUS') {
    event.waitUntil((async()=>{
      event.ports[0]?.postMessage(await status());
    })());
  }
});
async function fromCache(request) {
  const url = new URL(request.url);
  if(url.origin!==self.location.origin || request.method!=='GET') return fetch(request);
  // Query parameters and fragments do not select a different pavilion document.
  const key = request.mode==='navigate' && (url.pathname===new URL(ROOT).pathname || url.pathname===new URL('index.html',ROOT).pathname)
    ? ROOT : url.origin+url.pathname;
  if(known.has(key)) {
    const cached = await (await caches.open(CACHE)).match(key);
    if(cached) return cached;
  }
  return fetch(request);
}
self.addEventListener('fetch', event => {
  if(event.request.method==='GET' && new URL(event.request.url).origin===self.location.origin) {
    event.respondWith(fromCache(event.request));
  }
});
