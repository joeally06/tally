"use strict";
importScripts("/alert-preview.js?v=3");
importScripts("/offline-shell.js");
// Online app launches follow the current release automatically.
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
const OPEN="/?view=upcoming-bills#upcoming-bills";
const CASH_FLOW="/?view=cash-flow#between-paychecks";
self.addEventListener("push",event=>{
 event.waitUntil((async()=>{
  let test=false;
  try{test=event.data?.json()?.test===true;}catch{}
  let body=test?"This is a test from Tally. No bills or reminder settings changed.":TallyAlertPreview.generic,url=OPEN;
  if(!test)try{
   const rows=await Promise.race([TallyAlertPreview.read(),new Promise(resolve=>setTimeout(()=>resolve(null),500))]);
   ({body,url}=TallyAlertPreview.notification(rows));
  }catch{}
  await self.registration.showNotification(test?"Tally test notification":"Tally",{
  body,
  tag:test?"tally-test":"tally-bill-reminder",icon:"/icon.png",data:{url}
  });
 })());
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL(event.notification.data?.url===CASH_FLOW?CASH_FLOW:OPEN,self.location.origin);
  for(const c of await self.clients.matchAll({type:"window",includeUncontrolled:true})){
   if(new URL(c.url).origin===url.origin){
    try{const tab=await c.navigate(url.href);if(tab){await tab.focus();return;}}catch{}
   }
  }
  await self.clients.openWindow(url.href);
 })());
});
