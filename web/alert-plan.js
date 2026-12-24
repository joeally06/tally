(function(g){"use strict";
 const DAY=864e5, DELIVERY_GRACE=3600000;
 const localDay=now=>Date.UTC(now.getFullYear(),now.getMonth(),now.getDate());
 function nine(t){
  const d=new Date(t);
  return +new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),9);
 }
 function entries(years, model, lead, now=new Date(), selection=null, loanSelection=new Set()) {
  if(!Number.isInteger(lead)||lead<0||lead>30)throw new RangeError("Enter 0 to 30 whole days.");
  const start=localDay(now), end=start+365*DAY;
  const dates=new Map();
  const budgets=Object.values(years), paid=new Set(budgets.flatMap(y=>Object.keys(y?.paidBills||{}).filter(key=>y.paidBills[key]===true)));
  for(const year of budgets){
   if(!year?.bills?.length&&(!loanSelection.size||!year?.loans?.length))continue;
   for(const row of model.calculate(year, new Date(start).toISOString().slice(0,10)).scheduled){
    if(row.t<start||row.t>end)continue;
    if(row.chargeKind==="Bill"){
     if(paid.has(row.key)||(selection&&!selection.has(row.key?.slice(0,-11))))continue;
    }else if(row.chargeKind!=="Debt"||!loanSelection.has(row.loanId))continue;
    const at=nine(row.t-lead*DAY);
    // Keep recently due reminders in the snapshot while the push service can still claim them.
    if(at>=+now-DELIVERY_GRACE){
     if(!dates.has(at))dates.set(at,{at,due:row.t,names:new Set()});
     const name=String(row.name||"").replace(/\s+/g," ").trim();
     if(name)dates.get(at).names.add(name);
    }
   }
  }
  return [...dates.values()].sort((a,b)=>a.at-b.at).map(({at,due,names})=>({at,due,names:[...names].sort()}));
 }
 // Return only alarm times, kinds, and (on-device) weekly payment counts.
 // The existing push service still sees one generic delivery time per day.
 function insights(years,model,{paycheck=false,digest=false}={},now=new Date()){
  if(!paycheck&&!digest)return [];
  const start=localDay(now),end=start+365*DAY,oldest=+now-DELIVERY_GRACE;
  const rows=new Map(),counts=new Map(), coverage=[];
  const dayRow=at=>{if(!rows.has(at))rows.set(at,{at});return rows.get(at);};
  for(const budget of Object.values(years)){
   const calc=model.calculate(budget,model.iso(start));
   const first=calc.periods[0]?.a,last=calc.periods.at(-1)?.b;
   if(first==null||last<start||first>end+6*DAY)continue;
   if(paycheck){
    const periods=calc.periods;
    // Ask the same timing checker used by Analysis. Narrow each warning's
    // window to the first uncovered charge, not just that period's worst day.
    for(const warning of model.paycheckTiming(calc,periods,start,end).warnings){
     const p=periods[warning.period];
     let firstDay=Math.max(start,p.a),lastDay=warning.date;
     while(firstDay<lastDay){
      const mid=firstDay+Math.floor((lastDay-firstDay)/(DAY*2))*DAY;
      if(model.paycheckTiming(calc,periods,Math.max(start,p.a),mid).warnings.length)lastDay=mid;
      else firstDay=mid+DAY;
     }
     const at=nine(firstDay-DAY);
     if(at>=oldest)dayRow(at).paycheck=true;
    }
   }
   if(digest){
    coverage.push([first,last]);
    for(const row of calc.scheduled){
     if(row.t<start||row.t>end+6*DAY||row.settled)continue;
     // Same carried-over bill can appear in two saved years; don't count it twice.
     const weekday=new Date(row.t).getUTCDay(),monday=row.t-((weekday+6)%7)*DAY;
     if(!counts.has(monday))counts.set(monday,{unique:new Set(),other:0});
     const count=counts.get(monday),id=row.key||row.loanId||row.expenseId;
     if(id)count.unique.add(JSON.stringify([row.chargeKind,id,row.t]));
     else count.other++;
    }
   }
  }
  if(digest){
   const nextMonday=start+((8-new Date(start).getUTCDay())%7)*DAY;
   for(let day=nextMonday;day<=end;day+=7*DAY){
    const at=nine(day);
    if(at<oldest)continue;
    const count=counts.get(day);
    dayRow(at).digest=true;
    if(coverage.some(([a,b])=>a<=day+6*DAY&&b>=day)){
     dayRow(at).upcoming=count?count.unique.size+count.other:0;
    }
   }
  }
  return [...rows.values()].sort((a,b)=>a.at-b.at);
 }
 function options(years,kind,now=new Date()){
  const list=new Map();
  for(const [year,budget] of Object.entries(years).sort(([a],[b])=>a.localeCompare(b))){
   if(+year<now.getFullYear())continue;
   for(const b of budget[kind]||[])if(b.id&&b.name)list.set(b.id,b.name);
  }
  return [...list].sort((a,b)=>a[1].localeCompare(b[1]));
 }
 g.TallyAlertPlan={entries,insights,timestamps:(...args)=>entries(...args).map(x=>x.at),bills:(years,now)=>options(years,"bills",now),loans:(years,now)=>options(years,"loans",now)};
})(globalThis);
