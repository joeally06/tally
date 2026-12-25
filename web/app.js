(function(){
"use strict";
const M=BudgetModel,Y=BudgetYears,collectionKey="lewis-budget-years-v1",key="budget-pocket-v1", $=x=>document.querySelector(x), root=$("#screen");
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let displayDraft=null;
const display=()=>displayDraft||book.appearance;
function usd(x){
 const pref=display(),digits=pref.decimals==="whole"?0:2;
 const formatted=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:digits,maximumFractionDigits:digits}).format(Math.abs(x)/100);
 return x<0?(pref.negatives==="parentheses"?"("+formatted+")":"-"+formatted):formatted;
}
const date=t=>new Intl.DateTimeFormat("en-US",{month:display().dateStyle==="numeric"?"2-digit":"short",day:display().dateStyle==="numeric"?"2-digit":"numeric",timeZone:"UTC"}).format(t);
const range=(a,b)=>date(a)+" – "+date(b), classes=n=>n<0?"negative":"positive";
const cadenceLabels={weekly:"Weekly",biweekly:"Biweekly",monthly:"Monthly"};
const cadenceNotes={weekly:"every 7 days",biweekly:"every 14 days",monthly:"once a month"};
const sum=(p,k)=>p.reduce((a,x)=>a+x[k],0);
const title=(a,b)=>"<h1>"+a+"</h1><p class=intro>"+b+"</p>";
const card=(x,c="")=>'<section class="card '+c+'">'+x+"</section>";
const line=(x,y)=>'<div class="row line"><span>'+x+"</span><strong>"+y+"</strong></div>";
const metric=(x,y)=>'<div class="metric"><span>'+x+"</span><strong>"+y+"</strong></div>";
const field=(name,label,value,attrs='type="number" min="0" step=".01" inputmode="decimal"')=>'<label>'+label+'<input name="'+name+'" '+attrs+' value="'+esc(value)+'"></label>';
const heading=(s,amount)=>'<div class=row><h2>'+s+"</h2>"+(amount||"")+"</div>";
const actions=(label="Save")=>'<div class=controls><button class=primary type=submit>'+label+"</button></div>";
const form=(kind,body,id="")=>'<form data-form="'+kind+'" data-id="'+esc(id)+'">'+body+"</form>";
const budgetParams=new URLSearchParams(location.search);
const budgetScope=budgetParams.get("budget"),scenarioId=budgetParams.get("what-if"),isScenario=scenarioId!==null;
const W=window.TallyWhatIf;
let scenario=null,scenarioRevision=null;
const scenarioStore=()=>{const adapter=window.TallyVault.whatIf||W.browserStore(window.localStorage);return W.createStore(adapter.load,adapter.save);};
const sharedPersonal=budgetScope==="shared-personal",householdBudget=budgetScope==="household"||sharedPersonal;
let cloudControl=null;
let state=M.blank(),tab="plan",which="annual",rangeAnchor=0,weekOffset=0,timeout;
let watchMode="single", upcomingDays=14, cashPane="summary", setupPane="home";
const cashPanes={summary:"Summary",dates:"By date",breakdown:"Breakdown"};
const setupPanes={income:"Income & pay schedules",bills:"Monthly bills",spending:"Needs & discretionary",overrides:"Period overrides"};
const matchRange=value=>/^(week|single|pair)-(\d+)$/.exec(value);
const budgetCadence=()=>M.budgetCadence(state);
const rangeCount=(match,count)=>match[1]==="week"?(budgetCadence()==="biweekly"?count*2:0):count;
const periodName=()=>({weekly:"week",biweekly:"pay period",monthly:"month"})[budgetCadence()];
const currentUnit=()=>M.cadenceUnit(state);
const weeklyView=()=>which.startsWith("week-");
const localToday=()=>{const n=new Date();return M.iso(Date.UTC(n.getFullYear(),n.getMonth(),n.getDate()));};
const budgetValue=x=>x!==""&&x!=null&&Number.isFinite(+x)&&+x>=0?String(+x):"";
function normalize(data){
 if(data?.version!==1||!M.validDate(data.start)||!Array.isArray(data.bills)||!Array.isArray(data.loans))throw new Error("Not a Budget Pocket backup.");
 const s=M.blank();
 s.budgetCadence=M.budgetCadence(data);
 s.removedFields=M.removedStockFields(data);
 for(const id of s.removedFields)delete s[id];
 s.fields=M.budgetFields(data);
 for(const {id} of s.fields)s[id]=budgetValue(data[id]);
 s.start=data.start;
 if(Number.isInteger(data.planYear)&&Y.validYear(data.planYear)&&Y.startFits(data.start,data.planYear,true))s.planYear=data.planYear;
 const id=()=>globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2);
 function num(x,max=1000000000){return x===""||x==null?"":Number.isFinite(+x)&&+x>=0&&+x<=max?String(+x):"";}
 const billIds=new Set(),validId=x=>typeof x==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(x);
 s.bills=data.bills.slice(0,300).filter(b=>b&&Number.isInteger(+b.day)&&+b.day>=1&&+b.day<=31).map(b=>{
  const billId=validId(b.id)&&!billIds.has(b.id)?b.id:id();
  billIds.add(billId);
  return {id:billId,name:String(b.name||"").slice(0,80),day:+b.day,amount:num(b.amount)};
 });
 for(const [k,v] of Object.entries(data.billOverrides||{}).slice(0,10000)){
  const [bid,original,...rest]=k.split(":");
  if(rest.length||!billIds.has(bid)||!M.validDate(original))continue;
  if(v?.action==="skip")s.billOverrides[k]={action:"skip"};
  if(v?.action==="move"&&M.validDate(v.date)&&v.date!==original)s.billOverrides[k]={action:"move",date:v.date};
 }
 for(const [k,v] of Object.entries(data.paidBills||{}).slice(0,10000)){
  const [bid,original,...rest]=k.split(":");
  if(v===true&&!rest.length&&billIds.has(bid)&&M.validDate(original))s.paidBills[k]=true;
 }
 const loanIds=new Set();
 s.loans=data.loans.slice(0,100).filter(l=>l&&M.validDate(l.first)).map(l=>{
  const loanId=validId(l.id)&&!loanIds.has(l.id)?l.id:id();loanIds.add(loanId);
  return {id:loanId,name:String(l.name||"").slice(0,80),balance:num(l.balance),rate:num(l.rate,100),term:num(l.term,360),payment:num(l.payment),frequency:M.frequency(l.frequency),extra:num(l.extra),first:l.first,...(isScenario&&M.validDate(l.whatIfStopAfter)?{whatIfStopAfter:l.whatIfStopAfter}:{}),once:Object.fromEntries(Object.entries(l.once||{}).filter(([k])=>M.validDate(k)).map(([k,v])=>[k,num(v)]))};});
 const expenseIds=new Set();
 s.expenses=(Array.isArray(data.expenses)?data.expenses:[]).slice(0,1000).flatMap(e=>{
  if(!e||!M.validDate(e.date)||M.cents(e.amount)<=0)return [];
  const amount=num(e.amount),repeat=M.expenseFrequency(e.repeat);
  if(!amount||(repeat!=="once"&&(!M.validDate(e.endDate)||e.endDate<e.date)))return [];
  const x=e.extraPayment;
  const extraPayment=repeat!=="once"&&M.validDate(x?.date)&&
   (x.mode==="full"||M.cents(num(x.amount))>0)?{date:x.date,mode:x.mode==="full"?"full":"amount",amount:num(x.amount)}:null;
  const expenseId=validId(e.id)&&!expenseIds.has(e.id)?e.id:id();expenseIds.add(expenseId);
  return [{id:expenseId,name:String(e.name||"Expense").slice(0,80),date:e.date,amount,repeat,endDate:repeat==="once"?"":e.endDate,extraPayment}];
 });
 const goalIds=new Set();
 s.goals=(Array.isArray(data.goals)?data.goals:[]).slice(0,100).flatMap(g=>{
  if(!g)return [];
  const gid=validId(g.id)&&!goalIds.has(g.id)?g.id:id(),goal=M.cleanGoal({...g,name:g.name||"Savings goal"},gid);
  if(!goal)return [];
  goalIds.add(gid);return [goal];
 });
 for(const [k,v] of Object.entries(data.actual||{}))if(M.validDate(k)&&v&&typeof v==="object")s.actual[k]=Object.fromEntries(["income","cost","needs","disc"].map(f=>[f,num(v[f])]));
 const cleanOverrides=x=>Object.fromEntries(Object.entries(x||{}).slice(0,1000).flatMap(([k,v])=>{
  if(!M.validDate(k)||!v||typeof v!=="object")return [];
  const fields=Object.fromEntries(s.fields.map(f=>[f.id,num(v[f.id])]));
  return Object.values(fields).some(v=>v!=="")?[[k,fields]]:[];
 }));
 s.overrides=cleanOverrides(data.overrides);
 s.cadenceOverrides=Object.fromEntries(Object.keys(M.cadenceNames).filter(k=>k!==s.budgetCadence&&data.cadenceOverrides?.[k]).map(k=>[k,cleanOverrides(data.cadenceOverrides[k])]));
 return s;
}
const menu=$("#budget-settings"),rollover=$("#new-year-dialog"),clearDialog=$("#clear-year-dialog");
let book;
let startupWarning="";
function openCollection(data){
 if(data?.format!=="lewis-budget-years"||data.version!==1||!data.years||typeof data.years!=="object")throw Error("Not a full backup.");
 const years=Object.create(null);
 for(const [year,entry] of Object.entries(data.years)){
  if(!Y.validYear(year))throw Error("Invalid budget year.");
  const next=normalize(entry);
  if(Y.yearOf(next)!==year)throw Error("Budget year mismatch.");
  years[year]=next;
 }
 if(!Object.keys(years).length)throw Error("No budget years found.");
 const active=Object.hasOwn(years,data.active)?String(data.active):Object.keys(years).sort().at(-1);
 // Upgrade the old default name only; retain user-customized budget names.
 const appearance=data.branding!=="tally"&&data.appearance?.name==="Lewis Budget"
  ?{...data.appearance,name:"Tally"}:data.appearance;
 return {format:"lewis-budget-years",version:1,branding:"tally",active,years,appearance:Y.settings(appearance)};
}
function readExisting(){
 // This release starts blank; users can restore a chosen backup after setup.
 const initial=M.blank(),active=Y.yearOf(initial);
 return {format:"lewis-budget-years",version:1,branding:"tally",active,years:{[active]:initial},appearance:Y.settings(sharedPersonal?{name:"Shared Personal Budget"}:householdBudget?{name:"Household Budget"}:undefined)};
}
function showMissingWhatIf(){
 $("#budget-menu").hidden=true;$("#choose-year").hidden=true;
 document.querySelector(".history-actions").hidden=true;document.querySelector("nav").hidden=true;
 root.innerHTML='<h1>What-If budget not found</h1><p class=intro>This copy may have been removed, or hasn’t reached this device yet.</p><button type=button id=what-if-return>Return to Personal Budget</button>';
 $("#what-if-return").addEventListener("click",()=>location.assign(W.url(location,null,"personal")));
}
function boot(snapshot,{firstAccount=false,unprotected=false}={}){
 try{
  if(isScenario){
   const info=scenarioStore().read();
   scenario=info.entries.find(e=>e.id===scenarioId);
   if(!scenario){showMissingWhatIf();return true;}
   scenarioRevision=info.rev;
  }
  book=openCollection(isScenario?scenario.book:snapshot);
 }
 catch{return false;}
 state=book.years[book.active];
const profileKey="lewis-budget-welcome-v1";
const profileName=value=>String(value??"").replace(/[\s\u0000-\u001f\u007f]+/g," ").trim().slice(0,48);
let welcomeName=null,welcomeEnabled=true;
try{
 const stored=localStorage.getItem(profileKey);
 if(stored!==null){
  const p=JSON.parse(stored);
  if(typeof p?.name==="string")welcomeName=profileName(p.name);
  if(typeof p?.enabled==="boolean")welcomeEnabled=p.enabled;
 }
}catch{}
function storeWelcomeName(value,enabled=welcomeEnabled){
 const name=profileName(value);
 localStorage.setItem(profileKey,JSON.stringify({name,enabled}));
 welcomeName=name;welcomeEnabled=enabled;
}
function setupWelcome(after){
 if(!welcomeEnabled){after?.();return;}
 const dialog=$("#welcome-screen"),form=$("#welcome-profile"),heading=$("#welcome-heading"),nameBox=$("#welcome-name");
 const finish=$("#finish-welcome"),status=$("#welcome-status");
 let timer;
 function countVisibleTime(){
  clearTimeout(timer);
  if(dialog.open&&form.hidden&&!document.hidden)timer=setTimeout(done,2000);
 }
 dialog.addEventListener("close",()=>{
  clearTimeout(timer);
  document.removeEventListener("visibilitychange",countVisibleTime);
  after?.();
 },{once:true});
 document.addEventListener("visibilitychange",countVisibleTime);
 dialog.addEventListener("cancel",()=>{if(welcomeName===null)try{storeWelcomeName("");}catch{}});
 function done(){clearTimeout(timer);if(dialog.open)dialog.close();}
 function greet(name,returning){
  heading.textContent=(returning?"Welcome back":"Welcome")+(name?", "+name:"");
  form.hidden=true;
  finish.hidden=false;
  if(!dialog.open)dialog.showModal();
  finish.focus();
  countVisibleTime();
 }
 function accept(name){
  const returning=!!welcomeName;
  try{storeWelcomeName(name);if(name)greet(name,returning);else done();}
  catch{status.textContent="Couldn’t save the name in this browser. You can still open the budget.";finish.hidden=false;}
 }
 form.addEventListener("submit",e=>{
  e.preventDefault();
  const name=profileName(nameBox.value);
  if(!name){nameBox.focus();status.textContent="Enter a name or choose Skip.";return;}
  accept(name);
 });
 $("#skip-welcome").addEventListener("click",()=>{
  if(welcomeName){greet(welcomeName,true);return;}
  accept("");
 });
 finish.addEventListener("click",done);
 $("#welcome-brand").textContent=book.appearance.name;
 if(welcomeName===null){
  dialog.showModal();heading.focus();
 }else{
  greet(welcomeName,true);
 }

}
const viewKey="lewis-budget-view-v1"+(isScenario?":what-if:"+scenarioId:sharedPersonal?":shared-personal":householdBudget?":household":""), mainNav=document.querySelector("nav[aria-label='Budget sections']");
const mainButtons=new Map([...mainNav.querySelectorAll("[data-tab]")].map(button=>[button.dataset.tab,button]));
function ensureVisibleTab(){
 const ids=Y.visibleTabs(book.appearance);
 if(!ids.includes(tab))tab=ids[0];
}
const moreButton=$("#budget-more"),moreSheet=$("#budget-more-sheet"),moreBackdrop=$("#budget-more-backdrop"),moreTabs=$("#budget-more-tabs"),moreHandle=moreSheet.querySelector(".budget-more-handle");
let moreDrag=null;
const primaryDefaults=["plan","overview","goals"], defaultTabOrder=Object.keys(Y.mainTabs);
const compactNav=matchMedia("(max-width:600px)");
const overflowIcon=id=>mainButtons.get(id).querySelector("span").textContent;
const navDescriptions={plan:"What comes in, what’s due, and what’s left",analysis:"Upcoming bills and cash flow checks",overview:"Edit income, bills, spending, and overrides",debt:"Payoff schedules and what-if",expenses:"One-time and temporary charges",goals:"Savings goals and progress"};
function phoneTabs(appearance){
 const ids=Y.visibleTabs(appearance);
 const defaults=appearance.tabOrder.every((id,i)=>id===defaultTabOrder[i]);
 const ordered=defaults?[...primaryDefaults.filter(id=>ids.includes(id)),...ids.filter(id=>!primaryDefaults.includes(id))]:ids;
 return [ordered.slice(0,3),ordered.slice(3)];
}
function resetMoreDrag(){
 const id=moreDrag?.id;
 moreDrag=null;
 moreSheet.removeAttribute("data-dragging");
 moreSheet.style.removeProperty("--more-carry");
 if(id!=null&&moreHandle?.hasPointerCapture?.(id))try{moreHandle.releasePointerCapture(id);}catch{}
}
function closeMore(restore=false){
 resetMoreDrag();
 if(moreSheet.hidden)return;
 moreSheet.hidden=moreBackdrop.hidden=true;
 moreButton.setAttribute("aria-expanded","false");
 if(restore&&!moreButton.hidden)moreButton.focus();
}
function moreSelection(){
 const active=[...moreTabs.querySelectorAll("[data-more-target]")];
 for(const b of active){
  if(b.dataset.moreTarget===tab)b.setAttribute("aria-current","page");
  else b.removeAttribute("aria-current");
 }
 if(active.some(b=>b.dataset.moreTarget===tab))moreButton.setAttribute("aria-current","page");
 else moreButton.removeAttribute("aria-current");
}
function refreshNavigation(){
 const {tabOrder,hiddenTabs}=book.appearance,[primary,extra]=phoneTabs(book.appearance);
 const before=[...mainNav.querySelectorAll("[data-tab]")].map(b=>b.dataset.tab);
 if(tabOrder.some((id,i)=>before[i]!==id))for(const id of tabOrder)mainNav.insertBefore(mainButtons.get(id),moreButton);
 for(const [id,b] of mainButtons){
  b.hidden=hiddenTabs.includes(id);
  b.dataset.phoneGroup=primary.includes(id)?"primary":"extra";
  b.style.setProperty("--phone-order",String(primary.indexOf(id)));
 }
 moreTabs.innerHTML=extra.map(id=>'<button type="button" data-more-target="'+id+'"><span aria-hidden="true" class="budget-more-icon">'+overflowIcon(id)+'</span><span class="budget-more-label"><strong>'+Y.mainTabs[id]+'</strong><small>'+navDescriptions[id]+'</small></span><span aria-hidden="true" class="budget-more-arrow">›</span></button>').join("");
 if(!extra.length)closeMore();
 moreButton.hidden=!extra.length;
 moreSelection();
}
moreButton.addEventListener("click",()=>{
 if(!moreSheet.hidden){closeMore(true);return;}
 moreSheet.hidden=moreBackdrop.hidden=false;
 moreSheet.scrollTop=0;
 moreButton.setAttribute("aria-expanded","true");
 $("#budget-more-close").focus({preventScroll:true});
});
moreHandle?.addEventListener("pointerdown",e=>{
 if(!compactNav.matches||moreSheet.hidden||moreDrag||e.isPrimary===false||(e.pointerType==="mouse"&&e.button!==0))return;
 moreDrag={id:e.pointerId,x:e.clientX,y:e.clientY};
 moreSheet.setAttribute("data-dragging","");
 try{moreHandle.setPointerCapture?.(e.pointerId);}catch{}
});
moreHandle?.addEventListener("pointermove",e=>{
 if(moreDrag?.id!==e.pointerId)return;
 const dy=e.clientY-moreDrag.y,dx=e.clientX-moreDrag.x;
 const drop=dy>0&&Math.abs(dx)<dy*1.35?Math.min(dy,moreSheet.offsetHeight||240):0;
 moreSheet.style.setProperty("--more-carry",drop+"px");
});
moreHandle?.addEventListener("pointerup",e=>{
 if(moreDrag?.id!==e.pointerId)return;
 const dy=e.clientY-moreDrag.y,dx=e.clientX-moreDrag.x;
 if(dy>=52&&Math.abs(dx)<dy*.85)closeMore(true);else resetMoreDrag();
});
for(const type of ["pointercancel","lostpointercapture"])moreHandle?.addEventListener(type,e=>{
 if(moreDrag?.id===e.pointerId)resetMoreDrag();
});
$("#budget-more-close").addEventListener("click",()=>closeMore(true));
moreBackdrop.addEventListener("click",()=>closeMore(true));
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!moreSheet.hidden){e.preventDefault();closeMore(true);}});
compactNav.addEventListener("change",e=>{
 if(!e.matches)closeMore();
 ensureVisibleTab();refreshNavigation();
 if(["plan","overview"].includes(tab))refreshBudgetView();
});
function rememberView(){
 try{localStorage.setItem(viewKey,JSON.stringify({year:book.active,tab,which,rangeAnchor,weekOffset,watchMode,upcomingDays,cashPane,setupPane}));}catch{}
}
function chooseOpeningView(){
 if(book.appearance.openingView==="last"){
  try{
   const saved=JSON.parse(localStorage.getItem(viewKey)||"null"),count=M.periodCount(state);
   if(saved?.year===book.active&&Object.hasOwn(Y.mainTabs,saved.tab)){
    tab=saved.tab;ensureVisibleTab();
    watchMode=saved.watchMode==="week"?"week":"single";
    upcomingDays=saved.upcomingDays===30?30:14;
    cashPane=Object.hasOwn(cashPanes,saved.cashPane)?saved.cashPane:"summary";
    setupPane=Object.hasOwn(setupPanes,saved.setupPane)?saved.setupPane:"home";
    const match=matchRange(saved.which);
    which=match&&+match[2]<rangeCount(match,count)&&(match[1]!=="pair"||+match[2]%2===0)?saved.which:"annual";
    rangeAnchor=Number.isInteger(saved.rangeAnchor)&&saved.rangeAnchor>=0&&saved.rangeAnchor<count?saved.rangeAnchor:0;
    weekOffset=saved.weekOffset===1?1:0;
    if(weeklyView()){rangeAnchor=Math.floor(+match[2]/2);weekOffset=+match[2]%2;}
    return;
   }
  }catch{}
 }
 const i=Y.openingPeriod(state,book.appearance.openingView,localToday());
 const weekly=book.appearance.openingView==="week"&&budgetCadence()==="biweekly";
 rangeAnchor=i===null?0:weekly?Math.floor(i/2):i;
 weekOffset=weekly&&i!==null?i%2:0;
 which=i===null?"annual":(weekly?"week-":"single-")+i;
 ensureVisibleTab();
}
const frequencyDialog=$("#frequency-dialog"), frequencyForm=$("#frequency-form");
const cadenceChoice=frequencyForm.elements.cadence, amountChoice=frequencyForm.elements.amounts;
function frequencyPreview(){
 const old=budgetCadence(),target=cadenceChoice.value,changed=old!==target,convert=amountChoice.value==="convert";
 const amounts=M.cadenceAmounts(state,target,convert);
 const tooLarge=amounts.some(x=>x.type==="goal"&&+x.after>1e9);
 $("#frequency-amount-options").hidden=!changed||!amounts.length;
 $("#frequency-save").disabled=!changed||tooLarge;
 const oldOverrides=Object.values(state.overrides||{}).filter(o=>Object.values(o).some(x=>x!==""&&x!=null)).length;
 const newOverrides=Object.keys(state.cadenceOverrides?.[target]||{}).length;
 const candidate=M.changeCadence(state,target,convert),p=M.periodRanges(candidate)[0];
 $("#frequency-preview").innerHTML='<p class="hint">First range: <strong>'+range(p.a,p.b)+'</strong>. '+(target==="monthly"?"Months always start on the 1st.":"Ranges follow the saved budget start date.")+'</p>'+
  (changed&&amounts.length?'<table class="frequency-table"><thead><tr><th scope="col">Amount</th><th scope="col">Current</th><th scope="col">New</th></tr></thead><tbody>'+
   amounts.map(x=>'<tr><th scope="row">'+esc(x.name)+'</th><td>'+usd(M.cents(x.before))+'</td><td>'+usd(M.cents(x.after))+'</td></tr>').join("")+'</tbody></table>'+
   (convert?'<p class="hint">Uses 52 weeks, 26 two-week periods, or 12 months a year. This keeps the yearly pace roughly the same; actual dates and rounding can change year totals.</p>':""):"")+
  (changed&&(oldOverrides||newOverrides)?'<p class="hint">'+(oldOverrides?"Amount overrides from this frequency are kept for when you switch back. ":"")+(newOverrides?"Saved overrides for the new frequency will be restored.":"")+"</p>":"")+
  (tooLarge?'<p class="hint">A converted goal would exceed the supported amount. Choose Keep entered amounts or edit the goal first.</p>':"");
}
function openFrequency(){
 if(hasDraftInputs()){note("Save or discard unfinished edits before changing budget frequency.");return;}
 cadenceChoice.value=budgetCadence();amountChoice.value="convert";
 $("#frequency-status").textContent="";frequencyPreview();frequencyDialog.showModal();cadenceChoice.focus();
}
frequencyForm.addEventListener("change",frequencyPreview);
$("#frequency-cancel").addEventListener("click",()=>frequencyDialog.close());
frequencyDialog.addEventListener("close",()=>root.querySelector("[data-budget-frequency]")?.focus());
frequencyForm.addEventListener("submit",e=>{
 e.preventDefault();
 if($("#frequency-save").disabled||!Object.hasOwn(M.cadenceNames,cadenceChoice.value))return;
 const next=M.changeCadence(state,cadenceChoice.value,amountChoice.value==="convert");
 if(next===state)return;
 const updated={...book,years:{...book.years,[book.active]:next}};
 try{storeBook(updated);}catch{$("#frequency-status").textContent="Could not save. Your previous budget is unchanged.";return;}
 book=updated;state=next;recordEdit("Budget frequency");watchMode="single";cashPane="summary";
 if(book.appearance.openingView!=="last")chooseOpeningView();
 else{which="annual";rangeAnchor=0;weekOffset=0;}
 render();rememberView();frequencyDialog.close();note("Budget frequency saved for "+book.active+".");
});
function note(t){clearTimeout(timeout);const el=$("#notice");el.textContent=t;el.hidden=false;timeout=setTimeout(()=>{el.hidden=true;},4300);}
function feedback(t){if(clearDialog.open)$("#clear-year-status").textContent=t;else if(rollover.open)$("#rollover-status").textContent=t;else if(menu.open)$("#menu-status").textContent=t;else note(t);}
let viewOnlyCloud=false,cloudBackupsAllowed=true,spending=null;
const draftPanel=$("#household-local-draft"),draftText=$("#household-draft-text");
const viewOnlySelector='form[data-form]:not([data-form="trial"]) :is(input,select,textarea,button),[data-paid-bill],[data-budget-frequency],[data-remove]';
function applyViewOnlyControls(){
 if(viewOnlyCloud)for(const control of root.querySelectorAll(viewOnlySelector))control.disabled=true;
}
function draftLabel(control){
 const label=control.closest("label");
 const direct=label&&[...label.childNodes].filter(x=>x.nodeType===3).map(x=>x.textContent).join(" ").trim();
 return direct||control.getAttribute("aria-label")||control.name||"Value";
}
function draftValue(control){
 if(control.type==="checkbox")return control.checked?"Yes":"No";
 if(control.type==="radio"||control.tagName==="SELECT")return control.selectedOptions?.[0]?.textContent||control.value;
 return control.value===""?"(cleared)":control.value;
}
// Keep a read-only, window-local copy across view changes or a later cloud refresh.
// It is never uploaded, written to disk, or applied as part of a sync.
function keepDraftAfterAccessChange(){
 const lines=dirtyBudgetControls().map(c=>{
  const type=c.form?.dataset.form;
  const label=({bill:"Bill",loan:"Loan",base:"Budget defaults",expense:"Expense",goal:"Goal",override:"Override"})[type];
  const item=c.form?.elements.namedItem("name")?.value;
  return (label?label+(item?" (“"+item+"”)":"")+" · ":"")+draftLabel(c)+": "+draftValue(c);
 });
 if(menu.open&&settingsWouldLoseChanges()){
  const current=readDisplayDraft();
  for(const k of Object.keys(current)){
   if(JSON.stringify(current[k])===JSON.stringify(book.appearance[k]))continue;
   const ctrl=appearanceForm.elements.namedItem(k),value=current[k];
   const label=ctrl instanceof HTMLElement?draftLabel(ctrl):k.replace(/([A-Z])/g," $1").toLowerCase();
   lines.push("Appearance · "+label+": "+(Array.isArray(value)?value.join(", "):String(value)));
  }
  if(hexInput.value&&appearanceForm.elements.accent.value==="other"&&!Y.hex(hexInput.value))lines.push("Appearance · Accent color: "+hexInput.value);
  if(profileName($("#settings-welcome-name").value)!==(welcomeName??""))lines.push("Appearance · Welcome name: "+($("#settings-welcome-name").value||"(cleared)"));
  if($("#settings-welcome-enabled").checked!==welcomeEnabled)lines.push("Appearance · Welcome screen: "+($("#settings-welcome-enabled").checked?"On":"Off"));
  if($("#theme-name").value.trim())lines.push("Appearance · Theme name: "+$("#theme-name").value);
  const editor=menu.querySelector('[data-form="budget-field"]');
  if(editor&&labelInitial!==null){
   const before=new Map(JSON.parse(labelInitial));
   for(const [k,value] of new FormData(editor))if(String(value)!==before.get(k))
    lines.push("Category · "+k+": "+(value||"(cleared)"));
  }
 }
 if(!lines.length)return false;
 draftText.value=[draftText.value,lines.join("\n")].filter(Boolean).join("\n\n");
 draftPanel.hidden=false;
 draftPanel.open=false;
 return true;
}
function refreshCloudAccess(viewOnly,backupsAllowed){
 const kept=viewOnly&&!viewOnlyCloud&&keepDraftAfterAccessChange();
 viewOnlyCloud=viewOnly;cloudBackupsAllowed=backupsAllowed;
 document.body.toggleAttribute("data-household-view-only",viewOnly);
 document.body.toggleAttribute("data-household-member",!backupsAllowed);
 $("#appearance-footer").hidden=viewOnly||$("#appearance-tab").getAttribute("aria-selected")!=="true";
 for(const opt of $("#choose-year").options)if(opt.value==="new")opt.disabled=viewOnly;
 if(viewOnly){
  for(const form of [frequencyDialog,clearDialog,rollover])if(form.open)form.close();
 }
 if(kept){
  // Lock the original controls in place. A later redraw cannot remove the separate draft.
  applyViewOnlyControls();
  updateHistoryControls();
  feedback("Editing access changed. You can still copy your unfinished draft from the Household Budget banner.");
 }else render();
}
$("#household-draft-discard").addEventListener("click",()=>{
 if(!draftText.value||!confirm("Discard these unsaved details? Your saved budget won’t change."))return;
 draftText.value="";
 draftPanel.hidden=true;
 draftPanel.open=false;
 if(viewOnlyCloud)render();
 $("#cloud-open-sharing").focus();
});
function storeBook(data,{fromCloud=false}={}){
 if(viewOnlyCloud&&!fromCloud&&JSON.stringify({...data,active:book.active})!==JSON.stringify(book))
  throw Error("This Household Budget is view only.");
 if(startupWarning)throw Error(startupWarning);
 if(isScenario){
  const next=scenarioStore().write(entries=>{
   if(!entries.some(e=>e.id===scenarioId))throw Error("What-If budget no longer exists.");
   return entries.map(e=>e.id===scenarioId?{...e,book:data}:e);
  },scenarioRevision);
  scenarioRevision=next.rev;
  return;
 }
 window.TallyVault.save(data);
 queueMicrotask(()=>{if(!householdBudget)window.TallyAlerts?.changed();cloudControl?.changed();});
}
const editHistory=new Map(),historyLimit=40;
function yearHistory(){
 if(!editHistory.has(book.active))editHistory.set(book.active,{current:JSON.stringify(state),past:[],future:[]});
 return editHistory.get(book.active);
}
function updateHistoryControls(){
 const h=yearHistory();
 for(const [id,entries,verb] of [["undo-budget",h.past,"Undo"],["redo-budget",h.future,"Redo"]]){
  const el=document.getElementById(id),last=entries.at(-1);
  el.disabled=viewOnlyCloud||!last;
  el.title=last?verb+": "+last.label:"No saved changes to "+verb.toLowerCase();
 }
}
function recordEdit(label){
 const h=yearHistory(),after=JSON.stringify(state);
 if(after!==h.current){
  h.past.push({snapshot:h.current,label});
  if(h.past.length>historyLimit)h.past.shift();
  h.future.length=0;
  h.current=after;
 }
}
function dirtyBudgetControls(){
 return [...root.querySelectorAll('form[data-form]:not([data-form="trial"]) :is(input,select,textarea)')].filter(el=>{
  if(el.disabled||["file","button","submit","password","hidden"].includes(el.type))return false;
  if(el.type==="checkbox"||el.type==="radio")return el.checked!==el.defaultChecked;
  if(el.tagName==="SELECT"){
   const def=[...el.options].find(o=>o.defaultSelected)||el.options[0];
   return !!def&&def.value!==el.value;
  }
  return el.value!==el.defaultValue;
 });
}
const hasDraftInputs=()=>dirtyBudgetControls().length>0;
const hasUnfinishedWork=()=>spending?.dirty()||quickDraft||!!draftText.value||hasDraftInputs()||JSON.stringify(state)!==yearHistory().current||
 (menu.open&&!viewOnlyCloud&&settingsWouldLoseChanges());
