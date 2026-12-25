(()=>{
"use strict";
const DAY=86400000;
const dt=d=>Date.parse(d+"T00:00:00Z");
const names=["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const months=["january","february","march","april","may","june","july","august","september","october","november","december"];
const moveWord=/\b(?:mov(?:e|es|ed|ing)|reschedul(?:e|es|ed|ing)|push(?:es|ed|ing)?|shift(?:s|ed|ing)?)\b/i;
const cutWord=/\b(?:cut(?:s|ting)?|reduc(?:e|es|ed|ing)|trim(?:s|med|ming)?|lower(?:s|ed|ing)?|spend(?:ing)?)\b/i;
const divider=/\b(?:versus|vs\.?|against|compared (?:to|with)|instead of|or)\s+/i;
const isoPattern=/^\d{4}-\d{2}-\d{2}$/;
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const dateFormat=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"});
const weekdayFormat=new Intl.DateTimeFormat("en-US",{weekday:"long",timeZone:"UTC"});
const fmt=n=>money.format(n/100);
const when=t=>dateFormat.format(t);
const words=text=>" "+String(text).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim()+" ";
const clone=data=>JSON.parse(JSON.stringify(data));
const fail=error=>({error});
const periodAt=(calc,t)=>calc.periods.find(p=>p.a<=t&&t<=p.b);
const timeSpan=(calc,t)=>Number.isFinite(t)&&!!periodAt(calc,t);
const cutIntent=q=>cutWord.test(q)&&/\b(?:discretionary|spending)\b/i.test(q);

function readDate(text,{today,M}){
 const v=String(text).trim().toLowerCase();
 const attach=(m,spec)=>({...spec,rest:v.slice(m[0].length).trim()});
 let a=/^(\d{4}-\d{2}-\d{2})(?![-/\d])\b/.exec(v);
 if(a)return M.validDate(a[1])?attach(a,{exact:dt(a[1])}):null;
 a=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?(?![/\d])/.exec(v);
 if(a)return attach(a,{month:+a[1],day:+a[2],year:a[3]});
 a=/^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b/.exec(v);
 if(a){
  const i=months.findIndex(m=>m===a[1]||m.slice(0,3)===a[1]||m==="september"&&a[1]==="sept");
  if(i!==-1)return attach(a,{month:i+1,day:+a[2],year:a[3]});
 }
 a=/^(?:(this|next|coming)\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|today|tomorrow)\b/.exec(v);
 if(!a)return null;
 const t=dt(today),mode=a[1],word=a[2];
 if(!Number.isFinite(t))return null;
 if(word==="today"||word==="tomorrow")return mode?null:attach(a,{exact:t+(word==="tomorrow"?DAY:0),relative:true});
 const target=names.indexOf(word),current=new Date(t).getUTCDay();
 const upcoming=(target-current+7)%7;
 const offset=mode==="this"?(target===0?6:target-1)-(current===0?6:current-1):(mode==="next"&&upcoming===0?7:upcoming);
 return attach(a,{exact:t+offset*DAY,relative:true});
}
function saneCalendarDate(M,spec,year){
 const s=String(year).padStart(4,"0")+"-"+String(spec.month).padStart(2,"0")+"-"+String(spec.day).padStart(2,"0");
 return M.validDate(s)?dt(s):NaN;
}
function datesInRange(spec,{calc,M}){
 if(spec.exact!==undefined)return [spec.exact];
 const first=Number(M.iso(calc.periods[0].a).slice(0,4)),last=Number(M.iso(calc.periods.at(-1).b).slice(0,4));
 if(spec.year?.length===4)return [saneCalendarDate(M,spec,+spec.year)];
 const out=[];
 for(let y=first;y<=last;y++)if(!spec.year||y%100===+spec.year){
  const t=saneCalendarDate(M,spec,y);
  if(timeSpan(calc,t))out.push(t);
 }
 return out;
}
function matchesDate(t,spec){
 if(spec.exact!==undefined)return t===spec.exact;
 const d=new Date(t),y=d.getUTCFullYear();
 return (spec.year===undefined||(+spec.year===(spec.year.length===2?y%100:y)))&&d.getUTCMonth()+1===spec.month&&d.getUTCDate()===spec.day;
}
const unrecognizedTail=s=>!!s&&!/^[.?!,;:\s]+$/.test(s)&&! /^(?:instead|for this bill|would (?:that|it) help|and what would (?:change|that do))[.?!,;:\s]*$/.test(s);
const repeated=/\b(?:every|each|always|recurring|all future)\b/i;

function validatedOccurrence({M,s,calc},item){
 if(!item)return null;
 const raw=typeof item.key==="string"?item.key:"";
 const [keyId,keyDate,extra]=raw.split(":");
 const id=item.billId??keyId,orig=item.originalDate??keyDate;
 if(extra!==undefined||!(/^[A-Za-z0-9_-]{1,64}$/.test(id??""))||!isoPattern.test(orig??"")||!M.validDate(orig))return null;
 const key=id+":"+orig;
 if(raw&&key!==raw)return null;
 const bill=s.bills.find(b=>b.id===id);
 const source=calc.billSources.find(b=>b.key===key);
 if(!bill||!source||source.chargeKind!=="Bill"||source.settled||s.paidBills?.[key]===true)return null;
 const edit=s.billOverrides?.[key];
 if(edit?.action==="skip"||source.edit?.action==="skip")return null;
 const due=edit?.action==="move"&&M.validDate(edit.date)?edit.date:orig;
 if(source.t!==dt(due)||item.due!==undefined&&item.due!==due||item.t!==undefined&&item.t!==source.t||
     item.originalT!==undefined&&item.originalT!==source.originalT)return null;
 const originPeriod=periodAt(calc,source.originalT),p=periodAt(calc,source.t);
 if(!originPeriod||!p)return null;
 const periodStart=M.iso(p.a);
 if(item.periodStart!==undefined&&item.periodStart!==periodStart)return null;
 return {source,bill,p,context:{billId:id,originalDate:orig,due,periodStart}};
}
function billContext(context,item){
 if(!context?.M||!context.s||!context.calc?.periods?.length)return null;
 // If more than one charge shares a date, the caller must disambiguate.
 if(Array.isArray(item))item=item.length===1?item[0]:null;
 return validatedOccurrence(context,item)?.context??null;
}
function namedBills(s,subject){
 const text=words(subject),alias=text.replace(/^\s*(?:(?:the|my|our|bill|payment|for)\s+)+/," ").replace(/\s+(?:bill|payment|charge)\s*$/," ");
 const direct=s.bills.filter(b=>b.name&&words(b.name)===alias);
 if(direct.length)return direct;
 return s.bills.filter(b=>b.name&&text.includes(words(b.name)));
}
function chooseBill(ctx,subject,prior){
 const {M,s,calc,today}=ctx;
 const sourceHint=/\b(?:(originally)\s+due(?:\s+on)?|due(?:\s+on)?|from)\s+(.+)$/i.exec(subject);
 let exact=null,originalOnly=false;
 if(sourceHint){
  exact=readDate(sourceHint[2],ctx);
  if(!exact||unrecognizedTail(exact.rest))return fail("Use a clear original bill date, such as 2027-03-15.");
  originalOnly=!!sourceHint[1];
  subject=subject.slice(0,sourceHint.index);
 }
 const named=namedBills(s,subject);
 const anaphora=/^\s*(?:(?:(?:the|this|that|my|our)\s+)?(?:it|bill|charge|payment)(?:\s+(?:bill|charge|payment))?|(?:this|that)(?:\s+one)?)\s*$/i.test(subject);
 if(!named.length){
  if(!anaphora)return fail("Name the monthly bill as it appears in Bills & pay, and add its original due date if needed.");
  const v=validatedOccurrence(ctx,prior);
  if(!v||exact&&!(matchesDate(v.source.originalT,exact)||!originalOnly&&matchesDate(v.source.t,exact)))
   return fail("Which monthly bill did you mean? Name the bill and, if needed, its original due date.");
  return v;
 }
 const ids=new Set(named.map(b=>b.id)),day=dt(today);
 const original=calc.billSources.filter(x=>x.key&&ids.has(x.key.split(":")[0]));
 const applicable=original.filter(x=>exact?matchesDate(x.originalT,exact)||(!originalOnly&&matchesDate(x.t,exact)):x.t>=day);
 const qualified=applicable.map(x=>validatedOccurrence(ctx,x)).filter(Boolean).sort((a,b)=>a.source.t-b.source.t||a.source.originalT-b.source.originalT);
 if(!qualified.length)return fail("That bill has no matching unpaid occurrence in this budget’s date range. Check the original due date or pick another bill.");
 if(exact&&qualified.length!==1||new Set(qualified.map(x=>x.bill.id)).size!==1)
  return fail("More than one monthly bill or occurrence matches. Use the exact bill name and original due date.");
 if(!exact&&qualified.length>1&&qualified[0].source.t===qualified[1].source.t)
  return fail("Two occurrences share that due date. Use the original bill date to choose one.");
 return qualified[0];
}
function readMove(clause){
 const v=moveWord.exec(clause);
 if(!v)return null;
 const after=clause.slice(v.index+v[0].length);
 const to=/\s+\b(?:to|until)\s+(?=\S)/i.exec(after)||/\s+\bon\s+(?=\S)/i.exec(after);
 if(!to)return null;
 return {subject:after.slice(0,to.index).trim(),date:after.slice(to.index+to[0].length).trim()};
}
function readCut(q,{M,calc},p){
 if(!cutWord.test(q)||! /\bdiscretionary\b/i.test(q))
  return fail("For a comparison, say how much to cut from Discretionary in this one period.");
 if(repeated.test(q)||/%|\bpercent\b/i.test(q))return fail("Try a one-period dollar cut, such as $50 of Discretionary.");
 if(/[-−]\s*\$?\d/.test(q))return fail("Enter a positive dollar cut, such as $50 of Discretionary.");
 const amounts=q.match(/\$?\d[\d,]*(?:\.\d+)?\b/g)||[];
 if(amounts.length!==1||!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amounts[0]))
  return fail("Enter one dollar amount to cut from Discretionary, such as $50.");
 const amount=M.cents(amounts[0].replace(/[$,]/g,""));
 if(!Number.isSafeInteger(amount)||amount<=0)return fail("Enter a positive dollar cut from Discretionary.");
 const available=calc.fields.filter(f=>f.kind==="disc"&&p.values[f.id]>0);
 const total=available.reduce((a,f)=>a+p.values[f.id],0);
 if(amount>total)return fail("Only "+fmt(total)+" is planned for Discretionary in the bill’s current period. Try a smaller cut or add a planned amount in Bills & pay.");
 return {amount,available};
}
function metric(ctx,calc,p){
 const {M}=ctx;
 const unknown=calc.fields.some(f=>f.kind==="income"&&p.values[f.id]>0&&!p.paydays[f.id]?.length);
 if(unknown)return {net:p.net,gap:null,gapReason:"undated-income"};
 const charges=p.items.filter(x=>!x.settled&&x.paid>0);
 if(!charges.length)return {net:p.net,gap:0};
 const last=Math.max(...charges.map(x=>x.t));
 const hasPayAfter=calc.periods.some(other=>calc.fields.some(f=>f.kind==="income"&&other.values[f.id]>0&&
  (other.paydays[f.id]||[]).some(t=>t>last)));
 if(!hasPayAfter)return {net:p.net,gap:null,gapReason:"no-later-paycheck"};
 const timing=M.paycheckTiming(calc,calc.periods,p.a,p.b);
 if(timing.undated)return {net:p.net,gap:null,gapReason:"undated-income"};
 return {net:p.net,gap:timing.warnings.find(w=>w.period===p.i)?.amount||0};
}

function evaluate(question,context,prior){
 if(typeof question!=="string"||question.length>220)return null;
 const q=question.replace(/[‘’]/g,"'").replace(/\s+/g," ").trim();
 if(/^\s*(?:where|how (?:do|can|should) i)\b/i.test(q)||!moveWord.test(q))return null;
 const compare=divider.exec(q);
 let moveText=q,cutText=null;
 if(compare&&cutIntent(q)){
  const left=q.slice(0,compare.index),right=q.slice(compare.index+compare[0].length);
  if(moveWord.test(left)&&cutIntent(right)){moveText=left;cutText=right;}
  else if(moveWord.test(right)&&cutIntent(left)){moveText=right;cutText=left;}
 }
 if(cutIntent(q)&&!cutText)return fail("Try two alternatives: move the bill to a date, or cut a dollar amount from Discretionary.");
 const intent=readMove(moveText);
 if(!intent){
  if(/\b(?:what if|compare|vs|instead|reschedule)\b/i.test(q)&&/\b(?:bill|charge|payment|it)\b/i.test(q))
   return fail("Name one monthly bill and say where to move it, such as “Move Rent to Friday.”");
  return null;
 }
 if(repeated.test(intent.date)||repeated.test(intent.subject)||/\ball (?:monthly |future )?(?:bills|charges|payments|occurrences)\b/i.test(intent.subject))return fail("I can preview moving one monthly bill occurrence. Use Bills & pay to change all its due dates.");
 const {M,s,today}=context||{};
 if(!M||!s||!M.validDate(today))return fail("Open a budget year before trying this comparison.");
 let calc;
 try{calc=M.calculate(s,today);}catch{return fail("This budget could not be calculated. Review its dates and try again.");}
 if(!calc.periods.length)return fail("Open a budget year before trying this comparison.");
 const ctx={M,s,calc,today};
 const picked=chooseBill(ctx,intent.subject,prior);
 if(picked.error)return picked;
 const {source,bill,p}=picked;
 const spec=readDate(intent.date,ctx);
 if(!spec||unrecognizedTail(spec.rest))return fail("Use one clear destination date, such as 2027-03-19, or a weekday like Friday.");
 const possible=datesInRange(spec,ctx).filter(t=>timeSpan(calc,t));
 if(possible.length!==1){
  if(possible.length>1)return fail("That date appears in two budget ranges. Include the destination year.");
  return fail("Pick a date from "+when(calc.periods[0].a)+" through "+when(calc.periods.at(-1).b)+", in the selected budget.");
 }
 const target=possible[0],targetDate=M.iso(target);
 if(target===source.t)return fail(bill.name+" is already scheduled for "+when(target)+". Choose a different date to compare.");
 const cut=cutText?readCut(cutText,ctx,p):null;
 if(cut?.error)return cut;
 const baseline=metric(ctx,calc,p),moved=clone(s);
 moved.billOverrides={...moved.billOverrides};
 if(target===source.originalT)delete moved.billOverrides[source.key];
 else moved.billOverrides[source.key]={action:"move",date:targetDate};
 const afterMove=M.calculate(moved,today),movedPeriod=periodAt(afterMove,p.a);
 const move={type:"move",label:"Move "+bill.name+" to "+weekdayFormat.format(target)+", "+when(target),due:targetDate,...metric(ctx,afterMove,movedPeriod)};
 const dest=periodAt(calc,target);
 if(dest.a!==p.a)move.destination={periodStart:M.iso(dest.a),baseline:metric(ctx,calc,dest),...metric(ctx,afterMove,periodAt(afterMove,target))};
 const options=[move];
 let extra="";
 if(cut){
  const cutPlan=clone(s),start=M.iso(p.a),patch={...cutPlan.overrides?.[start]};
  let left=cut.amount;
  for(const f of cut.available){
   const amount=Math.min(left,p.values[f.id]);
   patch[f.id]=String((p.values[f.id]-amount)/100);
   left-=amount;if(!left)break;
  }
  cutPlan.overrides={...cutPlan.overrides,[start]:patch};
  const afterCut=M.calculate(cutPlan,today);
  options.push({type:"cut",label:"Cut "+fmt(cut.amount)+" from Discretionary",amount:cut.amount,...metric(ctx,afterCut,periodAt(afterCut,p.a))});
  const increase=options[1].net-baseline.net;
  extra=(increase>0?"The cut improves planned net by "+fmt(increase)+". ":"The cut leaves planned net unchanged after included goals. ")+
   "It does not change the dated gap because Discretionary has no payment dates. ";
 }
 const unknown=[baseline,...options,...(move.destination?[move.destination.baseline,move.destination]:[])].some(v=>v.gap===null);
 const timing=baseline.gap!==null&&move.gap!==null?
  move.gap===baseline.gap?"Moving it leaves the dated gap unchanged in the original period. ":
   "Moving it "+(move.gap<baseline.gap?"reduces":"increases")+" the dated gap by "+fmt(Math.abs(move.gap-baseline.gap))+" in the original period. ":"";
 const summary="This previews one "+bill.name+" charge currently due "+when(source.t)+". It does not change your budget. "+
  (move.destination?"Moving it crosses budget periods. Check both periods below. ":"")+timing+extra+
  "Dated gap starts at zero for each period and uses only dated budget activity, not your bank balance."+
  (unknown?" The dated gap is unknown where income is undated or no later dated paycheck is available.":"");
 return {kind:"scenario",title:cut?"Compare two changes":"Preview moving a bill",summary,
  periodStart:M.iso(p.a),baseline,options,context:picked.context};
}
window.TallyAskScenarios={evaluate,billContext};
})();
