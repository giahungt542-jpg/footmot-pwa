// FOOTMOT PWA cache - v35 includes Manager Career tactics and scouting.
const C='footmot-v35';
const SHELL=[
  './',
  'index.html',
  'footmot-data.json',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'footmot-sync.js',
  'ai/ai-season-history.js',
  'ai/ai-operations-core.js',
  'ai/ai-world-events.js',
  'ai/ai-world-form-analysis.js',
  'ai/ai-world-intelligence.js',
  'ai/ai-world-news.js',
  'ai/ai-world-news-storage.js',
  'ai/ai-assistant-context.js',
  'ai/ai-analytics-engine.js',
  'ai/ai-scout-tactical-analyst.js',
  'ai/ai-match-integrity.js',
  'ai/ai-match-event-engine.js',
  'ai/ai-squad-match-engine.js',
  'ai/ai-roster-depth.js',
  'ai/ai-manager-career-finance.js',
  'ai/ai-manager-career-market.js',
  'ai/ai-manager-career-stats.js',
  'ai/ai-manager-career-tactics.js',
  'ai/ai-manager-career-youth.js',
  'ai/ai-manager-career-world.js',
  'ai/ai-manager-career.js',
  'ai/ai-manager-career-fixtures.js',
  'ai/ai-manager-career-competitions.js',
  'ai/ai-manager-career-season.js',
  'ai/ai-operations-tasks.js',
  'ai/ai-operations-ui.js'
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
    let response;
    try{
      response=await fetch(request);
    }catch(error){
      const cached=await caches.match(request,{ignoreSearch:true});
      if(cached) return cached;
      throw error;
    }

    // A cache quota or storage error must never turn a successful network
    // response into a failed application request.
    if(response.ok){
      try{
        const cache=await caches.open(C);
        await cache.put(request,response.clone());
      }catch(cacheError){
        console.warn('FOOTMOT offline cache update failed:',cacheError);
      }
    }
    return response;
  })());
});
