(function(g){
"use strict";
const DAY=86400000;
const validDate=s=>typeof s==="string"&&/^\d{4}-\d\d-\d\d$/.test(s)&&!isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const dt=s=>Date.parse(s+"T00:00:00Z");
const iso=t=>new Date(t).toISOString().slice(0,10);
const cents=x=>Math.round((Number(x)||0)*100);
const round=x=>Math.round(x+Number.EPSILON);
const endMonth=(y,m)=>new Date(Date.UTC(y,m+1,0)).getUTCDate();
function dayOfMonth(y,m,d){return Date.UTC(y,m,Math.min(d,endMonth(y,m)));}
const groups={income:"Income",needs:"Needs",disc:"Discretionary"};
const legacyFields=[
 {id:"incomeA",name:"Income source 1",kind:"income"},
 {id:"incomeM",name:"Income source 2",kind:"income"},
 {id:"needs",name:"Needs",kind:"needs"},
 {id:"discA",name:"Discretionary 1",kind:"disc"},
 {id:"discM",name:"Discretionary 2",kind:"disc"}
];
// Match stock labels by both stable ID and exact text; preserve custom names and amounts.
const previousStock={incomeA:"Take-home income A",incomeM:"Take-home income M",discA:"Discretionary A",discM:"Discretionary M"};
const fieldName=value=>typeof value==="string"?value.replace(/[\s\u0000-\u001f\u007f]+/g," ").trim().slice(0,60):"";
const payKinds={period:"Each two-week budget period",weekly:"Weekly",biweekly:"Every two weeks",semimonthly:"Twice a month",monthly:"Monthly",manual:"Specific dates"};
function paySchedule(p){
 if(!p||!Object.hasOwn(payKinds,p.mode))return {mode:"period"};
 const mode=p.mode;
 if(mode==="weekly"||mode==="biweekly")return validDate(p.first)?{mode,first:p.first}:{mode:"period"};
 if(mode==="monthly"||mode==="semimonthly"){
  const days=(Array.isArray(p.days)?p.days:[]).map(Number);
  if(days.length!==(mode==="monthly"?1:2)||new Set(days).size!==days.length||!days.every(n=>Number.isInteger(n)&&n>=1&&n<=31))return {mode:"period"};
  return {mode,days:days.sort((a,b)=>a-b),...(validDate(p.first)?{first:p.first}:{})};
 }
 if(mode==="manual")return {mode,dates:[...new Set((Array.isArray(p.dates)?p.dates:[]).slice(0,366).filter(validDate))].sort()};
 return {mode:"period"};
}
function paydayDates(schedule,a,b){
 if(schedule.mode==="period")return [a];
 if(schedule.mode==="manual")return schedule.dates.map(dt).filter(t=>t>=a&&t<=b);
 if(schedule.mode==="weekly"||schedule.mode==="biweekly"){
  const first=dt(schedule.first),step=(schedule.mode==="weekly"?7:14)*DAY,dates=[];
  for(let t=first+Math.max(0,Math.ceil((a-first)/step))*step;t<=b;t+=step)dates.push(t);
  return dates;
 }
 const first=new Date(a),last=new Date(b),dates=[];
 for(let m=first.getUTCMonth(),y=first.getUTCFullYear();y*12+m<=last.getUTCFullYear()*12+last.getUTCMonth();m++){
  for(const day of schedule.days){const t=dayOfMonth(y,m,day);if(t>=a&&t<=b&&(!schedule.first||t>=dt(schedule.first)))dates.push(t);}
 }
 return dates.sort((x,y)=>x-y);
}
function removedStockFields(plan){
 const stock=new Set(legacyFields.map(f=>f.id));
 return [...new Set((Array.isArray(plan.removedFields)?plan.removedFields:[]).filter(id=>stock.has(id)))];
}
function budgetFields(plan){
 const removed=new Set(removedStockFields(plan));
 const out=[],seen=new Set(),legacy=new Map(legacyFields.map(f=>[f.id,f]));
 for(const f of (Array.isArray(plan.fields)?plan.fields.slice(0,85):[])){
  if(!f||typeof f.id!=="string"||seen.has(f.id)||removed.has(f.id))continue;
  const original=legacy.get(f.id),kind=original?.kind||f.kind;
  if((!original&&!/^custom_[a-z0-9]{1,40}$/.test(f.id))||!Object.hasOwn(groups,kind))continue;
  const label=fieldName(f.name);
  const name=original&&(!label||label===previousStock[f.id])?original.name:label;if(!name)continue;
  out.push({id:f.id,name,kind,hidden:f.hidden===true,...(kind==="income"?{pay:paySchedule(f.pay)}:{})});seen.add(f.id);
 }
 for(const f of legacyFields)if(!seen.has(f.id)&&!removed.has(f.id))out.push({...f,hidden:false,...(f.kind==="income"?{pay:{mode:"period"}}:{})});
 return out.slice(0,85);
}
const blank=()=>({version:1,budgetCadence:"biweekly",start:"2027-01-03",incomeA:"",incomeM:"",needs:"",discA:"",discM:"",bills:[],loans:[],expenses:[],goals:[],actual:{},overrides:{},billOverrides:{},paidBills:{}});
const cadenceNames={weekly:"Weekly",biweekly:"Every two weeks",monthly:"Monthly"};
const budgetCadence=plan=>Object.hasOwn(cadenceNames,plan?.budgetCadence)?plan.budgetCadence:"biweekly";
const periodsPerYear={weekly:52,biweekly:26,monthly:12};
const cadenceUnit=plan=>({weekly:"week",biweekly:"two weeks",monthly:"month"})[budgetCadence(plan)];
function periodRanges(s){
 const t=dt(s.start),c=budgetCadence(s),d=new Date(t), year=Number.isInteger(s.planYear)?s.planYear:d.getUTCFullYear();
 const boundary=Date.UTC(year+1,0,1);
 if(c==="monthly"){
  const first=d.getUTCFullYear()<year?0:d.getUTCMonth();
  return Array.from({length:12-first},(_,i)=>({i,a:Date.UTC(year,first+i,1),b:Date.UTC(year,first+i+1,1)-DAY}));
 }
 const days=c==="weekly"?7:14;
 const count=c==="biweekly"&&!Number.isInteger(s.planYear)?26:Math.max(1,Math.min(c==="biweekly"?27:54,Math.ceil((boundary-t)/(days*DAY))));
 return Array.from({length:count},(_,i)=>({i,a:t+i*days*DAY,b:t+((i+1)*days-1)*DAY}));
}
function cadenceAmounts(s,target,convert=true){
 const prior=budgetCadence(s),scale=periodsPerYear[prior]/periodsPerYear[target];
 const value=v=>!convert||v===""||v==null?v:String(Math.round(cents(v)*scale)/100);
 return [
  ...budgetFields(s).filter(f=>(f.kind!=="income"||f.pay.mode==="period")&&s[f.id]!==""&&s[f.id]!=null)
   .map(f=>({type:"field",id:f.id,name:f.name,before:s[f.id],after:value(s[f.id])})),
  ...(s.goals||[]).filter(g=>g.mode==="fixed"&&g.fixed!==""&&g.fixed!=null)
   .map(g=>({type:"goal",id:g.id,name:g.name+" (goal)",before:g.fixed,after:value(g.fixed)}))
 ];
}
function changeCadence(s,target,convert=true){
 const current=budgetCadence(s);
 if(target===current||!Object.hasOwn(cadenceNames,target))return s;
 const cadenceOverrides={...s.cadenceOverrides,[current]:s.overrides||{}};
 const overrides=cadenceOverrides[target]||{};
 delete cadenceOverrides[target];
 const next={...s,budgetCadence:target,cadenceOverrides,overrides};
 const goalValues=new Map();
 for(const a of cadenceAmounts(s,target,convert)){
  if(a.type==="field")next[a.id]=a.after;
  else goalValues.set(a.id,a.after);
 }
 next.goals=(s.goals||[]).map(g=>goalValues.has(g.id)?{...g,fixed:goalValues.get(g.id)}:g);
 return next;
}
const frequency=value=>value==="weekly"||value==="biweekly"?value:"monthly";
const frequencies={weekly:{days:7,count:52},biweekly:{days:14,count:26},monthly:{days:0,count:12}};
function schedule(loan, trial) {
 const {days,count}=frequencies[frequency(loan.frequency)];
 let bal=cents(loan.balance),r=(Number(loan.rate)||0)/(100*count),n=Math.round((Number(loan.term)||0)*count/12),base=cents(loan.payment),extra=cents(loan.extra);
 const estimated=!base&&n>0&&bal>0;
 if(estimated)base=round(r===0?bal/n:bal*r/-Math.expm1(-n*Math.log1p(r)));
 if(!validDate(loan.first)||bal<=0||base<=0||base+extra<=round(bal*r))return [];
 const [y,m,d]=loan.first.split("-").map(Number),start=dt(loan.first),rows=[];
 const extras=Object.entries(loan.once||{}).filter(([date,amount])=>validDate(date)&&cents(amount)>0).sort(([a],[b])=>a.localeCompare(b));
 let applied=false,nextExtra=0;
 for(let i=0;i<count*30&&bal>0;i++){
   const t=days?start+i*days*DAY:dayOfMonth(y,m-1+i,d),due=iso(t),interest=round(bal*r);
   if(validDate(loan.whatIfStopAfter)&&due>loan.whatIfStopAfter)break;
   let once=0;
   while(nextExtra<extras.length&&extras[nextExtra][0]<=due)once+=cents(extras[nextExtra++][1]);
   const add=trial&&due>=trial.from&&(trial.recurring||!applied)?cents(trial.amount):0;
   if(add)applied=true;
   const dueAmount=bal+interest,plannedExtra=extra+once+add;
   // A term-based estimate settles any residual on its final installment. An
   // entered required payment is never increased to force an earlier payoff.
   const required=Math.min(dueAmount,estimated&&i+1===n?Math.max(base,dueAmount-plannedExtra):base);
   const additional=Math.min(plannedExtra,dueAmount-required),principal=required+additional-interest;
   bal-=principal;rows.push({t,required,additional,paid:required+additional,interest,principal,bal});
 }return rows;
}
const expenseFrequency=value=>["weekly","biweekly","monthly"].includes(value)?value:"once";
function expenseCalendar(e){
 const repeat=expenseFrequency(e.repeat);
 if(repeat==="once"||!validDate(e.date)||!validDate(e.endDate)||e.endDate<e.date)return null;
 const first=dt(e.date),end=dt(e.endDate);
 let at,index;
 if(repeat==="monthly"){
  const [y,m,d]=e.date.split("-").map(Number);
  at=i=>dayOfMonth(y,m-1+i,d);
  index=t=>{
   if(t<=first)return 0;
   const f=new Date(t),i=(f.getUTCFullYear()-y)*12+f.getUTCMonth()-(m-1);
   return at(i)<t?i+1:i;
  };
 }else{
  const step=(repeat==="weekly"?7:14)*DAY;
  at=i=>first+i*step;
  index=t=>Math.max(0,Math.ceil((t-first)/step));
 }
 return {at,index,count:index(end+DAY)};
}
function expensePayoff(e,calendar=expenseCalendar(e)){
 const extra=e.extraPayment;
 if(!calendar||!extra||!validDate(extra.date))return {t:null,paid:0};
 const t=dt(extra.date),next=calendar.index(t+DAY);
 const available=Math.max(0,calendar.count-next)*cents(e.amount);
 const paid=extra.mode==="full"?available:Math.min(available,Math.max(0,cents(extra.amount)));
 return {t,paid,available};
}
// Count scheduled charges from lower (inclusive) to upper (exclusive).
function expenseOccurrences(e,lower,upper){
 const paid=cents(e.amount),repeat=expenseFrequency(e.repeat);
 if(!validDate(e.date)||paid<=0||lower>=upper)return [];
 const first=dt(e.date);
 const charge=(t,amount,expenseType)=>({name:e.name,t,paid:amount,expenseType,expenseId:e.id,chargeKind:expenseType==="extra payment"?"Extra payment":expenseType==="temporary"?"Temporary expense":"One-time expense"});
 if(repeat==="once")return first>=lower&&first<upper?[charge(first,paid,"one-time")]:[];
 const c=expenseCalendar(e);
 if(!c)return [];
 const extra=expensePayoff(e,c),out=[];
 for(let i=c.index(lower),limit=Math.min(c.count,c.index(upper));i<limit;i++){
  const t=c.at(i);
  // Treat the extra like a debt prepayment: shorten the schedule from its end.
  const amount=extra.paid&&t>extra.t?Math.max(0,Math.min(paid,(c.count-i)*paid-extra.paid)):paid;
  if(amount)out.push(charge(t,amount,"temporary"));
 }
 if(extra.paid&&extra.t>=lower&&extra.t<upper)out.push(charge(extra.t,extra.paid,"extra payment"));
 return out.sort((a,b)=>a.t-b.t);
}
function cleanGoal(value,id){
 if(!value||typeof value!=="object")return null;
 const amount=x=>x!==""&&x!=null&&Number.isFinite(+x)&&+x>=0&&+x<=1e9?String(cents(x)/100):"";
 const target=amount(value.target),name=fieldName(value.name);
 if(!name||!cents(target))return null;
 const ratio=amount(value.percent);
 const log=Object.create(null);
 for(const [day,v] of Object.entries(value.log||{}).slice(0,366)){
  const n=amount(v);
  if(validDate(day)&&n!=="")log[day]=n;
 }
 return {id,name,target,saved:amount(value.saved)||"0",deadline:validDate(value.deadline)?value.deadline:"",
   begin:validDate(value.begin)?value.begin:"",mode:value.mode==="percent"?"percent":"fixed",
   fixed:amount(value.fixed),percent:ratio!==""&&+ratio<=100?ratio:"",
   include:value.include===true,paused:value.paused===true,log};
}
const localDate=()=>{const now=new Date();return iso(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()));};
function goalLedger(plan,periods,weeks,today){
 const now=dt(today), goals=(plan.goals||[]).map((g,i)=>cleanGoal(g,g?.id||"goal-"+i)).filter(Boolean);
 const byGoal=goals.map(goal=>{
  const logs=Object.entries(goal.log).filter(([d,v])=>d<=today||cents(v)===0).map(([d,v])=>({date:d,t:dt(d),amount:cents(v)})).sort((a,b)=>a.t-b.t);
  const saved=cents(goal.saved)+logs.reduce((sum,x)=>sum+x.amount,0),target=cents(goal.target);
  const left=Math.max(0,target-saved);
  return {goal,logs,saved,target,left,projectedLeft:left,count:0,next:null};
 });
 const inPeriod=(x,p)=>x.t>=p.a&&x.t<=p.b;
 function add(p,name,amt){
  if(amt<=0)return;
  p.goalItems.push({name,paid:amt});p.goals+=amt;p.net-=amt;
 }
 const fraction=(n,numerator,denominator)=>Math.floor(n/denominator)*numerator+Math.floor((n%denominator)*numerator/denominator);
 for(const p of periods){
  const slices=p.weekIndexes.map(i=>weeks[i]),first=slices[0],base=p.net;
  const candidates=[];
  let recorded=0,fixedTotal=0;
  for(const entry of byGoal){
   const g=entry.goal,log=entry.logs.filter(x=>inPeriod(x,p));
   if(log.length){
    if(g.include)for(const v of log){add(p,g.name,v.amount);add(slices.find(w=>inPeriod(v,w))||first,g.name,v.amount);recorded+=v.amount;}
    continue; // An explicit zero/skip also replaces the default for this period.
   }
   if(g.paused||p.b<now||p.b<dt(g.begin||plan.start)||(g.deadline&&(g.deadline<today||p.a>dt(g.deadline)))||!entry.left)continue;
   entry.count++;
   const fixed=g.mode==="fixed"?Math.min(entry.projectedLeft,cents(g.fixed)):0;
   if(g.include&&g.mode==="fixed")fixedTotal+=fixed;
   candidates.push({entry,g,fixed});
  }
  const pool=Math.max(0,base-recorded-fixedTotal);
  // If a backup has over 100% enabled, defend against over-allocation.
  const denominator=Math.max(10000,candidates.reduce((total,{g,entry})=>total+(g.include&&g.mode==="percent"&&entry.projectedLeft?cents(g.percent):0),0));
  for(const {entry,g,fixed} of candidates){
   const allocation=g.mode==="percent"?Math.min(entry.projectedLeft,fraction(pool,cents(g.percent),g.include?denominator:10000)):fixed;
   if(!entry.next)entry.next={period:p,amount:allocation};
   if(g.include){add(p,g.name,allocation);add(first,g.name,allocation);}
   entry.projectedLeft-=allocation;
  }
 }
 return byGoal;
}
const periodCount=s=>periodRanges(s).length;
// Divide integer cents without changing a saved biweekly total.
function earlierShare(amount, slots, earlier){
 return earlier*Math.trunc(amount/slots)+Math.min(earlier,amount%slots);
}
function summarizePeriod(i,a,b,fields,values,paydays,items){
 const totals={income:0,needs:0,disc:0};
 for(const f of fields)totals[f.kind]+=values[f.id];
 const {income,needs,disc}=totals;
 const cost=items.reduce((sum,x)=>sum+x.paid,0),extraExpenses=items.reduce((sum,x)=>sum+(x.expenseType?x.paid:0),0);
 return {i,a,b,values,paydays,income,needs,disc,cost,billsAndDebt:cost-extraExpenses,extraExpenses,net:income-needs-disc-cost,items,goals:0,goalItems:[]};
}
function calculate(s,today=localDate()){
 const ranges=periodRanges(s),start=ranges[0].a,bills=[],debt=[],billSources=[],loanCoverage=[];
 const first=new Date(start), y=first.getUTCFullYear(), m=first.getUTCMonth();
 const limit=ranges.at(-1).b+DAY;
 const firstDay=Number.isInteger(s.planYear)&&y<s.planYear?start:Date.UTC(y,m,1);
 for(const b of s.bills){
  if(!b.name||!Number(b.day)||!cents(b.amount))continue;
  for(let i=0;i<15;i++){
   const originalT=dayOfMonth(y,m+i,Number(b.day));
   if(originalT>=limit)continue;
   const key=b.id?b.id+":"+iso(originalT):null;
   const edit=key?s.billOverrides?.[key]:null;
   const moved=edit?.action==="move"&&validDate(edit.date),t=moved?dt(edit.date):originalT;
   const item={name:b.name,t,originalT,paid:cents(b.amount),key,edit,settled:!!key&&s.paidBills?.[key]===true,chargeKind:"Bill"};
   if(originalT>=start&&key)billSources.push(item);
   if(edit?.action!=="skip"&&t<limit)bills.push(item);
  }
 }
 for(const l of s.loans){
  const scheduleRows=schedule(l),last=scheduleRows.at(-1);
  let covered=false;
  for(const r of scheduleRows)if(r.t>=firstDay&&r.t<limit){
   covered=true;
   debt.push({name:l.name||"Unnamed loan",t:r.t,paid:r.paid,loanId:l.id,chargeKind:"Debt"});
  }
  loanCoverage.push({loan:l,covered,last});
 }
 const expenses=(s.expenses||[]).flatMap(e=>expenseOccurrences(e,firstDay,limit));
 const fields=budgetFields(s),all=bills.concat(debt,expenses),opening=all.filter(x=>x.t>=firstDay&&x.t<start).reduce((a,x)=>a+x.paid,0),periods=[],weeks=[];
 for(const {i,a,b} of ranges){
   const o=s.overrides?.[iso(a)]||{},paydays=Object.create(null),values=Object.create(null);
   const spans=[];
   for(let t=a;t<=b;t+=7*DAY)spans.push({a:t,b:Math.min(b,t+6*DAY),values:{},paydays:{}});
   for(const f of fields){
    const specified=o[f.id]!==""&&o[f.id]!==undefined;
    const dates=f.kind==="income"?paydayDates(f.pay,a,b):[];
    const actual=f.kind==="income"&&f.pay.mode!=="period"?dates:[a];
    paydays[f.id]=f.kind==="income"&&!specified&&f.pay.mode!=="period"?dates:[];
    values[f.id]=specified?cents(o[f.id]):f.kind==="income"?actual.length*cents(s[f.id]):cents(s[f.id]);
    for(const x of spans){
     if(f.kind==="income"){
      const before=actual.filter(t=>t<x.a).length,through=actual.filter(t=>t<=x.b).length;
      x.values[f.id]=actual.length?earlierShare(values[f.id],actual.length,through)-earlierShare(values[f.id],actual.length,before):x===spans[0]?values[f.id]:0;
      x.paydays[f.id]=paydays[f.id].filter(t=>t>=x.a&&t<=x.b);
     }else{
      x.values[f.id]=earlierShare(values[f.id],spans.length,spans.indexOf(x)+1)-earlierShare(values[f.id],spans.length,spans.indexOf(x));
     }
    }
   }
   const items=all.filter(x=>x.t>=a&&x.t<=b).sort((x,y)=>x.t-y.t);
   const p=summarizePeriod(i,a,b,fields,values,paydays,items);
   p.weekIndexes=spans.map(x=>{
    const index=weeks.length;
    weeks.push(summarizePeriod(index,x.a,x.b,fields,x.values,x.paydays,items.filter(y=>y.t>=x.a&&y.t<=x.b)));
    return index;
   });
   periods.push(p);
 }
 const goalProgress=goalLedger(s,periods,weeks,validDate(today)?today:localDate());
 return {periods,weeks,opening,billSources,fields,firstDay,loanCoverage,goalProgress,scheduled:all.filter(x=>x.t>=firstDay).sort((a,b)=>a.t-b.t||String(a.name).localeCompare(String(b.name)))};
}
// The dated story of some periods, with a running amount. Income with no pay date
// comes first and planned spending and goals come last, so it ends at their net.
function timeline(calc,rows){
 const undated=[],dated=[],planned=[];
 for(const f of calc.fields){
  let loose=0,spend=0;
  for(const p of rows){
   const amount=p.values[f.id];
   if(f.kind!=="income"){spend+=amount;continue;}
   const days=p.paydays[f.id]||[];
   if(!days.length||amount<=0){loose+=amount;continue;}
   const share=Math.trunc(amount/days.length),spare=amount%days.length;
   days.forEach((t,i)=>dated.push({t,name:f.name,kind:"income",cents:share+(i<spare?1:0)}));
  }
  if(loose)undated.push({t:null,name:f.name,kind:"income",cents:loose});
  if(spend)planned.push({t:null,name:f.name,kind:"planned",cents:-spend});
 }
 for(const p of rows)for(const x of p.items)dated.push({t:x.t,name:x.name,kind:"charge",chargeKind:x.chargeKind,
  cents:-x.paid,key:x.key||null,settled:!!x.settled,originalT:x.originalT});
 const goals=new Map();
 for(const p of rows)for(const g of p.goalItems)goals.set(g.name,(goals.get(g.name)||0)+g.paid);
 for(const [name,paid] of goals)planned.push({t:null,name,kind:"goal",cents:-paid});
 // On one day, money coming in is counted before money going out.
 dated.sort((a,b)=>a.t-b.t||Number(b.kind==="income")-Number(a.kind==="income"));
 let left=0;
 const entries=undated.concat(dated,planned).map(x=>({...x,running:left+=x.cents}));
 return {entries,left};
}
// The figures above the list: money in, going out, what is left and bills still to pay.
function rangeTotals(rows){
 const total=f=>rows.reduce((sum,p)=>sum+f(p),0);
 const income=total(p=>p.income),left=total(p=>p.net);
 const unpaid=total(p=>p.items.reduce((sum,x)=>sum+(x.settled?0:x.paid),0));
 return {income,outflows:income-left,left,unpaid};
}
// The next dated payday and unpaid bill from today, anywhere in the budget year.
function comingUp(calc,today){
 const from=dt(today),pay=timeline(calc,calc.periods).entries.filter(e=>e.kind==="income"&&e.t!==null&&e.t>=from&&e.cents>0);
 const payday=pay.length?{t:pay[0].t,cents:pay.filter(e=>e.t===pay[0].t).reduce((sum,e)=>sum+e.cents,0)}:null;
 const bill=calc.scheduled.find(x=>x.chargeKind==="Bill"&&!x.settled&&x.paid>0&&x.t>=from)||null;
 return {payday,bill};
}
function budgetCheckup(plan,calc=calculate(plan)){
 const start=calc.periods[0].a,end=calc.periods.at(-1).b;
 const out=[];
 const flag=(target,id,name,detail,level="review")=>out.push({target,id,name,detail,level});
 for(const f of calc.fields){
  if(f.kind!=="income"||f.pay.mode==="period"||cents(plan[f.id])<=0||paydayDates(f.pay,start,end).length)continue;
  flag("income",f.id,f.name,
   "The default paycheck amount has no scheduled paydays in this budget range. Any period overrides still count.");
 }
 for(const b of plan.bills){
  if(b.name&&(b.amount===""||b.amount==null))flag("bill",b.id,b.name,"No monthly amount is entered, so this bill isn’t in the plan.");
 }
 for(const {loan,covered,last} of calc.loanCoverage){
  const name=loan.name||"Unnamed loan";
  if(loan.balance===""||loan.balance==null){
   flag("loan",loan.id,name,"Enter the starting balance to schedule loan payments.");
  }else if(cents(loan.balance)>0&&!last){
   flag("loan",loan.id,name,"No payments could be calculated. Check the first due date, payment or term, and whether the payment covers the interest.");
  }else if(last&&!covered&&!(last.bal===0&&last.t<calc.firstDay)){
   flag("loan",loan.id,name,"This loan has no payments within the selected budget range.","timing");
  }
 }
 for(const e of plan.expenses||[]){
  const endDate=expenseFrequency(e.repeat)==="once"?e.date:e.endDate;
  if(validDate(e.date)&&validDate(endDate)&&(dt(e.date)>end||dt(endDate)<calc.firstDay)){
   flag("expense",e.id,e.name,"This expense is dated outside the selected budget range.","timing");
  }
 }
 return out.sort((a,b)=>Number(a.level==="timing")-Number(b.level==="timing"));
}
function upcomingAnalysis(calc,today,mode="single",days=14){
 const date=dt(today), all=mode==="week"?calc.weeks:calc.periods, last=all.at(-1).b;
 const start=Math.max(date,calc.firstDay);
 const end=Math.min(last,start+(days===30?29:13)*DAY);
 const watchStart=Math.max(date,all[0].a), watchEnd=Math.min(last,watchStart+27*DAY);
 const upcoming=calc.scheduled.filter(x=>x.t>=start&&x.t<=end);
 const watch=all.filter(p=>p.b>=watchStart&&p.a<=watchEnd);
 const tightest=watch.reduce((lowest,p)=>!lowest||p.net<lowest.net?p:lowest,null);
 return {start,end,upcoming,watchStart,watchEnd,tightest,shortfalls:watch.filter(p=>p.net<0).length};
}
// Each period starts at zero for this check. Undated spending and bank balances
// are not inferred. Reuse the same integer-cent income splits as the plan.
function paycheckTiming(calc,periods,from,to){
 const income=calc.fields.filter(f=>f.kind==="income");
 const warnings=[],knownPayDates=[...new Set(periods.flatMap(p=>income.filter(f=>p.values[f.id]>0).flatMap(f=>p.paydays[f.id]||[])))].sort((a,b)=>a-b);let undated=false;
 for(const p of periods){
  if(p.a>to||p.b<from||!p.items.some(x=>x.t>=from&&x.t<=to&&!x.settled))continue;
  if(income.some(f=>p.values[f.id]>0&&!p.paydays[f.id]?.length)){undated=true;continue;}
  const events=new Map();
  const get=t=>{if(!events.has(t))events.set(t,{pay:0,charges:[]});return events.get(t);};
  for(const f of income){
   const days=p.paydays[f.id]||[], amount=p.values[f.id];
   if(amount>0)days.forEach((t,i)=>get(t).pay+=earlierShare(amount,days.length,i+1)-earlierShare(amount,days.length,i));
  }
  for(const charge of p.items)get(charge.t).charges.push(charge);
  const dates=[...events.keys()].sort((a,b)=>a-b);
  const futurePay=dates.filter(t=>events.get(t).pay>0);
  let net=0,worst=null;
  for(const t of dates){
   if(t>to)break;
   const {pay,charges}=events.get(t);
   net+=pay-charges.reduce((acc,x)=>acc+x.paid,0);
   if(t<from||net>=0||!charges.some(x=>!x.settled))continue;
   const nextPay=futurePay.find(day=>day>t)??knownPayDates.find(day=>day>p.b);
   if(nextPay===undefined)continue;
   if(!worst||-net>worst.amount)worst={date:t,nextPay,amount:-net,period:p.i};
  }
  if(worst)warnings.push(worst);
 }
 return {warnings,undated};
}
function exportCsv(s,weekly=false,today=localDate()){
 const calc=calculate(s,today),{opening,fields}=calc,periods=weekly?calc.weeks:calc.periods;
 const columns=[];
 for(const kind of ["income","needs","disc"]){
  for(const f of fields.filter(f=>f.kind===kind))columns.push([groups[kind]+": "+f.name,p=>p.values[f.id]]);
  columns.push(["Total "+groups[kind].toLowerCase(),p=>p[kind]]);
 }
 columns.push(["Scheduled bills and debt",p=>p.billsAndDebt],["One-time and temporary expenses",p=>p.extraExpenses]);
 if(periods.some(p=>p.goals))columns.push(["Goal contributions",p=>p.goals]);
 columns.push(["Planned net",p=>p.net]);
 const header=[weekly||budgetCadence(s)==="weekly"?"Week":budgetCadence(s)==="monthly"?"Month":"Pay period","Start date","End date",...columns.map(([label])=>label),"Expenses before first period (excluded from net)"];
 const cash=x=>(x/100).toFixed(2);
 const rows=periods.map((p,i)=>[i+1,iso(p.a),iso(p.b),...columns.map(([,value])=>cash(value(p))),i===0?cash(opening):""]);
 const totals=["Total",iso(periods[0].a),iso(periods.at(-1).b),...columns.map(([,value])=>cash(periods.reduce((total,p)=>total+value(p),0))),cash(opening)];
 const csv=value=>{const text=String(value);return /[",\r\n]/.test(text)?'"'+text.replace(/"/g,'""')+'"':text;};
 return "\uFEFF"+[header,...rows,totals].map(r=>r.map(csv).join(",")).join("\r\n")+"\r\n";
}
g.BudgetModel={timeline,rangeTotals,comingUp,removedStockFields,payKinds,paySchedule,paydayDates,budgetFields,fieldName,groups,blank,calculate,periodCount,periodRanges,cadenceNames,budgetCadence,cadenceUnit,changeCadence,cadenceAmounts,periodsPerYear,schedule,frequency,expenseFrequency,expenseOccurrences,expensePayoff,cleanGoal,validDate,cents,iso,budgetCheckup,upcomingAnalysis,paycheckTiming,exportCsv};
})(globalThis);
