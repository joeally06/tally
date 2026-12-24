(()=>{
"use strict";
const USD=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const shown={gap:"Projected gap",due:"Gap date",payday:"Next dated paycheck",extra:"One-time extra",
 interestSaved:"Estimated interest saved",daysSooner:"Estimated days earlier",remaining:"Still needed",
 periodCount:"Remaining periods in the selected year",perPeriod:"Suggested amount per period",question:"Your question"};
const wording={
 gap:"Planned charges create a gap before the next dated paycheck. This is not your bank balance.",
 clear:"No gap was flagged before a later dated paycheck in this view. This does not confirm your account balance.",
 undated:"Some income has no pay dates. Add pay dates in Setup to check those periods.",
 no_data:"There is not enough dated activity to make a cash-flow estimate. Add pay dates and bills in Setup.",
 estimated:"This compares the existing schedule with one extra payment on the next eligible due date. The estimate does not change your budget.",
 paced:"This spreads the remaining target across the eligible budget periods in this year. No money is moved.",
 completed:"Your recorded progress already meets this goal.",
 paused:"The goal is paused, so it has no suggested contribution pace.",
 no_deadline:"Set a target date to see a suggested pace.",
 no_periods:"No eligible periods remain in this budget year before this target date.",
 question:"General help only. The AI does not receive your budget with an app question."
};
const pack=(topic,status,facts={})=>({topic,status,facts});
function local(topic,option,{M,s,calc,today,extra,help}){
 if(topic==="help"){
  const question=String(help||"").trim();
  if(question.length<3||question.length>220||/[@<>\x00-\x1f]|\b(?:\d[ -.]*?){7,}\b/.test(question))return null;
  return pack(topic,"question",{question});
 }
 if(topic==="cash"){
  const view=M.upcomingAnalysis(calc,today,"single",30);
  const t=M.paycheckTiming(calc,calc.periods,view.watchStart,view.watchEnd);
  const gap=t.warnings[0];
  if(gap)return pack(topic,"gap",{gap:gap.amount,due:M.iso(gap.date),payday:M.iso(gap.nextPay)});
  const hasPay=calc.periods.some(p=>Object.values(p.paydays).some(days=>days.length>0));
  return pack(topic,t.undated?"undated":hasPay&&view.tightest?"clear":"no_data");
 }
 if(topic==="debt"){
  const loan=s.loans.find(l=>l.id===option);
  const amount=M.cents(extra);
  if(!loan||!Number.isSafeInteger(amount)||amount<1||amount>1e8)return null;
  const start=M.schedule(loan),end=M.schedule(loan,{from:today,amount:String(amount/100),recurring:false});
  const before=start.at(-1),after=end.at(-1);
  if(!before||!after||before.bal||after.bal||M.iso(before.t)<today)return null;
  const add=rows=>rows.reduce((total,row)=>total+row.interest,0);
  return pack(topic,"estimated",{extra:amount,interestSaved:Math.max(0,add(start)-add(end)),daysSooner:Math.max(0,Math.round((before.t-after.t)/86400000))});
 }
 if(topic==="goal"){
  const g=calc.goalProgress.find(item=>item.goal.id===option);if(!g)return null;
  if(!g.left)return pack(topic,"completed");
  if(g.goal.paused)return pack(topic,"paused",{remaining:g.left});
  if(!g.goal.deadline)return pack(topic,"no_deadline",{remaining:g.left});
  if(!g.count)return pack(topic,"no_periods",{remaining:g.left});
  return pack(topic,"paced",{remaining:g.left,periodCount:g.count,perPeriod:Math.ceil(g.left/g.count)});
 }
 return null;
}
function requested(text,context,prior,lifeDraft){
 const question=String(text||"").replace(/\s+/g," ").trim();
 if(question.length<3||question.length>220||/[@<>]|\b(?:\d[ -.]*?){7,}\b/.test(question.replace(/\b20\d\d-\d\d-\d\d\b/g,"[date]")))
  return {error:"Enter a short question without email addresses or long account numbers."};
 const scope={budgetId:context.budgetId||"personal",year:context.year??String(context.today).slice(0,4)};
 const current=prior&&prior.budgetId===scope.budgetId&&String(prior.year)===String(scope.year)?prior:null;
 const life=window.TallyAskLife;
 const guess=life&&context.saveLife?life.intent(question):null;
 const ongoing=lifeDraft?.type;
 if(guess||(ongoing&&!/^(where|why|how (?:do|can) i|can you review|review my|analy[sz]e my|what is|what does)\b/i.test(question))){
  const type=guess||ongoing;
  return {question,lifeRequest:{type,continuing:!!ongoing&&(!guess||guess===ongoing)},
   payload:pack("life","draft",{question,type})};
 }
 const budgetReview=window.TallyAskReview?.intent(question,current?.topic==="review");
 if(budgetReview){
  try{
   const report=window.TallyAskReview.review(context,budgetReview);
   if(report)return {question,report,target:report.target,prior:{...scope,topic:"review",question}};
  }catch{}
  return {error:"I couldn’t review this budget. Check your dates and saved entries in Setup. No budget data was sent."};
 }
 const sc=window.TallyAskScenarios?.evaluate(question,context,current?.bill);
 if(sc?.error)return {error:sc.error};
 if(sc?.kind==="scenario")return {question,scenario:sc,target:{kind:"period",date:sc.periodStart},
  reuse:current?.bill&&/\b(?:it|that bill|same bill)\b/i.test(question)?"The bill from the preceding question: "+(current.billName||"the selected bill")+". This comparison stays on your device.":"",
  prior:{...scope,topic:"scenario",question,bill:sc.context||null,billName:context.s.bills.find(b=>b.id===sc.context?.billId)?.name||current?.billName||""
 }};
 if(life&&context.saveLife&&/\b(what[ -]?if|simulate|scenario|how would my budget)\b/i.test(question)&&
  !/\b(bill|debt|loan|goal|paycheck)\b/i.test(question)){
  return {question,lifeRequest:{type:"auto",continuing:false},payload:pack("life","draft",{question,type:"auto"})};
 }
 const follow=window.TallyAskFollowup?.local(question,current,scope);
 if(follow){
  const id=follow.loanId||follow.goalId;
  const payload=local(follow.topic,id,{...context,extra:follow.extra});
  if(!payload)return {error:"That item is no longer available for this estimate. Include its name in a fresh question."};
  return {question,payload,target:{kind:follow.topic==="debt"?"loan":"goal",id},reuse:follow.reuse,
   prior:{...scope,topic:follow.topic,question,loanId:follow.loanId,goalId:follow.goalId}};
 }
 const chained=window.TallyAskFollowup?.help(question,current,scope);
 if(chained?.sentQuestion)return {question,payload:local("help","",{...context,help:chained.sentQuestion}),reuse:chained.reuse,
  prior:{...scope,topic:"help",question}};
 if(window.TallyAskFollowup?.localReferential(question))return {error:"Name the loan or goal in your follow-up so I know which one to use."};
 if(window.TallyAskFollowup?.referential(question))return {error:"Include what you’re asking about in this message so I can use the right context."};
 const q=question.toLowerCase();
 const tagged=(records,field)=>{
  const named=records.filter(r=>r.name&&q.includes(r.name.toLowerCase()));
  if(named.length===1)return named[0][field];
  return named.length===0&&records.length===1?records[0][field]:null;
 };
 let payload,target,bill,billName,loanId,goalId;
 const setupHelp=/^(?:where|how (?:do|can|should) i (?:set|add|edit|change|enable|find|turn|view|enter|log|track))\b/.test(q);
 if(!setupHelp&&/payday|paycheck/.test(q)&&/short|gap|cover|fall behind/.test(q)){
  payload=local("cash","",context);
  if(payload?.status==="gap"){
   const date=payload.facts.due,M=context.M;
   target={kind:"period",date};
   const allDue=context.calc.scheduled.filter(x=>!x.settled&&M.iso(x.t)===date);
   const sameDay=allDue.filter(x=>x.chargeKind==="Bill");
   const named=sameDay.filter(x=>x.name&&q.includes(x.name.toLowerCase()));
   const selected=named.length===1?named[0]:!named.length&&allDue.length===1&&sameDay.length===1?sameDay[0]:null;
   if(selected){
    bill=window.TallyAskScenarios?.billContext(context,selected)||null;
    billName=selected.name;
   }
  }
 }
 else if(!setupHelp&&/\bextra\b/.test(q)&&/\b(?:loan|debt|principal|payoff|pay off|payment)\b/.test(q)){
  const m=/\bextra\s+(?:of\s+)?\$?([0-9]+(?:\.[0-9]{1,2})?)(?=\s|[?,!;]|$)/.exec(q);
  const other=/\$([0-9]+(?:\.[0-9]{1,2})?)\s+extra\b/.exec(q);
  const amount=m?.[1]??other?.[1];
  if(/\b(?:each|every|monthly|weekly|recurring|biweekly)\b/.test(q))return {error:"I can preview a one-time extra in this chat. For recurring extras, use Debt → Debt What-If."};
  if(amount){
   const option=tagged(context.s.loans,"id");loanId=option;
   if(!option)return {error:"Tell me which loan to use in your question, or add it in Debt first."};
   payload=local("debt",option,{...context,extra:amount});
   if(!payload)return {error:"I couldn’t calculate this one-time extra. Check the loan’s payoff schedule and enter a positive dollar amount."};
   target={kind:"loan",id:option};
  }
 }else if(!setupHelp&&/\b(?:goal|target|saving)\b/.test(q)&&/remaining|left|progress|on track|how much.*(?:save|set aside)/.test(q)){
  const option=tagged(context.s.goals,"id");goalId=option;
  if(!option)return {error:"Include the goal name in your question, or add it in Goals first."};
  payload=local("goal",option,context);if(payload)target={kind:"goal",id:option};
 }
 payload=payload||local("help","",{...context,help:question});
 if(!payload)return {error:"I couldn’t read that as a safe app question. Leave out contact details and account numbers."};
 return {question,payload,target,prior:{...scope,topic:payload.topic,question,loanId,goalId,bill,billName}};
}
const threads=new Map();
function markup({standalone=false}={}){
 const outer=standalone?'<section class="card ask-tally ask-chat" data-ask-standalone>':'<details class="card ask-tally ask-chat" data-keep-open="ask-tally"><summary>Ask Tally <span>Optional AI</span></summary>';
 return `${outer}
  <p class="ask-quota" data-ask-quota role="status">7 explanations per device per day · 100 shared per day · Resets at midnight UTC</p>
  <div class="ask-thread" data-ask-thread role="log" aria-label="Conversation with Ask Tally" tabindex="0"></div>
  <div class="ask-preview" data-ask-review hidden>
    <h3 data-ask-label>Before sending</h3><p data-ask-local></p>
    <p class="hint" data-ask-description></p><p class="hint" data-ask-reuse hidden></p>
    <dl data-ask-facts></dl>
    <div class="ask-actions"><button type="button" data-ask-cancel>Edit message</button><button type="button" class="primary" data-ask-send>Send to Ask Tally</button></div>
  </div>
  <div data-ask-life-editor></div>
  <p class="hint" data-ask-status role="status"></p>
  <div class="ask-composer">
   <label class="ask-compose-label" for="ask-message">Message Ask Tally</label>
   <div class="ask-composer-row"><textarea id="ask-message" data-ask-help rows="2" maxlength="220" autocomplete="off" placeholder="Ask a question…" aria-describedby="ask-chat-privacy"></textarea>
   <button type="button" class="primary" data-ask-preview>Review</button></div>
   <small id="ask-chat-privacy" class="hint">Don’t include account numbers or contact details.</small>
  </div>
 </${standalone?"section":"details"}>`;
}
const fmtDate=s=>new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeZone:"UTC"}).format(new Date(s+"T00:00:00Z"));
function fmt(k,v){
 return ["gap","extra","interestSaved","remaining","perPeriod"].includes(k)?USD.format(v/100):["due","payday"].includes(k)?fmtDate(v):String(v);
}
function mount(node,context){
 if(!node)return;
 const $=k=>node.querySelector("[data-ask-"+k+"]");
 const composer=$("help"),thread=$("thread"),quota=$("quota"),status=$("status"),sendBtn=$("send");
 const sessionKey=(context.budgetId||"personal")+":"+String(context.year??String(context.today).slice(0,4));
 if(!threads.has(sessionKey)){if(threads.size>=8)threads.delete(threads.keys().next().value);threads.set(sessionKey,{messages:[],prior:null});}
 const conversation=threads.get(sessionKey),threadHistory=conversation.messages;
 let draft=null,submitting=false,usage=null,usagePending=false;
 let endpoint;
 try{
  const origin=new URL(document.querySelector('meta[name="tally-cloud-api"]').content);
  if((origin.protocol==="https:"||(origin.protocol==="http:"&&["localhost","127.0.0.1"].includes(origin.hostname)))&&origin.pathname==="/"&&!origin.search&&!origin.hash&&!origin.username&&!origin.password)endpoint=new URL("/ask-tally",origin);
 }catch{}
 function bubble(message,parent=thread){
  const entry=document.createElement("article");entry.className="ask-bubble "+(message.who==="user"?"ask-bubble-user":"ask-bubble-assistant");
  const label=document.createElement("span");label.className="ask-bubble-label";label.textContent=message.who==="user"?"You":"Ask Tally";
  const body=document.createElement("p");body.textContent=message.text;entry.append(label,body);
  if(message.facts?.length){const details=document.createElement("ul");for(const fact of message.facts){const item=document.createElement("li");item.textContent=fact;details.append(item);}entry.append(details);}
  if(message.report){
   const model=message.report;
   const scope=document.createElement("p");scope.className="ask-report-scope";scope.textContent=model.scope;
   entry.append(scope);
   if(model.facts.length){
    const summary=document.createElement("ul");
    for(const fact of model.facts){const li=document.createElement("li");li.textContent=fact;summary.append(li);}
    entry.append(summary);
   }
   const link=target=>{
    const b=document.createElement("button");b.type="button";b.className="ask-jump";
    b.textContent=({period:"Open that period",loan:"Open that loan",goal:"Open that goal",
     spending:"Open spending setup","review-income":"Open income setup","review-bills":"Open bills","review-checkup":"Open Budget Checkup"})[target.kind];
    b.addEventListener("click",()=>{const issue=context.navigate?.(target);if(issue)status.textContent=issue;});
    return b;
   };
   const action=(a,parent)=>{
    const block=document.createElement("div");block.className="ask-report-action";
    const title=document.createElement("h4"),body=document.createElement("p");
    title.textContent=a.title;body.textContent=a.text;block.append(title,body);
    if(a.target&&typeof context.navigate==="function")block.append(link(a.target));
    parent.append(block);
   };
   for(const a of model.actions)action(a,entry);
   if(model.details.length||model.more?.length){
    const expand=document.createElement("details"),label=document.createElement("summary"),list=document.createElement("ul");
    label.textContent="What I checked";expand.className="ask-report-more";expand.append(label);
    for(const line of model.details){const li=document.createElement("li");li.textContent=line;list.append(li);}
    if(model.details.length)expand.append(list);
    for(const a of model.more||[])action(a,expand);
    entry.append(expand);
   }
  }
  if(message.target&&typeof context.navigate==="function"){
   const button=document.createElement("button");button.type="button";
   button.className="ask-jump";button.textContent=({period:"Open that period",loan:"Open that loan",goal:"Open that goal",spending:"Open spending setup"})[message.target.kind]||"Open in Tally";
   button.addEventListener("click",()=>{const issue=context.navigate(message.target);if(issue)status.textContent=issue;});
   entry.append(button);
  }
  if(message.scenario)entry.append(comparisonTable(message.scenario));
  parent.append(entry);
 }
 function pushMessage(message){
  threadHistory.push(message);if(threadHistory.length>20)threadHistory.shift();
  if(node.isConnected){bubble(message);thread.scrollTop=thread.scrollHeight;}
 }
 function renderHistory(){
  thread.replaceChildren();
  bubble({who:"assistant",text:"Hi! Ask me to review your budget for ways to save, or ask about cash flow, loans, goals, or how Tally works. I can also help build a separate What‑If, without changing your real budget."});
  threadHistory.forEach(message=>bubble(message));thread.scrollTop=thread.scrollHeight;
 }
 function identifier(){
  const k="tally-ask-device-v1",old=localStorage.getItem(k);
  if(/^[A-Za-z0-9_-]{22}$/.test(old??""))return old;
  const id=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
  localStorage.setItem(k,id);return id;
 }
 function hasQuota(){
  const active=usage&&Date.parse(usage.resetsAt)>Date.now();
  return endpoint&&(!active||!usage.sharedPaused&&usage.remaining>0);
 }
 function buttons(){
  sendBtn.disabled=submitting||!draft||(!draft.report&&!draft.scenario&&!draft.lifeRequest&&!hasQuota());
  if(draft?.lifeRequest)sendBtn.textContent=hasQuota()?"Send to Ask Tally":"Open draft without AI";
 }
 function renderQuota(data){
  if(!data||data.dailyLimit!==7||data.sharedDailyLimit!==100||!Number.isSafeInteger(data.remaining)||data.remaining<0||data.remaining>7||!Number.isFinite(Date.parse(data.resetsAt)))return;
  if(data.error&&!["device_limit","shared_limit","provider_unavailable","explanation_unavailable"].includes(data.error))return;
  usage=data;
  const at=new Date(data.resetsAt);
  const when=new Intl.DateTimeFormat(undefined,{weekday:"short",hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(at);
  quota.textContent=data.remaining+" of 7 left on this device today · 100 shared per day · Resets "+when+" (midnight UTC)"+(data.sharedPaused?" · Shared limit reached":"");
  buttons();
 }
 async function network(payload){
  if(!endpoint)throw Error();
  const headers={"X-Tally-Device":identifier()};
  if(payload)headers["Content-Type"]="application/json";
  const r=await fetch(endpoint,{method:payload?"POST":"GET",headers,body:payload?JSON.stringify(payload):undefined,credentials:"same-origin",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout?.(60000)});
  if(r.headers.get("Tally-Sign-In"))dispatchEvent(new Event("tally-signin"));
  return {response:r,data:await r.json()};
 }
 async function checkUsage(){
  if(!endpoint||usagePending||submitting)return;
  usagePending=true;
  try{const {data}=await network();renderQuota(data);}catch{}finally{usagePending=false;}
 }
 function comparisonTable(model){
  const wrapper=document.createElement("div");wrapper.className="ask-comparison-scroll";wrapper.setAttribute("role","region");wrapper.setAttribute("aria-label","What-if comparison");
  const table=document.createElement("table"),head=document.createElement("thead"),header=document.createElement("tr"),body=document.createElement("tbody");
  for(const label of ["Plan","Planned net","Dated gap"]){const th=document.createElement("th");th.scope="col";th.textContent=label;header.append(th);}
  head.append(header);table.append(head,body);
  for(const [index,row] of [model.baseline,...model.options].entries()){
   const tr=document.createElement("tr"),title=document.createElement("th");title.scope="row";title.textContent=index===0?"Current plan":row.label;tr.append(title);
   for(const value of [row.net,row.gap]){
    const td=document.createElement("td");td.textContent=Number.isFinite(value)?USD.format(value/100):"—";
    if(!Number.isFinite(value))td.title=row.gapReason==="undated-income"?"Some income has no date":"No later dated paycheck";
    tr.append(td);
   }
   body.append(tr);
   const destination=row.destination;
   if(destination&&typeof destination==="object"){
    const details=document.createElement("tr"),cell=document.createElement("td");cell.colSpan=3;
    const label=destination.periodStart?fmtDate(destination.periodStart):"later period";
    const value=x=>Number.isFinite(x)?USD.format(x/100):"—";
    cell.textContent="Destination period · "+label+" · Net "+value(destination.baseline?.net)+" → "+value(destination.net)+
     " · Dated gap "+value(destination.baseline?.gap)+" → "+value(destination.gap);
    details.append(cell);body.append(details);
   }
  }
  wrapper.append(table);return wrapper;
 }
 function renderLife(){
  const host=$("life-editor"),life=window.TallyAskLife,session=conversation.life;
  host.replaceChildren();
  if(!life||!session||!context.saveLife)return;
  const make=(tag,text)=>{
   const node=document.createElement(tag);if(text!=null)node.textContent=text;return node;
  };
  const form=make("form"),title=make("h3","Review · "+life.spec[session.type].title);
  form.className="ask-life-form";
  form.append(title,make("p","Check these details and fill any blanks that apply. Use one event per copy. Nothing is saved until you choose Create What‑If."));
  const grid=make("div");grid.className="grid";
  const result=make("div");result.className="ask-life-result";
  const feedback=make("p");feedback.setAttribute("role","status");
  const actions=make("div");actions.className="ask-life-actions";
  const review=make("button","Preview comparison");review.type="submit";review.className="primary";
  const create=make("button","Create What‑If");create.type="button";create.className="primary";create.hidden=true;
  const cancel=make("button","Discard draft");cancel.type="button";
  const disable=()=>{result.replaceChildren();feedback.textContent="";create.hidden=true;};
  function field(k,label,kind,choices=[]){
   const wrapper=make("label",label),isSelect=["loan","bill","income","choice"].includes(kind);
   const el=make(isSelect?"select":"input");el.name=k;
   if(isSelect){
    const list=kind==="choice"?choices.map(c=>({id:c,name:({replace:"Replace",add:"Add",biweekly:"Every two weeks",semimonthly:"Twice a month",once:"One time"})[c]||c[0].toUpperCase()+c.slice(1)})):life.records(kind,context);
    for(const {id,name} of [{id:"",name:"Choose…"},...(k==="old"&&session.type==="move"?[{id:"__no_current_rent__",name:"No existing rent bill in this budget"}]:[]),...list]){
     const option=make("option",name);option.value=id;el.append(option);
    }
   }else if(kind==="date")el.type="date";
   else if(kind==="money"||kind==="signed"){el.type="number";el.step=".01";el.inputMode="decimal";}
   else if(kind==="day"){el.type="number";el.min="1";el.max="31";el.step="1";el.inputMode="numeric";}
   else {el.type="text";el.maxLength=60;}
   el.value=session.values[k]??"";
   el.addEventListener("input",()=>{session.values[k]=el.value;if(k!=="name"){disable();showRelevant();}else feedback.textContent="";});
   wrapper.append(el);return wrapper;
  }
  const definitions=life.spec[session.type].fields;
  for(const [k,label,kind,...choices] of definitions)grid.append(field(k,label,kind,choices));
  const name=field("name","Name this What‑If","text");
  const nameInput=name.querySelector("input");nameInput.maxLength=48;
  nameInput.value=session.values.name??"";
  session.values.name=nameInput.value;
  function showRelevant(){
   const v=session.values,t=session.type;
   const applicable=(k)=>{
    if(t==="car"){
     if(["old","last","payoff"].includes(k))return v.mode==="replace";
     if(k==="insuranceBill")return +v.insurance<0;
     if(k==="insuranceFrom")return !!+v.insurance;
     if(k==="first")return +v.payment>0;
     if(k==="on")return +v.upfront>0||(v.mode==="replace"&&+v.payoff>0);
    }
    if(t==="move"){
     if(k==="last")return !!v.old&&v.old!=="__no_current_rent__";
     if(k==="depositOn")return +v.deposit>0;
     if(k==="on")return +v.upfront>0;
     if(k==="first")return +v.rent>0;
    }
    if(t==="leave"){
     if(k==="on")return +v.upfront>0;
     if(k==="careFrom")return +v.care>0;
    }
    if(t==="job"&&["dayOne","dayTwo"].includes(k))return v.frequency==="semimonthly";
    if(t==="expense"&&k==="end")return !!v.frequency&&v.frequency!=="once";
    return true;
   };
   for(const [k] of definitions){const el=form.elements[k];el.disabled=!applicable(k);el.closest("label").hidden=el.disabled;}
  }
  form.append(grid,name,feedback,result,actions);
  actions.append(review,create,cancel);host.append(form);showRelevant();
  const update=()=>{
   disable();
   try{
    const report=life.compose(session.type,session.values,context);
    const data=make("ul");for(const line of report.changes)data.append(make("li",line));
    result.append(make("h4","Planned net for "+context.year),make("p",life.fmt(report.netBefore)+" → "+life.fmt(report.netAfter)),data);
    const explain=gap=>gap.first?life.fmt(gap.first.amount)+" short on "+fmtDate(context.M.iso(gap.first.date))+" before "+fmtDate(context.M.iso(gap.first.nextPay)):
     !gap.hasPay?"No dated paychecks to check.":gap.undated?"No gap flagged where pay dates were known.":"No dated gap flagged before a later paycheck.";
    result.append(make("strong","Timing before payday"),make("p","Current plan: "+explain(report.gapBefore)),make("p","What‑If: "+explain(report.gap)),make("p","Planned cash flow, not your bank balance."));
    const byPeriod=make("details");byPeriod.append(make("summary","See changed periods"));
    const rows=make("ul");
    for(const [i,v] of report.periods.entries()){
     const base=context.calc.periods[i];
     if(v.net!==base.net)rows.append(make("li",fmtDate(context.M.iso(v.a))+": "+life.fmt(base.net)+" → "+life.fmt(v.net)));
    }
    byPeriod.append(rows.children.length?rows:make("p","No changes to period totals."));
    result.append(byPeriod);
    for(const msg of report.notices)result.append(make("p",msg));
    create.hidden=false;
   }catch(e){feedback.textContent=e.message;}
  };
  form.addEventListener("submit",e=>{e.preventDefault();update();});
  create.addEventListener("click",()=>{
   if(create.hidden)return;
   if(!nameInput.value.trim()){feedback.textContent="Enter a name for this What‑If budget.";nameInput.focus();return;}
   if(!nameInput.reportValidity())return;
   create.disabled=true;
   try{context.saveLife(nameInput.value,session.type,{...session.values});conversation.life=null;}
   catch(e){feedback.textContent=e.message;create.disabled=false;}
  });
  cancel.addEventListener("click",()=>{conversation.life=null;renderLife();composer.focus();});
 }
 function resetPreview(clearStatus=true){
  draft=null;$("review").hidden=true;
  if(clearStatus)status.textContent="";
  buttons();
 }
 function prepare(){
  if(submitting)return;
  resetPreview();
  const parsed=requested(composer.value,context,conversation.prior,conversation.life),payload=parsed.payload;
  if(!payload&&!parsed.scenario&&!parsed.report){status.textContent=parsed.error||"Enter a short question.";composer.focus();return;}
  draft=parsed;
  const reused=$("reuse");reused.hidden=!parsed.reuse;reused.textContent=parsed.reuse?"Using earlier context: "+parsed.reuse:"";
  sendBtn.textContent=parsed.report?"Analyze on this device":parsed.scenario?"Run what-if on this device":"Send to Ask Tally";
  if(parsed.lifeRequest){
   $("label").textContent="Draft a separate What‑If";
   $("local").textContent=parsed.lifeRequest.type==="auto"?"Ask Tally will identify the scenario.":window.TallyAskLife.spec[parsed.lifeRequest.type].title;
   $("description").textContent="If sent, only your typed message and scenario type go to your Tally server. Saved budget entries stay on this device. Review any suggested details before you create a copy.";
   const dt=document.createElement("dt"),dd=document.createElement("dd");dt.textContent="Message";dd.textContent=parsed.question;
   $("facts").replaceChildren(dt,dd);
   $("review").hidden=false;buttons();return;
  }
  if(parsed.report){
   $("label").textContent="Review your budget";
   $("local").textContent="Budget dates: "+parsed.report.scope;
   $("description").textContent="This review uses what’s saved on this device. Nothing is sent or changed, and it doesn’t use an AI reply.";
   $("facts").replaceChildren();
   $("review").hidden=false;buttons();return;
  }
  if(parsed.scenario){
   $("label").textContent="Review the what-if";$("local").textContent=parsed.scenario.title;
   $("description").textContent="This runs locally. Nothing is sent or saved, and it doesn’t use an AI reply.";
   const dl=$("facts");dl.replaceChildren();
   for(const option of parsed.scenario.options){
    const dt=document.createElement("dt");dt.textContent="Compare";const dd=document.createElement("dd");dd.textContent=option.label;dl.append(dt,dd);
   }
   $("review").hidden=false;buttons();return;
  }
  $("label").textContent=payload.topic==="help"?"Review your message":"Review the budget summary";
  $("local").textContent=wording[payload.status];
  $("description").textContent=payload.topic==="help"?"Only the message below is sent to your Tally server. It won’t include your saved budget.":
   "Tally interpreted your message as a budget calculation. Only this summary is sent to your Tally server, not your typed question, names, or full budget.";
  const dl=$("facts");dl.replaceChildren();
  for(const [key,value] of Object.entries(payload.facts)){
   const dt=document.createElement("dt"),dd=document.createElement("dd");
   dt.textContent=shown[key];dd.textContent=fmt(key,value);dl.append(dt,dd);
  }
  $("review").hidden=false;
  if(!endpoint)status.textContent="AI is unavailable in this version. The local result still works.";
  buttons();
 }
 composer.addEventListener("input",()=>resetPreview());
 $("preview").addEventListener("click",prepare);
 $("cancel").addEventListener("click",()=>{resetPreview();composer.focus();});
 sendBtn.addEventListener("click",async()=>{
  if(!draft||submitting||(!draft.report&&!draft.scenario&&!draft.lifeRequest&&!hasQuota()))return;
  const {question,payload,scenario,report,target,prior,lifeRequest}=draft;
  if(lifeRequest){
   const online=!!hasQuota(),life=window.TallyAskLife;
   submitting=true;composer.disabled=true;$("preview").disabled=true;composer.value="";
   resetPreview(false);pushMessage({who:"user",text:question});
   let model,err="";
   if(online){
    status.textContent="Ask Tally is preparing a draft…";
    try{
     const {response,data}=await network(payload);renderQuota(data);
     if(response.ok&&Object.hasOwn(life.spec,data.draft?.type)&&
      (lifeRequest.type==="auto"||lifeRequest.type===data.draft.type))model=data.draft;
     else err=({device_limit:"The daily AI limit is reached.",shared_limit:"The shared daily AI limit is reached."})[data.error]||"The AI didn’t return a usable draft.";
    }catch{err="AI isn’t reachable right now.";}
   }else err="AI is unavailable or has reached its daily limit.";
   const type=model?.type||lifeRequest.type;
   if(Object.hasOwn(life.spec,type)){
    const existing=lifeRequest.continuing&&conversation.life?.type===type?conversation.life.values:{};
    const suggestions=life.answer(type,model?.values||{},question,context);
    conversation.life={type,values:{...existing,...suggestions}};
    pushMessage({who:"assistant",text:model?"Check the suggested details below and fill in what’s missing. You can adjust any field before previewing.":err+" You can still fill out the What‑If draft yourself."});
    if(node.isConnected)renderLife();
   }else pushMessage({who:"assistant",text:(err||"I couldn’t identify that scenario.")+" Try naming the change, like replacing a car or starting a new job. Nothing was created."});
   if(node.isConnected){status.textContent="";submitting=false;composer.disabled=false;$("preview").disabled=false;buttons();}
   return;
  }
  if(report){
   conversation.prior=prior??null;composer.value="";resetPreview();
   pushMessage({who:"user",text:question});
   pushMessage({who:"assistant",text:report.text,report,target});
   return;
  }
  if(scenario){
   conversation.prior=prior??null;composer.value="";resetPreview();
   pushMessage({who:"user",text:question});
   pushMessage({who:"assistant",text:scenario.summary||"Here’s the local comparison. Your saved budget didn’t change.",scenario,target});
   return;
  }
  conversation.prior=prior??null;
  const math=payload.topic==="help"?[]:Object.entries(payload.facts).map(([key,value])=>shown[key]+": "+fmt(key,value));
  submitting=true;composer.disabled=true;$("preview").disabled=true;composer.value="";
  resetPreview(false);status.textContent="Ask Tally is replying…";
  pushMessage({who:"user",text:question});
  try{
   const {response,data}=await network(payload);if(node.isConnected)renderQuota(data);
   if(response.ok&&typeof data.text==="string"&&data.text.trim()){
    pushMessage({who:"assistant",text:data.text,facts:math,target});if(node.isConnected)status.textContent="";
   }else{
    const message=({device_limit:"You’ve used your seven AI replies for today.",shared_limit:"Tally’s shared daily AI limit is reached.",slow_down:"Too many requests just now. Try again in a minute.",signin_required:"Sign in again to use Ask Tally’s AI."})[data.error]||"I couldn’t answer that just now.";
    pushMessage({who:"assistant",text:payload.topic==="help"?message:message+" "+wording[payload.status],facts:math,target});if(node.isConnected)status.textContent="";
   }
  }catch{
   const message="AI isn’t reachable right now.";
   pushMessage({who:"assistant",text:payload.topic==="help"?message:message+" "+wording[payload.status],facts:math,target});if(node.isConnected)status.textContent="";
  }finally{if(node.isConnected){submitting=false;composer.disabled=false;$("preview").disabled=false;buttons();}}
 });
 node.addEventListener("toggle",()=>{if(node.open)checkUsage();});
 node.addEventListener("focusin",()=>{if(usage&&Date.parse(usage.resetsAt)<=Date.now()){buttons();checkUsage();}});
 renderHistory();renderLife();buttons();
 if(node.open||node.hasAttribute("data-ask-standalone"))checkUsage();
}
window.TallyAsk={markup,mount,local,requested};
})();