function stepHistory(direction){
 if(viewOnlyCloud)return;
 const h=yearHistory(),source=direction==="undo"?h.past:h.future,target=direction==="undo"?h.future:h.past;
 const next=source.at(-1);if(!next)return;
 if(JSON.stringify(state)!==h.current){note("Save or back up the current changes before using Undo or Redo.");return;}
 if(hasDraftInputs()&&!confirm("Discard the unsaved form changes and "+direction+" the last saved budget change?"))return;
 const nextState=JSON.parse(next.snapshot),nextBook={...book,years:{...book.years,[book.active]:nextState}};
 try{storeBook(nextBook);}catch{note("Could not save this change. Your current budget was not changed.");return;}
 source.pop();target.push({snapshot:h.current,label:next.label});h.current=next.snapshot;
 book=nextBook;state=nextState;
 render();note((direction==="undo"?"Undid: ":"Redid: ")+next.label+".");
}
$("#undo-budget").addEventListener("click",()=>stepHistory("undo"));
$("#redo-budget").addEventListener("click",()=>stepHistory("redo"));
function save(msg,label="Budget edit",keepDraft=false){
 book.years[book.active]=state;
 try{storeBook(book);recordEdit(label);note(msg);}catch{note("Not saved in this browser. Back up all years before closing.");}
 if(keepDraft)refreshBudgetView(keepDraft);else render();
}
function commit(next,msg,resetYears=[],fromCloud=false){
 try{storeBook(next,{fromCloud});}catch{feedback("Could not save in this browser. Your previous saved years are unchanged.");return false;}
 for(const y of resetYears)editHistory.delete(y);
 book=next;
 state=book.years[book.active];ensureVisibleTab();
 which="annual";rangeAnchor=0;weekOffset=0;cashPane="summary";setupPane="home";
 refreshMenu();if(menu.open)renderCategorySettings();render();rememberView();feedback(msg);
 return true;
}
const appearanceForm=$("#appearance-form"), hexInput=appearanceForm.elements.accentHex;
const wheel=$("#color-wheel"), brightness=$("#accent-light"), colorSample=$("#accent-sample");
let wheelColor=Y.toHSV(book.appearance.accentHex);
function applyAccent(appearance,d=document.documentElement){
 const c=appearance.accentHex, custom=appearance.accent==="other";
 for(const v of ["--custom-accent","--custom-primary","--custom-header","--custom-soft","--custom-focus"])d.style.removeProperty(v);
 if(!custom)return;
 d.style.setProperty("--custom-accent",c);
 d.style.setProperty("--custom-primary",Y.themeColors(c).primary);
 d.style.setProperty("--custom-header",Y.mix(c,"#142034",.76));
 d.style.setProperty("--custom-soft",Y.mix(c,"#FFFFFF",.86));
 const focus=Y.luma(c)>.30?Y.mix(c,"#000000",.52):Y.luma(c)<.095?Y.mix(c,"#FFFFFF",.4):c;
 d.style.setProperty("--custom-focus",focus);
}
function paintWheel(c){
 const {h,s,v}=wheelColor,angle=h*Math.PI/180;
 wheel.style.setProperty("--wheel-black",String(1-v));
 $("#wheel-dot").style.left=(50+48*s*Math.sin(angle))+"%";
 $("#wheel-dot").style.top=(50-48*s*Math.cos(angle))+"%";
 brightness.value=String(Math.round(v*100));
 colorSample.style.backgroundColor=c;
 colorSample.style.color=Y.themeColors(c).sampleInk;
}
function syncAccent(){
 const custom=appearanceForm.elements.accent.value==="other";
 $("#custom-accent").hidden=!custom;
 hexInput.setCustomValidity("");
 if(!custom)return;
 const c=Y.hex(hexInput.value);
 if(c){wheelColor=Y.toHSV(c);paintWheel(c);}
 else hexInput.setCustomValidity("Enter 3 or 6 hex digits, like #3C77A2.");
}
function fromWheel(){
 const c=Y.fromHSV(wheelColor.h,wheelColor.s,wheelColor.v);
 hexInput.value=c;
 hexInput.setCustomValidity("");
 paintWheel(c);
}
appearanceForm.addEventListener("change",event=>{if(event.target.name==="accent")syncAccent();});
hexInput.addEventListener("input",syncAccent);
brightness.addEventListener("input",()=>{wheelColor.v=+brightness.value/100;fromWheel();});
function pickColor(e){
 const box=wheel.getBoundingClientRect(),x=(e.clientX-box.left-box.width/2)/(box.width/2),y=(e.clientY-box.top-box.height/2)/(box.height/2);
 wheelColor.h=(Math.atan2(x,-y)*180/Math.PI+360)%360;
 wheelColor.s=Math.min(1,Math.hypot(x,y));fromWheel();
}
wheel.addEventListener("pointerdown",e=>{if(e.button!==0)return;wheel.setPointerCapture?.(e.pointerId);pickColor(e);});
wheel.addEventListener("pointermove",e=>{if(e.buttons&1)pickColor(e);});
wheel.addEventListener("keydown",e=>{
 const arrows=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"];
 if(!arrows.includes(e.key))return;
 e.preventDefault();
 if(e.key==="ArrowLeft"||e.key==="ArrowRight")wheelColor.h=(wheelColor.h+(e.key==="ArrowRight"?5:355))%360;
 else wheelColor.s=Math.max(0,Math.min(1,wheelColor.s+(e.key==="ArrowUp"?.05:-.05)));
 fromWheel();
});
let dashboardDraft=null,demoMode="pair";
function setAppearance(target,appearance){
 for(const [key,value] of Object.entries({theme:appearance.theme,accent:appearance.accent,layout:appearance.layout,textSize:appearance.textSize,stripe:appearance.stripe,sticky:appearance.sticky}))target.dataset[key]=value;
 applyAccent(appearance,target);
}
function populateAppearance(appearance){
 for(const [key,value] of Object.entries(appearance)){
  const control=appearanceForm.elements.namedItem(key);
  if(!control)continue;
  if(control.type==="checkbox")control.checked=value==="yes";
  else control.value=value;
 }
 syncAccent();
}
function readDisplayDraft(){
 const values=Object.fromEntries(new FormData(appearanceForm));
 return Y.settings({...book.appearance,...values,stripe:appearanceForm.elements.stripe.checked?"yes":"no",sticky:appearanceForm.elements.sticky.checked?"yes":"no",...dashboardDraft});
}
function formSnapshot(form){
 return JSON.stringify([...new FormData(form)].map(([name,value])=>[name,String(value)]));
}
let labelInitial=null;
function settingsWouldLoseChanges(){
 const appearance=readDisplayDraft(),stored=book.appearance;
 if(JSON.stringify(appearance)!==JSON.stringify(stored))return true;
 if(appearanceForm.elements.accent.value==="other"&&!Y.hex(hexInput.value))return true;
 if(profileName($("#settings-welcome-name").value)!==(welcomeName??"")||$("#settings-welcome-enabled").checked!==welcomeEnabled)return true;
 if($("#theme-name").value.trim())return true;
 const editor=menu.querySelector('[data-form="budget-field"]');
 return !!editor&&labelInitial!==null&&formSnapshot(editor)!==labelInitial;
}
function closeBudgetSettings(){
 if(!viewOnlyCloud&&settingsWouldLoseChanges()&&!confirm("Close Settings without saving your changes?"))return;
 menu.close();
}
menu.addEventListener("cancel",event=>{event.preventDefault();closeBudgetSettings();});
function layoutDraft(appearance){
 const keys=["cardOrder","hiddenCards","tabOrder","hiddenTabs"];
 return Object.fromEntries(keys.map(k=>[k,[...appearance[k]]]));
}
function refreshTabPreview(){
 const [primary,extra]=phoneTabs(dashboardDraft);
 $("#main-tab-sample").innerHTML=primary.map(id=>'<span>'+Y.mainTabs[id]+'</span>').join("")+
  (extra.length?'<span>More</span>':"");
 const overflow=$("#main-tab-more-preview");
 overflow.hidden=!extra.length;
 overflow.textContent=extra.length?"In More: "+extra.map(id=>Y.mainTabs[id]).join(", "):"";

}
function refreshTabControls(){
 const {tabOrder,hiddenTabs}=dashboardDraft, visible=Y.visibleTabs(dashboardDraft);
 $("#main-tab-settings").innerHTML=tabOrder.map((id,i)=>{
  const name=Y.mainTabs[id],shown=!hiddenTabs.includes(id);
  const action=(dir,label,off)=>'<button type="button" data-nav-tab="'+id+'" data-nav-action="'+dir+'" aria-label="'+label+' '+name+'"'+(off?' disabled':'')+'>'+label+'</button>';
  return '<div class="dashboard-card-row"><label><input type="checkbox" data-nav-tab="'+id+'"'+
   (shown?' checked':'')+(shown&&visible.length===1?' disabled title="At least one tab must remain visible."':'')+
   '>'+name+'</label><div>'+action("up","Move up",i===0)+action("down","Move down",i===tabOrder.length-1)+'</div></div>';
 }).join("");
 refreshTabPreview();
}
function refreshDashboardControls(){
 const {cardOrder,hiddenCards}=dashboardDraft;
 $("#dashboard-card-settings").innerHTML=cardOrder.map((id,i)=>{
  const name=Y.dashboardCards[id],shown=!hiddenCards.includes(id);
  const btn=(dir,label,off)=>'<button type="button" data-card="'+id+'" data-card-action="'+dir+'" aria-label="'+label+" "+name+'"'+(off?" disabled":"")+'>'+label+'</button>';
  return '<div class="dashboard-card-row"><label><input type="checkbox" data-card="'+id+'"'+(shown?" checked":"")+'>'+name+'</label><div>'+btn("up","Move up",i===0)+btn("down","Move down",i===cardOrder.length-1)+'</div></div>';
 }).join("");
 $("#saved-themes").innerHTML=book.appearance.themes.map((t,i)=>'<div class="dashboard-card-row"><span>'+esc(t.name)+'</span><div><button type="button" data-theme-load="'+i+'">Load</button> <button type="button" data-theme-remove="'+i+'">Remove</button></div></div>').join("")||'<p class="hint">No saved themes yet.</p>';
}
function refreshDemo(){
 if($("#dashboard-sample").hidden)return;
 const appearance=readDisplayDraft(), target=$("#dashboard-preview");
 setAppearance(target,appearance);
 const seed={...M.blank(),incomeA:1450,incomeM:400,needs:410,discA:160,discM:60,bills:[{id:"rent",name:"Rent",day:5,amount:1370},{id:"net",name:"Internet",day:18,amount:68}],overrides:{"2027-01-03":{incomeA:870}}};
 const c=M.calculate(seed);
 displayDraft=appearance;
 try{
  target.innerHTML='<div class="sample-brand">'+esc(appearance.name)+'</div>'+plan(c,demoMode==="annual"?"annual":demoMode+"-0",true).replace(/ id="[^"]*"| aria-controls="[^"]*"/g,"");
 }finally{displayDraft=null;}
 for(const b of menu.querySelectorAll("[data-demo-view]"))b.setAttribute("aria-pressed",String(b.dataset.demoView===demoMode));
}
function setDemo(show){
 $("#dashboard-sample").hidden=!show;
 $("#budget-settings").classList.toggle("with-preview",show);
 const b=$("#show-dashboard-preview");
 b.textContent=show?"Hide dashboard preview":"Show dashboard preview";
 b.setAttribute("aria-expanded",String(show));
 refreshDemo();
}
appearanceForm.addEventListener("input",refreshDemo);
appearanceForm.addEventListener("change",e=>{
 const navId=e.target.dataset.navTab,id=e.target.dataset.card;
 if(navId&&e.target.matches('input[type=checkbox]')){
  const wasShown=!dashboardDraft.hiddenTabs.includes(navId);
  if(e.target.checked)dashboardDraft.hiddenTabs=dashboardDraft.hiddenTabs.filter(x=>x!==navId);
  else if(wasShown&&Y.visibleTabs(dashboardDraft).length>1)dashboardDraft.hiddenTabs=[...dashboardDraft.hiddenTabs,navId];
  refreshTabControls();
  ($("#main-tab-settings").querySelector('input[data-nav-tab="'+navId+'"]:not(:disabled)')||
   $("#reset-main-tabs")).focus();
 }
 if(id&&e.target.matches('input[type=checkbox]'))dashboardDraft.hiddenCards=e.target.checked?dashboardDraft.hiddenCards.filter(x=>x!==id):[...new Set([...dashboardDraft.hiddenCards,id])];
 refreshDemo();
});
function changeThemes(next,msg){
 const appearance=Y.settings({...book.appearance,themes:next});
 try{const update={...book,appearance};storeBook(update);book=update;refreshDashboardControls();feedback(msg);}
 catch{feedback("Could not save your themes.");}
}
menu.addEventListener("click", e=>{
 const b=e.target.closest("button");if(!b)return;
 const {card,cardAction,navTab,navAction,themeLoad,themeRemove,demoView}=b.dataset;
 if(b.id==="show-dashboard-preview"){setDemo($("#dashboard-sample").hidden);return;}
 if(demoView){demoMode=demoView;refreshDemo();return;}
 if(b.id==="reset-appearance"){
  const draft=readDisplayDraft(),stock=Y.settings();
  // Reset the look, not the budget title, first view, welcome name, or theme library.
  const visual=Y.settings({...stock,name:draft.name,openingView:draft.openingView,themes:draft.themes});
  dashboardDraft=layoutDraft(visual);
  populateAppearance(visual);refreshDashboardControls();refreshTabControls();setDemo(true);
  feedback("Default appearance is previewed. Save settings to apply it.");return;
 }
 if(b.id==="reset-main-tabs"||navAction){
  if(b.id==="reset-main-tabs"){
   dashboardDraft.tabOrder=Object.keys(Y.mainTabs);dashboardDraft.hiddenTabs=[];
  }else{
   const order=dashboardDraft.tabOrder,i=order.indexOf(navTab),j=i+(navAction==="up"?-1:1);
   if(i<0||j<0||j>=order.length)return;
   [order[i],order[j]]=[order[j],order[i]];
  }
  refreshTabControls();refreshDemo();
  if(navAction){
   const rowButtons=[...$("#main-tab-settings").querySelectorAll('button[data-nav-tab="'+navTab+'"]:not(:disabled)')];
   (rowButtons.find(button=>button.dataset.navAction===navAction)||rowButtons[0])?.focus();
  }
  return;
 }
 if(b.id==="reset-cards"||cardAction){
  if(b.id==="reset-cards"){dashboardDraft.cardOrder=Object.keys(Y.dashboardCards);dashboardDraft.hiddenCards=[];}
  else{
   const order=dashboardDraft.cardOrder,i=order.indexOf(card),j=i+(cardAction==="up"?-1:1);
   if(i<0||j<0||j>=order.length)return;
   [order[i],order[j]]=[order[j],order[i]];
  }
  refreshDashboardControls();refreshDemo();
  if(cardAction)$("#dashboard-card-settings").querySelector('[data-card="'+card+'"][data-card-action="'+cardAction+'"]:not(:disabled)')?.focus();
  return;
 }
 if(b.id==="save-theme"){
  const name=$("#theme-name").value.trim().slice(0,32),draft=readDisplayDraft();
  if(!name)return feedback("Enter a name for the theme.");
  const existing=book.appearance.themes;
  if(existing.some(t=>t.name.toLowerCase()===name.toLowerCase()))return feedback("Choose a different theme name.");
  if(existing.length>=24)return feedback("You can save up to 24 themes.");
  changeThemes([...existing,{name,...Object.fromEntries(Y.themeKeys.map(k=>[k,draft[k]]))}],"Theme saved.");
  $("#theme-name").value="";return;
 }
 if(themeLoad!==undefined){
  const theme=book.appearance.themes[+themeLoad];if(!theme)return;
  const draft=readDisplayDraft();
  for(const k of Y.themeKeys)draft[k]=theme[k];populateAppearance(draft);refreshDemo();feedback("Theme loaded. Save settings to apply it.");return;
 }
 if(themeRemove!==undefined){changeThemes(book.appearance.themes.filter((_,i)=>i!==+themeRemove),"Theme removed.");}
});
function refreshMenu(){
 const appearance=book.appearance,d=document.documentElement;
 setAppearance(d,appearance);
 const budgetName=$("#budget-name");budgetName.textContent=appearance.name;budgetName.title=appearance.name;
 document.title=appearance.name;
 dashboardDraft=layoutDraft(appearance);
 refreshNavigation();
 populateAppearance(appearance);
 $("#settings-welcome-name").value=welcomeName??"";
 $("#settings-welcome-enabled").checked=welcomeEnabled;
 refreshDashboardControls();refreshTabControls();refreshDemo();
 const select=$("#choose-year");
 select.replaceChildren(...Object.keys(book.years).sort((a,b)=>+b-+a).map(y=>new Option(y,y,false,y===book.active)));
 const next=nextYear();
 if(next){
  const group=document.createElement("optgroup");group.label="New budget";
  group.append(new Option("Start "+next+"…","new"));select.append(group);
 }
}
function nextYear(){
 const next=String(+book.active+1);
 return Y.validYear(next)&&!Object.hasOwn(book.years,next)?next:null;
}
function fileName(){return book.appearance.name.replace(/[^a-zA-Z0-9_-]+/g,"-").replace(/^-+|-+$/g,"")||"Budget";}
function download(name,contents,type){
 const url=URL.createObjectURL(new Blob([contents],{type}));
 const a=document.createElement("a");a.href=url;a.download=name;a.hidden=true;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function exportYear(){download(fileName()+"-"+book.active+".json",JSON.stringify(state,null,2),"application/json");}
function exportAll(){download(fileName()+"-All-Years.json",JSON.stringify(book,null,2),"application/json");}
async function restore(input){
 const file=input.files[0];if(!file)return;
 try{
  if(file.size>10e6)throw Error("Backup is too large.");
  const raw=JSON.parse(await file.text());
  const all=raw?.format==="lewis-budget-years";
  const imported=all?openCollection(raw):null;
  const one=all?null:normalize(raw);
  const active=all?imported.active:Y.yearOf(one);
  if(!Y.validYear(active))throw Error("Invalid backup year.");
  const entries=all?imported.years:{[active]:one};
  const conflicts=Object.keys(entries).filter(y=>Object.hasOwn(book.years,y));
  const question=conflicts.length?"Replace these saved years with the backup: "+conflicts.join(", ")+"? Other years will be kept.":"Add "+Object.keys(entries).join(", ")+" from this backup?";
  if(!confirm(question))return;
  commit({...book,years:{...book.years,...entries},active,appearance:all?imported.appearance:book.appearance},"Backup restored.",Object.keys(entries));
 }catch{feedback("Could not read this budget backup. Nothing was replaced.");}
 finally{input.value="";}
}
if(householdBudget)$("#alerts-tab").hidden=true;
 if(isScenario){
  document.body.dataset.whatIf="true";
  for(const id of ["alerts-tab","sharing-tab","welcome-preferences","tally-cloud","what-if-json-backups"]){
   const el=document.getElementById(id);if(el)el.hidden=true;
  }
  $("#backups-tab").textContent="Reset";
  $("#budget-tagline").textContent="What-If budget";
 }
const settingsTabs=[...menu.querySelectorAll('[role="tab"]:not([hidden])')];
function switchSettings(id,{focus=false}={}){
 const active=settingsTabs.find(t=>t.getAttribute("aria-controls")===id)||settingsTabs[0];
 for(const t of settingsTabs){
  const selected=t===active;
  t.setAttribute("aria-selected",String(selected));
  t.tabIndex=selected?0:-1;
  document.getElementById(t.getAttribute("aria-controls")).hidden=!selected;
 }
 $("#appearance-footer").hidden=active.id!=="appearance-tab"||viewOnlyCloud;
 $("#menu-status").textContent="";
 if(focus)active.focus();
}
for(const t of settingsTabs){
 t.addEventListener("click",()=>switchSettings(t.getAttribute("aria-controls")));
 t.addEventListener("keydown",e=>{
  const i=settingsTabs.indexOf(t),n=settingsTabs.length;
  const focus={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key];
  if(typeof focus!=="number")return;
  e.preventDefault();switchSettings(settingsTabs[focus].getAttribute("aria-controls"),{focus:true});
 });
}
function openBudgetSettings(section,label=null){
 closeMore();
 editingLabel=label;
 setDemo(false);$("#theme-name").value="";refreshMenu();renderCategorySettings();spending?.available();
 menu.showModal();
 switchSettings(section,{focus:true});
}
$("#budget-menu").addEventListener("click",()=>openBudgetSettings());
menu.addEventListener("click",e=>{
 const action=e.target.closest("button")?.dataset.menu;
 if(action==="close"){closeBudgetSettings();return;}
 if((isScenario||!cloudBackupsAllowed)&&(action==="export-year"||action==="export-all"))return;
 if(action==="export-year"){exportYear();feedback("Year export started.");}
 if(action==="export-all"){exportAll();feedback("Full backup export started.");}
 if(action==="clear-year")openClearYear();
});
const clearYearInput=$("#clear-year-confirm"),clearYearSubmit=$("#clear-year-submit");
let clearTarget=null;
function openClearYear(){
 if(viewOnlyCloud)return;
 if(clearDialog.open)return;
 if(settingsWouldLoseChanges()){feedback("Save or discard your settings changes before clearing a year.");return;}
 clearTarget=book.active;
 $("#clear-year-heading").textContent="Clear all for "+clearTarget+"?";
 $("#clear-year-label").textContent="Type "+clearTarget+" to confirm";
 clearYearSubmit.textContent="Clear "+clearTarget;
 clearYearSubmit.disabled=true;
 clearYearInput.value="";
 $("#clear-year-status").textContent="";
 clearDialog.showModal();
 $("#clear-year-cancel").focus();
}
clearYearInput.addEventListener("input",()=>{
 clearYearSubmit.disabled=clearYearInput.value!==clearTarget||clearTarget!==book.active;
});
$("#clear-year-cancel").addEventListener("click",()=>clearDialog.close());
clearDialog.addEventListener("close",()=>{
 clearTarget=null;
 $("#clear-year").focus();
});
$("#clear-year-backup").addEventListener("click",()=>{
 if(!clearDialog.open||clearTarget!==book.active)return;
 exportYear();
 feedback("Backup download started. Make sure the file is saved before clearing this year.");
});
$("#clear-year-form").addEventListener("submit",e=>{
 e.preventDefault();
 const year=clearTarget;
 if(!clearDialog.open||year==null)return;
 if(year!==book.active||clearYearInput.value!==year){
  feedback("Type "+year+" exactly to confirm.");return;
 }
 const next={...book,years:{...book.years,[year]:Y.clearYear(book.years[year])}};
 const message=year+" was cleared. Other years are unchanged.";
 if(commit(next,message,[year])){
  clearDialog.close();
  clearTarget=null;
  feedback(message);
 }
});
const rolloverForm=$("#new-year-form"),rolloverPreview=$("#year-rollover-preview"),rolloverCreate=$("#confirm-next-year"),rolloverMode=$("#carry-forward");
let rolloverDraft=null;
const shortCount=(n,one,many=one+"s")=>n+" "+(n===1?one:many);
function rolloverNumbers(p,today){
 const total=p.periods.reduce((acc,row)=>({income:acc.income+row.income,net:acc.net+row.net}),{income:0,net:0});
 return "Planned income "+usd(total.income)+" · Planned net "+usd(total.net);
}
function rolloverSummary(result,choices){
 const {next,start,finish,cutoff,excluded}=result;
 const activeFields=M.budgetFields(next).filter(f=>M.cents(next[f.id]));
 const counts=[shortCount(activeFields.filter(f=>f.kind==="income").length,"funded income source"),
  shortCount(activeFields.filter(f=>f.kind!=="income").length,"funded category","funded categories"),
  shortCount(next.bills.length,"bill"),shortCount(next.loans.length,"loan"),shortCount(next.expenses.length,"extra"),shortCount(next.goals.length,"goal")];
 const notes=[];
 if(choices.loans&&excluded.loans)notes.push(shortCount(excluded.loans,"loan") + " with no continuing balance or payments");
 if(choices.expenses&&excluded.expenses)notes.push(shortCount(excluded.expenses,"extra") + " without a charge in the new year");
 if(choices.goals&&excluded.goals)notes.push(shortCount(excluded.goals,"completed or expired goal"));
 return '<h3>'+esc("Preview of "+next.planYear)+'</h3><p>'+esc(start+" to "+finish+" · "+TallyLabelCadence(next))+'</p>'+
 '<p>'+esc(counts.join(" · "))+'</p><p>'+esc(rolloverNumbers(M.calculate(next,localToday())))+'</p>'+
 (notes.length?'<p class="hint">'+esc("Not carried: "+notes.join("; ")+".")+'</p>':'')+
 (next.goals.length?'<p class="hint">'+esc("Goal progress is based on contributions recorded through "+cutoff+".")+'</p>':'')+
 '<p class="hint">'+esc("Nothing has been saved. "+book.active+" will stay unchanged.")+'</p>';
}
const TallyLabelCadence=p=>M.cadenceNames[M.budgetCadence(p)];
function clearRollover(){
 rolloverDraft=null;rolloverPreview.hidden=true;rolloverPreview.replaceChildren();rolloverCreate.hidden=true;
 $("#rollover-choices").hidden=rolloverMode.value==="blank";
 $("#rollover-status").textContent="";
}
$("#choose-year").addEventListener("change",e=>{
 const active=e.target.value;
 if(active==="new"){
  e.target.value=book.active;
  if(viewOnlyCloud)return;
  const next=nextYear();if(!next)return;
  if(hasUnfinishedWork()){note("Save or discard your unfinished edits before starting a new year.");return;}
  rolloverMode.value="copy";
  $("#new-year-heading").textContent="Start "+next;
  $("#next-budget").textContent="Preview "+next;
  rolloverCreate.textContent="Create "+next+" budget";
  $("#rollover-help").textContent="Review "+book.active+", then choose what to carry forward. The old year stays saved.";
  $("#rollover-checks").innerHTML=Object.entries(Y.rolloverGroups).map(([id,label])=>'<label><input type="checkbox" name="'+id+'" checked> '+esc(label)+'</label>').join("");
  const previous=M.calculate(state,localToday());
  $("#year-rollover-review").innerHTML='<h3>'+esc(book.active+" at a glance")+'</h3><p>'+esc(rolloverNumbers(previous))+'</p>';
  clearRollover();rollover.showModal();
 }else if(Object.hasOwn(book.years,active)&&!commit({...book,active},"Opened "+active+"."))e.target.value=book.active;
});
$("#cancel-year").addEventListener("click",()=>rollover.close());
rollover.addEventListener("close",()=>{clearRollover();$("#choose-year").focus();});
rolloverForm.addEventListener("change",clearRollover);
rolloverForm.addEventListener("submit",e=>{
 e.preventDefault();const next=nextYear();
 if(!rollover.open||!next||viewOnlyCloud)return;
 clearRollover();
 try{
  const choices=Object.fromEntries(Object.keys(Y.rolloverGroups).map(id=>[id,rolloverMode.value!=="blank"&&rolloverForm.elements[id].checked]));
  const result=Y.guidedNext(state,next,choices,localToday());
  rolloverDraft={from:book.active,to:next,source:JSON.stringify(state),plan:result.next};
  rolloverPreview.innerHTML=rolloverSummary(result,choices);rolloverPreview.hidden=false;rolloverCreate.hidden=false;rolloverCreate.focus();
 }catch(err){feedback(err.message);}
});
rolloverCreate.addEventListener("click",()=>{
 const r=rolloverDraft;
 if(!r||!rollover.open||rolloverCreate.hidden||viewOnlyCloud)return;
 if(r.from!==book.active||r.to!==nextYear()||r.source!==JSON.stringify(state)||hasUnfinishedWork()||window.TallyVault.isCurrent?.()===false){
  clearRollover();feedback("The original budget changed or has unsaved edits. Review the next year again.");return;
 }
 const msg=r.to+" is ready. Your prior year is still saved.";
 if(commit({...book,active:r.to,years:{...book.years,[r.to]:r.plan}},msg)){rollover.close();note(msg);}
});
$("#menu-import").addEventListener("change",e=>{if(!isScenario&&cloudBackupsAllowed)restore(e.target);});
$("#appearance-form").addEventListener("submit",e=>{
 e.preventDefault();if(viewOnlyCloud)return;
 const values=Object.fromEntries(new FormData(e.target));
 if(values.accent==="other"&&!Y.hex(values.accentHex)){syncAccent();hexInput.reportValidity();return;}
 // Selecting a preset still retains the last custom color for the next visit.
 if(values.accent!=="other"&&!Y.hex(values.accentHex))hexInput.value=book.appearance.accentHex;
 const appearance=readDisplayDraft();
 try{
  const was=book.appearance.openingView,updated={...book,appearance},requested=profileName($("#settings-welcome-name").value),enabled=$("#settings-welcome-enabled").checked;
  storeBook(updated);book=updated;
  let nameFailed=false;
  if(!isScenario&&(requested!==(welcomeName??"")||enabled!==welcomeEnabled))try{storeWelcomeName(requested,enabled);}catch{nameFailed=true;}
  refreshMenu();ensureVisibleTab();
  if(was!==appearance.openingView&&tab==="plan"&&appearance.openingView!=="last")chooseOpeningView();
  refreshBudgetView();rememberView();
  feedback(nameFailed?"Appearance saved, but the welcome settings could not be saved.":"Settings saved.");
 }
 catch{feedback("Could not save your appearance settings.");}
});
function whatIf(){
 const eligible=state.loans.filter(l=>M.schedule(l).length);
 if(!eligible.length)return card(heading("Debt what-if")+'<p class=hint>Add a loan with a payment and first due date to compare extra payments.</p>');
 const opts=eligible.map(l=>'<option value="'+esc(l.id)+'">'+esc(l.name)+'</option>').join("");
 return card(heading("Debt what-if")+'<p class=hint>Compare the same extra amount on one or two loans. Previews don’t change your plan.</p>'+
 form("trial",'<div class=grid><label>First loan<select name=loanA required>'+opts+'</select></label><label>Compare another loan <select name=loanB><option value="">None</option>'+opts+'</select></label>'+
 field("amount","Extra amount","",'type=number required min=.01 max=1000000000 step=.01 inputmode=decimal')+field("from","On or after",localToday(),'type=date required')+'</div>'+actions("Compare payments"))+'<section id="whatif-result" aria-live="polite"></section>');
}
function trialResult(v){
 const selected=[state.loans.find(l=>l.id===v.loanA),state.loans.find(l=>l.id===v.loanB)].filter((l,i,a)=>l&&a.indexOf(l)===i);
 if(!selected.length||!M.validDate(v.from)||M.cents(v.amount)<=0)return '<p class=hint>Choose a loan, date and extra amount.</p>';
 const finish=rows=>{const last=rows.at(-1);return last&&!last.bal?date(last.t)+' '+new Date(last.t).getUTCFullYear():'Beyond 30 years';};
 return '<p class=hint>Starts on the first scheduled payment on or after '+esc(v.from)+'. Existing extras stay in both comparisons.</p>'+selected.map(l=>{
  const base=M.schedule(l),total=sum(base,"interest"),first=base.find(x=>M.iso(x.t)>=v.from);
  if(!first)return '<h3>'+esc(l.name)+'</h3><p class=hint>No payment in this schedule on or after that date.</p>';
  return '<h3>'+esc(l.name)+'</h3>'+line("Current plan",finish(base))+[false,true].map(recurring=>{
   const rows=M.schedule(l,{amount:v.amount,from:v.from,recurring});
   const done=base.at(-1)?.bal===0&&rows.at(-1)?.bal===0;
   const sub=done?usd(Math.max(0,total-sum(rows,"interest")))+" interest saved"+(base.length>rows.length?" · "+(base.length-rows.length)+" payments sooner":""):"Interest savings unavailable until both plans pay off.";
   return line(recurring?"Extra "+cadenceNotes[M.frequency(l.frequency)]:"Extra once",finish(rows))+'<p class="hint trial-note">'+sub+'</p>';
  }).join("");
 }).join("");
}
const wideScreen=window.matchMedia("(min-width: 1000px)");
const exportExcel=(c)=>'<button type="button" class="excel-export '+c+'" data-export-excel>Export for Excel</button>';
function periodItems(p){
 return p.items.map(x=>line(date(x.t)+" · "+esc(x.name)+(x.expenseType?" ("+x.expenseType+")":"")+
  (x.originalT!=null&&x.originalT!==x.t?" (moved from "+date(x.originalT)+")":""),usd(x.paid))).join("");
}
function categoryBreakdown(fields,periods){
 const byGoal=new Map();
 for(const p of periods)for(const g of p.goalItems||[])byGoal.set(g.name,(byGoal.get(g.name)||0)+g.paid);
 const goals=byGoal.size?'<section class="category-breakdown"><h3>Goal contributions</h3>'+
  [...byGoal].map(([n,v])=>line(esc(n),usd(v))).join("")+'</section>':"";
 return Object.keys(M.groups).map(kind=>{
  let hiddenTotal=0;
  const visible=fields.filter(f=>f.kind===kind).map(f=>{
   const amount=periods.reduce((total,p)=>total+p.values[f.id],0);
   if(f.hidden){hiddenTotal+=amount;return "";}
   const dates=kind==="income"&&periods.length<=2?periods.flatMap(p=>p.paydays[f.id]||[]):[];
   return amount?line(esc(f.name)+(dates.length?' <small class="payday-dates">'+dates.map(t=>date(t)).join(", ")+'</small>':""),usd(amount)):"";
  }).join("");
  const hidden=hiddenTotal?line("Hidden "+(kind==="income"?"income sources":"categories")+" (included)",usd(hiddenTotal)):"";
  return visible||hidden?'<section class="category-breakdown"><h3>'+M.groups[kind]+'</h3>'+visible+hidden+'</section>':"";
 }).join("")+goals;
}
function annualTable(periods,fields,unit="pay period"){
 const showGoals=periods.some(p=>p.goals);
 const cols=["Date range","Income","Scheduled expenses","Needs","Discretionary",...(showGoals?["Goals"]:[]),"Net"];
 return '<div class="annual-table-wrap"><p class="hint">Open a '+unit+' to see its income, categories, and scheduled expenses.</p><table class="annual-table" aria-label="Annual budget periods"><thead><tr>'+
 cols.map(c=>'<th scope="col">'+c+'</th>').join("")+'</tr></thead><tbody>'+
 periods.map((p,i)=>{
  const id="annual-details-"+p.i, dates=range(p.a,p.b);
  return '<tr data-period-row class="'+(i%2?'shade-row ':'')+(p.net<0?"shortfall-row":"")+'"><th scope="row"><button type="button" class="period-expand" aria-expanded="false" aria-controls="'+id+'">'+dates+'</button></th>'+
   [p.income,p.cost,p.needs,p.disc,...(showGoals?[p.goals]:[])].map(v=>'<td>'+usd(v)+'</td>').join("")+
   '<td class="period-net '+classes(p.net)+'">'+usd(p.net)+'</td></tr>'+
   '<tr id="'+id+'" class="period-breakdown" hidden><td colspan="'+cols.length+'">'+
   categoryBreakdown(fields,[p])+(periodItems(p)||'<p class="hint">No scheduled expenses in this period.</p>')+'</td></tr>';
 }).join("")+'</tbody></table></div>';
}
function hasPlanEntries(plan,fields){
 const entered=v=>v!==""&&v!=null&&Number.isFinite(+v);
 return fields.some(f=>entered(plan[f.id]))||
  Object.values(plan.overrides||{}).some(o=>fields.some(f=>entered(o[f.id])))||
  ["bills","loans","expenses"].some(k=>plan[k]?.length>0)||plan.goals?.some(g=>g.include);
}
function emptyPlan(switcher,pick){
 const icon='<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="2"/><path d="M8.5 7h7m-7 4h7m-7 4h5" stroke-linecap="round"/></svg>';
 return title("Cash Flows","Your income, expenses, and what’s left for the period.")+
  '<div class="workspace-grid plan-top empty-plan-top"><div class="range-panel">'+switcher+pick+'</div>'+
  card('<p>Planned net</p><strong>No entries yet</strong>'+exportExcel("excel-always"),"empty-plan-net")+'</div>'+
  card('<div class="empty-plan-icon">'+icon+'</div><h2>Add your first income or bill</h2>'+
   '<p class="hint">Add either one in Setup. Your totals, chart, and schedule will appear here when you save an entry.</p>'+
   '<div class="controls"><button type="button" class="primary" data-plan-start="income">Add income</button><button type="button" data-plan-start="bill">Add a bill</button></div>',"empty-plan");
}
function cashUpcoming(calc){
 const {upcoming}=M.upcomingAnalysis(calc,localToday(),"single",30);
 const list=upcoming.filter(x=>!x.settled).slice(0,3).map(item=>'<li><div><strong>'+esc(item.name)+'</strong><small>'+date(item.t)+' · '+esc(item.chargeKind)+'</small></div><strong>'+usd(item.paid)+'</strong></li>').join("");
 return card(heading("Upcoming bills",'<button type="button" data-cash-bills>See all</button>')+
  (list?'<ul class="cash-bill-list">'+list+'</ul>':'<p class="hint cash-no-bills">Nothing left due in the next 30 days in this budget year.</p>'),"cash-upcoming");
}
const timingScope="Based on dated income and scheduled charges, with no money carried in. Not your bank balance.";
function timingLine(x){
 return '<strong>'+usd(x.amount)+' to have on hand by '+date(x.date)+'</strong><span>Before the '+date(x.nextPay)+' paycheck</span>';
}
function cashTimeline(calc,selected){
 const events=[];
 for(const p of selected){
  for(const f of calc.fields.filter(f=>f.kind==="income")){
   const paydays=p.paydays[f.id]||[], amount=p.values[f.id];
   if(!paydays.length||amount<=0)continue;
   const cents=Math.trunc(amount/paydays.length), remainder=amount%paydays.length;
   paydays.forEach((t,i)=>events.push({t,name:f.name,amount:cents+(i<remainder?1:0),income:true,kind:"Paycheck"}));
  }
  for(const x of p.items)events.push({t:x.t,name:x.name,amount:x.paid,kind:x.chargeKind,settled:x.settled});
 }
 events.sort((a,b)=>a.t-b.t||Number(!!b.income)-Number(!!a.income));
 return card(heading("Dated activity")+ (events.length?'<ul class="cash-bill-list cash-timeline-list">'+events.map(x=>
  '<li><div><strong>'+esc(x.name)+'</strong><small>'+date(x.t)+" · "+esc(x.kind)+(x.settled?" · Paid":"")+'</small></div><strong class="'+(x.income?"positive":"")+'">'+
  (x.income?"+":"−")+usd(x.amount)+'</strong></li>').join("")+"</ul>":'<p class="hint">No dated paychecks or charges in this range.</p>')+
  '<p class="hint">Only income and charges with dates appear here. See Breakdown for all planned amounts.</p>',"cash-timeline");
}
function plan(calc,whichOverride=which,demo=false){
 const which=whichOverride,pref=display();
 const match=matchRange(which),mode=match?.[1]||"annual",isWeek=mode==="week";
 const ps=isWeek?calc.weeks:calc.periods;
 const index=match?Number(match[2]):0,span=mode==="pair"?2:1;
 const selected=match?ps.slice(index,index+span):ps,net=sum(selected,"net");
 const customTotals=categoryBreakdown(calc.fields,selected);
 const option=(id,label)=>'<option value="'+id+'"'+(which===id?' selected':'')+'>'+label+'</option>';
 const c=demo?"biweekly":budgetCadence(),unit=c==="monthly"?"month":c==="weekly"?"week":"pay period";
 const modes=[...(c==="biweekly"?[["week","Weekly"]]:[]),
  ["single",c==="biweekly"?"Biweekly":M.cadenceNames[c]],["pair",c==="monthly"?"Two months":c==="weekly"?"Two weeks":"Two periods"],["annual","Annual"]];
 const oneLabel=c==="monthly"?"Month":c==="weekly"?"Week":"Pay period", pairLabel=c==="monthly"?"Two-month":c==="weekly"?"Two-week":"Four-week";
 const modeLabel=modes.find(([id])=>id===mode)?.[1]||modes[1][1];
 const switcher='<fieldset class="date-modes"><legend>Date ranges</legend><div class="date-mode-buttons">'+modes.map(([id,label])=>'<button type="button" data-range-mode="'+id+'" aria-pressed="'+String(mode===id)+'">'+label+'</button>').join("")+'</div></fieldset>';
 const pick=mode==="annual"?'<p class="hint">All '+ps.length+' '+unit+'s</p>':'<label>Choose dates<select id="range">'+(mode==="pair"?ps.filter(p=>p.i%2===0).map(p=>option("pair-"+p.i,range(p.a,ps[p.i+1]?.b??p.b))):ps.map(p=>option(mode+"-"+p.i,range(p.a,p.b)))).join("")+'</select></label>'+
  (isWeek?'<details class="weekly-notes" data-keep-open="weekly-notes"><summary>How weekly totals work</summary><p class="hint">Weeks start on the same weekday as your first budget period. Bills, debt and dated expenses stay on their scheduled dates. Needs and discretionary totals are split evenly. Income follows each source’s pay dates; a biweekly income total is split across its scheduled paydays, or put in week one if there are no dates. Planned goal contributions go in the first week of their budget period.</p></details>':"");
 if(!demo&&!hasPlanEntries(state,calc.fields))return viewOnlyCloud?emptyPlan(switcher,pick):'<div id="cash-home-slot"></div><div id="tally-spending-slot"></div>';
 const goalTotal=sum(selected,"goals");
 const today=Date.parse(localToday()), timing=demo?null:M.paycheckTiming(calc,calc.periods,today,today+27*86400000).warnings[0];
 const timingCard=timing?card(heading("Between paychecks",'<button type="button" data-cash-timing>See details</button>')+
  '<div class="timing-summary">'+timingLine(timing)+'</div><p class="hint">'+timingScope+'</p>',"cash-timing"):"";
 const costs=[["Scheduled expenses",sum(selected,"cost"),"#3a76a5"],["Needs",sum(selected,"needs"),"#16816e"],["Discretionary",sum(selected,"disc"),"#93672e"],...(goalTotal?[["Goal contributions",goalTotal,"#65467e"]]:[]),["Planned savings",Math.max(0,net),"#91adbf"]];
 const total=costs.reduce((v,x)=>v+x[1],0);let cut=0;
 const arcs=costs.map(x=>{const a=cut;cut+=total?100*x[1]/total:0;return x[2]+" "+a+"% "+cut+"%";});
 const items=Object.entries(selected.flatMap(p=>p.items).reduce((acc,b)=>{const label=b.name+(b.expenseType?" ("+b.expenseType+")":"");acc[label]=(acc[label]||0)+b.paid;return acc;},Object.create(null)));
 const chartTitle=heading("Where it goes");
 const label=amount=>{
  const percent=(total?Math.round(100*amount/total):0)+"%";
  return pref.chartLabels==="percent"?percent:pref.chartLabels==="dollars"?usd(amount):usd(amount)+" · "+percent;
 };
 const chart=pref.chart==="bars"?'<div class="chart-bars">'+costs.map(x=>'<div>'+line(x[0],label(x[1]))+'<div class="chart-track" aria-hidden="true"><div style="width:'+(total?100*x[1]/total:0)+'%;background:'+x[2]+'"></div></div></div>').join("")+'</div>':
  '<div class="breakdown"><div class="ring'+(pref.chart==="donut"?" donut":"")+'" aria-hidden="true" style="background:'+(total?"conic-gradient("+arcs.join(",")+")":"var(--soft)")+'"></div><div>'+
  costs.map(x=>line('<span class=dot style="background:'+x[2]+'"></span>'+x[0],label(x[1]))).join("")+'</div></div>';
 const pieces={
  summary:card(heading("At a glance")+'<div class=amounts>'+metric("Take-home income",usd(sum(selected,"income")))+metric("Bills & debt",usd(sum(selected,"billsAndDebt")))+(sum(selected,"extraExpenses")?metric("One-time & temporary",usd(sum(selected,"extraExpenses"))):"")+metric("Needs",usd(sum(selected,"needs")))+metric("Discretionary",usd(sum(selected,"disc")))+(goalTotal?metric("Planned goal contributions",usd(goalTotal)):"")+'</div>'),
  chart:card(chartTitle+chart),
  categories:customTotals?card('<details class="category-totals"><summary>Income and category totals</summary>'+customTotals+'</details>',"category-totals-card"):"",
  expenses:'<div class="expense-summary">'+card(heading("Scheduled expenses")+(items.length?items.map(([n,v])=>line(esc(n),usd(v))).join("")+line("Total",usd(sum(selected,"cost"))):'<p class=hint>Add bills, loans, or one-time and temporary expenses.</p>'))+
   (calc.opening?card(heading("Before the first budget period")+line("Expenses due",usd(calc.opening))+'<p class=hint>These expenses are outside the budget’s budget period totals.</p>'):"")+"</div>",
  schedule:card(heading(which==="annual"?"Full schedule":isWeek?"Week details":selected.length===1?oneLabel+" details":pairLabel+" schedule",exportExcel("excel-mobile"))+
   (mode==="annual"?annualTable(demo?selected.slice(0,5):selected,calc.fields,unit):"")+
   '<div class="'+(mode==="annual"?"annual-mobile":"")+'">'+(demo?selected.slice(0,5):selected).map(p=>'<details><summary><span class="schedule-summary"><span>'+range(p.a,p.b)+'</span><span class="schedule-net '+classes(p.net)+'">'+usd(p.net)+'</span></span></summary>'+
   categoryBreakdown(calc.fields,[p])+periodItems(p)+"</details>").join("")+'</div>',"period-schedule")
 };
 const order=pref.cardOrder.filter(id=>!pref.hiddenCards.includes(id)&&pieces[id]), blocks=[];
 if(!demo){
  const current=cashPane;
  const label=mode==="annual"?"Annual · "+book.active:range(selected[0].a,selected.at(-1).b)+" · "+modeLabel;
  const controls='<details class="cash-date-control" data-keep-open="cash-dates"><summary>'+esc(label)+'</summary><div class="cash-date-options">'+switcher+pick+'</div></details>';
  const choose='<div class="cash-switcher" role="group" aria-label="Cash Flows view"'+(current==="summary"?' hidden':'')+'>'+Object.entries(cashPanes).map(([id,name])=>
   '<button type="button" data-cash-pane="'+id+'" aria-pressed="'+String(current===id)+'" aria-controls="cash-pane-'+id+'">'+name+'</button>').join("")+"</div>";
  const panel=(id,html)=>'<div id="cash-pane-'+id+'"'+(current===id?"":" hidden")+'>'+html+'</div>';
  const breakdownKeys=["summary","chart","categories"], datedKeys=["expenses","schedule"];
  const show=(ids)=>order.filter(id=>ids.includes(id)).map(id=>'<div class="plan-block" data-plan-card="'+id+'">'+pieces[id]+'</div>').join("");
  const breakdown=show(breakdownKeys);
  const dated=show(datedKeys);
  return '<h1>Cash Flows</h1>'+controls+choose+
   panel("summary",'<div id="cash-home-slot"></div><div id="tally-spending-slot"></div>'+timingCard)+
   panel("dates",(mode!=="annual"&&!pref.hiddenCards.includes("schedule")?cashTimeline(calc,selected):"")+dated+(pref.hiddenCards.includes("schedule")?card(heading("Download the full year",exportExcel("excel-always"))):""))+
   panel("breakdown",breakdown||card('<p class="hint">These cards are hidden. You can restore them in Settings → Appearance.</p>'));
 }
 const point=id=>'<div class="plan-block" data-plan-card="'+id+'">'+pieces[id]+'</div>';
 for(let i=0;i<order.length;i++){
  const id=order[i],next=order[i+1],group=[id,next];
  if(group.includes("summary")&&group.includes("chart")||mode!=="annual"&&group.includes("expenses")&&group.includes("schedule")){
   blocks.push('<div class="plan-pair">'+point(id)+point(next)+'</div>');i++;
  }else blocks.push(point(id));
 }
 return title("Cash Flows","See what comes in, what’s due, and what’s left.")+'<div class="workspace-grid plan-top"><div class="range-panel">'+switcher+pick+'</div>'+
 card('<p>'+ (which==="annual"?"Annual planned net":isWeek?"Weekly net":selected.length===1?oneLabel+" net":pairLabel+" net")+'</p><div class="amount '+classes(net)+'">'+usd(net)+'</div><p class=hint>Income less planned outflows'+ (goalTotal?", including goal contributions.":".")+'</p>'+exportExcel(pref.hiddenCards.includes("schedule")?"excel-always":"excel-desktop"),"hero")+"</div>"+(!demo?(!pref.hiddenCards.includes("summary")?'<div class="cash-headline-totals">'+
 metric("Income",usd(sum(selected,"income")))+metric("Planned outflows",usd(sum(selected,"cost")+sum(selected,"needs")+sum(selected,"disc")+goalTotal))+'</div>':"")+timingCard+cashUpcoming(calc):"")+blocks.join("");

}
function budgetCheckup(calc,hasEntries){
 const flags=M.budgetCheckup(state,calc),count=flags.length;
 const actions={income:"Edit pay schedule",bill:"Edit bill",loan:"Open loan",expense:"Open expense"};
 const labels={income:"Income",bill:"Bill",loan:"Debt",expense:"Extras"};
 return card('<details class="budget-checkup" data-keep-open="budget-checkup"><summary><span>Budget Checkup</span><span class="checkup-count">'+
  (count?count+(count===1?" item to review":" items to review"):hasEntries?"No issues found":"No entries yet")+'</span></summary>'+
  '<p class="hint">Checks what flows into the selected budget year. Nothing changes until you edit an entry.</p>'+
  (count?'<ul class="checkup-list">'+flags.map(f=>'<li class="checkup-flag"><div><span class="checkup-kind">'+
   (f.level==="timing"?"Date range · ":"")+labels[f.target]+'</span><h3>'+esc(f.name)+'</h3><p>'+esc(f.detail)+'</p></div>'+
   '<button type="button" data-check-kind="'+f.target+'" data-check-id="'+esc(f.id)+'" aria-label="'+
   esc(actions[f.target]+": "+f.name)+'">'+actions[f.target]+'</button></li>').join("")+'</ul>':
   '<p class="hint">'+(hasEntries?"No missing amounts, paydays, or loan schedules were flagged.":"Add income, bills, or debts to run a checkup.")+'</p>')+"</details>","checkup-card");
}
function analysis(calc){
 const wk=budgetCadence()==="biweekly"&&watchMode==="week";
 const view=M.upcomingAnalysis(calc,localToday(),wk?"week":"single",upcomingDays);
 const {start,end,upcoming,watchStart,watchEnd,tightest,shortfalls}=view;
 const hasEntries=hasPlanEntries(state,calc.fields),unit=wk?"week":periodName();
 const option=(key,v,text,active)=>'<button type="button" data-'+key+'="'+v+'" aria-pressed="'+String(active)+'">'+text+'</button>';
 const watchButtons=budgetCadence()!=="biweekly"?"":'<div class="analysis-controls" role="group" aria-label="Cash-flow time scale">'+
  option("watch-mode","week","Weekly",watchMode==="week")+option("watch-mode","single","Biweekly",watchMode==="single")+'</div>';
 const billButtons='<div class="analysis-controls" role="group" aria-label="Upcoming bill date range">'+
  option("upcoming-days",14,"14 days",upcomingDays===14)+option("upcoming-days",30,"30 days",upcomingDays===30)+'</div>';
 let watch;
 if(!tightest)watch='<p class="hint">No upcoming budget periods in this year.</p>';
 else if(!hasEntries)watch='<p class="hint">Add income or bills in Setup to see a cash-flow forecast.</p>';
 else{
  const p=tightest,items=[...p.items].sort((a,b)=>b.paid-a.paid||a.t-b.t).slice(0,2);
  const status=p.net<0?"Projected shortfall":p.net===0?"Nothing left in this range":"Projected amount left";
  const noPay=p.income===0?'<p class="hint">No income is scheduled for this '+unit+'.</p>':"";
  const drivers=items.length?'<p class="analysis-drivers"><strong>Largest scheduled charges:</strong> '+
   items.map(x=>esc(x.name)+" ("+usd(x.paid)+")").join(", ")+'</p>':"";
  watch='<p class="hint">Full '+(unit+"s")+' that overlap '+range(watchStart,watchEnd)+'. '+
   (shortfalls?shortfalls+" "+unit+(shortfalls===1?"":"s")+" projected short.":"No projected shortfalls.")+'</p>'+
   '<div class="analysis-spotlight"><div><div class="analysis-caption">Tightest '+unit+' · '+range(p.a,p.b)+'</div><div class="analysis-amount '+classes(p.net)+'">'+usd(p.net)+'</div>'+
   '<p>'+status+'</p></div><button type="button" data-watch-plan="'+(wk?"week":"single")+"-"+p.i+'">Open in Cash Flows</button></div>'+
   '<div class="amounts">'+metric("Planned income",usd(p.income))+metric("Planned expenses",usd(p.cost+p.needs+p.disc+p.goals))+'</div>'+noPay+drivers;
 }
 const timing=M.paycheckTiming(calc,calc.periods,watchStart,watchEnd);
 const timingCard=card('<div class="row"><h2 id="between-paychecks">Between paychecks</h2></div>'+
  (timing.warnings.length?'<ul class="timing-list">'+timing.warnings.map(x=>'<li class="timing-summary">'+timingLine(x)+'</li>').join("")+'</ul>':
   '<p class="hint">'+(!hasEntries?"Add income and bills to check their timing.":timing.undated?"No gaps found where all income had dates.":"No gaps flagged before a later dated paycheck.")+'</p>')+
  (timing.undated?'<p class="hint">Some income has no dates. Give each income source a pay schedule to check those periods.</p>':"")+
  '<p class="hint">'+timingScope+' This doesn’t include undated spending or savings goals.</p>',"analysis-timing");
 const rows=upcoming.map(x=>{
  const action=x.settled?"Undo paid":"Mark paid";
  const button=x.chargeKind==="Bill"&&x.key?'<button class="bill-status-button" type="button" data-paid-bill="'+esc(x.key)+
   '" aria-label="'+action+': '+esc(x.name)+' due '+date(x.t)+'">'+action+'</button>':"";
  return '<li class="analysis-bill'+(x.settled?' is-paid':'')+'">'+
   '<time datetime="'+M.iso(x.t)+'">'+date(x.t)+'</time><span class="analysis-bill-name">'+esc(x.name)+
   '<small>'+esc(x.chargeKind)+(x.originalT!=null&&x.originalT!==x.t?" · moved from "+date(x.originalT):"")+
   (x.settled?' · <b class="bill-paid-label">Paid</b>':"")+'</small></span><strong>'+usd(x.paid)+'</strong>'+button+'</li>';
 }).join("");
 const list=start>end?'<p class="hint">This budget has no upcoming dates.</p>':
  '<p class="hint">'+range(start,end)+' · Scheduled bills, debt and one-time or temporary expenses.</p>'+
  (upcoming.length?'<ul class="analysis-bills">'+rows+'</ul>'+line("Total coming due",usd(sum(upcoming.filter(x=>!x.settled),"paid"))):'<p class="hint">Nothing is scheduled in this date range.</p>');
 return title("Analysis","See where your budget is tight and what’s coming due.")+
  '<div class="analysis-cards">'+card(heading("Cash-flow watch",watchButtons)+watch+
   '<p class="hint analysis-foot">Based on planned income and spending, not your bank balance or payments already made.</p>',"cash-watch")+timingCard+
  card(heading("Upcoming bills",billButtons)+list,"upcoming-bills")+budgetCheckup(calc,hasEntries)+'</div>';
}
function billForm(b={}){return form("bill",'<div class=grid>'+field("name","Bill name",b.name,'type=text required maxlength=80 class=full')+field("amount","Monthly amount",b.amount,'type=number required min=0 step=.01 inputmode=decimal')+field("day","Due day (1–31)",b.day,'type=number required min=1 max=31 step=1 inputmode=numeric')+'</div>'+actions(b.id?"Save bill":"Add bill"),b.id);}
function billOverrideForm(period,calc){
 const charges=calc.billSources.filter(b=>b.originalT>=period.a&&b.originalT<=period.b).sort((a,b)=>a.originalT-b.originalT||a.name.localeCompare(b.name));
 if(!charges.length)return '<p class=hint>No monthly bills originally due in this period.</p>';
 const options=charges.map(b=>'<option value="'+esc(b.key)+'">'+esc(date(b.originalT)+" · "+b.name+" · "+usd(b.paid)+(b.edit?.action==="skip"?" (skipped)":b.edit?.action==="move"?" (moved to "+b.edit.date+")":""))+'</option>').join("");
 const min=M.iso(calc.periods[0].a),max=M.iso(calc.periods.at(-1).b);
 return '<p class=hint>Pick a bill under its original budget period. This changes only one charge in your budget.</p>'+
 form("bill-override",'<div class=grid><label>Bill charge<select name="charge" required><option value="">Choose a bill</option>'+options+'</select></label>'+
 '<label>Action<select name="action"><option value="move">Move to another date</option><option value="skip">Skip this charge</option><option value="restore">Restore original date</option></select></label>'+
 field("newDate","New date","",'type=date required min="'+min+'" max="'+max+'"')+'</div>'+actions("Save bill change"),M.iso(period.a));
}
function budgetInputs(fields,values,detailsId){
 const unit=f=>detailsId!=="base"?"Total for this "+(budgetCadence()==="biweekly"?"two-week period":periodName()):
  f.kind==="income"?(f.pay?.mode==="period"?"Take-home per "+currentUnit():"Take-home per paycheck"):"Amount per "+currentUnit();
 const groups=items=>Object.keys(M.groups).map(kind=>{
  const same=items.filter(f=>f.kind===kind);
  return same.length?'<fieldset class="budget-input-group"><legend>'+M.groups[kind]+'</legend><div class="grid">'+
    same.map(f=>field(f.id,esc(f.name)+' <small class="budget-amount-unit">'+unit(f)+'</small>',values[f.id])).join("")+'</div></fieldset>':"";
 }).join("");
 const hidden=fields.filter(f=>f.hidden);
 return groups(fields.filter(f=>!f.hidden))+
  (hidden.length?'<details class="hidden-budget-fields" data-keep-open="hidden-'+esc(detailsId)+'"><summary>Hidden items ('+hidden.length+')</summary><p class="hint">These amounts still count in your budget.</p>'+groups(hidden)+'</details>':"");
}
function payEditor(pay={mode:"period"}){
 const descriptions={
  period:"follows budget start date",weekly:"every 7 days",biweekly:"every 14 days",
  semimonthly:"e.g., 1st and 15th",monthly:"e.g., the 15th",manual:"dates you enter"
 };
 const labels={...M.payKinds,period:"Each budget period"};
 const options=Object.entries(labels).map(([k,v])=>'<option value="'+k+'"'+(pay.mode===k?' selected':'')+'>'+v+' ('+descriptions[k]+')</option>').join("");
 return '<div class="income-schedule-fields"><label>Pay schedule<select name="payMode">'+options+'</select></label>'+
  '<div class="grid"><div data-pay-show="first">'+field("payFirst","First payday",pay.first,'type=date')+'</div>'+
  '<div data-pay-show="day">'+field("payDay","Pay day (1–31)",pay.days?.[0],'type=number min=1 max=31 step=1')+'</div>'+
  '<div data-pay-show="second">'+field("paySecond","Second pay day (1–31)",pay.days?.[1],'type=number min=1 max=31 step=1')+'</div></div>'+
  '<label data-pay-show="dates">Pay dates<textarea name="payDates" rows="3" placeholder="2027-01-15, 2027-02-12">'+esc(pay.dates?.join("\n")||"")+'</textarea></label>'+
  '<p class="hint" data-pay-show="days">Shorter months use the last day when needed.</p>'+
  '<p class="hint">With a dated schedule, enter the take-home amount per paycheck here. With Each budget period, enter the total for the full budget period instead.</p></div>';
}
function syncPayEditor(form){
 const box=form.querySelector(".income-schedule-fields");if(!box)return;
 box.hidden=!!form.elements.kind&&form.elements.kind.value!=="income";
 const amount=form.elements.payAmount;if(amount)amount.disabled=box.hidden;
 const mode=form.elements.payMode.value,visible={
  first:["weekly","biweekly"].includes(mode),day:["monthly","semimonthly"].includes(mode),
  second:mode==="semimonthly",dates:mode==="manual",days:["monthly","semimonthly"].includes(mode)
 };
 for(const el of box.querySelectorAll("[data-pay-show]")){
  el.hidden=!visible[el.dataset.payShow];
  const control=el.querySelector("input,textarea");if(control){control.disabled=box.hidden||el.hidden;control.required=!control.disabled&&el.dataset.payShow!=="dates";}
 }
}
menu.addEventListener("change",e=>{
 const f=e.target.closest('[data-form="budget-field"]');
 if(f&&["kind","payMode"].includes(e.target.name))syncPayEditor(f);
});
let editingLabel=null;
function categorySettingsContent(fields){
 const action=(id,command,label,name,disabled=false,display=label)=>'<button type="button" data-field-action="'+command+'" data-field-id="'+esc(id)+'" title="'+esc(name?label+" "+name:label)+'" aria-label="'+esc(name?label+" "+name:label)+'"'+(disabled?" disabled":"")+'>'+display+'</button>';
 const editor=(f)=>{
  const id=f?.id||"",add=!f,label=add?"Add":"Save";
  const kind=add?'<fieldset class="label-kind"><legend>Type</legend><div class="setting-choices">'+Object.entries(M.groups).map(([k,n],i)=>'<label><input type="radio" name="kind" value="'+k+'"'+(!i?" checked":"")+'><span>'+n+'</span></label>').join("")+'</div></fieldset>':"";
  return form("budget-field",field("name","Label",f?.name||"",'type=text required maxlength=60')+kind+((add||f.kind==="income")?payEditor(f?.pay).replace('<div class="income-schedule-fields">','<div class="income-schedule-fields">'+field("payAmount","Take-home amount",state[id]??"")):"")+
    '<div class="label-editor-actions">'+(add?"":'<button type="button" class="danger delete-label" data-field-action="delete" data-field-id="'+esc(id)+'">Delete label</button>')+action(id,"cancel","Cancel","")+'<button type="submit" class="primary">'+label+'</button></div>',id);
 };
 const sections=Object.keys(M.groups).map(kind=>{
  const same=fields.filter(f=>f.kind===kind);
  return '<section class="budget-field-group"><h3>'+M.groups[kind]+'</h3>'+
   (same.length?same.map((f,i)=>
    '<div class="budget-field-row" data-field-row="'+esc(f.id)+'"><div class="budget-label-line"><span class="budget-label-name">'+esc(f.name)+(f.kind==="income"&&f.pay.mode!=="period"?' <small class="pay-cadence">'+M.payKinds[f.pay.mode]+'</small>':"")+(f.hidden?' <span class="override-status">Hidden</span>':"")+'</span>'+
    '<div class="label-controls">'+action(f.id,"edit","Edit",f.name)+action(f.id,"visibility",f.hidden?"Show":"Hide",f.name)+
    action(f.id,"up","Move up",f.name,i===0,"↑")+action(f.id,"down","Move down",f.name,i===same.length-1,"↓")+'</div></div>'+
    (editingLabel===f.id?editor(f):"")+'</div>'
   ).join(""):'<p class="hint">No items yet.</p>')+'</section>';
 }).join("");
 return '<div class="row category-heading"><div><h3>Labels for '+esc(book.active)+'</h3><p class="hint">Hidden items still count in totals and exports.</p></div>'+action("","add","Add item","")+'</div>'+
  (editingLabel===""?editor(null):"")+sections;
}
function renderCategorySettings(){
 $("#settings-categories").innerHTML=categorySettingsContent(M.budgetFields(state));
 for(const f of $("#settings-categories").querySelectorAll("form"))syncPayEditor(f);
 const live=$("#settings-categories").querySelector("form");
 labelInitial=live?formSnapshot(live):null;
}
function refreshBudgetView(skip=null){
  const draft=new Map();
  for(const f of root.querySelectorAll("form[data-form]")){
   const key=f.dataset.form+":"+f.dataset.id;
   if(key===skip)continue;
   draft.set(key,[...f.elements].filter(el=>el.name&&["INPUT","SELECT","TEXTAREA"].includes(el.tagName)&&el.type!=="file").map(el=>[el.name,el.value]));
  }
  render();
  for(const f of root.querySelectorAll("form[data-form]")){
   const values=draft.get(f.dataset.form+":"+f.dataset.id)||[];
   for(const [key,value] of values){const input=f.elements.namedItem(key);if(input)input.value=value;}
   if(f.dataset.form==="base"&&f.elements.start)updateBudgetStartRange(f.elements.start);
   const select=f.querySelector('select[name="action"]');if(select)select.dispatchEvent(new Event("change",{bubbles:true}));
  }
}
function saveCategories(data,msg,focusId,focusAction){
 const next={...book,years:{...book.years,[book.active]:data}};
 try{storeBook(next);}catch{feedback("Could not save. Your previous labels and amounts are unchanged.");return;}
 book=next;state=data;editingLabel=null;recordEdit(msg.replace(/\..*$/,""));updateHistoryControls();
 if(["plan","overview","analysis"].includes(tab))refreshBudgetView();
 renderCategorySettings();
 const row=focusId?menu.querySelector('[data-field-row="'+focusId+'"]'):null;
 const focus=focusAction&&row?.querySelector('[data-field-action="'+focusAction+'"]:not(:disabled)');
 (focus||row?.querySelector('[data-field-action="edit"]')||menu.querySelector('[data-field-action="add"]'))?.focus();
 feedback(msg);
}
menu.addEventListener("submit",e=>{
 if(viewOnlyCloud&&e.target.closest("#categories-pane,#appearance-pane")){e.preventDefault();return;}
 const f=e.target;
 if(f.dataset.form!=="budget-field")return;
 e.preventDefault();
 const v=Object.fromEntries(new FormData(f)),id=f.dataset.id;
 const fields=M.budgetFields(state),record=id?fields.find(field=>field.id===id):null;
 const name=M.fieldName(v.name),kind=record?.kind||v.kind;
 if(!name||!Object.hasOwn(M.groups,kind)||(id&&!record))return feedback("Enter a label and choose its type.");
 if(fields.some(field=>field.kind===kind&&field.id!==id&&field.name.toLowerCase()===name.toLowerCase()))return feedback("That label already exists in this group.");
 let pay;
 if(kind==="income"){
  const mode=v.payMode||"period",dates=(v.payDates||"").trim().split(/[\s,;]+/).filter(Boolean);
  if(mode==="manual"&&(dates.length>366||dates.some(d=>!M.validDate(d))))return feedback("Use up to 366 dates in YYYY-MM-DD format.");
  pay=M.paySchedule({mode,first:(["monthly","semimonthly"].includes(mode)&&record?.pay?.mode===mode?record.pay.first:v.payFirst),days:mode==="semimonthly"?[v.payDay,v.paySecond]:[v.payDay],dates});
  if(pay.mode!==mode)return feedback("Enter a valid first payday or distinct monthly pay days.");
 }
 const next={...state,fields};
 if(record){record.name=name;if(pay){record.pay=pay;if(Object.hasOwn(v,"payAmount"))next[id]=budgetValue(v.payAmount);}}
 else {
  if(fields.length>=80)return feedback("This budget has reached its limit of 80 items.");
  const unique=globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2);
  const fieldId="custom_"+unique.replace(/[^a-z0-9]/gi,"").toLowerCase();
  fields.push({id:fieldId,name,kind,hidden:false,...(pay?{pay}:{})});
  next[fieldId]=pay?budgetValue(v.payAmount):"";
 }
 saveCategories(next,pay?"Income saved.":record?"Label saved.":"Label added.",id);
});
menu.addEventListener("click",e=>{
 const button=e.target.closest("button[data-field-action]");if(!button||viewOnlyCloud)return;
 const action=button.dataset.fieldAction,id=button.dataset.fieldId;
 if(action==="edit"||action==="add"||action==="cancel"){
  editingLabel=action==="cancel"?null:id;
  renderCategorySettings();
  const target=action!=="cancel"?menu.querySelector('[data-form="budget-field"] [name="name"]'):
   menu.querySelector(id?'[data-field-action="edit"][data-field-id="'+id+'"]':'[data-field-action="add"]');
  target?.focus();return;
 }
 const fields=M.budgetFields(state),i=fields.findIndex(f=>f.id===id);
 if(i<0)return;
 const f=fields[i];
 if(action==="delete"){
  if(!confirm("Delete “"+f.name+"” from "+book.active+"? This removes its default amount and all period overrides for this year. Other years are unchanged."))return;
  const overrides=Object.create(null);
  for(const [date,old] of Object.entries(state.overrides)){
   const copy={...old};delete copy[id];
   if(Object.values(copy).some(v=>v!==""&&v!=null))overrides[date]=copy;
  }
  const next={...state,fields:fields.filter(x=>x.id!==id),overrides};
  delete next[id];
  next.removedFields=M.removedStockFields({removedFields:[...(state.removedFields||[]),id]});
  saveCategories(next,"Label deleted from "+book.active+".");
  return;
 }
 if(action==="visibility")f.hidden=!f.hidden;
 else{
  const order=fields.map((v,j)=>v.kind===f.kind?j:-1).filter(j=>j>=0),j=order[order.indexOf(i)+(action==="up"?-1:1)];
  if(j==null)return;
  [fields[i],fields[j]]=[fields[j],fields[i]];
 }
 saveCategories({...state,fields},action==="visibility"?(f.hidden?"Hidden from the main view. Its amounts still count.":"Visible again."):"Order saved.",f.id,action);
});
function budgetStartRange(value){
 if(!M.validDate(value))return "";
 const first=M.periodRanges({...state,start:value})[0];
 return "First budget range: "+range(first.a,first.b);
}
function updateBudgetStartRange(input){
 const preview=input.form?.querySelector("#budget-start-preview");
 if(preview)preview.textContent=budgetStartRange(input.value);
}
function overview(calc){
 const frequencyControl='<button class="setup-frequency" type="button" data-budget-frequency><span>Budget frequency</span><strong>'+M.cadenceNames[budgetCadence()]+'</strong></button>';
 const labelsButton='<button type="button" class="configure-labels" data-open-categories>Edit paychecks &amp; labels</button>';
 const startField=field("start","Budget start date",state.start,'type=date required aria-describedby="budget-start-help budget-start-preview"')+
  '<p class="hint budget-start-help" id="budget-start-help">This anchors your budget ranges. Monthly budgets start on the first day of the chosen month. Set actual paydays separately under Edit paychecks &amp; labels.</p>'+
  '<output class="budget-start-preview" id="budget-start-preview">'+budgetStartRange(state.start)+'</output>';
 const monthlyBills=card(heading("Monthly bills")+'<p class=hint>Due days past the end of a month use its last day.</p>'+
 (state.bills.length?'<div class="bill-column-labels" aria-hidden="true"><span>Bill</span><span>Monthly amount</span><span>Due day</span></div>':"")+
 state.bills.map(b=>'<details class="bill-entry" data-keep-open="bill-'+esc(b.id)+'"><summary><span class="bill-mobile">'+esc(b.name)+" · "+usd(M.cents(b.amount))+" · day "+b.day+'</span>'+
 '<span class="bill-desktop"><span class="bill-name">'+esc(b.name)+'</span><span>'+usd(M.cents(b.amount))+'</span><span>Day '+b.day+'</span></span></summary>'+billForm(b)+
 '<button class=danger data-remove=bill data-id="'+esc(b.id)+'">Remove bill</button></details>').join("")+
 '<details data-keep-open="add-bill"'+(state.bills.length?"":" open")+'><summary>Add a bill</summary>'+billForm()+"</details>");
 const overrides=card(heading("Period overrides")+'<p class=hint>Open a budget period to change just that period.</p>'+calc.periods.map(p=>{
  const k=M.iso(p.a),o=state.overrides[k]||{};
  const items=calc.billSources.filter(b=>b.originalT>=p.a&&b.originalT<=p.b);
  const moved=items.filter(b=>b.edit?.action==="move").length,skipped=items.filter(b=>b.edit?.action==="skip").length;
  const label=(n,verb)=>n+" "+(n===1?"bill":"bills")+" "+verb;
  const badges=[moved?label(moved,"moved"):"",skipped?label(skipped,"skipped"):""].filter(Boolean);
  const status=badges.length?' <span class="override-status">'+badges.join(' · ')+'</span>':"";
  const nested=(name,caption,body)=>'<details class="override-option" data-keep-open="'+k+'-'+name+'"><summary>'+caption+'</summary>'+body+'</details>';
  return '<details class="override-period" data-keep-open="'+k+'"><summary>'+range(p.a,p.b)+status+'</summary>'+
   nested("spending","Adjust income &amp; spending",'<p class=hint>Enter the total for this budget period, not an amount per paycheck. Leave a field blank to use its default, or enter 0 to replace the default.</p>'+
    form("override",budgetInputs(calc.fields,o,k)+actions("Save period"),k))+
   nested("bill","Move or skip a bill",billOverrideForm(p,calc))+"</details>";
 }).join(""));
 const backup=card('<details class="backup-options" data-keep-open="backup"'+(wideScreen.matches?"":" open")+'><summary>Backup &amp; privacy</summary>'+heading("Backup & privacy")+'<p class=hint>Your budget is saved to your account and kept on this device for offline use. A backup file is a separate copy you control. Exported files aren’t password-protected. Restoring a backup replaces only the matching budget years after you confirm.</p><div class=controls><button id=export>Export backup</button><label>Restore backup<input id=import type=file accept=".json,application/json"></label></div></details>',"backup-card");
 if(!compactNav.matches)return title("Setup","Set your usual take-home pay, allocations and bill dates.")+frequencyControl+
  '<div class="workspace-grid overview-columns"><div>'+card(heading("Budget defaults",labelsButton)+form("base",startField+
  budgetInputs(calc.fields,state,"base")+actions("Save defaults")))+monthlyBills+"</div>"+overrides+"</div>"+backup;

 const nIncome=calc.fields.filter(f=>f.kind==="income"&&!f.hidden).length,nSpend=calc.fields.filter(f=>f.kind!=="income"&&!f.hidden).length;
 const nBills=state.bills.length;
 const rows=[
  ["income",nIncome+" "+(nIncome===1?"income source":"income sources")+" · Edit dates and amounts"],
  ["bills",nBills+" "+(nBills===1?"recurring bill":"recurring bills")+" · Edit due days and amounts"],
  ["spending",nSpend+" "+(nSpend===1?"category":"categories")+" · Set your usual amounts"],
  ["overrides","Change one period, move or skip a bill"],
  ["expenses","Add a one-time or temporary charge"]
 ];
 const route=(id,text)=>'<button type="button" class="setup-link" data-setup-action="'+id+'"><span><strong>'+
  (setupPanes[id]||"Extra expenses")+'</strong><small>'+esc(text)+'</small></span><span class="setup-chevron" aria-hidden="true">›</span></button>';
 const panels={
  income:card(heading("Budget defaults",labelsButton)+form("base",startField+
   budgetInputs(calc.fields.filter(f=>f.kind==="income"),state,"base")+actions("Save income"),"income")),
  bills:monthlyBills,
  spending:card(heading("Planned spending",'<button type="button" data-open-categories>Edit labels</button>')+
   form("base",budgetInputs(calc.fields.filter(f=>f.kind!=="income"),state,"base").replace('hidden-base','hidden-spending')+actions("Save spending"),"spending")),
  overrides
 };
 const back='<button class="setup-back" type="button" data-setup-action="home">Back to Setup</button>';
 return '<div class="setup-hub"'+(setupPane==="home"?"":" hidden")+'>'+title("Setup","Change one part of your budget at a time.")+
  frequencyControl+'<div class="setup-links">'+rows.map(([id,text])=>route(id,text)).join("")+'</div>'+
  '<button type="button" class="setup-backup" data-open-backups>Sync &amp; Backups</button></div>'+
  Object.entries(panels).map(([id,html])=>'<section data-setup-screen="'+id+'"'+(setupPane===id?"":" hidden")+'>'+back+'<h1 tabindex="-1">'+setupPanes[id]+'</h1>'+html+'</section>').join("");
}
function loanForm(l={}){
 const current=M.frequency(l.frequency);
 const cadence='<label>Payment frequency<select name="frequency">'+["weekly","biweekly","monthly"].map(k=>'<option value="'+k+'"'+(k===current?' selected':'')+'>'+cadenceLabels[k]+(k==="biweekly"?" (every 2 weeks)":"")+'</option>').join("")+'</select></label>';
 return form("loan",'<div class=grid>'+field("name","Loan name",l.name,'type=text required maxlength=80')+cadence+field("first","First due date",l.first,'type=date required')+field("balance","Starting balance",l.balance,'type=number required min=.01 step=.01 inputmode=decimal')+field("rate","Annual interest rate (%)",l.rate,'type=number required min=0 max=100 step=.001 inputmode=decimal')+field("term","Term (months, optional)",l.term,'type=number min=1 max=360 step=1 inputmode=numeric')+field("payment","Required amount per payment",l.payment)+field("extra","Extra amount per payment",l.extra)+(isScenario&&l.id?field("whatIfStopAfter","What-If: keep regular payments through",l.whatIfStopAfter,'type=date'):"")+'</div><p class=hint>Changing frequency doesn’t convert amounts. Enter what you pay each time.</p>'+actions(l.id?"Save loan":"Add loan"),l.id);
}
function extraDates(l,rows){
 const due=new Set(rows.map(r=>M.iso(r.t)));
 const saved=Object.keys(l.once||{}).filter(k=>M.cents(l.once[k])>0);
 const option=(key,label)=>'<option value="'+key+'">'+label+'</option>';
 const savedOptions=saved.sort().map(k=>option(k,k+' · '+usd(M.cents(l.once[k]))+' saved'+(due.has(k)?"":" (off schedule)")));
 const upcoming=[...due].filter(k=>!saved.includes(k)).map(k=>option(k,k));
 return (savedOptions.length?'<optgroup label="Saved extras">'+savedOptions.join("")+'</optgroup>':"")+(upcoming.length?'<optgroup label="Scheduled payments">'+upcoming.join("")+'</optgroup>':"");
}
function goalForm(g={}){
 const isPercent=g.mode==="percent";
 const control=(name,label,value,enabled,max)=>'<label data-goal-value="'+name+'"'+(enabled?"":" hidden")+'>'+label+
  '<input name="'+name+'" type="number" min=".01" max="'+max+'" step=".01" inputmode="decimal" value="'+esc(value)+'"'+(enabled?" required":" disabled")+'></label>';
 return form("goal",'<div class="grid">'+field("name","Goal name",g.name,'type=text required maxlength=60 placeholder="Car insurance"')+
  field("target","Target amount",g.target,'type=number required min=.01 max=1000000000 step=.01 inputmode=decimal')+
  field("saved","Already set aside before logging",g.saved,'type=number min=0 max=1000000000 step=.01 inputmode=decimal')+
  field("deadline","Target date (optional)",g.deadline,'type=date')+
  '<label>Contribution rule<select name="mode"><option value="fixed"'+(!isPercent?' selected':'')+'>Fixed amount</option><option value="percent"'+(isPercent?' selected':'')+'>Percentage of what’s left</option></select></label>'+
  control("fixed","Amount per "+currentUnit(),g.fixed,!isPercent,1000000000)+control("percent","Percentage of money left",g.percent,isPercent,100)+
  '</div><p class="hint">Percentage goals share what’s left after bills, normal spending, and fixed goal contributions. If nothing’s left, the suggestion is $0.</p>'+
  '<div class="compact-checks goal-switches"><label><input type="checkbox" name="include"'+(g.include?' checked':'')+'> Include in Cash Flows</label>'+
  (g.id?'<label><input type="checkbox" name="paused"'+(g.paused?' checked':'')+'> Pause future contributions</label>':'')+'</div>'+
  '<p class="hint">Track-only is the default. Including a goal in Cash Flows reserves money on paper; it doesn’t move money. Log contributions separately to count toward the target.</p>'+
  actions(g.id?"Save goal":"Add goal"),g.id);
}
function goalEntryForm(g,calc,today){
 const periods=calc.periods;
 const current=periods.find(p=>M.iso(p.a)<=today&&M.iso(p.b)>=today);
 const selected=current?.i??(today<M.iso(periods[0].a)?0:periods.at(-1).i);
 const logs=Object.entries(g.log).filter(([k,v])=>k<=today||M.cents(v)===0);
 const options=periods.slice().reverse().map(p=>{
  const match=logs.filter(([k])=>k>=M.iso(p.a)&&k<=M.iso(p.b));
  const paid=match.reduce((n,[,v])=>n+M.cents(v),0);
  const amount=match.length?(paid/100).toFixed(2):"";
  return '<option value="'+M.iso(p.a)+'" data-logged="'+amount+'" data-future="'+String(M.iso(p.a)>today)+'"'+(p.i===selected?' selected':'')+'>'+range(p.a,p.b)+(M.iso(p.a)>today?" · Upcoming":"")+(match.length?" · "+(paid?usd(paid)+" recorded":"Skipped"):"")+'</option>';
 }).join("");
 return form("goal-log",'<div class="grid"><label>Budget period<select name="period">'+options+'</select></label>'+
  '<label>What happened<select name="action"><option value="amount">Set money aside</option><option value="skip">Skipped this period</option><option value="clear">Clear the entry</option></select></label>'+
  field("amount","Actual amount",'','type=number min=.01 max=1000000000 step=.01 inputmode=decimal required')+
  '</div><p class="hint">One entry per budget period. You can skip a future period, but only record money already set aside. Clearing an entry leaves it unlogged.</p>'+actions("Save contribution"),g.id);
}
function syncGoalInputs(f,changed){
 if(f.dataset.form==="goal"){
  for(const key of ["fixed","percent"]){
   const active=f.elements.mode.value===key,input=f.elements[key];
   input.disabled=!active;input.required=active;input.closest("label").hidden=!active;
  }
 }else if(f.dataset.form==="goal-log"){
  const option=f.elements.period.selectedOptions[0],future=option?.dataset.future==="true";
  f.elements.action.options[0].disabled=future;
  if(changed==="period"||!changed){
   const saved=option?.dataset.logged||"";
   f.elements.action.value=future||saved!==""&&+saved===0?"skip":"amount";
   const amount=!future&&saved!==""&&+saved>0?saved:"",action=f.elements.action.value;
   f.elements.amount.value=amount;
   if(!changed){
    for(const opt of f.elements.action.options)opt.defaultSelected=opt.value===action;
    f.elements.amount.defaultValue=amount;
   }
  }
  const enabled=!future&&f.elements.action.value==="amount";
  f.elements.amount.disabled=!enabled;f.elements.amount.required=enabled;f.elements.amount.closest("label").hidden=!enabled;
 }
}
function goals(calc){
 const today=localToday();
 const cards=calc.goalProgress.map(({goal:g,saved,target,left,count,next,logs})=>{
  const percent=Math.min(100,Math.floor(saved*100/target));
  const due=g.deadline?date(Date.parse(g.deadline))+" "+g.deadline.slice(0,4):"No deadline";
  const flags=[g.include?"Included in Cash Flows":"Track only",g.paused?"Paused":"",left===0?"Goal reached":g.deadline&&g.deadline<today?"Past target date":""].filter(Boolean).join(" · ");
  const remaining=left?line("Still needed",usd(left)):line("Still needed",usd(0));
  const pacing=g.deadline&&left&&!g.paused&&count?
   '<p class="hint">To reach the target: about <strong>'+usd(Math.ceil(left/count))+'</strong> per remaining budget period ('+count+' left in this year). This doesn’t change your rule.</p>':"";
  const details=g.paused||!left?"":next?
   line("Suggested for "+range(next.period.a,next.period.b),usd(next.amount))+
   (next.amount?'<p class="hint">'+(g.include?"Planned net with goal: ":"Planned net if added on top: ")+
   '<strong class="'+classes(g.include?next.period.net:next.period.net-next.amount)+'">'+usd(g.include?next.period.net:next.period.net-next.amount)+'</strong></p>':""):
   '<p class="hint">No unlogged budget periods remain before the target date in this year.</p>';
  const history=logs.length?'<details data-keep-open="goal-history-'+esc(g.id)+'"><summary>Contribution history ('+logs.length+')</summary>'+
   logs.slice().reverse().map(v=>line(date(v.t)+" "+v.date.slice(0,4),v.amount?usd(v.amount):v.date>today?"Planned skip":"Skipped")).join("")+'</details>':"";
  return card('<details class="goal-entry" data-keep-open="goal-'+esc(g.id)+'"><summary><div><strong>'+esc(g.name)+'</strong><small>'+flags+' · '+due+'</small></div>'+
    '<span class="goal-progress-summary">'+usd(saved)+" / "+usd(target)+'</span></summary>'+
    '<progress class="goal-progress" max="100" value="'+percent+'" aria-label="'+esc("Progress for "+g.name)+'"></progress>'+remaining+details+pacing+
    '<details data-keep-open="goal-log-'+esc(g.id)+'"><summary>Log or skip a contribution</summary>'+goalEntryForm(g,calc,today)+'</details>'+history+
    '<details data-keep-open="goal-settings-'+esc(g.id)+'"><summary>Edit goal</summary>'+goalForm(g)+
    '<button type="button" class="danger" data-remove="goal" data-id="'+esc(g.id)+'">Remove goal</button></details></details>',"goal-card");
 }).join("");
 return title("Goals","Set a target, choose how to contribute, and track what you actually set aside.")+
  '<div class="goal-cards">'+cards+card('<details data-keep-open="add-goal"'+(cards?"":" open")+'><summary>Add a goal</summary>'+goalForm()+'</details>',"goal-card add-goal")+'</div>';
}
function debt(){
 return title("Debt","Track loan payments, payoff timelines and one-time extras.")+'<div class="workspace-grid debt-columns">'+
 card(heading("Your loans")+'<p class=hint>Use the lender’s required payment, or leave it blank and enter the term for an estimate. Interest is estimated using the annual rate divided by 52, 26 or 12 payments. Check your lender’s terms before changing how you pay.</p>'+
 state.loans.map(l=>{const rows=M.schedule(l),last=rows.at(-1),payoff=l.whatIfStopAfter?"Scenario ends "+esc(l.whatIfStopAfter):last?(last.bal===0?date(last.t)+" "+new Date(last.t).getUTCFullYear():"Beyond 30 years"):"Check loan setup";return '<details><summary>'+esc(l.name)+' · '+usd(M.cents(l.balance))+' · '+cadenceLabels[M.frequency(l.frequency)]+'<span class="loan-payoff">Estimated payoff: <strong>'+payoff+'</strong></span></summary>'+loanForm(l)+(last?line("Projected interest",usd(sum(rows,"interest")))+form("extra",'<div class=grid><label>Payment date<select name=due>'+extraDates(l,rows)+'</select></label>'+field("value","One-time extra","",'type=number required min=0 step=.01 inputmode=decimal')+'</div><p class=hint>Enter 0 to remove a saved extra. If the payment date moves, the extra counts at the next scheduled payment, if any.</p>'+actions("Save one-time extra"),l.id)+'<details><summary>Amortization schedule</summary><p class="hint amort-scroll-hint">Swipe or scroll to see all columns.</p><div class="scroll amort-scroll" role="region" aria-label="Amortization table" tabindex="0"><table class="amort"><thead><tr><th scope="col">Date</th><th scope="col">Payment</th><th scope="col">Extra</th><th scope="col">Interest</th><th scope="col">Balance</th></tr></thead><tbody>'+rows.map(r=>"<tr><td>"+M.iso(r.t)+"</td><td>"+usd(r.paid)+"</td><td>"+usd(r.additional)+"</td><td>"+usd(r.interest)+"</td><td>"+usd(r.bal)+"</td></tr>").join("")+"</tbody></table></div></details>":'<p class=hint>Check the payment, term and due date. The payment plus extra must cover the interest and reduce principal.</p>')+'<button class=danger data-remove=loan data-id="'+l.id+'">Remove loan</button></details>';}).join("")+
 '<details'+(state.loans.length?"":" open")+'><summary>Add a loan</summary>'+loanForm()+"</details>")+whatIf()+"</div>";
}
function expenseForm(e={}){
 const today=localToday(),suggested=today<state.start?state.start:today;
 const repeat=M.expenseFrequency(e.repeat),once=repeat==="once",first=e.date||suggested;
 const options=[["once","One time"],["weekly","Weekly"],["biweekly","Biweekly (every 2 weeks)"],["monthly","Monthly"]];
 return form("expense",'<div class=grid>'+field("name","Expense name",e.name,'type=text required maxlength=80 placeholder="Car repair"')+
 '<label>Frequency<select name="repeat">'+options.map(([k,n])=>'<option value="'+k+'"'+(k===repeat?' selected':'')+'>'+n+'</option>').join("")+'</select></label>'+
 '<label><span data-expense-date-label>'+(once?"Expense date":"Start date")+'</span><input name="date" type="date" required value="'+esc(first)+'"></label>'+
 '<label'+(once?' hidden':'')+'>End date <span class=hint>(inclusive)</span><input name="endDate" type="date" min="'+esc(first)+'" value="'+esc(e.endDate)+'"'+(once?' disabled':' required')+'></label>'+
 '<label><span data-expense-amount-label>'+(once?"Amount":"Amount each time")+'</span><input name="amount" type="number" required min=".01" max="1000000000" step=".01" inputmode="decimal" value="'+esc(e.amount)+'"></label></div>'+
 actions(e.id?"Save expense":"Add expense"),e.id);
}
function expenseExtraForm(e){
 const saved=e.extraPayment,mode=saved?.mode||"amount",applied=M.expensePayoff(e);
 const status=saved?(applied.paid?line("Extra on "+esc(saved.date),usd(applied.paid)):'<p class=hint>No later charges remain for this extra payment to cover.</p>'):"";
 const options=[["amount","Enter an extra amount"],["full","Pay remaining in full"],...(saved?[["none","Remove extra payment"]]:[])];
 return '<details><summary>One-time extra payment'+(saved?" · saved":"")+'</summary>'+status+
  form("expense-extra",'<div class=grid><label>Payment option<select name="mode">'+options.map(([k,n])=>'<option value="'+k+'"'+(k===mode?' selected':'')+'>'+n+'</option>').join("")+'</select></label>'+
   '<label>Payment date<input name="date" type="date" required max="'+esc(e.endDate)+'" value="'+esc(saved?.date||e.date)+'"></label>'+
   '<label'+(mode==="full"?' hidden':'')+'>Extra amount<input name="amount" type="number" min=".01" max="1000000000" step=".01" inputmode="decimal" value="'+esc(saved?.amount)+'"'+(mode==="full"?' disabled':' required')+'></label></div>'+
   '<p class=hint>This changes the budget only. It covers later scheduled charges, starting with the last one. Any regular charge due that day still counts.</p>'+actions("Save extra payment"),e.id)+'</details>';
}
function expenses(calc){
 const periods=calc.periods,start=periods[0].a,end=periods.at(-1).b,upper=end+86400000;
 const year=new Date(start),monthStart=Date.UTC(year.getUTCFullYear(),year.getUTCMonth(),1);
 const records=state.expenses.slice().sort((a,b)=>a.date.localeCompare(b.date));
 const inPlan=sum(periods,"extraExpenses");
 const dated=t=>date(t)+" "+new Date(t).getUTCFullYear();
 const list=records.map(e=>{
  const repeat=M.expenseFrequency(e.repeat),once=repeat==="once",t=Date.parse(e.date);
  const charges=M.expenseOccurrences(e,start,upper),opening=M.expenseOccurrences(e,monthStart,start);
  const period=once?periods.find(p=>t>=p.a&&t<=p.b):null;
  const description=period?"Pay period: "+range(period.a,period.b):charges.length?
    charges.length+(charges.length===1?" charge":" charges")+" in this budget · "+usd(sum(charges,"paid")):
    opening.length?"Before the first budget period; excluded from planned net.":"No charges in the current budget dates.";
  const span=once?dated(t):cadenceLabels[repeat]+" · "+dated(t)+" to "+dated(Date.parse(e.endDate));
  return '<details><summary>'+esc(e.name)+' · '+usd(M.cents(e.amount))+(once?"":" each")+' <span class="loan-payoff">'+span+'</span></summary><p class=hint>'+description+'</p>'+expenseForm(e)+(once?'':expenseExtraForm(e))+
   '<div class=controls><button type=button class=danger data-remove=expense data-id="'+e.id+'">Remove expense</button></div></details>';
 }).join("");
 return title("Extra expenses","Add a one-time expense or a temporary recurring charge with a start and end date.")+'<div class="workspace-grid extras-columns">'+
 card(heading("Added to the current budget",'<strong>'+usd(inPlan)+'</strong>')+ (list||'<p class=hint>No expenses added here yet.</p>'))+
 card(heading("Add an expense")+expenseForm())+"</div>";
}
function openAskTarget(target){
 if(!target||householdBudget)return "This link isn’t available in the current budget.";
 const tabs=Y.visibleTabs(book.appearance);
 const destination=({period:"plan",loan:"debt",goal:"goals",spending:"overview","review-bills":"overview","review-income":"overview","review-checkup":"analysis"})[target.kind];
 if(!destination)return "This link is no longer available.";
 if(!tabs.includes(destination))return "That tab is hidden. Show it in Settings → Appearance → Main tabs.";
 // Asked only once the link is known to lead somewhere.
 const kept="Your unsaved edits are still there.";
 const leave=()=>{
  if(!hasDraftInputs())return true;
  if(!confirm("Leave this screen and discard unsaved edits?"))return false;
  // Cleared now, so the tab switch does not ask a second time.
  for(const el of dirtyBudgetControls())el.form?.reset();
  return true;
 };
 const activate=()=>{tab=destination;closeMore();render();rememberView();window.scrollTo(0,0);};
 if(["spending","review-bills","review-income"].includes(target.kind)){
  if(!leave())return kept;
  setupPane=({spending:"spending","review-bills":"bills","review-income":"income"})[target.kind];
  activate();root.querySelector("[data-setup-screen="+setupPane+"] h1")?.focus({preventScroll:true});
  return "";
 }
 if(target.kind==="review-checkup"){
  if(!leave())return kept;
  switchBudgetTab("analysis");
  const panel=root.querySelector(".budget-checkup");if(panel){panel.open=true;panel.querySelector("summary")?.focus();}
  return "";
 }
 if(target.kind==="period"){
  if(!M.validDate(target.date))return "That period is no longer available.";
  const date=Date.parse(target.date);
  const range=M.periodRanges(state).find(x=>date>=x.a&&date<=x.b);
  if(!range)return "That date isn’t in the selected budget year.";
  if(!leave())return kept;
  which="single-"+range.i;rangeAnchor=range.i;weekOffset=0;cashPane="dates";
  activate();
  (root.querySelector(".cash-date-control summary")||$("#range"))?.focus({preventScroll:true});
  return "";
 }
 const kind=target.kind,items=kind==="loan"?state.loans:state.goals;
 if(!items.some(entry=>entry.id===target.id))return "That item isn’t in this budget anymore.";
 if(!leave())return kept;
 switchBudgetTab(destination);
 const form=[...root.querySelectorAll('form[data-form="'+kind+'"]')].find(x=>x.dataset.id===target.id);
 if(form){
  for(let pane=form.parentElement;pane&&pane!==root;pane=pane.parentElement)if(pane.tagName==="DETAILS")pane.open=true;
  const focus=form.querySelector(kind==="loan"?'[name="balance"]':'[name="target"]');
  focus?.focus({preventScroll:true});focus?.scrollIntoView?.({block:"center"});
 }
 return "";
}
const quickDialog=$("#tally-quick-paycheck");
let quickDraft=false,quickOpener=null,practice=null,intro=null;
const introKey="tally-main-quickstart-v1";
function markIntroSeen(){try{localStorage.setItem(introKey,"1");}catch{}}
function closeQuickstart(force=false){
 if(!quickDialog.open)return;
 if(!force&&quickDraft&&!confirm("Close setup without saving these entries?"))return;
 quickDraft=false;quickDialog.close();
}
quickDialog.addEventListener("input",()=>{quickDraft=true;});
quickDialog.addEventListener("change",()=>{quickDraft=true;});
quickDialog.addEventListener("cancel",e=>{e.preventDefault();closeQuickstart();});
$("#tally-quick-close").addEventListener("click",()=>closeQuickstart());
quickDialog.addEventListener("close",()=>{
 $("#tally-quick-content").replaceChildren();
 quickDraft=false;quickOpener?.focus();
});
function openPractice(){
 practice??=window.TallyPractice?.mount({el:window.TallyQuickUI.el});
 return practice?.open();
}
function openQuickstart(){
 if(quickDialog.open||viewOnlyCloud)return;
 const source=state,year=book.active;
 if(hasPlanEntries(state,M.budgetFields(state))){note("This year already has entries. Use Setup to change them.");return;}
 const mod=window.TallyQuickstart;
 if(!mod)return;
 quickOpener=document.activeElement;
 markIntroSeen();
 const complete=(proposed,firstPayDate)=>{
  if(source!==state||year!==book.active||viewOnlyCloud||!M.validDate(firstPayDate)||JSON.stringify(state)!==yearHistory().current)return false;
  try{
   const nextState=normalize(proposed),t=Date.parse(firstPayDate),ix=M.periodRanges(nextState).findIndex(p=>p.a<=t&&p.b>=t);
   if(Y.yearOf(nextState)!==year||ix<0)return false;
   const next={...book,years:{...book.years,[year]:nextState}};
   storeBook(next);book=next;state=nextState;recordEdit("First pay period setup");
   tab="plan";cashPane="summary";which="single-"+ix;rangeAnchor=ix;weekOffset=0;
   closeQuickstart(true);render();rememberView();window.scrollTo(0,0);
   note("First pay period saved. Check your plan below.");return true;
  }catch{note("Couldn’t save setup. Your existing budget is unchanged.");return false;}
 };
 $("#tally-quick-content").replaceChildren(mod.render({state,year:Number(year),today:localToday(),el:window.TallyQuickUI.el,money:usd,complete,close:()=>closeQuickstart(),openSample:openPractice}));
 quickDialog.showModal();
}
function maybeQuickIntro(){
 if(!window.TallyQuickUI||viewOnlyCloud||householdBudget||fromReminder||hasPlanEntries(state,M.budgetFields(state)))return;
 let seen=false;try{seen=localStorage.getItem(introKey)==="1";}catch{}
 if(seen)return;
 intro??=window.TallyQuickUI.mount({openSetup:openQuickstart,openPractice,seen:markIntroSeen,
  openTutorial:()=>window.TallyTutorial?.afterAccountSetup(()=>intro?.open())});
 intro.open();
}
function showCashPane(id){
 if(!Object.hasOwn(cashPanes,id))return;
 cashPane=id;
 for(const view of Object.keys(cashPanes)){
  const active=view===id;
  const pane=root.querySelector("#cash-pane-"+view),button=root.querySelector('.cash-switcher [data-cash-pane="'+view+'"]');
  if(pane)pane.hidden=!active;
  button?.setAttribute("aria-pressed",String(active));
 }
 const nav=root.querySelector(".cash-switcher");if(nav)nav.hidden=id==="summary";
 (id==="summary"?root.querySelector(".cash-date-control summary"):nav?.querySelector('[data-cash-pane="'+id+'"]'))?.focus({preventScroll:true});
 (id==="summary"?root.querySelector(".cash-date-control"):nav)?.scrollIntoView?.({block:"start"});rememberView();
}
function mountCashHome(c){
 const slot=$("#cash-home-slot");if(!slot||!window.TallyCashHome)return;
 const m=matchRange(which),rows=m?.[1]==="week"?c.weeks:c.periods,
 selected=m?rows.slice(+m[2],+m[2]+(m[1]==="pair"?2:1)):rows;
 const year=String(book.active),start=selected[0]?M.iso(selected[0].a):year+"-01-01",end=selected.at(-1)?M.iso(selected.at(-1).b):year+"-12-31";
 slot.replaceChildren(window.TallyCashHome.render({state,calc:c,start,end,year:Number(year),today:localToday(),el:window.TallyQuickUI.el,money:usd,
  openQuickstart,openSample:openPractice,showCashPane,hideAmounts:display().hiddenCards.includes("summary"),
  showUpcoming:()=>{upcomingDays=30;switchBudgetTab("analysis");const area=root.querySelector(".upcoming-bills");area?.setAttribute("tabindex","-1");area?.focus({preventScroll:true});area?.scrollIntoView?.({block:"start"});}}));
}
function render(){
 const open=[...root.querySelectorAll("details:not([data-keep-open])")].map(x=>x.open);
 const expanded=new Set([...root.querySelectorAll("details[data-keep-open][open]")].map(x=>x.dataset.keepOpen));
 const keep = root.dataset.tab===tab;
 const c=M.calculate(state,localToday());
 const match=matchRange(which);
 if(rangeAnchor>=c.periods.length||match&&+match[2]>=rangeCount(match,c.periods.length)){which="annual";rangeAnchor=0;weekOffset=0;}
 root.innerHTML=({plan,analysis,overview,debt,expenses,goals}[tab])(c);
 if(tab==="plan"){
  mountCashHome(c);
  if(spending){
   const section=root.querySelector("#tally-spending-slot"),match=matchRange(which);
   const spans=match?.[1]==="week"?c.weeks:c.periods;
   const selected=match?spans.slice(+match[2],+match[2]+(match[1]==="pair"?2:1)):spans;
   if(section&&selected.length)spending.renderCard(section,{fields:c.fields.filter(f=>f.kind==="needs"||f.kind==="disc"),selected,
    year:String(book.active),today:localToday(),start:M.iso(selected[0].a),end:M.iso(selected.at(-1).b),
    yearStart:M.iso(c.periods[0].a),yearEnd:M.iso(c.periods.at(-1).b)});
   else spending.available();
  }
 }else spending?.available();
 if(tab==="goals")for(const f of root.querySelectorAll("form[data-form]"))syncGoalInputs(f);
 applyViewOnlyControls();
 if(keep){
  root.querySelectorAll("details:not([data-keep-open])").forEach((x,i)=>{if(open[i])x.open=true;});
  root.querySelectorAll("details[data-keep-open]").forEach(x=>{if(expanded.has(x.dataset.keepOpen))x.open=true;});
 }
 root.dataset.tab=tab;
 syncAsk();
 updateHistoryControls();
 for(const b of mainButtons.values())b.setAttribute("aria-selected",String(!b.hidden&&b.dataset.tab===tab));
 moreSelection();
}
const askFab=$("#ask-fab"),askPanel=$("#ask-panel");
let askKey="",askSource=null;
// Ask Tally reads the budget as it was mounted, so rebuild it after any change.
function syncAsk(){
 askFab.hidden=!window.TallyAsk||isScenario||householdBudget;
 if(askFab.hidden){askPanel.close();return;}
 if(!askPanel.open)return;
 // Edits change the budget object in place, so compare what is in it.
 const key=book.active+" "+localToday()+" "+JSON.stringify(state);
 // A restored backup can swap in an identical copy, which saving would still refuse.
 if(key===askKey&&state===askSource)return;
 askKey=key;
 const source=askSource=state,body=$("#ask-panel-body"),typed=body.querySelector("textarea")?.value||"";
 body.innerHTML=window.TallyAsk.markup();
 window.TallyAsk.mount(body.firstElementChild,{M,s:source,calc:M.calculate(source,localToday()),today:localToday(),year:book.active,budgetId:"personal",
  navigate:target=>{
   askPanel.close();const issue=openAskTarget(target);if(issue)askPanel.showModal();return issue;},
  saveLife:(name,type,values)=>saveAskLife(source,name,type,values)});
 body.querySelector("textarea").value=typed;
}
askFab.addEventListener("click",()=>{askPanel.showModal();syncAsk();});
$("#ask-close").addEventListener("click",()=>askPanel.close());
wideScreen.addEventListener("change", event=>{
 const backup=root.querySelector(".backup-options");
 if(backup)backup.open=!event.matches;
});
function switchBudgetTab(id,fromMore=false){
 if(!Object.hasOwn(Y.mainTabs,id))return;
 if(tab==="overview"&&compactNav.matches){
  if(id===tab){if(setupPane!=="home")root.querySelector('[data-setup-screen="'+setupPane+'"] [data-setup-action=home]')?.click();return;}
  if(hasDraftInputs()&&!confirm("Leave Setup and discard unsaved edits?"))return;
 }
 if(id==="overview"&&tab!=="overview")setupPane="home";
 if(id==="plan"&&tab!=="plan")cashPane="summary";
 tab=id;closeMore();render();rememberView();window.scrollTo(0,0);
 if(fromMore){const h=root.querySelector("h1:not([tabindex]), [data-setup-screen]:not([hidden]) h1");h?.setAttribute("tabindex","-1");h?.focus({preventScroll:true});}
}
mainNav.addEventListener("click",e=>{const b=e.target.closest("button[data-tab]");if(b)switchBudgetTab(b.dataset.tab);});
moreTabs.addEventListener("click",e=>{const b=e.target.closest("button[data-more-target]");if(b)switchBudgetTab(b.dataset.moreTarget,true);});
root.addEventListener("submit",e=>{
 const f=e.target;if(!f.dataset.form)return;e.preventDefault();
 if(viewOnlyCloud&&f.dataset.form!=="trial"){note("This Household Budget is view only.");return;}
 const v=Object.fromEntries(new FormData(f)),k=f.dataset.form,id=f.dataset.id, uid=()=>globalThis.crypto?.randomUUID?.()||Math.random().toString(36).slice(2);
 if(k==="trial"){$("#whatif-result").innerHTML=trialResult(v);return;}
 if(k==="base"){
  if(Object.hasOwn(v,"start")){
   if(!Y.startFits(v.start,book.active,!!state.planYear))return note("Choose a start date within this budget year.");
   state.start=v.start;
  }
  for(const {id:key} of M.budgetFields(state))if(Object.hasOwn(v,key))state[key]=budgetValue(v[key]);
 }
 if(k==="bill-override"){
  const c=M.calculate(state),period=c.periods.find(p=>M.iso(p.a)===id);
  const item=c.billSources.find(b=>b.key===v.charge&&period&&b.originalT>=period.a&&b.originalT<=period.b);
  if(!item)return note("Choose a bill originally due in this period.");
  if(v.action==="restore")delete state.billOverrides[item.key];
  else if(v.action==="skip")state.billOverrides[item.key]={action:"skip"};
  else if(v.action==="move"){
   if(!M.validDate(v.newDate)||v.newDate<M.iso(c.periods[0].a)||v.newDate>M.iso(c.periods.at(-1).b))return note("Pick a date within the current budget.");
   if(v.newDate===M.iso(item.originalT))delete state.billOverrides[item.key];
   else state.billOverrides[item.key]={action:"move",date:v.newDate};
  }else return;
  save("Bill change saved.","Bill scheduling change",tab==="overview"&&compactNav.matches?"bill-override:"+id:false);return;
 }
 if(k==="goal"){
  const before=state.goals.find(g=>g.id===id);
  if(id&&!before)return;
  if(!before&&state.goals.length>=100)return note("This budget already has 100 goals.");
  if(v.deadline&&!M.validDate(v.deadline))return note("Enter a valid target date.");
  const today=localToday(),t=Date.parse(today),periods=M.periodRanges(state);
  const begin=before?.begin||M.iso((periods.find(p=>t<=p.b)||periods.at(-1)).a);
  const selected=M.cleanGoal({...v,include:v.include==="on",paused:v.paused==="on",begin,log:before?.log},id||uid());
  if(!selected||!(M.cents(selected[selected.mode])>0))return note("Enter a goal name, target amount and a valid contribution rule.");
  const next=before?state.goals.map(g=>g.id===id?selected:g):[...state.goals,selected];
  if(next.reduce((sum,g)=>sum+(g.include&&!g.paused&&g.mode==="percent"?M.cents(g.percent):0),0)>10000)
   return note("Percentage goals included in Cash Flows can’t add up to more than 100%.");
  state.goals=next;
  save("Goal saved.","Goal edit");
  const row=[...root.querySelectorAll("[data-keep-open]")].find(d=>d.dataset.keepOpen==="goal-"+selected.id);
  if(row)row.open=true;
  return;
 }
 if(k==="goal-log"){
  const g=state.goals.find(x=>x.id===id),today=localToday(),t=Date.parse(v.period),period=M.periodRanges(state).find(p=>p.a===t);
  if(!g||!M.validDate(v.period)||!period)return note("Choose a budget period in this year.");
  if(v.action==="amount"&&v.period>today)return note("Only money already set aside counts as progress.");
  if(!["amount","skip","clear"].includes(v.action)||(v.action==="amount"&&(!(M.cents(v.amount)>0)||+v.amount>1e9)))return note("Enter a positive contribution, or select Skip or Clear.");
  const log={...g.log},end=M.iso(period.b);
  for(const key of Object.keys(log))if(key>=v.period&&key<=end)delete log[key];
  if(v.action!=="clear")log[v.period]=v.action==="skip"?"0":String(M.cents(v.amount)/100);
  g.log=log;
  save(v.action==="skip"?"Period marked as skipped.":v.action==="clear"?"Contribution cleared.":"Contribution recorded.","Goal contribution");
  return;
 }
 if(k==="override")state.overrides[id]=Object.fromEntries(M.budgetFields(state).map(f=>[f.id,budgetValue(v[f.id])]));
 if(k==="bill"||k==="loan"||k==="expense"){
  if(!v.name.trim())return note("Enter a name first.");
  if(k==="loan"&&(!M.validDate(v.first)||(!+v.payment&&!+v.term)))return note("Enter a due date and either a payment or a term.");
  if(k==="loan"){
   v.frequency=M.frequency(v.frequency);
   if(Object.hasOwn(v,"whatIfStopAfter")&&(!isScenario||(v.whatIfStopAfter&&!M.validDate(v.whatIfStopAfter))))return note("Enter a valid What‑If cutoff date.");
  }
  if(k==="expense"){
   if(!M.validDate(v.date)||M.cents(v.amount)<=0||+v.amount>1000000000)return note("Enter a date and an amount greater than zero.");
   v.repeat=M.expenseFrequency(v.repeat);
   if(v.repeat==="once"){v.endDate="";v.extraPayment=null;}
   else if(!M.validDate(v.endDate)||v.endDate<v.date)return note("End date must be on or after the start date.");
  }
  const arr=state[k==="loan"?"loans":k==="expense"?"expenses":"bills"],i=arr.findIndex(x=>x.id===id);
  if(i<0)arr.push({id:uid(),...v,name:v.name.trim()});else arr[i]={...arr[i],...v,name:v.name.trim()};
 }
 if(k==="expense-extra"){
  const e=state.expenses.find(x=>x.id===id);
  if(!e||M.expenseFrequency(e.repeat)==="once")return;
  if(v.mode==="none")e.extraPayment=null;
  else {
   if(!M.validDate(v.date)||v.date>e.endDate)return note("Enter a payment date on or before the end date.");
   if(v.mode!=="full"&&(M.cents(v.amount)<=0||+v.amount>1000000000))return note("Enter an extra amount greater than zero.");
   const extraPayment={date:v.date,mode:v.mode==="full"?"full":"amount",amount:v.mode==="full"?"":v.amount};
   if(!M.expensePayoff({...e,extraPayment}).paid)return note("No later charges remain to pay off on that date.");
   e.extraPayment=extraPayment;
  }
 }
 if(k==="extra"){const l=state.loans.find(x=>x.id===id);if(l){l.once||={};if(+v.value)l.once[v.due]=v.value;else delete l.once[v.due];}}
 save("Saved on this device.",({base:"Budget defaults",override:"Period override",bill:"Bill edit",loan:"Loan edit",expense:"Expense edit",extra:"Extra debt payment","expense-extra":"Extra expense payment"})[k],tab==="overview"&&compactNav.matches?k+":"+id:false);
});
root.addEventListener("click",e=>{
 const row=e.target.closest("[data-period-row]");
 if(row){
  const button=row.querySelector(".period-expand");
  const detail=document.getElementById(button.getAttribute("aria-controls"));
  detail.hidden=!detail.hidden;
  button.setAttribute("aria-expanded",String(!detail.hidden));
  return;
 }

 const b=e.target.closest("button");if(!b)return;
 if(b.dataset.cashPane&&Object.hasOwn(cashPanes,b.dataset.cashPane)){showCashPane(b.dataset.cashPane);return;}
 if(b.dataset.setupAction){
  const id=b.dataset.setupAction;
  if(id==="expenses"){
   switchBudgetTab("expenses");
   return;
  }
  if(id!=="home"&&!Object.hasOwn(setupPanes,id))return;
  const from=setupPane;setupPane=id;
  root.querySelector(".setup-hub").hidden=id!=="home";
  for(const screen of root.querySelectorAll("[data-setup-screen]"))screen.hidden=screen.dataset.setupScreen!==id;
  window.scrollTo(0,0);
  if(id==="home")root.querySelector('[data-setup-action="'+from+'"]')?.focus({preventScroll:true});
  else root.querySelector('[data-setup-screen="'+id+'"] h1')?.focus({preventScroll:true});
  rememberView();return;
 }
 if(b.hasAttribute("data-budget-frequency")){openFrequency();return;}
 if(b.hasAttribute("data-open-backups")){openBudgetSettings("backups-pane");return;}
 if(b.dataset.planStart){
  const destination=b.dataset.planStart;
  setupPane=destination==="bill"?"bills":"income";tab="overview";render();rememberView();window.scrollTo(0,0);
  if(destination==="bill"){
   const panel=root.querySelector('[data-keep-open="add-bill"]');
   if(panel){panel.open=true;panel.querySelector('[name="name"]')?.focus();}
  }else{
   const f=M.budgetFields(state).find(x=>x.kind==="income"&&!x.hidden);
   const control=f&&root.querySelector('[data-form="base"] [name="'+f.id+'"]');
   if(control)control.focus();
   else{
    openBudgetSettings("categories-pane");
    menu.querySelector('[data-field-action="add"]')?.click();
   }
  }
  return;
 }
 if(b.hasAttribute("data-cash-timing")){
  switchBudgetTab("analysis");
  const dest=$(".analysis-timing");dest?.setAttribute("tabindex","-1");dest?.focus({preventScroll:true});dest?.scrollIntoView?.({block:"start"});
  return;
 }
 if(b.hasAttribute("data-cash-bills")){
  upcomingDays=30;switchBudgetTab("analysis");
  const dest=$(".upcoming-bills");dest?.setAttribute("tabindex","-1");dest?.focus({preventScroll:true});dest?.scrollIntoView?.({block:"start"});
  return;
 }
 if(b.dataset.paidBill){
  if(viewOnlyCloud)return;
  const key=b.dataset.paidBill,today=localToday();
  const row=M.upcomingAnalysis(M.calculate(state,today),today,watchMode,upcomingDays).upcoming.find(x=>x.chargeKind==="Bill"&&x.key===key);
  if(!row)return;
  const paidBills={...state.paidBills};
  if(row.settled)delete paidBills[key];else paidBills[key]=true;
  const next={...state,paidBills}, updated={...book,years:{...book.years,[book.active]:next}};
  try{storeBook(updated);}catch(e){note(e.message==="This budget was changed in another tab."?"Tally changed in another tab. Reopen it, then try again.":"Could not save payment status. Try again.");return;}
  book=updated;state=next;recordEdit(row.settled?"Undo paid bill":"Mark bill paid");
  render();
  [...root.querySelectorAll("[data-paid-bill]")].find(el=>el.dataset.paidBill===key)?.focus({preventScroll:true});
  note(row.settled?"Marked unpaid.":"Marked paid. Your budget totals are unchanged.");
  return;
 }
 if(b.hasAttribute("data-open-categories")){openBudgetSettings("categories-pane");return;}
 if(b.dataset.checkKind){
  const kind=b.dataset.checkKind,id=b.dataset.checkId;
  if(kind==="income"&&M.budgetFields(state).some(f=>f.id===id&&f.kind==="income")){
   openBudgetSettings("categories-pane",id);
   menu.querySelector('[data-form="budget-field"] [name="payMode"]')?.focus();return;
  }
  const destinations={bill:"overview",loan:"debt",expense:"expenses"};
  if(!Object.hasOwn(destinations,kind))return;
  if(kind==="bill")setupPane="bills";
  tab=destinations[kind];render();rememberView();
  const f=[...root.querySelectorAll('form[data-form="'+kind+'"]')].find(x=>x.dataset.id===id);
  if(f){
   const d=f.closest("details");if(d)d.open=true;
   (f.querySelector(kind==="bill"?'[name="amount"]':kind==="loan"?'[name="balance"]':'[name="date"]'))?.focus();
  }
  return;
 }
 if(b.dataset.watchMode||b.dataset.upcomingDays){
  const control=b.dataset.watchMode?"watch-mode":"upcoming-days",value=b.dataset.watchMode||b.dataset.upcomingDays;
  if(control==="watch-mode")watchMode=value==="week"?"week":"single";
  else upcomingDays=value==="30"?30:14;
  render();rememberView();root.querySelector('[data-'+control+'="'+value+'"]')?.focus();return;
 }
 if(b.dataset.watchPlan){
  const match=matchRange(b.dataset.watchPlan);if(!match)return;
  const i=+match[2],weekly=match[1]==="week";
  which=b.dataset.watchPlan;rangeAnchor=weekly?Math.floor(i/2):i;weekOffset=weekly?i%2:0;
  cashPane="dates";tab="plan";render();rememberView();window.scrollTo(0,0);
  (root.querySelector(".cash-date-control summary")||$("#range"))?.focus();return;
 }
 if(b.dataset.rangeMode){
  const mode=b.dataset.rangeMode;
  which=mode==="annual"?"annual":mode+"-"+(mode==="week"?rangeAnchor*2+weekOffset:mode==="single"?rangeAnchor:rangeAnchor-rangeAnchor%2);
  render();rememberView();document.querySelector('[data-range-mode="'+mode+'"]')?.focus();return;
 }
 if(!viewOnlyCloud&&b.dataset.remove&&confirm("Remove this entry?")){const key=b.dataset.remove==="loan"?"loans":b.dataset.remove==="expense"?"expenses":b.dataset.remove==="goal"?"goals":"bills";state[key]=state[key].filter(x=>x.id!==b.dataset.id);if(key==="bills")for(const records of [state.billOverrides,state.paidBills])for(const k of Object.keys(records))if(k.startsWith(b.dataset.id+":"))delete records[k];save("Removed.", "Removed "+(key==="loans"?"loan":key==="expenses"?"expense":key==="goals"?"goal":"bill"));}
 if(b.hasAttribute("data-export-excel")){
  if(!cloudBackupsAllowed)return;
  const weekly=weeklyView();
  download(fileName()+"-"+book.active+(weekly||budgetCadence()==="weekly"?"-Weeks.csv":budgetCadence()==="monthly"?"-Months.csv":"-Pay-Periods.csv"),M.exportCsv(state,weekly,localToday()),"text/csv;charset=utf-8");
 }
 if(b.id==="export"&&!isScenario)exportYear();
});
root.addEventListener("input",e=>{
 if(e.target.name==="start"&&e.target.form?.dataset.form==="base")updateBudgetStartRange(e.target);
});
root.addEventListener("change",async e=>{
 if(e.target.name==="start"&&e.target.form?.dataset.form==="base")updateBudgetStartRange(e.target);
 const goal=e.target.closest('form[data-form="goal"], form[data-form="goal-log"]');
 if(goal&&["mode","action","period"].includes(e.target.name))syncGoalInputs(goal,e.target.name);
 const billChange=e.target.closest('form[data-form="bill-override"]');
 if(billChange&&e.target.name==="action"){
  const date=billChange.elements.newDate,move=e.target.value==="move";
  date.disabled=!move;date.required=move;date.closest("label").hidden=!move;
 }
 const extra=e.target.closest('form[data-form="expense-extra"]');
 if(extra&&e.target.name==="mode"){
  const mode=e.target.value;
  for(const [name,enabled] of [["date",mode!=="none"],["amount",mode==="amount"]]){
   const field=extra.elements[name];field.disabled=!enabled;field.required=enabled;field.closest("label").hidden=!enabled;
  }
 }
 const expense=e.target.closest('form[data-form="expense"]');
 if(expense&&(e.target.name==="repeat"||e.target.name==="date")){
  const once=expense.elements.repeat.value==="once",end=expense.elements.endDate;
  end.disabled=once;end.required=!once;end.closest("label").hidden=once;
  end.min=expense.elements.date.value;
  expense.querySelector("[data-expense-date-label]").textContent=once?"Expense date":"Start date";
  expense.querySelector("[data-expense-amount-label]").textContent=once?"Amount":"Amount each time";
 }
 if(e.target.id==="range"){
  which=e.target.value;
  const index=Number(which.split("-")[1]);
  if(weeklyView()){rangeAnchor=Math.floor(index/2);weekOffset=index%2;}
  else{rangeAnchor=index;weekOffset=0;}
  render();rememberView();$("#range")?.focus();
 }
 if(e.target.id==="import")await restore(e.target);
});
spending=window.TallySpendingUI?.connect({scope:householdBudget?"household":"personal",el:window.TallyQuickUI?.el,
 money:usd,active:()=>!isScenario&&!sharedPersonal&&!viewOnlyCloud&&cloudBackupsAllowed,
 feedback,render});
