(function(g){"use strict";
 const database="tally-iphone-notification-previews-v1", store="settings", key="bills";
 const generic="You have a budget reminder. Tap to review it in Tally.";
 const bills="/?view=upcoming-bills#upcoming-bills",timing="/?view=cash-flow#between-paychecks";
 async function access(write, value){
  const db=await new Promise((resolve,reject)=>{
   const req=g.indexedDB.open(database,1);
   req.onupgradeneeded=()=>req.result.createObjectStore(store);
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
  });
  try{return await new Promise((resolve,reject)=>{
   const tx=db.transaction(store,write?"readwrite":"readonly"), s=tx.objectStore(store);
   const op=write?s.put(value,key):s.get(key);
   tx.oncomplete=()=>resolve(op.result);
   tx.onabort=tx.onerror=()=>reject(tx.error||op.error);
  });}finally{db.close();}
 }
 function namesCopy(row){
  const names=row.names.slice(0,2).map(s=>s.length>45?s.slice(0,44)+"…":s);
  const plus=row.names.length-names.length;
  const date=new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",timeZone:"UTC"}).format(row.due);
  return "Due "+date+": "+names.join(", ")+(plus?" + "+plus+" more":"")+".";
 }
 // If a generic server push arrives outside its usual delivery window, do
 // not guess what it was for. Never put an amount in the notification.
 function notification(rows,now=Date.now()){
  const row=Array.isArray(rows)&&rows.find(x=>x.at<=now&&x.at>now-2*3600000);
  if(!row)return {body:generic,url:bills};
  const named=Array.isArray(row.names)&&row.names.length&&Number.isFinite(row.due);
  const payment=named?namesCopy(row):row.payment?"You have a payment reminder.":"";
  const digest=row.digest?(Number.isSafeInteger(row.upcoming)&&row.upcoming>=0?
   (row.upcoming===0?"No scheduled payments this week.":row.upcoming+" scheduled payment"+(row.upcoming===1?"":"s")+" this week."):
   "Your weekly budget check-in is ready."):"";
  const paycheck=row.paycheck?"Possible gap before payday. Check your planned cash flow.":"";
  return {body:[paycheck,digest,payment].filter(Boolean).join(" ")||generic,url:row.paycheck?timing:bills};
 }
 g.TallyAlertPreview={replace:rows=>access(true,rows),read:()=>access(false),notification,body:(...args)=>notification(...args).body,generic};
})(globalThis);
