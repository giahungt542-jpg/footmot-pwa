// FOOTMOT PWA cache - v3 registers and caches the installable app shell.
const C='footmot-v3';
const SHELL=[
  './',
  'index.html',
  'footmot-data.json',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'ai/ai-operations-core.js',
  'ai/ai-world-events.js',
  'ai/ai-world-news.js',
  'ai/ai-assistant-context.js',
  'ai/ai-analytics-engine.js',
  'ai/ai-scout-tactical-analyst.js',
  'ai/ai-match-integrity.js',
  'ai/ai-operations-tasks.js',
  'ai/ai-operations-ui.js',
  'footmot-sync.js'
];

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(C);
    await cache.addAll(SHELL);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()){
    if(key.startsWith('footmot-')&&key!==C) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET') return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin) return;

  event.respondWith((async()=>{
    try{
      const response=await fetch(request);
      if(response.ok){
        const cache=await caches.open(C);
        await cache.put(request,response.clone());
      }
      return response;
    }catch(error){
      const cached=await caches.match(request,{ignoreSearch:true});
      if(cached) return cached;
      throw error;
    }
  })());
});
