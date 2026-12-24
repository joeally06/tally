"use strict";
(()=>{
 const origin=self.location.origin, manifestURL=origin+"/phone-release.json";
 const stateCache="tally-phone-auto-state-v1", statePath=origin+"/__tally_phone_auto_state_v1";
 const prefix="tally-phone-auto-release-";
 let queue=Promise.resolve();
 const serialize=fn=>{const work=queue.then(fn);queue=work.catch(()=>{});return work;};
 function validRelease(m){
  if(!m||!Number.isSafeInteger(m.build)||m.build<1||!/^Tally [1-9][0-9]{0,5}\.(?:0|[1-9][0-9]{0,5})$/.test(m.name)||
    typeof m.shell!=="string"||m.shell.length>250000||!m.shell.includes('name="tally-phone-release"')||
    !Array.isArray(m.assets)||m.assets.length<3||m.assets.length>64)throw Error("Invalid release.");
  const paths=new Set();
  for(const a of m.assets){
   if(!a||typeof a.path!=="string"||typeof a.sha256!=="string"||!/^[a-f0-9]{64}$/.test(a.sha256)||
    (a.path!=="/"&&!/^\/[a-z0-9.-]+\.(?:js|css|png|webmanifest)(?:\?v=[a-zA-Z0-9_-]+)?$/.test(a.path))||paths.has(a.path))throw Error("Invalid asset list.");
   paths.add(a.path);
  }
  if(!paths.has("/")||!m.assets.some(a=>a.path.startsWith("/app.js?")))throw Error("Incomplete release.");
  return m;
 }
 async function read(){
  const hit=await (await caches.open(stateCache)).match(statePath);
  if(!hit)return {active:null,previous:null};
  return await hit.json();
 }
 async function write(s){
  await (await caches.open(stateCache)).put(statePath,new Response(JSON.stringify(s),{headers:{"Content-Type":"application/json"}}));
 }
 async function manifest(){
  const r=await fetch(manifestURL,{cache:"no-store",credentials:"same-origin",redirect:"error"});
  if(!r.ok||r.redirected)throw Error("Release unavailable.");
  return validRelease(await r.json());
 }
 const hexDigest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");
 async function cacheRelease(m,id){
  const name=prefix+id,temp=await caches.open(name);
  try{
   for(const a of m.assets){
    const url=origin+a.path;
    const hit=await temp.match(url);
    if(hit&&await hexDigest(await hit.arrayBuffer())===a.sha256)continue;
    // Package the exact document rather than caching markup changed by hosting.
    const res=a.path==="/"
     ?new Response(m.shell,{headers:{"Content-Type":"text/html; charset=utf-8"}})
     :await fetch(origin+new URL(url).pathname,{cache:"no-store",credentials:"same-origin",redirect:"error"});
    if(!res.ok||res.redirected)throw Error("Couldn’t download the complete update.");
    if(await hexDigest(await res.clone().arrayBuffer())!==a.sha256)throw Error("Update files don’t match this release.");
    await temp.put(url,res);
   }
  }catch(error){await caches.delete(name);throw error;}
 }
 async function refresh(){
  const m=await manifest(),s=await read();
  const id=m.build+"-"+await hexDigest(new TextEncoder().encode(JSON.stringify(m.assets)));
  if(s.active?.id===id||s.active?.build>m.build)return;
  await cacheRelease(m,id);
  const {shell,...active}=m;
  await write({active:{...active,id},previous:s.active});
  if(s.previous?.id&&s.previous.id!==id)await caches.delete(prefix+s.previous.id).catch(()=>{});
 }
 async function cached(path){
  const s=await read().catch(()=>({}));
  for(const m of [s.active,s.previous]){
   if(!m?.assets?.some(a=>a.path===path))continue;
   const hit=await (await caches.open(prefix+m.id)).match(origin+path);
   if(hit)return hit;
  }
  // Retain the previous static app if the first refresh was interrupted.
  return await caches.match(origin+path);
 }
 self.addEventListener("install",event=>event.waitUntil(serialize(refresh).catch(()=>{})));
 self.addEventListener("fetch",event=>{
  const req=event.request,u=new URL(req.url);
  if(req.method!=="GET"||u.origin!==origin)return;
  const nav=req.mode==="navigate"&&(u.pathname==="/"||u.pathname==="/index.html");
  if(!nav&&!/^\/[a-z0-9.-]+\.(?:js|css|png|webmanifest)$/.test(u.pathname))return;
  if(nav){
   // No opt-in, no reload while editing: online launches use the hosted release.
   event.waitUntil(serialize(refresh).catch(()=>{}));
   event.respondWith((async()=>{
    try{return await fetch(req,{cache:"no-cache"});}
    catch(error){const hit=await cached("/");if(hit)return hit;throw error;}
   })());
   return;
  }
  const path=u.pathname+u.search;
  event.respondWith((async()=>{
   // Use only an exact URL match. New versions give changed assets new URLs.
   const hit=await cached(path);
   return hit||fetch(req);
  })());
 });
})();
