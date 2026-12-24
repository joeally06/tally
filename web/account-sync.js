((g)=>{
"use strict";
// What follows your Google account: What-If budgets, spending history and the welcome
// name are merged here. cloud-ui.js uses get() and put() for the budget connections.
const whatIfKey="tally-what-if-budgets-v1", welcomeKey="lewis-budget-welcome-v1", introKey="tally-main-quickstart-v1";
const items=["what-if","spending:personal","spending:household","profile"];
const canonical=v=>v===null||typeof v!=="object"?JSON.stringify(v)??"null":Array.isArray(v)?"["+v.map(canonical).join(",")+"]":
 "{"+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
// A short fingerprint of an entry as last synced, to tell which side changed it.
function print(value){
 const text=canonical(value);
 let a=0x811c9dc5,b=0x01000193;
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,0x01000193);b=Math.imul(b^c,0x5bd1e995);}
 return (a>>>0).toString(36)+"."+(b>>>0).toString(36)+"."+text.length;
}
const newId=()=>Array.from(g.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
// Looking at another year of a What-If is not an edit.
const entryPrint=(name,e)=>print(name==="what-if"?{...e,book:{...e.book,active:undefined}}:e);

function baseOf(name,content){
 if(name==="profile")return {name:content.name,enabled:content.enabled,intro:content.intro};
 return {enabled:content.enabled,ids:Object.fromEntries(content.entries.map(e=>[e.id,entryPrint(name,e)]))};
}
const same=(a,b)=>canonical(a)===canonical(b);

// Three-way merge. `base` is what this device last saw on the server, or null.
function merge(name,base,local,remote){
 if(name==="profile"){
  const pick=k=>local[k]==null||(base?local[k]===base[k]:remote[k]!=null)?remote[k]:local[k];
  return {name:pick("name"),enabled:pick("enabled"),intro:!!(local.intro||remote.intro)};
 }
 const was=base?.ids||{}, mine=new Map(local.entries.map(e=>[e.id,e])), entries=[];
 for(const theirs of remote.entries){
  const own=mine.get(theirs.id);
  // Deleted here, unless the other side changed it since.
  if(!own){if(entryPrint(name,theirs)!==was[theirs.id])entries.push(theirs);continue;}
  mine.delete(theirs.id);
  const a=entryPrint(name,own),b=entryPrint(name,theirs);
  if(a===b||b===was[theirs.id])entries.push(own);
  else if(a===was[theirs.id])entries.push(theirs);
  // Both changed it. A What-If is kept twice; a purchase kept twice would count the money twice.
  else if(name!=="what-if")entries.push(own);
  else{
   const label=String(theirs.book?.appearance?.name??"What-If").slice(0,33)+" (other device)";
   entries.push(own,{...theirs,id:newId(),book:{...theirs.book,appearance:{...theirs.book?.appearance,name:label}}});
  }
 }
 for(const own of mine.values())if(entryPrint(name,own)!==was[own.id])entries.push(own);
 if(name==="what-if")return {entries};
 // The same bank row imported on two devices is one purchase.
 const seen=new Set();
 const enabled=base&&local.enabled!==base.enabled?local.enabled:base?remote.enabled:!!(local.enabled||remote.enabled);
 return {enabled,entries:entries.filter(e=>!e.importKey||!seen.has(e.importKey)&&seen.add(e.importKey))};
}

const storageKey=name=>name==="what-if"?whatIfKey:"tally-spending-v1:"+name.slice("spending:".length);
function raw(name){
 if(name==="profile")return JSON.stringify([localStorage.getItem(welcomeKey),localStorage.getItem(introKey)]);
 return localStorage.getItem(storageKey(name));
}
function parse(name,text){
 if(name==="profile"){
  const [welcome,intro]=JSON.parse(text);
  if(welcome===null&&intro===null)return null;
  const p=welcome===null?{}:JSON.parse(welcome);
  return {name:p.name??null,enabled:p.enabled??null,intro:intro==="1"};
 }
 if(text===null)return null;
 const record=JSON.parse(text);
 if(!Array.isArray(record?.entries))throw Error("Unreadable saved data.");
 return name==="what-if"?{entries:record.entries}:{enabled:!!record.enabled,entries:record.entries};
}
function write(name,content){
 if(name==="profile"){
  if(content.name!=null)localStorage.setItem(welcomeKey,JSON.stringify({name:content.name,enabled:content.enabled??true}));
  if(content.intro)localStorage.setItem(introKey,"1");
  return;
 }
 // A new revision tells an open What-If or spending screen to reload before saving.
 localStorage.setItem(storageKey(name),JSON.stringify({version:1,rev:newId(),...content}));
}

// The signed-in person, when this browser holds their data. session.js arranges that.
function current(){
 if(typeof document==="undefined"||document.body.dataset.tallyMode==="windows"||g.TallyVault?.cloud)return null;
 const id=/(?:^|; )tally_user=(\d+)/.exec(document.cookie)?.[1];
 try{return id&&localStorage.getItem("tally-owner-v1")===id?id:null;}catch{return null;}
}
// This page stays with whoever opened it: after someone else signs in, it does nothing more.
const opened=current();
const person=()=>opened&&current()===opened?opened:null;
const offline="Cloud unavailable. Your changes are still saved on this device.";
const again="Sign in again to sync. Your changes are still saved on this device.";
async function call(name,body){
 const id=person();
 if(!id)throw Error(again);
 let res;
 try{res=await fetch("/auth/store/"+id+(name?"/"+name:""),{method:body?"PUT":"GET",credentials:"same-origin",cache:"no-store",
  headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout?.(20000)});}
 catch{throw Error(offline);}
 if(res.headers.get("Tally-Sign-In")){g.dispatchEvent(new Event("tally-signin"));throw Error(again);}
 if(res.status===403)location.reload(); // someone else signed in here
 if(!res.ok){const error=Error(res.status===413?"Too much history to save to your account. It is still on this device.":offline);error.status=res.status;throw error;}
 const result=await res.json();
 if(person()!==id)throw Error(again); // never hand one person's answer to the next
 return result;
}
const get=name=>call(name);
const put=(name,version,data)=>call(name,{version,data});

let busy=()=>false, running=null, last=0, seen={};
const stateKey=name=>"tally-sync-v1:"+name;
async function syncItem(name,version){
 const before=raw(name), local=parse(name,before);
 const state=JSON.parse(localStorage.getItem(stateKey(name))||"null")||{version:0,base:null};
 const remember=(v,content)=>localStorage.setItem(stateKey(name),JSON.stringify({version:v,base:baseOf(name,content)}));
 if(version===state.version&&(!local||same(baseOf(name,local),state.base))){seen[name]=before;return false;}
 let at=state.version, content=local, applied=false;
 if(version!==state.version){
  const got=await get(name);
  at=got.version;
  if(got.data){
   content=local?merge(name,state.base,local,got.data):got.data;
   if(!local||!same(baseOf(name,content),baseOf(name,local))){
    // Never under an open edit, or over a change made while this was loading.
    if(busy()||raw(name)!==before)return false;
    write(name,content);applied=true;
   }
   remember(at,got.data);
   if(same(baseOf(name,content),baseOf(name,got.data))){seen[name]=raw(name);return applied;}
  }
 }
 if(content){
  const written=raw(name);
  remember((await put(name,at,content)).version,content);
  seen[name]=written;
 }
 return applied;
}
async function syncAll(){
 const {items:versions}=await call("");
 let changed=false,failure=null;
 for(const name of items){
  try{changed=await syncItem(name,versions[name]||0)||changed;}
  catch(e){failure=e;} // one item must not hold back the others
 }
 if(changed)g.dispatchEvent(new Event("tally-account-data"));
 if(failure)throw failure;
}
function sync(){
 if(running||!person())return running;
 last=Date.now();
 const work=()=>syncAll().catch(()=>{}); // retried within a minute
 running=(navigator.locks?navigator.locks.request("tally-account",work):work()).finally(()=>{running=null;});
 return running;
}

// A device with no budget yet: bring it from the account before anything is drawn.
async function fetchBudget(budgetKey,scope,signal){
 const linkKey="tally-cloud-link-v1:"+scope, core=g.TallyCloudCore;
 if(localStorage.getItem(linkKey)!==null)return;
 const c=(await get("link:"+scope)).data?.c;
 if(!c)return;
 const endpoint=document.querySelector('meta[name="tally-cloud-api"]')?.content;
 const space=await core.api(endpoint)("/spaces/"+c.id,{credential:c});
 if(!space.revision)return;
 const book=await core.open(space.envelope,c,space.revision);
 if(signal.aborted||!person()||localStorage.getItem(budgetKey)!==null||localStorage.getItem(linkKey)!==null)return;
 localStorage.setItem(budgetKey,JSON.stringify(book));
 localStorage.setItem(linkKey,JSON.stringify({c,revision:0,baseHash:null,pendingJoin:true,account:true}));
}
function missingWhatIf(){
 const id=new URLSearchParams(location.search).get("what-if");
 return id!==null&&!(localStorage.getItem(whatIfKey)||"").includes(JSON.stringify(id));
}
function prepare(budgetKey,scope){
 if(!person()||localStorage.getItem(budgetKey)!==null&&!missingWhatIf())return null;
 const controller=new AbortController();
 const work=(async()=>{await sync();if(localStorage.getItem(budgetKey)===null)await fetchBudget(budgetKey,scope,controller.signal);})().catch(()=>{});
 return Promise.race([work,new Promise(done=>setTimeout(done,10000))]).finally(()=>controller.abort());
}
function start(hasUnfinishedWork){
 busy=hasUnfinishedWork;
 if(!person())return;
 sync();
 addEventListener("online",sync);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)sync();});
 // Every few seconds look for a local save; once a minute ask the server.
 setInterval(()=>{if(!document.hidden&&(Date.now()-last>=60000||items.some(name=>name in seen&&raw(name)!==seen[name])))sync();},5000);
}
g.TallyAccountMerge={merge,baseOf};
g.TallyAccount={active:()=>!!person(),get,put,prepare,start};
})(globalThis);