refreshMenu();
chooseOpeningView();
if(!isScenario&&!householdBudget)window.TallyAlerts?.connect(
 (lead,bills,loans)=>window.TallyAlertPlan.timestamps(book.years,M,lead,new Date(),bills,loans),
 ()=>window.TallyAlertPlan.bills(book.years),
 (lead,bills,loans)=>window.TallyAlertPlan.entries(book.years,M,lead,new Date(),bills,loans),
 ()=>window.TallyAlertPlan.loans(book.years),
 options=>window.TallyAlertPlan.insights(book.years,M,options,new Date()));
const pushView=new URLSearchParams(location.search).get("view");
const fromReminder=!isScenario&&!sharedPersonal&&["upcoming-bills","cash-flow"].includes(pushView);
if(fromReminder)tab="analysis";
render();
if(fromReminder)requestAnimationFrame(()=>document.querySelector(pushView==="cash-flow"?".analysis-timing":".upcoming-bills")?.scrollIntoView());
if(startupWarning)note(startupWarning);
else if(!isScenario&&!fromReminder&&!householdBudget){
  if(unprotected&&welcomeName===null)maybeQuickIntro();
  else setupWelcome(maybeQuickIntro);
 }
cloudControl=!isScenario?window.TallyCloudUI?.connect({
 notify:note,
 read:()=>openCollection(book),
 validate:openCollection,
 apply:next=>commit(next,"Cloud copy opened.",Object.keys(book.years),true),
 openSettings:openBudgetSettings,refreshAccess:refreshCloudAccess,
 isEmpty:()=>window.TallyVault.hasSaved?.()===false,
 canChange:()=>!spending?.dirty()&&!quickDialog.open&&!startupWarning&&(window.TallyVault.isCurrent?.()??true)&&!hasDraftInputs()&&JSON.stringify(state)===yearHistory().current&&(!menu.open||viewOnlyCloud||!settingsWouldLoseChanges())
}):null;
window.TallyAccount?.start(hasUnfinishedWork);
// Another device changed What-Ifs or spending.
addEventListener("tally-account-data",()=>{
 // Settings fields nobody has edited follow the new welcome name, so saving them does not undo it.
 const nameBox=$("#settings-welcome-name"),onBox=$("#settings-welcome-enabled");
 const keptName=profileName(nameBox.value)===(welcomeName??""),keptOn=onBox.checked===welcomeEnabled;
 try{const p=JSON.parse(localStorage.getItem(profileKey));if(typeof p?.name==="string")welcomeName=profileName(p.name);if(typeof p?.enabled==="boolean")welcomeEnabled=p.enabled;}catch{}
 if(keptName)nameBox.value=welcomeName??"";
 if(keptOn)onBox.checked=welcomeEnabled;
 if(hasUnfinishedWork())return;
 if(isScenario){
  const info=scenarioStore().read(),now=info.entries.find(e=>e.id===scenarioId);
  const text=x=>JSON.stringify({...openCollection(x),active:0});
  if(!now||text(now.book)!==text(book)){location.reload();return;}
  scenarioRevision=info.rev;
 }else render();
});
function saveAskLife(source,name,type,values){
 if(source!==state||startupWarning||viewOnlyCloud||householdBudget||isScenario||hasUnfinishedWork()||window.TallyVault.isCurrent?.()===false)
  throw Error("The saved budget changed or has unfinished edits. Reopen Ask Tally and review the scenario again.");
 const original=openCollection(book),today=localToday();
 const model=window.TallyAskLife.compose(type,values,{M,s:source,calc:M.calculate(source,today),today});
 const entry=W.create(M,Y,original,{name,copy:true,scope:"personal",today});
 entry.book.years[book.active]=model.next;
 const registry=scenarioStore(),{rev}=registry.read();
 registry.write(entries=>{
  if(entries.length>=W.limit)throw Error("You can keep up to "+W.limit+" What-If budgets. Remove a copy you no longer need, then try again.");
  return [...entries,entry];
 },rev);
 const url=new URL(W.url(location,entry.id,entry.scope));
 url.searchParams.set("compare","1");
 location.assign(url.href);
}
function connectWhatIfPicker(){
 const picker=$("#what-if-picker"), results=$("#what-if-results"), trigger=$("#choose-budget"), form=$("#what-if-create");
 const status=$("#what-if-status"), compare=$("#what-if-compare");
 const scope=sharedPersonal?"shared-personal":householdBudget?"household":"personal";
 const go=(id,to=scope,showPicker=false)=>location.assign(W.url(location,id,to,showPicker));
 function copyAllowed(){return !sharedPersonal&&!viewOnlyCloud&&cloudBackupsAllowed&&(!householdBudget||isScenario||cloudControl?.canCopy?.()===true);}
 function row(name,detail,cb,active=false){
  const b=document.createElement("button");b.type="button";b.className="what-if-row";
  if(active)b.setAttribute("aria-current","true");
  const label=document.createElement("strong"),caption=document.createElement("small");
  label.textContent=name;caption.textContent=detail;b.append(label,caption);
  if(active)b.disabled=true;else b.addEventListener("click",cb);
  return b;
 }
 function refreshPicker(){
  status.textContent="";form.hidden=true;form.reset();
  const live=$("#what-if-live"), list=$("#what-if-list");
  live.replaceChildren(row("Personal Budget","Live budget",()=>go(null,"personal"),!isScenario&&scope==="personal"),
    row("Household Budget","Live budget",()=>go(null,"household"),!isScenario&&scope==="household"));
  if(sharedPersonal)live.append(row("Shared Personal Budget","Invited budget",()=>go(null,"shared-personal"),!isScenario));
  list.replaceChildren();
  const copy=picker.querySelector('[data-what-if="copy"]'),blank=picker.querySelector('[data-what-if="blank"]');
  try{
   const {entries}=scenarioStore().read();
   for(const e of entries){
    const act=e.id===scenarioId;
    const item=document.createElement("div");item.className="what-if-list-item";
    item.append(row(e.book.appearance.name,e.book.active+" · "+(act?"Open now":e.source?"Budget copy":"Started from scratch"),()=>go(e.id,e.scope),act));
    if(act){
     const remove=document.createElement("button");remove.type="button";remove.className="danger";
     remove.textContent="Delete this What-If";
     remove.addEventListener("click",()=>{
      if(!confirm("Delete this What-If budget and its years? The live budget will not change."))return;
      try{
       scenarioStore().write(entries=>entries.filter(x=>x.id!==e.id),scenarioRevision);
       go(null,scope,true);
      }catch(err){status.textContent=err.message;}
     });item.append(remove);
    }
    list.append(item);
   }
   if(!entries.length)list.textContent="No What-If budgets yet.";
   copy.disabled=entries.length>=W.limit||!copyAllowed();blank.disabled=entries.length>=W.limit;
   if(entries.length>=W.limit)status.textContent="You can keep up to "+W.limit+" What-If budgets.";
   else if(!copyAllowed())status.textContent="Copy is unavailable for this budget. You can still start a blank What-If.";
  }catch(err){status.textContent=err.message;copy.disabled=true;blank.disabled=true;}
 }
 function openPicker(){refreshPicker();if(!picker.open)picker.showModal();}
 trigger.addEventListener("click",openPicker);
 trigger.hidden=false;
 picker.addEventListener("click",e=>{
  const act=e.target.closest("[data-what-if]")?.dataset.whatIf;
  if(act==="close")picker.close();
  if(act==="cancel"){form.hidden=true;form.reset();}
  if(act==="copy"||act==="blank"){
   form.reset();form.dataset.mode=act;form.hidden=false;
   $("#what-if-create-hint").textContent=act==="copy"?"Copy the saved "+book.active+" plan, including income, bills and debts. Other years and sharing settings are not copied.":"Start a blank budget for "+book.active+".";
   form.elements.name.focus();
  }
 });
 form.addEventListener("submit",e=>{
  e.preventDefault();if(form.hidden)return;
  const copy=form.dataset.mode==="copy";
  try{
   if(copy&&!copyAllowed())throw Error("Copy is unavailable for this budget.");
   if(hasUnfinishedWork())throw Error("Save or discard any unfinished edits before making a What-If budget.");
   const scenario=W.create(M,Y,openCollection(book),{name:form.elements.name.value,copy,scope,today:localToday()});
   const updated=scenarioStore().write(entries=>{
    if(entries.length>=W.limit)throw Error("The What-If list is full.");
    return [...entries,scenario];
   },isScenario?scenarioRevision:undefined);
   if(isScenario)scenarioRevision=updated.rev;
   go(scenario.id,scenario.scope);
  }catch(err){status.textContent=err.message;}
 });
 if(isScenario){
  $("#what-if-banner").hidden=false;compare.hidden=!scenario.source;
  compare.addEventListener("click",()=>{
   const source=scenario.source;
   if(!source)return;
   const area=$("#what-if-comparison"),original=source.metrics;
   if(source.year!==book.active){
    area.innerHTML='<p>Open '+esc(source.year)+' to compare it with the original budget.</p>';
   }else{
    const now=W.capture(M,state,localToday());
    const metric=(name,b,c)=>'<tr><th scope="row">'+esc(name)+'</th><td>'+esc(b)+'</td><td>'+esc(c)+'</td></tr>';
    const dateFull=x=>x&&M.validDate(x)?date(Date.parse(x))+" "+x.slice(0,4):"Not available";
    const first=now.timing[0],delta=now.net-original.net;
    const comparable=original.start===now.start&&original.end===now.end;
    const loans=original.loans.map(l=>{
     const current=now.loans.find(x=>x.id===l.id);
     return metric(l.name+" payoff",dateFull(l.date),current?.stopAfter?"Payments through "+dateFull(current.stopAfter):current?dateFull(current.date):"Removed");
    }).join("")+now.loans.filter(l=>!original.loans.some(x=>x.id===l.id)).map(l=>metric(l.name+" payoff","Not in original",dateFull(l.date))).join("");
    area.innerHTML='<p class="hint">Compared with '+esc(source.name)+' as saved when this '+esc(source.year)+' copy was made.</p>'+
     '<table class="what-if-table"><thead><tr><th scope="col">Measure</th><th scope="col">Original</th><th scope="col">What-If</th></tr></thead><tbody>'+
     metric("Planned dates",original.start+" to "+original.end,now.start+" to "+now.end)+
     metric("Planned left after expenses",usd(original.net),usd(now.net))+
     metric("Periods with negative net",original.negative+" of "+original.periods,now.negative+" of "+now.periods)+
     metric("Shortfalls before payday",original.timing.length,now.timing.length)+loans+'</tbody></table>'+
     '<p class="hint">'+(comparable?(delta===0?"Same total left as the original plan.":usd(Math.abs(delta))+(delta>0?" more":" less")+" left than the original plan."):"These plans cover different date ranges. Compare the totals with that in mind.")+'</p>'+
     (first?'<p class="what-if-callout"><strong>First projected gap:</strong> '+esc(usd(first.amount))+' short on '+esc(dateFull(first.date))+' before the '+esc(dateFull(first.nextPay))+' paycheck.</p>':'')+
     ((now.undated||original.undated)?'<p class="hint">Some income has no pay date, so the timing check can’t evaluate every period.</p>':"")+
     '<p class="hint">Timing checks use dated bills and paychecks, not your bank balance.</p>';
   }
   results.showModal();
  });
  $("#what-if-done").addEventListener("click",()=>results.close());
 }
 if(budgetParams.has("budgets"))openPicker();
 if(isScenario&&scenario?.source&&budgetParams.has("compare")){compare.click();try{const clean=new URL(location.href);clean.searchParams.delete("compare");history.replaceState(null,"",clean.href);}catch{}}
}
if(W)connectWhatIfPicker();
window.TallyPhoneReleaseNotes?.connect(hasUnfinishedWork);
window.TallyVault.bindLock(hasUnfinishedWork);
if(document.body.dataset.tallyMode==="windows"&&typeof window.tallyCloseGuardReady==="function"){
 window.tallyHasUnfinishedWork=hasUnfinishedWork;
 void Promise.resolve(window.tallyCloseGuardReady()).catch(()=>{});
}
return true;
}
window.TallyVault.start(boot,readExisting);
})();
