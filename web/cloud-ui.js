(()=>{
"use strict";
const core=window.TallyCloudCore;
function connect({read,validate,apply,canChange,isEmpty=()=>false,openSettings=()=>{},refreshAccess=()=>{},notify=()=>{}}){
 const $=id=>document.getElementById(id);
 const panel=$("tally-cloud");
 if(!panel||!core)return null;
 const scopeUrl=new URLSearchParams(location.search),household=scopeUrl.get("budget")==="household",shared=scopeUrl.get("budget")==="shared-personal";
 const scope=shared?"shared-personal":household?"household":"personal",kind=household?"household":"personal", native=window.TallyVault.cloud;
 const budgetName=shared?"Shared Personal Budget":household?"Household Budget":"Personal Budget";
 const key="tally-cloud-link-v1:"+scope;
 // Signed in on this server: the connection follows the person's account, with no codes.
 const account=!native&&window.TallyAccount?.active()?window.TallyAccount:null, accountName="link:"+scope;
 let request, link=null, initialized=false, lookupFailed=false, busy=false, queued=false, timer, review=null, histories=[], storageVersion=null;
 const setStatus=msg=>{$("cloud-status").textContent=msg;if(!$("sharing-pane").hidden)$("sharing-status").textContent=msg;};
 const managed=l=>l?.c.role==="collaborator", member=l=>managed(l)||l?.c.role==="member";
 const isViewer=()=>shared&&(!link||link.pendingJoin)||!!link&&(link.permission==="viewer"||link.accessLost===true||managed(link)&&link.permission!=="editor");
 const canBackUp=()=>!shared&&!member(link);
 const owner=()=>link?.c.role==="owner";
 const clearInvite=()=>{$("sharing-link").value="";$("sharing-invite-result").hidden=true;};
 let previousAccess="",incomingInvite="";
 const openSharingOnArrival=(household||shared)&&(native?scopeUrl.get("settings")==="sharing":location.hash==="#sharing");
 if(!native&&(household||shared)&&(openSharingOnArrival||location.hash.startsWith("#invite="))){
  try{
   const raw=new URLSearchParams(location.hash.slice(1)).get("invite")||"";
   const claim=core.parse(raw);if(claim.role==="invite"&&claim.kind===kind)incomingInvite=raw;
  }catch{}
  try{const u=new URL(location.href);u.hash="";window.history.replaceState(window.history.state,"",u.href);}catch{}
 }
 const clearCode=()=>{$("cloud-code").value="";$("cloud-display-code").hidden=true;};
 const endpoint=document.querySelector('meta[name="tally-cloud-api"]')?.content;
 try{if(endpoint&&globalThis.crypto?.subtle)request=core.api(endpoint);}catch{}
 const merger=window.TallyCloudMerge;
 let conflictNotice=null,reviewChoices=Object.create(null);
 const path=l=>"/spaces/"+l.c.id;
 async function load(){
  const value=native?await native.load():JSON.parse(localStorage.getItem(key)||"null");
  storageVersion=JSON.stringify(value??null);
  return value;
 }
 async function verifyLink(){
  stillMine();
  const current=native?await native.load():JSON.parse(localStorage.getItem(key)||"null");
  if(JSON.stringify(current??null)!==storageVersion)throw Error("Cloud settings changed in another window. Reopen Tally before syncing.");
 }
 async function save(value){
  await verifyLink();
  if(native)await native.save(value);
  else if(value===null)localStorage.removeItem(key);
  else localStorage.setItem(key,JSON.stringify(value));
  link=value;storageVersion=JSON.stringify(value);
 }
 const q=(suffix="",opts={},l=link)=>request(path(l)+suffix,{credential:l.c,...opts});
 // Someone else may have signed in while something was loading.
 function stillMine(){if(account&&!account.active())throw Error("Someone else signed in here. Reopen Tally before syncing.");}
 function guard(){stillMine();if(!canChange())throw Error("Save or discard unfinished budget edits, then try again.");}
 function setReview(value){
  review=value;
  $("cloud-review").hidden=!value;
  const itemMode=value?.mode==="items",itemPanel=$("cloud-review-items");
  $("cloud-review-local").hidden=value?.mode!=="conflict";
  $("cloud-review-cloud").hidden=itemMode;
  $("cloud-review-merge").hidden=!itemMode;
  $("cloud-review-merge").disabled=true;
  itemPanel.hidden=!itemMode;itemPanel.replaceChildren();
  reviewChoices=Object.assign(Object.create(null),value?.choices||{});
  if(!value)return;
  if(itemMode){
   $("cloud-review-title").textContent="Review overlapping edits";
   $("cloud-review-details").textContent="Other edits will be kept. Pick one version for each item below.";
   $("cloud-review-diff").replaceChildren();$("cloud-review-diff").hidden=true;
   for(const [index,conflict] of value.conflicts.entries()){
    const group=document.createElement("fieldset"),legend=document.createElement("legend");
    legend.textContent=conflict.label;group.append(legend);
    for(const side of ["local","remote"]){
     const label=document.createElement("label"),input=document.createElement("input"),text=document.createElement("span");
     input.type="radio";input.name="tally-conflict-"+index;input.value=side;
     input.addEventListener("change",()=>{
      if(review!==value||!input.checked)return;
      reviewChoices[conflict.id]=side;
      $("cloud-review-merge").disabled=!value.conflicts.every(c=>Object.hasOwn(reviewChoices,c.id));
     });
     text.textContent=(side==="local"?"This device: ":"Cloud: ")+String(conflict[side+"Summary"]??"Not present");
     label.append(input,text);group.append(label);
    }
    itemPanel.append(group);
   }
   return;
  }
  const years=obj=>Object.keys(obj.years).sort().join(", ");
  $("cloud-review-title").textContent=value.mode==="backup"?"Preview cloud backup":"Choose which copy to keep";
  $("cloud-review-details").textContent=value.mode==="backup"?
   "Backup #"+value.revision+" • Budget years: "+years(value.book)+". Restoring replaces this device’s current budget copy and keeps newer cloud history.":
   "This device: "+years(read())+". Cloud version #"+value.revision+": "+years(value.book)+". No changes were overwritten.";
  const diff=$("cloud-review-diff");diff.replaceChildren();
  const local=read(), bills=year=>Object.fromEntries((year?.bills||[]).map(b=>[b.id,b]));
  const details=[];
  const dollar=v=>v===""?"no amount":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(v)||0);
  for(const year of [...new Set([...Object.keys(local.years),...Object.keys(value.book.years)])].sort()){
   const a=bills(local.years[year]),b=bills(value.book.years[year]);
   for(const id of new Set([...Object.keys(a),...Object.keys(b)])){
    if(JSON.stringify(a[id])===JSON.stringify(b[id]))continue;
    const item=x=>x?x.name+" ("+dollar(x.amount)+", day "+x.day+")":"not present";
    details.push(year+": "+item(a[id])+" → "+item(b[id]));
    if(details.length===5)break;
   }
   if(details.length===5)break;
  }
  for(const text of details){const li=document.createElement("li");li.textContent=text;diff.append(li);}
  diff.hidden=!details.length;
  if(value.mode==="shared-read"){
   $("cloud-review-title").textContent="Open the shared copy?";
   $("cloud-review-details").textContent="This replaces the "+budgetName+" stored on this device. Your other budgets are unchanged. Local changes won’t be uploaded.";
  }
  $("cloud-review-cloud").textContent=value.mode==="backup"?"Restore this backup":value.mode==="shared-read"?"Open shared copy":"Keep cloud copy";
 }
 function draw(){
  panel.hidden=!request||!initialized;
  $("cloud-management").hidden=!link;
  $("cloud-start").hidden=!!link||shared;
  const viewing=isViewer(), shareOwner=!shared&&owner();
  const access=(viewing?"viewer":"edit")+":"+(canBackUp()?"backup":"member");
  if(previousAccess!==access){previousAccess=access;refreshAccess(viewing,canBackUp());}
  $("cloud-history").hidden=!canBackUp()||viewing;
  $("cloud-history-list").hidden=$("cloud-history").hidden||!histories.length;
  $("sharing-members").hidden=!shareOwner;
  $("sharing-join-wrap").hidden=!(household||shared)||!!link&&!link.pendingClaim||!request;
  $("sharing-open-sync").hidden=shared||!!link||!request;
  $("sharing-current-title").textContent="Sharing · "+budgetName;
  $("sharing-current-scope").textContent=shared?"This is a separate invited copy. Your own budgets stay private.":"An invite applies to all saved years in this budget. It does not give access to your other budgets.";
  $("sharing-join-title").textContent="Join a "+budgetName;
  $("sharing-explainer").textContent=!request?"Sharing is unavailable on this build.":
   !link?(shared?"Accept a Personal Budget invite below. Your own budgets won’t be changed.":"Turn on encrypted sync for this budget before inviting people."):
   shareOwner?"Choose who can see this budget or make changes to it.":
   link.pendingClaim?"Try accepting the same invite again or tap Sync now to finish connecting.":
   link.accessLost?"Access ended. New edits cannot sync.":viewing?"You have view-only access to this budget.":"You can edit this budget. Saved changes sync when you’re online.";
  $("cloud-household-title").textContent=budgetName+(link?.accessLost?" · Access ended":viewing&&link?" · View only":"");
  $("cloud-pair").hidden=!link||link.c.role!=="owner";
  $("cloud-delete").hidden=$("cloud-pair").hidden;
  $("cloud-device-controls").hidden=$("cloud-pair").hidden;
  $("cloud-device-enroll").hidden=!link||link.c.role!=="owner"||!!link.c.deviceId;
  $("cloud-device-add").hidden=!link||link.c.role!=="owner"||!link.c.deviceId;
  $("cloud-pair").textContent=link?.c.deviceId?"Show owner recovery code":"Show legacy pairing code";
  $("cloud-pair").disabled=!!link?.deviceUpgrade;
  $("cloud-owner-transfer").hidden=!link?.c.deviceId||link.c.role!=="owner";
  $("cloud-device-replace-owner").textContent=link?.replaceOwnerDevice?"Finish replacing owner device":"Replace owner device";
  $("cloud-device-upgrade").textContent=link?.deviceUpgrade?"Finish enabling device controls":"Enable device controls on this device";
  $("cloud-status-type").textContent=budgetName+(shared?" · Separate invited copy":" · Cloud is optional");
  $("cloud-switch").hidden=household||!request;
  $("cloud-shared-personal").hidden=shared||!request;
  $("cloud-household-banner").hidden=!household&&!shared;
  $("cloud-back-personal").hidden=!household&&!shared;
  if(!account)return;
  for(const id of ["cloud-start","cloud-pair","cloud-delete","cloud-device-controls","sharing-open-sync"])$(id).hidden=true;
  $("cloud-disconnect").hidden=!member(link);
  $("cloud-disconnect").textContent="Leave shared budget";
  $("sharing-join-wrap").hidden=!(household||shared)||!request;
  $("cloud-status-type").textContent=budgetName+(shared?" · Separate invited copy":" · Saved to your account");
  if(!link&&!shared)$("sharing-explainer").textContent="Save something in this budget first, then you can invite people.";
 }
 function reroute(destination){
  guard();
  const url=new URL(location.href);url.search="";if(!native)url.hash="";
  if(destination==="household"||destination==="shared-personal"){url.searchParams.set("budget",destination);if(native)url.searchParams.set("settings","sharing");else url.hash="sharing";}
  location.assign(url.href);
 }
 function sharingBusy(on){
  const area=$("sharing-pane");
  if(on)area.setAttribute("aria-busy","true");else area.removeAttribute("aria-busy");
  for(const input of area.querySelectorAll("#sharing-list :is(button,select),#sharing-invite :is(button,select,input),#sharing-join button,#sharing-refresh"))input.disabled=on;
 }
 async function repeat(fn){
  if(busy||!request||!initialized)return;
  busy=true;panel.setAttribute("aria-busy","true");sharingBusy(true);
  try{
   if(navigator.locks)await navigator.locks.request("tally-cloud:"+scope,{ifAvailable:true},async lock=>{if(!lock){setStatus("Tally is syncing in another window.");return;}await verifyLink();await fn();});
   else{await verifyLink();await fn();}
  }catch(e){setStatus(e?.message?.startsWith("The operation")?"Couldn’t open the encrypted cloud copy with this code. Nothing was replaced.":e.message||"Cloud request failed. The local copy is unchanged.");}
  finally{busy=false;panel.removeAttribute("aria-busy");sharingBusy(false);draw();if(queued){queued=false;schedule();}}
 }
 async function remote(l=link){
  const data=await q("",{},l);
  if(data.kind!==kind||!Number.isSafeInteger(data.revision)||data.revision<0)throw Error("Unexpected cloud budget. Nothing was replaced.");
  const permission=member(l)?data.permission:null;
  if(member(l)&&permission!=="viewer"&&permission!=="editor"&&(managed(l)||permission!=null))throw Error("Couldn’t verify your sharing permissions.");
  if(!data.revision)return {revision:0,book:null,hash:null,permission};
  let budget;
  try{budget=validate(await core.open(data.envelope,l.c,data.revision));}
  catch{throw Error("Couldn’t unlock this cloud copy. Check the code or recover from a backup.");}
  return {revision:data.revision,book:budget,hash:await core.digest(budget),permission};
 }
 async function writeSnapshot(l,snapshot,expected){
  if(isViewer())throw Error("View-only access. Nothing was uploaded.");
  const envelope=await core.seal(snapshot,l.c,expected+1);
  stillMine();
  let result;
  try{result=await q("",{method:"PUT",data:{expected,envelope}},l);}
  catch(e){
   if(member(l)&&(e.code==="view_only"||e.status===404)){
    await save({...l,permission:"viewer",accessLost:e.status===404,blockedEdits:true});
    setReview(null);draw();
    setStatus("Access changed. Your local edits were kept and not uploaded.");
    throw Error("Access changed. Your local edits were kept and not uploaded.");
   }
   throw e;
  }
  if(result.revision!==expected+1)throw Error("Could not confirm cloud backup. Your local copy is unchanged.");
  return result.revision;
 }
 async function remember(l,revision,hash){
  await save({...l,revision,baseHash:hash,pendingJoin:false});
  setReview(null);
  setStatus("Synced · Backup #"+revision);
 }
 async function push(l,snapshot,expected,hash){
  await remember(l,await writeSnapshot(l,snapshot,expected),hash);
 }
 async function replace(candidate,expectedLocal){
  guard();
  if(JSON.stringify(read())!==expectedLocal)throw Error("This device changed while Tally was syncing. Review again before replacing a copy.");
  // Active year is a device preference. Restore all years, but keep the view when possible.
  const active=read().active, chosen=Object.hasOwn(candidate.years,active)?{...candidate,active}:candidate;
  if(!apply(chosen))throw Error("Could not save this copy on the device.");
 }
 async function commonBase(l,latest){
  if(!merger||l.pendingJoin||!l.revision||!l.baseHash||l.revision>=latest.revision)return null;
  let data;
  try{data=await q("/history/"+l.revision,{},l);}
  catch(e){if(e.status===404)return null;throw e;}
  if(data.revision!==l.revision)return null;
  try{
   const raw=await core.open(data.envelope,l.c,data.revision),candidate=validate(raw);
   // Older builds fingerprinted saved records before normalizing optional default fields.
   return await core.digest(candidate)===l.baseHash||await core.digest(raw)===l.baseHash?candidate:null;
  }catch{return null;}
 }
 async function publishCombined(l,latest,book,expectedLocal){
  const next=validate(book),hash=await core.digest(next);
  guard();
  if(JSON.stringify(read())!==expectedLocal)throw Error("This device changed while Tally was syncing. Check sync again.");
  const rev=hash===latest.hash?latest.revision:await writeSnapshot(l,next,latest.revision);
  try{await replace(next,expectedLocal);}catch{
   // Keep the old common base. A new local edit made during upload is not overwritten.
   setReview(null);schedule(300);
   throw Error("Cloud saved the combined copy. This device kept its newer edits; check sync again.");
  }
  await remember(l,rev,hash);
  setStatus("Merged changes · Backup #"+rev);
 }
 const connection=(c,pendingJoin)=>({c,revision:0,baseHash:null,pendingJoin,account:true});
 const tell=async(version,c)=>{await account.put(accountName,version,{c});const {publish,previous,...kept}=link;await save({...kept,account:true});};
 // Keeps this device's connection the same as the one saved with the account.
 async function reconcile(){
  // An accepted invite stays on this device until its review is done.
  if(link?.pendingClaim||link?.publish&&link.pendingJoin)return;
  if(link?.deviceUpgrade)await finishUpgrade();
  const {version,data}=await account.get(accountName), theirs=data?.c, mine=link?.c;
  if(theirs&&theirs.kind!==kind)throw Error("Your account holds a connection this budget can’t use.");
  // An invite accepted here replaces what the account had.
  if(link?.publish){await tell(version,mine);return;}
  if(!theirs){
   if(mine){
    // Removed from the account on another device.
    if(link.account&&version){await save(null);setReview(null);}
    else await tell(version,mine);
    return;
   }
   // A device with nothing saved never becomes the first copy.
   if(shared||isEmpty())return;
   const c=core.create(kind);
   // Saved to the account first, so two devices cannot start two budgets.
   await account.put(accountName,version,{c});
   await save(connection(c,false));
   return;
  }
  if(!mine||mine.id!==theirs.id){setReview(null);await save(connection(theirs,true));return;}
  if(core.code(theirs)===core.code(mine)){if(!link.account)await save({...link,account:true});return;}
  if(mine.role==="owner"&&theirs.role!=="owner")await tell(version,mine);
  else await save({...link,c:theirs,account:true});
 }
 async function check(){
  if(!link&&!account)return;
  if(link?.pendingClaim)await finishClaim();
  if(review&&!document.getElementById("budget-settings")?.open){setReview(null);}
  if(review)return;
  if(account){await reconcile();if(!link)return;}
  if(link.deviceUpgrade)await finishUpgrade();
  let l=link;
  let latest;
  try{
   try{latest=await remote(l);}
   catch(e){
    // The account names this budget, but the server has not made it yet.
    if(e.status!==404||!account||l.c.role!=="owner"||l.c.deviceId||l.revision)throw e;
    await request("/spaces",{method:"POST",data:{id:l.c.id,owner:l.c.token,kind}});
    latest=await remote(l);
   }
  }
  catch(e){
   if(e.status===404&&member(l)){
    if(!l.accessLost)await save({...l,permission:"viewer",accessLost:true,blockedEdits:true});
    setReview(null);draw();
    throw Error((household?"Household":"Shared Personal Budget")+" access ended. Your local copy was kept and no changes were uploaded.");
   }
   if(e.status===404&&l.revision>0)throw Error("Cloud budget or version not found. If access was retired, disconnect here and reconnect with a new device code. Local data is kept.");
   throw e;
  }
  const snapshot=read(),expected=JSON.stringify(snapshot),hash=await core.digest(snapshot);
  const fresh=!!account&&!!l.pendingJoin&&isEmpty();
  if(fresh&&!latest.revision){setStatus("Waiting for the first copy from your other device.");return;}
  if(member(l)&&(latest.permission!==l.permission||l.accessLost)){
   const permission=latest.permission||"editor";
   const blockedEdits=!!l.blockedEdits||(permission==="viewer"&&!l.pendingJoin&&hash!==l.baseHash&&hash!==latest.hash);
   await save({...l,permission,accessLost:false,blockedEdits});l=link;draw();
  }
  if(member(l)&&(isViewer()||l.blockedEdits||l.pendingJoin)){
   if(!canChange()){setStatus("Finish or discard outstanding edits before opening the latest shared copy.");return;}
   if(hash!==latest.hash&&!(l.pendingJoin&&isEmpty())&&(l.pendingJoin||l.blockedEdits||l.baseHash!==hash)){
    setReview({...latest,mode:"shared-read",localHash:hash});
    if(!document.getElementById("budget-settings")?.open)notify("Review the shared copy in Settings → Sync & Backups.");
    setStatus(l.pendingJoin?"Review your local copy before opening the shared budget. Open Settings → Sync & Backups.":
     "Access changed. Local edits were not uploaded. Review the shared copy in Settings → Sync & Backups.");
    return;
   }
   if(hash!==latest.hash)await replace(latest.book,expected);
   if(l.revision!==latest.revision||l.baseHash!==latest.hash||l.pendingJoin||l.blockedEdits)
    await save({...l,permission:latest.permission,revision:latest.revision,baseHash:latest.hash,pendingJoin:false,blockedEdits:false});
   setStatus((isViewer()?"View only · ":"")+"Synced · Backup #"+latest.revision);
   return;
  }
  const action=fresh?"pull":core.decision({revision:latest.revision,remoteHash:latest.hash,localHash:hash,baseHash:l.baseHash,pendingJoin:l.pendingJoin});
  if(!canChange()){
   setStatus("Budget edits are in progress. Save them before syncing.");return;
  }
  if(action==="review"){
   const base=await commonBase(l,latest);
   guard();
   if(JSON.stringify(read())!==expected){schedule(100);return;}
   if(base){
    const result=merger.merge(base,snapshot,latest.book);
    if(!result.conflicts.length){await publishCombined(l,latest,result.book,expected);return;}
    setReview({...latest,mode:"items",base,conflicts:result.conflicts,localHash:hash});
    setStatus("Review overlapping edits in Settings → Sync & Backups.");
   }else{
    setReview({...latest,mode:"conflict",localHash:hash});
    setStatus("Review both copies in Settings → Sync & Backups.");
   }
   if(conflictNotice!==latest.revision){conflictNotice=latest.revision;notify("Some cloud edits need a choice. Open Settings → Sync & Backups.");}
   return;
  }
  if(action==="push"){
   if(!account&&l.pendingJoin&&latest.revision===0)throw Error("That budget hasn’t made its first cloud backup yet.");
   await push(l,snapshot,latest.revision,hash);return;
  }
  if(action==="pull")await replace(latest.book,JSON.stringify(snapshot));
  if(l.revision!==latest.revision||l.baseHash!==latest.hash||l.pendingJoin)
   await save({...l,revision:latest.revision,baseHash:latest.hash,pendingJoin:false});
  setStatus("Synced · Backup #"+latest.revision);
 }
 function schedule(ms=800){
  clearTimeout(timer);
  if(!link&&!account||!request)return;
  timer=setTimeout(()=>{if(busy){queued=true;return;}repeat(check);},ms);
 }
 async function begin(){
  guard();
  if(shared||link)throw Error("This copy cannot start a new cloud budget.");
  if(!confirm("Turn on encrypted cloud backups and sync for this "+kind+" budget? Tally seals it on this device before sending it."))return;
  const c=core.create(kind),l={c,revision:0,baseHash:null,pendingJoin:false};
  // Save the code first so an interrupted creation can be retried safely.
  await save(l);
  const create=()=>request("/spaces",{method:"POST",data:{id:c.id,owner:c.token,kind:c.kind}});
  try{await create();}
  catch(e){if(e.status&&e.status!==503){await save(null);}else setStatus("Couldn’t confirm cloud setup. Try Sync now to resume.");throw e;}
  // Fresh budgets have no legacy devices to disconnect. Use individual controls by default.
  await save({...link,deviceUpgrade:{id:core.random(16),token:core.random(32),label:deviceLabel()}});
  await check();
 }
 async function linkedCheck(){
  if(!link){await check();return;}
  if(link.c.role==="owner"&&!link.c.deviceId&&!link.deviceUpgrade&&!link.pendingJoin&&!link.revision&&!link.baseHash){
   try{await q();}catch(e){if(e.status!==404)throw e;await request("/spaces",{method:"POST",data:{id:link.c.id,owner:link.c.token,kind}});}
  }
  setReview(null);
  await check();
 }
 async function join(value){
  guard();
  const c=core.parse(value);
  if(account&&!link&&(await account.get(accountName)).data)await reconcile();
  const replacing=!!account&&!!link&&c.role==="invite"&&link.c.id!==c.id;
  if(link&&!replacing)throw Error(account?"This budget is already connected.":"Disconnect this cloud budget first.");if(c.kind!==kind||shared&&c.role!=="invite"||!shared&&kind==="personal"&&["invite","collaborator"].includes(c.role))throw Error(c.kind==="personal"&&c.role==="invite"?"Use Sharing → Open shared Personal Budget to accept a Personal invite.":"Open the matching budget before using this code.");
  if(c.role==="invite"){
   // Save retry state before claiming; a lost response cannot consume the link twice.
   if(replacing&&!confirm("Use the shared "+budgetName+" instead of your current one? You’ll review before anything on this device changes."))return;
   await save({c:{...c,role:"collaborator",token:core.random(32)},revision:0,baseHash:null,pendingJoin:true,pendingClaim:c.token,...(replacing?{previous:link}:{})});
   await check();return;
  }
  const newLink={c,revision:0,baseHash:null,pendingJoin:true};
  const latest=await remote(newLink);
  if(!latest.revision)throw Error("Make the first backup on the original device before using its code.");
  await save(newLink);
  await check();
 }
 async function resolve(choice){
  guard();
  const v=review;
  if(!v||!link)return;
  const l=link,current=read(),expected=JSON.stringify(current),hash=await core.digest(current);
  if(v.mode!=="backup"&&hash!==v.localHash){setReview(null);throw Error("This device’s copy changed. Check sync again before replacing either copy.");}
  if(choice==="merge"&&v.mode==="items"){
   const latest=await remote(l);
   if(latest.revision!==v.revision||latest.hash!==v.hash){setReview(null);throw Error("The cloud copy changed. Check sync again.");}
   const result=merger.merge(v.base,current,latest.book,reviewChoices);
   if(result.conflicts.length){
    setReview({...v,conflicts:result.conflicts,choices:{...reviewChoices}});
    setStatus("Review the remaining related changes before saving.");return;
   }
   await publishCombined(l,latest,result.book,expected);return;
  }
  if(choice==="local"&&v.mode==="conflict"){
   await push(l,current,v.revision,hash);return;
  }
  if(v.mode==="backup"&&!canBackUp())return;
  if(!confirm(v.mode==="backup"?"Replace this device’s budget with the selected backup?":"Replace this device’s "+budgetName+" with the cloud copy?"))return;
  const latest=await remote(l);
  if((v.head!==undefined&&latest.revision!==v.head)||((v.mode==="conflict"||v.mode==="shared-read")&&latest.revision!==v.revision)){setReview(null);throw Error("The cloud copy changed. Open the preview again.");}
  guard();
  if(JSON.stringify(read())!==expected)throw Error("This device changed while Tally was syncing. Open the preview again.");
  if(v.mode==="backup"){
   // Restore by writing a new head. The prior head and selected backup stay in history.
   const restored=await core.digest(v.book);
   await push(l,v.book,latest.revision,restored);
   try{await replace(v.book,expected);}catch(e){
    await save({...link,baseHash:null,pendingJoin:true});
    throw Error("Cloud restore saved. This device kept its copy; choose Sync now to compare both.");
   }
  }else{
   await replace(v.book,expected);
   await save({...l,revision:latest.revision,baseHash:latest.hash,pendingJoin:false,blockedEdits:false,...(latest.permission?{permission:latest.permission}:{})});
   setReview(null);setStatus((isViewer()?"View only · ":"")+"Synced · Backup #"+latest.revision);
  }
 }
 async function history(){
  if(!canBackUp())return;
  const result=await q("/history"); histories=Array.isArray(result.versions)?result.versions.slice(0,30):[];
  const list=$("cloud-versions");list.replaceChildren();
  for(const v of histories){
   if(!Number.isSafeInteger(v.revision)||v.revision<1)continue;
   const date=new Date(v.createdAt);if(!Number.isFinite(+date))continue;
   const opt=document.createElement("option");opt.value=String(v.revision);
   opt.textContent="#"+v.revision+" · "+date.toLocaleString();list.append(opt);
  }
  $("cloud-history-list").hidden=!list.options.length;
  if(!list.options.length)setStatus("No cloud backups yet.");
 }
 async function preview(){
  if(!canBackUp())return;
  guard();
  const id=Number($("cloud-versions").value);
  if(!histories.some(v=>v.revision===id))return;
  const latest=await remote(),v=await q("/history/"+id);
  if(v.revision!==id)throw Error("Backup no longer available.");
  const backup=validate(await core.open(v.envelope,link.c,id));
  setReview({mode:"backup",book:backup,revision:id,head:latest.revision});
 }
 function reveal(c){
  $("cloud-code-guide").textContent=c.role==="device"?"Use this code on one device only. It gives that device access to this budget.":
   c.role==="owner"?"Keep this recovery code somewhere private. It gives full owner access. Use individually generated device codes to connect your other devices.":
   "Share this code only with the person you want to edit the household budget.";

  $("cloud-display-code").hidden=false;
  $("cloud-code").value=core.code(c);
  $("cloud-code").focus();$("cloud-code").select();
 }
 const deviceLabel=()=>document.body.dataset.tallyMode==="windows"?"Windows PC":navigator.standalone===true||matchMedia("(display-mode: standalone)").matches?"iPhone":"This browser";
 async function devices(){
  if(link?.c.role!=="owner")return;
  const out=await q("/devices");
  const items=$("cloud-device-list");items.replaceChildren();
  for(const entry of Array.isArray(out.devices)?out.devices.slice(0,9):[]){
   if(typeof entry.id!=="string"||!/^[A-Za-z0-9_-]{22}$/.test(entry.id)||typeof entry.label!=="string")continue;
   const li=document.createElement("li"),label=document.createElement("span");
   const date=entry.lastSeen?new Date(entry.lastSeen):null;
   label.textContent=entry.label+(entry.primary?" · Owner":"")+
    (date&&Number.isFinite(+date)?" · Last synced "+date.toLocaleString():" · Not connected yet");
   li.append(label);
   if(!entry.primary){
    const button=document.createElement("button");button.type="button";button.textContent="Revoke access";
    button.setAttribute("aria-label","Revoke access for "+entry.label);
    button.addEventListener("click",()=>repeat(async()=>{
     if(!confirm("Revoke cloud access for "+entry.label+"? Its existing local budget will remain on that device."))return;
     await q("/devices/"+entry.id,{method:"DELETE"});clearCode();await devices();
     setStatus("Device access revoked.");
    }));
    li.append(button);
   }
   items.append(li);
  }
 }
 async function finishUpgrade(){
  const l=link,pending=l?.deviceUpgrade;
  if(!pending)return;
  const candidate={...l,c:{...l.c,deviceId:pending.id,token:pending.token}};
  let result;
  const route=l.replaceOwnerDevice?"/owner-device/replace":"/owner-device";
  try{result=await q(route,{method:"POST",data:pending},l);}
  catch(e){
   if(e.status!==404&&e.status!==401&&e.status!==409)throw e;
   // If the first response was lost, the pre-saved next credential can confirm it.
   try{result=await q(route,{method:"POST",data:pending},candidate);}
   catch{throw Error("Couldn’t confirm the owner upgrade. Keep this device’s local budget and try again from the original owner device.");}
  }
  if(result?.device?.id!==pending.id||result.device.primary!==true)throw Error("Couldn’t confirm the owner device.");
  const {deviceUpgrade,replaceOwnerDevice,...updated}=candidate;
  await save(updated);
 }
 async function upgrade(){
  if(link?.c.role!=="owner"||link.c.deviceId)return;
  guard();
  if(!link.deviceUpgrade){
   if(!confirm("Enable individual device controls? Old owner pairing codes will stop working. Your local copies, cloud history, and any household invitation stay intact. Other devices can reconnect with a new device code."))return;
   const pending={id:core.random(16),token:core.random(32),label:deviceLabel()};
   await save({...link,deviceUpgrade:pending});
  }
  await finishUpgrade();
  clearCode();await devices();
  setStatus("Device controls enabled. Save the new owner recovery code somewhere private.");
 }
 async function replaceOwner(){
  if(link?.c.role!=="owner"||!link.c.deviceId)return;
  guard();
  if(!link.deviceUpgrade){
   if(!confirm("Move owner access to this device? The old owner device and old recovery code will stop syncing. Other individually paired devices and cloud backups stay connected."))return;
   const pending={id:core.random(16),token:core.random(32),label:deviceLabel()};
   await save({...link,deviceUpgrade:pending,replaceOwnerDevice:true});
  }
  await finishUpgrade();
  clearCode();await devices();
  setStatus("Owner device replaced. Save the new recovery code somewhere private.");
 }
 async function addDevice(label){
  if(link?.c.role!=="owner"||!link.c.deviceId)return;
  if(!/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,31}$/.test(label))throw Error("Use a short label like Windows laptop.");
  const id=core.random(16),token=core.random(32);
  await q("/devices",{method:"POST",data:{id,token,label}});
  reveal({...link.c,deviceId:id,token,role:"device"});
  await devices();
  $("cloud-device-name").value="";
 }
 async function finishClaim(){
  const l=link;
  if(!l?.pendingClaim)return;
  let result;
  try{result=await q("/members/claim",{method:"POST",credential:{token:l.pendingClaim},
   data:{id:l.c.memberId,token:l.c.token,...(shared?{kind:"personal"}:{})}},l);}
  catch(e){
   if(e.status===404){await save(l.previous||null);throw Error("That invite has expired, was used, or was canceled. Ask the owner for a new link.");}
   throw e;
  }
  if(!["viewer","editor"].includes(result.permission))throw Error("Couldn’t verify sharing permissions.");
  const {pendingClaim,...updated}=l;
  await save({...updated,permission:result.permission,...(account?{publish:true}:{})});
 }
 async function members(){
  if(!owner()||shared)return;
  const x=await q("/members"),list=$("sharing-list");
  list.replaceChildren();
  for(const entry of x.members||[]){
   if(!/^(legacy|[A-Za-z0-9_-]{22})$/.test(entry.id)||!["viewer","editor"].includes(entry.role))continue;
   const li=document.createElement("li"),name=document.createElement("strong"),status=document.createElement("span");
   name.textContent=entry.label;
   status.textContent=entry.pending?"Invite pending · "+new Date(entry.expiresAt).toLocaleString():"Joined";
   const field=document.createElement("label"),select=document.createElement("select"),button=document.createElement("button");
   field.append("Access",select);
   select.setAttribute("aria-label","Access for "+entry.label);
   for(const [value,title] of [["viewer","Can view"],["editor","Can edit"]]){
    const opt=document.createElement("option");opt.value=value;opt.textContent=title;select.append(opt);
   }
   select.value=entry.role;
   select.addEventListener("change",()=>{
    const role=select.value;
    select.value=entry.role;
    if(busy)return;
    repeat(async()=>{
     if(role===entry.role)return;
     if(!confirm("Change "+entry.label+" to "+(role==="viewer"?"Can view":"Can edit")+"?"))return;
     await q("/members/"+entry.id,{method:"PATCH",data:{role}});
     await members();setStatus("Access updated for "+entry.label+".");
     queueMicrotask(()=>{const field=list.querySelector('[data-member-id="'+entry.id+'"] select');if(!field?.disabled)field?.focus();});
    });
   });
   button.type="button";button.textContent=entry.pending?"Cancel invite":"Remove access";
   button.setAttribute("aria-label",button.textContent+" for "+entry.label);
   button.addEventListener("click",()=>repeat(async()=>{
    if(!confirm(entry.pending?"Cancel the invite for "+entry.label+"?":
      "Remove access for "+entry.label+"? They won’t get new updates or sync changes. This cannot erase copies they already saved."))return;
    await q("/members/"+entry.id,{method:"DELETE"});clearInvite();await members();
    setStatus(entry.pending?"Invite canceled.":"Access removed for "+entry.label+".");
    $("sharing-refresh").focus();
   }));
   li.dataset.memberId=entry.id;li.append(name,status,field,button);list.append(li);
  }
  if(!list.children.length){const empty=document.createElement("li");empty.textContent="No one else has access yet.";list.append(empty);}
 }
 async function invite(label,role){
  if(!owner()||shared)return;
  if(!/^[A-Za-z0-9][A-Za-z0-9 ._()-]{0,31}$/.test(label))throw Error("Enter a short member name, like Jamie.");
  if(kind==="personal"&&!confirm("Create a "+(role==="editor"?"can-edit":"view-only")+" invite for "+label+" to all years in this Personal Budget? Only send the one-time link to that person."))return;
  const id=core.random(16),token=core.random(32);
  try{await q("/members",{method:"POST",data:{id,token,label,role,...(household?{}:{kind:"personal"})}});}
  catch(e){if(e.code==="invite_unavailable")throw Error("Couldn’t create an invite. Make the first sync, or remove an unused invitation if the budget is full.");throw e;}
  const url=new URL("/",location.origin);
  url.searchParams.set("budget",household?"household":"shared-personal");
  url.hash=new URLSearchParams({invite:core.code({...link.c,role:"invite",memberId:id,token})}).toString();
  $("sharing-link").value=url.href;
  $("sharing-invite-result").hidden=false;
  $("sharing-link").focus();$("sharing-link").select();
  $("sharing-label").value="";$("sharing-role").value="viewer";
  setStatus("Invite ready. Share this private link only with "+label+".");
  await members();
 }
 function click(id,fn){$(id).addEventListener("click",e=>{e.preventDefault();repeat(fn);});}
 click("cloud-enable",begin);click("cloud-now",linkedCheck);click("cloud-history",history);click("cloud-preview",preview);
 click("cloud-review-local",()=>resolve("local"));click("cloud-review-cloud",()=>resolve("cloud"));
 click("cloud-review-merge",()=>resolve("merge"));
 click("cloud-review-cancel",()=>{setReview(null);setStatus("Kept this device unchanged.");});
 click("cloud-pair",()=>{if(link?.c.role==="owner")reveal(link.c);});
 click("cloud-devices-refresh",devices);click("cloud-device-upgrade",upgrade);click("cloud-device-replace-owner",replaceOwner);
 $("cloud-device-controls").addEventListener("toggle",()=>{if($("cloud-device-controls").open&&link?.c.role==="owner")repeat(devices);});
 $("cloud-device-add").addEventListener("submit",e=>{e.preventDefault();const label=$("cloud-device-name").value.trim();repeat(()=>addDevice(label));});
 click("cloud-hide-code",clearCode);
 click("sharing-refresh",members);
 $("sharing-tab").addEventListener("click",()=>{if(owner()&&!shared&&request)repeat(members);});
 $("sharing-open-sync").addEventListener("click",()=>openSettings("backups-pane"));
 $("cloud-open-sharing").addEventListener("click",()=>{
  openSettings("sharing-pane");if(owner()&&!shared&&request)repeat(members);
 });
 $("sharing-invite").addEventListener("submit",e=>{
  e.preventDefault();const label=$("sharing-label").value.trim(),role=$("sharing-role").value;
  repeat(()=>invite(label,role));
 });
 $("sharing-join").addEventListener("submit",e=>{
  e.preventDefault();const field=$("sharing-join-code"),value=field.value;
  repeat(async()=>{
   if(link?.pendingClaim){await check();}
   else {
    let code=value;
    if(/^https:/i.test(code)){
     const url=new URL(code);
     if(url.origin!==location.origin)throw Error("Use a private Tally invite link.");
     code=new URLSearchParams(url.hash.slice(1)).get("invite")||"";
    }
    await join(code);
   }
   field.value="";
   if(review)openSettings("backups-pane");
  });
 });
 $("sharing-hide").addEventListener("click",clearInvite);
 $("sharing-copy").addEventListener("click",async()=>{
  try{await navigator.clipboard.writeText($("sharing-link").value);setStatus("Private invite link copied.");}
  catch{$("sharing-link").focus();$("sharing-link").select();setStatus("Select and copy this private invite link.");}
 });
 click("cloud-delete",async()=>{
  if(link?.c.role!=="owner"||prompt("Delete this budget’s cloud history and disconnect every device? Local copies are kept. Type DELETE to confirm.")!=="DELETE")return;
  await q("",{method:"DELETE"});
  await save(null);setReview(null);clearCode();clearInvite();$("cloud-history-list").hidden=true;setStatus("Cloud copy deleted. This device’s budget is still here.");
 });
 click("cloud-disconnect",async()=>{if(confirm(account?"Leave this shared budget on all your devices? The copy you have stays. You would need a new invite to reconnect.":"Stop using this cloud budget on this device? Saved local data and cloud backups will remain. A collaborator will need a new invite to reconnect.")){const unopened=link.publish&&link.pendingJoin,before=unopened?link.previous||null:null;if(account&&!unopened)await account.put(accountName,(await account.get(accountName)).version,null);await save(before);setReview(null);clearCode();clearInvite();$("cloud-history-list").hidden=true;setStatus("Cloud disconnected on this device.");}});
 $("cloud-join").addEventListener("submit",e=>{e.preventDefault();const el=$("cloud-join-code");const code=el.value;el.value="";repeat(()=>join(code));});
 for(const [id,dest] of [["cloud-switch","household"],["cloud-back-personal","personal"],["cloud-shared-personal","shared-personal"]])$(id).addEventListener("click",()=>{try{reroute(dest);}catch(e){if(id==="cloud-back-personal")alert(e.message);else setStatus(e.message);}});
 $("budget-settings")?.addEventListener("close",()=>{clearCode();clearInvite();$("cloud-join-code").value="";$("sharing-join-code").value="";});
 draw();
 if(request){
  (async()=>{try{link=await load();if(link&&(core.parse(core.code(link.c)).kind!==kind||(shared?link.c.role!=="collaborator":!household&&["invite","collaborator"].includes(link.c.role))))throw Error();}catch{link=null;lookupFailed=true;setStatus("Could not open this device’s cloud settings.");}finally{
   initialized=true;draw();schedule(40);
   if(incomingInvite||openSharingOnArrival){
    const i=incomingInvite;incomingInvite="";
    openSettings("sharing-pane");
    if(i&&link&&!link.pendingClaim&&!account)setStatus("This space already has a connected budget. Disconnect that copy in Sync & Backups before accepting a different invite.");
    else if(i){$("sharing-join-code").value=i;$("sharing-join-code").focus();}
    else if(owner())repeat(members);
   }
  }})();
  addEventListener("online",()=>schedule(40));
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)schedule(100);else{clearCode();clearInvite();}});
  setInterval(()=>{if(!document.hidden)schedule(0);},60000);
 }
 return {changed:()=>schedule(),isViewer,canBackUp,canCopy:()=>initialized&&!lookupFailed&&!isViewer()&&canBackUp()};
}
window.TallyCloudUI={connect};
})();
