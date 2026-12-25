(()=>{"use strict";
 if(new URLSearchParams(location.search).has("what-if"))return;
 if(new URLSearchParams(location.search).get("budget")==="household"){
  document.querySelector("#alerts-tab").hidden=true;
  document.querySelector("#alerts-pane").hidden=true;
  return;
 }
 const key="tally-phone-alerts-v1", form=document.querySelector("#alerts-form");
 const lead=form.elements.lead, submit=form.querySelector("[type=submit]");
 const scope=form.elements.billScope, picker=document.querySelector("#alerts-bill-picker"), list=document.querySelector("#alerts-bill-list");
 const names=form.elements.showBillNames;
 const paycheck=form.elements.paycheckAlert,digest=form.elements.weeklyDigest;
 const loanList=form.querySelector("#alerts-loan-list");
 const test=form.querySelector("#alerts-test");
 const stop=form.querySelector("#alerts-disable"), status=document.querySelector("#alerts-status");
 const endpoint=document.querySelector('meta[name="tally-alerts-api"]')?.content;
 const installed=navigator.standalone===true||matchMedia("(display-mode: standalone)").matches;
 let pref={}, readPlan=()=>[], billOptions=()=>[], loanOptions=()=>[], localPlan=()=>[], readInsights=()=>[], last="", queue=Promise.resolve(), config=null, registration=null;
 function save(value){localStorage.setItem(key,JSON.stringify(value));pref=value;draw();}
 try{pref=JSON.parse(localStorage.getItem(key)||"{}")||{};}catch{}
 lead.value=Number.isInteger(pref.lead)?pref.lead:1;
 names.checked=pref.showNames===true;
 paycheck.checked=pref.paycheck===true;
 digest.checked=pref.digest===true;
 function writeDetails(rows){
  const P=window.TallyAlertPreview;
  if(!P)return Promise.resolve(!rows.length);
  return P.replace(rows).then(()=>true,()=>false);
 }
 const selectedBills=(scope,bills)=>scope==="none"?new Set():scope==="selected"?new Set(bills||[]):null;
 function schedule(lead,selection,loans,options){
  const payment=new Set(readPlan(lead,selection,loans));
  const details=new Map();
  for(const row of readInsights({paycheck:options.paycheck===true,digest:options.digest===true})){
   const {at}=row,detail={at};
   if(row.paycheck===true)detail.paycheck=true;
   if(row.digest===true)detail.digest=true;
   if(Number.isSafeInteger(row.upcoming)&&row.upcoming>=0)detail.upcoming=row.upcoming;
   if(payment.has(at))detail.payment=true;
   details.set(at,detail);
  }
  if(options.showNames===true){
   for(const {at,due,names} of localPlan(lead,selection,loans)){
    if(payment.has(at))details.set(at,{...details.get(at),at,due,names});
   }
  }
  const at=[...new Set([...payment,...details.keys()])].sort((a,b)=>a-b);
  return {at,details:at.flatMap(t=>details.has(t)?[details.get(t)]:[])};
 }
 names.addEventListener("change",()=>{
  if(!names.checked&&pref.showNames){
   save({...pref,showNames:false});
   enqueue(async()=>writeDetails(pref.active?schedule(pref.lead,selectedBills(pref.scope,pref.bills),new Set(pref.loans||[]),pref).details:[])).then(ok=>{
    if(!ok)status.textContent="Couldn’t clear names from this device. If needed, hide notification previews in iPhone Settings.";
   }).catch(()=>{status.textContent="Couldn’t clear names from this device. If needed, hide notification previews in iPhone Settings.";});
  }
 });
 function drawBills() {
  scope.value=["selected","none"].includes(pref.scope)?pref.scope:"all";
  picker.hidden=scope.value!=="selected";
  const checked=new Set(pref.bills||[]);
  list.replaceChildren();
  for(const [id,name] of billOptions()){
   const label=document.createElement("label"), input=document.createElement("input");
   input.type="checkbox";input.name="reminderBill";input.value=id;input.checked=checked.has(id);
   label.append(input,document.createTextNode(" "+name));list.append(label);
  }
  if(!list.children.length)list.textContent="Add a bill in Bills & pay to see it here.";
  loanList.replaceChildren();
  const loans=new Set(pref.loans||[]);
  for(const [id,name] of loanOptions()){
   const label=document.createElement("label"), input=document.createElement("input");
   input.type="checkbox";input.name="reminderLoan";input.value=id;input.checked=loans.has(id);
   label.append(input,document.createTextNode(" "+name));loanList.append(label);
  }
  if(!loanList.children.length)loanList.textContent="Add a loan in Debt to see it here.";
 }
 scope.addEventListener("change",()=>{picker.hidden=scope.value!=="selected";});
 document.querySelector("#alerts-tab").addEventListener("click",drawBills);
 function draw() {
  submit.textContent=pref.active?"Save reminder settings":"Enable iPhone notifications";
  stop.hidden=!pref.token;
  test.hidden=!pref.active||config?.testPush!==true;
  submit.disabled=!config;
  if(!installed)status.textContent="Open Tally from its Home Screen icon to enable reminders.";
  else if(!endpoint)status.textContent="The reminder service is not connected.";
  else if(window.Notification?.permission==="denied")status.textContent="Notifications are blocked. Allow them in iPhone Settings, then reopen Tally.";
  else if(pref.active)status.textContent="Reminders are on for this device.";
  else if(config)status.textContent="Reminders are off.";
 }
 function hex(b){return Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");}
 function bytes(s){return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(s.length/4)*4,"=")),c=>c.charCodeAt(0));}
 async function call(path,method="GET",body){
  const headers=method==="GET"?{}:{"Authorization":"Bearer "+pref.token,"Content-Type":"application/json"};
  const res=await fetch(endpoint+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:"same-origin",cache:"no-store",keepalive:path==="/test"});
  if(res.headers.get("Tally-Sign-In")){dispatchEvent(new Event("tally-signin"));throw Error("Sign in again.");}
  if(!res.ok){
   const e=Error("Reminder service unavailable.");
   e.status=res.status;
   if(path==="/test"){try{e.test=await res.json();}catch{}}
   throw e;
  }
  return res.status===204?null:res.json();
 }
 function enqueue(fn){
  const work=queue.then(fn);
  queue=work.catch(()=>{});
  return work;
 }
 async function sync(force=false){
  if(!pref.active||!registration)return;
  const existing=await registration.pushManager.getSubscription();
  if(!existing){
   await writeDetails([]);
   await call("/schedule","DELETE");
   save({...pref,token:undefined,active:false});
   status.textContent="Notifications were disconnected. Enable them again to resume.";
   return;
  }
  const selection=selectedBills(pref.scope,pref.bills);
  const loans=new Set(pref.loans||[]), {at,details}=schedule(pref.lead,selection,loans,pref);
  const signature=JSON.stringify(at);
  if(force||signature!==last){
   if(pref.showNames||pref.paycheck||pref.digest)await writeDetails([]);
   await call("/schedule","PUT",{subscription:existing.toJSON(),at});last=signature;
  }
  await writeDetails(details);
 }
 window.TallyAlerts={
  connect(provider,options=()=>[],labels=()=>[],loanMenu=()=>[],insightPlan=()=>[]){readPlan=provider;billOptions=options;localPlan=labels;loanOptions=loanMenu;readInsights=insightPlan;drawBills();},
  changed(){if(pref.active&&registration)enqueue(()=>sync()).catch(()=>{status.textContent="Reminders couldn’t update. Reopen Tally when you’re online to retry.";});}
 };
 form.addEventListener("submit",e=>{
  e.preventDefault();
  const n=lead.valueAsNumber;
  if(!config||!Number.isInteger(n)||n<0||n>30)return;
  const billScope=scope.value, bills=Array.from(list.querySelectorAll("input:checked"),x=>x.value);

  const loans=Array.from(loanList.querySelectorAll("input:checked"),x=>x.value),loanSelection=new Set(loans);
  if(billScope==="selected"&&!bills.length){status.textContent="Choose at least one bill, or choose All bills or No bills.";return;}
  if(billScope==="none"&&!loans.length&&!paycheck.checked&&!digest.checked){status.textContent="Choose a bill, loan, or budget alert.";return;}
  const selection=selectedBills(billScope,bills),showNames=names.checked;
  const next={lead:n,scope:billScope,bills,loans,showNames,paycheck:paycheck.checked,digest:digest.checked};
  let permission, subscribing;
  if(!pref.active){
   // Start the permission-triggering operation directly from the tap.
   subscribing=registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(config.publicKey)});
   subscribing.catch(()=>{});
  }
  submit.disabled=true;stop.disabled=true;
  enqueue(async()=>{
   if(!pref.token)save({...pref,token:hex(crypto.getRandomValues(new Uint8Array(32)))});
   if(subscribing){permission=await subscribing;if(!permission)throw Error("Permission not granted.");}
   const {at,details}=schedule(n,selection,loanSelection,next),existing=permission||await registration.pushManager.getSubscription();
   if(!existing)throw Error("No push subscription.");
   await call("/schedule","PUT",{subscription:existing.toJSON(),at});
   last=JSON.stringify(at);
   const detailsSaved=await writeDetails(details);
   save({...pref,...next,showNames:showNames&&detailsSaved,active:true});
   if(details.length&&!detailsSaved){names.checked=false;status.textContent="Reminders are on, but detailed previews couldn’t be saved on this device.";}
  }).catch(()=>{status.textContent=window.Notification?.permission==="denied"?"Notifications are blocked in iPhone Settings.":"Reminder settings couldn’t be saved. Try again when you’re online.";})
  .finally(()=>{submit.disabled=!config;stop.disabled=false;});
 });
 test.addEventListener("click",()=>{
  if(!pref.active||config?.testPush!==true)return;
  test.disabled=true;
  status.textContent="Sending a test. You can lock your iPhone now.";
  enqueue(async()=>{
   const result=await call("/test","POST");
   status.textContent=result?.accepted?"Apple accepted the test. Look in Notification Center for Tally.":"Test requested. Look in Notification Center for Tally.";
  }).catch(e=>{
   const why=e.test?.reason;
   if(e.status===429)status.textContent="Wait a minute before sending another test.";
   else if(e.status===404||e.status===410)status.textContent="This iPhone’s subscription has expired. Turn off reminders, then enable them again.";
   else if(e.test?.error==="apple_rejected")status.textContent="Apple rejected the test"+(why?" ("+why+")":".")+" Tell me what this message says.";
   else status.textContent="The test didn’t reach Apple. Check your connection and try again.";
  })
   .finally(()=>{test.disabled=false;});
 });
 stop.addEventListener("click",()=>{
  submit.disabled=true;stop.disabled=true;
  enqueue(async()=>{
   const existing=await registration?.pushManager.getSubscription();
   if(pref.showNames){save({...pref,showNames:false});names.checked=false;}
   await writeDetails([]);
   if(existing)await existing.unsubscribe();
   await call("/schedule","DELETE");
   save({lead:pref.lead,scope:pref.scope,bills:pref.bills,loans:pref.loans,paycheck:pref.paycheck,digest:pref.digest});last="";
  }).catch(()=>{status.textContent="Couldn’t confirm removal. Reconnect and tap Turn off again.";})
  .finally(()=>{submit.disabled=!config;stop.disabled=false;});
 });
 draw();
 if(!installed||!endpoint||!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))return;
 (async()=>{
  await navigator.serviceWorker.register("/tally-push-sw.js",{scope:"/",updateViaCache:"none"});
  registration=await navigator.serviceWorker.ready;
  if(!pref.showNames&&!pref.paycheck&&!pref.digest)await writeDetails([]);
  config=await call("/config");
  draw();
  window.TallyAlerts.changed();
  addEventListener("online",()=>window.TallyAlerts.changed());
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)window.TallyAlerts.changed();});
 })().catch(()=>{status.textContent="The reminder service couldn’t be reached.";});
})();
