((g)=>{
"use strict";
const spec={
 car:{title:"Replace or add a car",fields:[["mode","Are you replacing an existing car payment?","choice","replace","add"],["old","Existing car loan","loan"],["last","Last regular payment to keep on old loan","date"],["payoff","Old-loan payoff you’ll pay in cash (0 if none)","money"],["upfront","Other upfront cash (exclude financed costs and payoff)","money"],["on","Date upfront cash is due","date"],["payment","New monthly payment (0 if paying cash)","money"],["first","First new payment date","date"],["insurance","Monthly insurance change (negative if cheaper)","signed"],["insuranceFrom","Date insurance change starts","date"],["insuranceBill","Existing insurance bill to adjust","bill"]]},
 job:{title:"Start a new job",fields:[["old","Income source ending","income"],["last","Last old paycheck date","date"],["amount","New take-home per paycheck","money"],["frequency","New pay schedule","choice","weekly","biweekly","monthly","semimonthly"],["dayOne","First day of the month (1–31)","day"],["dayTwo","Second day of the month (1–31)","day"],["first","First new payday","date"],["firstAmount","First new paycheck, if different","money"]]},
 move:{title:"Move",fields:[["old","Current rent bill","bill"],["last","Last date to keep old rent charges","date"],["rent","New monthly rent","money"],["first","First new rent due","date"],["deposit","Deposit (0 if none)","money"],["depositOn","Deposit due date","date"],["upfront","Other moving expenses (0 if none)","money"],["on","Other moving expense date","date"]]},
 drop:{title:"Income drop",fields:[["old","Affected income source","income"],["first","Start of reduced pay","date"],["end","End of reduced pay (inclusive)","date"],["amount","Reduced take-home per scheduled check (0 if no pay)","money"]]},
 leave:{title:"Parental leave",fields:[["old","Income source on leave","income"],["first","First date affected by leave","date"],["end","Last date affected by leave","date"],["amount","Take-home per scheduled check on leave (0 if unpaid)","money"],["upfront","One-time baby costs (0 if none)","money"],["on","One-time costs due","date"],["care","Monthly childcare (0 if none)","money"],["careFrom","First childcare payment date","date"]]},
 expense:{title:"Major expense",fields:[["label","Expense name","text"],["amount","Amount per charge (include any fees in that amount)","money"],["first","First due date","date"],["frequency","Payment schedule","choice","once","weekly","biweekly","monthly"],["end","Last date to include installments","date"]]},
 payoff:{title:"Pay off a debt",fields:[["old","Loan you’re paying off","loan"],["last","Last regular payment to keep","date"],["amount","Cash payoff quote (in addition to any regular payment kept)","money"],["on","Payoff date","date"]]}
};
function intent(q){
 const t=q.toLowerCase();
 if(!/\b(what[ -]?if|scenario|model|forecast|simulate|how (?:would|will)|budget (?:if|for|with)|can i afford|what (?:would|will|happens)|compare)\b/.test(t))return null;
 if(/\b(leave|new baby|childcare|parental|maternity|paternity)\b/.test(t)&&!/\bleave (?:my|the|this) job\b/.test(t))return "leave";
 if(/\b(new job|job offer|change jobs|switch jobs|changing jobs|different job)\b/.test(t))return "job";
 if(/\b(layoff|laid off|income drop|pay cut|less income|reduced hours|lose my job|reduced pay|lose income)\b/.test(t))return "drop";
 if(/\b(pay(?:ing)? off|payoff)\b/.test(t)&&/\b(loan|debt|balance)\b/.test(t)&&!/\b(extra|one-time extra)\b/.test(t))return "payoff";
 if(/\b(car|truck|vehicle)\b/.test(t)&&/\b(replace|replaced|replacement|buy|bought|got|new|second|trade|traded|upgrade|financ\w*)\b/.test(t))return "car";
 if(/\b(mov(?:e|ing|ed)|new rent|new apartment|new home)\b/.test(t)&&!/\b(move|moving) (?:a |my |the |this )?(?:bill|payment|charge)\b/.test(t))return "move";
 if(/\b(repair|medical bill|unexpected expense|major expense|installments)\b/.test(t))return "expense";
 return null;
}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const money=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const fmt=x=>money.format(x/100);
function records(kind,{M,s}){
 if(kind==="income")return M.budgetFields(s).filter(f=>f.kind==="income"&&M.cents(s[f.id])>0);
 return kind==="loan"?s.loans:s.bills;
}
// Read only narrow and explicitly stated car facts; do not guess from nearby numbers.
function carFacts(q,ctx){
 const found={};
 const escape=x=>x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 const clauses=q.split(/[;!?]|\.(?=\s|$)/).filter(Boolean);
 const uncertain=/\b(?:might|maybe|possibly|not sure|not\s|don't|doesn't|won't|if|unless|or|either|between|assuming)\b/i;
 const unambiguous=s=>!uncertain.test(s.replace(/^\s*what if\b/i,""));
 const amounts=/\bupfront\s+(?:cash|cost|costs|payment)\s*(?:is|of|:|=)\s*(\$?\d[\d,]*(?:\.\d{1,2})?)|(?<![-\w.])[\$]?\d[\d,]*(?:\.\d{1,2})?\s+(?:in\s+)?upfront\b/gi;
 const costs=clauses.flatMap(clause=>[...clause.matchAll(amounts)].map(m=>({clause,amount:m[1]||m[0].match(/\$?\d[\d,]*(?:\.\d{1,2})?/)[0]})));
 const noUpfront=clauses.filter(x=>/\bno upfront (?:cash|costs?|payment)\b/i.test(x));
 const zero=/^\$?0+(?:\.0{1,2})?$/;
 if(costs.length+noUpfront.length===1){
  const explicit=costs.length===1?costs[0]:{clause:noUpfront[0],amount:"0"};
  if(zero.test(explicit.amount)&&unambiguous(explicit.clause)&&!/(?:\d+\s+(?:to|and)\s+(?:\$)?0|\b(?:plus|except|but|after|negotiat\w*)\b)/.test(explicit.clause))
   found.upfront="0";
 }
 const bills=records("bill",ctx).filter(x=>typeof x.name==="string"&&x.name.trim());
 const possible=[];
 const clauseCount=clauses.filter(x=>/\binsurance\b/.test(x)&&/\b(?:changes?|decreases?|increases?|drops?|goes|reduces?|rises?|falls?)\b/.test(x)).length;
 for(const clause of clauses){
  if(!unambiguous(clause))continue;
  for(const bill of bills){
   const n=bill.name.trim().toLowerCase();
   if(!/\binsurance\b/.test(n))continue;
   const change=new RegExp("(?<![a-z0-9])"+escape(n)+"(?:[’']s)?\\s+(?:will\\s+)?(changes?|decreases?|increases?|drops?|reduces?|rises?|falls?|goes\\s+down|goes\\s+up)\\s+by\\s+(-?\\$?\\d{1,9}(?:\\.\\d{1,2})?)\\s+(?:per month|each month|a month|monthly)\\s+(?:from|starting|effective|beginning)\\s+(\\d{4}-\\d{2}-\\d{2})(?![-\\d])","i");
   const m=change.exec(clause);if(!m||!ctx.M.validDate(m[3]))continue;
   const verb=m[1],number=Number(m[2].replace("$",""));
   if(!Number.isFinite(number)||number===0)continue;
   const direction=/^(?:decrease|drop|reduce|fall|goes\s+down)/i.test(verb)?-1:/^(?:increase|rise|goes\s+up)/i.test(verb)?1:0;
   if(direction===1&&number<0)continue;
   const signed=direction===-1?-Math.abs(number):number;
   // An unsigned "changes by" does not say whether it increased or decreased.
   if(direction===0&&signed>=0)continue;
   possible.push({insurance:String(signed),insuranceBill:bill.id,insuranceFrom:m[3]});
  }
 }
 if(possible.length===1&&clauseCount===1){
  const ones=possible[0];
  if(ones.insurance.startsWith("-"))Object.assign(found,ones);
 }
 return found;
}
function answer(type,suggestions,question,ctx){
 const out={};if(!spec[type]||!suggestions||typeof suggestions!=="object"||Array.isArray(suggestions))return out;
 const q=question.toLowerCase(),canonical=x=>x.replace(/[$,]/g,"").trim();
 for(const [key,,kind,...choices] of spec[type].fields){
  if(!own(suggestions,key))continue;
  const v=suggestions[key];if(typeof v!=="string"||v.length>80||!v.trim())continue;
  if(["loan","bill","income"].includes(kind)){
   const raw=v.trim().toLowerCase();
   const names=new Set([raw]);
   if(kind==="bill"&&key==="old"&&type==="move"&&raw.startsWith("keep "))names.add(raw.slice(5).trim());
   if(kind==="loan"&&raw.endsWith(" loan"))names.add(raw.slice(0,-5).trim());
   if(!q.includes(raw)&&![...names].some(name=>name&&q.includes(name)))continue;
   const mentioned=n=>{
    let at=q.indexOf(n);
    while(at>=0){
     if(!/[a-z0-9]/i.test(q[at-1]||"")&&!/[a-z0-9]/i.test(q[at+n.length]||""))return true;
     at=q.indexOf(n,at+1);
    }
    return false;
   };
   const r=records(kind,ctx).filter(x=>x.name&&names.has(x.name.toLowerCase())&&mentioned(x.name.toLowerCase()));
   if(r.length===1)out[key]=r[0].id;
  }else if(kind==="choice"){
   const aliases={replace:/\b(replace\w*|trade\w*)\b/i,add:/\b(add\w*|second|additional)\b/i,weekly:/\b(weekly|every week)\b/i,biweekly:/\b(biweekly|bi-weekly|every (?:two|2) weeks)\b/i,monthly:/\b(monthly|every month)\b/i,semimonthly:/\b(twice a month|semi[- ]?monthly)\b/i,once:/\b(once|one[- ]time|all at once)\b/i};
   if(choices.includes(v)&&aliases[v]?.test(q))out[key]=v;
  }else if(kind==="money"||kind==="signed"||kind==="day"){
   const cv=canonical(v), pieces=(q.replace(/\b\d{4}-\d{2}-\d{2}\b/g,"").match(/-?\$?\d[\d,]*(?:\.\d{1,2})?/g)||[]).map(canonical);
   if(/^-?\d+(?:\.\d{1,2})?$/.test(cv)&&pieces.some(x=>Number(x)===Number(cv)))out[key]=cv;
  }else if(q.includes(v.toLowerCase()))out[key]=v.trim();
 }
 if(type==="car"){
  const facts=carFacts(q,ctx);
  // Use explicit language only to supply omissions. A conflict stays blank for review.
  for(const key of Object.keys(facts)){
   out[key]=out[key]===undefined||out[key]===facts[key]?facts[key]:"";
  }
 }
 return out;
}
function compose(type,values,ctx){
 const {M,s,calc,today}=ctx, schema=spec[type];
 if(!schema)throw Error("Choose a scenario.");
 const start=M.iso(calc.periods[0].a),stop=M.iso(calc.periods.at(-1).b);
 const next=JSON.parse(JSON.stringify(s)),changes=[],notices=[];
 const value=k=>String(values[k]??"").trim();
 const title=k=>schema.fields.find(x=>x[0]===k)?.[1]||k;
 const fail=x=>{throw Error(x);};
 const cash=(k,{signed=false,optional=false}={})=>{
  const v=value(k);if(optional&&!v)return null;
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(v)||Math.abs(Number(v))>1000000000||(!signed&&Number(v)<0))
   fail("Enter a valid amount for “"+title(k)+"”. Enter 0 if none.");
  return M.cents(v);
 };
 const when=(k,{optional=false,allowBefore=false}={})=>{
  const v=value(k);if(optional&&!v)return "";
  if(!M.validDate(v)||(!allowBefore&&v<start)||v>stop)fail("Enter “"+title(k)+"” within "+start+" to "+stop+".");
  return v;
 };
 const choice=k=>{
  const keys=schema.fields.find(x=>x[0]===k)?.slice(3)||[];
  if(!keys.includes(value(k)))fail("Choose “"+title(k)+"”.");
  return value(k);
 };
 const lookup=(k,kind,optional=false)=>{
  const v=value(k);if(!v&&optional)return null;
  const hit=records(kind,ctx).find(row=>row.id===v);
  if(!hit)fail("Select “"+title(k)+"” from this budget.");
  return hit;
 };
 const uid=()=>g.crypto.randomUUID().replaceAll("-","");
 const decimal=c=>String(c/100);
 function expense(name,cents,date,repeat="once",end=stop){
  if(!cents)return;
  if(next.expenses.length>=1000)fail("This budget already has the maximum number of extra expenses.");
  next.expenses.push({id:uid(),name,amount:decimal(cents),date,repeat,endDate:repeat==="once"?"":end,extraPayment:null});
  changes.push(name+": "+fmt(cents)+(repeat==="once"?" on "+date:" "+repeat+" from "+date+" through "+end)+".");
 }
 function closeLoan(l,last){
  const rows=M.schedule(l);
  if(!rows.length||!rows.some(x=>M.iso(x.t)>last))fail("This loan has no scheduled payments after that date. Check the loan and last payment date.");
  next.loans.find(x=>x.id===l.id).whatIfStopAfter=last;
  changes.push("Keep "+l.name+" payments through "+last+"; stop later scheduled payments in this copy.");
  notices.push("The old schedule is cut off for this simulation. The payoff cash you enter is separate from any regular payment you keep.");
 }
 function endBill(b,date){
  const occurrences=calc.billSources.filter(x=>x.key?.startsWith(b.id+":")&&(x.t> Date.parse(date)||x.originalT>Date.parse(date) && x.edit?.action==="skip"));
  if(occurrences.some(x=>x.settled&&x.edit?.action!=="skip"))fail("This change overlaps a bill already marked paid. Check the last date to keep.");
  for(const row of occurrences) next.billOverrides[row.key]={action:"skip"};
  changes.push("Keep "+b.name+" through "+date+"; skip later charges.");
 }
 function oldIncome(f,from,to,amount,job=false){
  if(f.pay.mode==="period")fail("This income source has no pay dates. Add its pay schedule before using it in a dated scenario.");
  if(calc.periods.some(p=>p.b>=Date.parse(from)&&p.a<=Date.parse(to)&&s.overrides?.[M.iso(p.a)]?.[f.id]!=null&&s.overrides[M.iso(p.a)][f.id]!==""))
   fail("A saved income override overlaps these dates. Resolve that override or choose a different range.");
  const all=M.paydayDates(f.pay,Date.parse(start),Date.parse(stop)).map(M.iso);
  const affected=all.filter(t=>t>=from&&t<=to);
  if(!job&&!affected.length)fail("No scheduled paychecks fall in the affected dates.");
  const old=next.fields=M.budgetFields(next);
  old.find(x=>x.id===f.id).pay={mode:"manual",dates:all.filter(t=>!affected.includes(t))};
  if(amount&&affected.length)income(f.name+" (adjusted)",amount,{mode:"manual",dates:affected});
  return affected.length;
 }
 function income(name,amount,pay){
  if(!amount)return;
  next.fields=M.budgetFields(next);
  if(next.fields.length>=85)fail("This budget already has the maximum number of budget lines.");
  const id="custom_"+uid();
  next.fields.push({id,kind:"income",name:name.slice(0,60),pay,hidden:false});
  next[id]=decimal(amount);
 }
 if(type==="car"){
  const mode=choice("mode"),upfront=cash("upfront"),payment=cash("payment"),insurance=cash("insurance",{signed:true});
  let payoff=0,last="";
  if(mode==="replace"){
   const old=lookup("old","loan");last=when("last",{allowBefore:true});payoff=cash("payoff");closeLoan(old,last);
  }
  if(upfront||payoff){
   const d=when("on");if(payoff&&d<last)fail("The payoff date is before the last old payment you chose to keep.");
   const afterSameDay=mode==="replace"&&payoff&&last===d&&M.schedule(lookup("old","loan")).some(r=>M.iso(r.t)===d);
   if(afterSameDay)notices.push("Both the old regular payment and payoff are counted on "+d+". Use a quote reflecting the kept payment.");
   expense("Car upfront cash",upfront,d);expense("Old car payoff from cash",payoff,d);
  }
  if(payment)expense("New car payment",payment,when("first"),"monthly");
  if(insurance>0)expense("Additional car insurance",insurance,when("insuranceFrom"),"monthly");
  if(insurance<0){
   const bill=lookup("insuranceBill","bill"),d=when("insuranceFrom"),revised=M.cents(bill.amount)+insurance;
   if(revised<0)fail("The insurance reduction exceeds the original insurance bill.");
   const last=M.iso(Date.parse(d)-86400000);
   const rows=calc.billSources.filter(x=>x.key?.startsWith(bill.id+":")&&M.iso(x.t)>=d);
   if(rows.some(x=>x.edit))fail("The insurance bill has moved or skipped charges in that range. Review them before replacing the amount.");
   endBill(bill,last);
   for(const row of rows)expense("Adjusted "+bill.name,revised,M.iso(row.t));
  }
  notices.push("The new payment is modeled as a recurring expense, not a new amortization schedule. Do not enter financed costs a second time as upfront cash.");
 }else if(type==="job"){
  const f=lookup("old","income"),last=when("last"),first=when("first"),amount=cash("amount"),frequency=choice("frequency");
  const firstAmount=cash("firstAmount",{optional:true});
  if(!amount)fail("Enter a positive take-home amount for the new job. For unpaid time, use Income drop.");
  const nextDay=d=>M.iso(Date.parse(d)+86400000);
  if(f.pay.mode==="period"||!M.paydayDates(f.pay,Date.parse(last),Date.parse(last)).length)fail("The last old paycheck is not on the selected source’s saved pay schedule.");
  oldIncome(f,nextDay(last),stop,0,true);
  const days=[Number(value("dayOne")),Number(value("dayTwo"))];
  if(frequency==="semimonthly"&&(!days.every(d=>Number.isInteger(d)&&d>=1&&d<=31)||days[0]===days[1]))
   fail("Enter two different pay days between 1 and 31.");
  const schedule=frequency==="monthly"?{mode:frequency,days:[+first.slice(-2)],first}:
   frequency==="semimonthly"?M.paySchedule({mode:frequency,days,first}):{mode:frequency,first};
  if(!M.paydayDates(schedule,Date.parse(first),Date.parse(first)).length)fail("The first new payday doesn’t match the new paycheck schedule.");
  if(frequency==="semimonthly"){
   const dates=M.paydayDates(schedule,Date.parse(first),Date.parse(stop)).map(M.iso);
   if(new Set(dates).size!==dates.length)fail("The two pay days fall on the same date in a shorter month. Use a different pair of days.");
  }
  if(firstAmount!==null&&firstAmount!==amount){
   const dates=M.paydayDates(schedule,Date.parse(first),Date.parse(stop)).map(M.iso);
   income("New job (first check)",firstAmount,{mode:"manual",dates:[first]});
   income("New job",amount,{mode:"manual",dates:dates.slice(1)});
  }else income("New job",amount,schedule);
  changes.push("Last "+f.name+" paycheck on "+last+".","New job: "+fmt(amount)+" "+(frequency==="semimonthly"?"twice a month":frequency)+" from "+first+(firstAmount===null?".":". First check: "+fmt(firstAmount)+"."));
  if(first<=last)notices.push("Old and new pay schedules overlap. Both are included where they occur.");
 }else if(type==="move"){
  const b=value("old")==="__no_current_rent__"?null:lookup("old","bill");
  if(b)endBill(b,when("last",{allowBefore:true}));
  const rent=cash("rent"),deposit=cash("deposit"),upfront=cash("upfront");
  if(rent)expense("New rent",rent,when("first"),"monthly");
  if(deposit)expense("Move-in deposit",deposit,when("depositOn"));
  if(upfront)expense("Moving expenses",upfront,when("on"));
  notices.push("A deposit is a cash outflow. No refund is assumed.");
 }else if(type==="drop"||type==="leave"){
  const f=lookup("old","income"),first=when("first"),end=when("end"),amount=cash("amount");
  if(end<first)fail("End date must be on or after the start date.");
  const count=oldIncome(f,first,end,amount);
  changes.push(f.name+": "+count+" scheduled "+(count===1?"check":"checks")+" at "+fmt(amount)+" from "+first+" to "+end+"; regular pay outside those dates.");
  if(type==="leave"){
   const upfront=cash("upfront"),care=cash("care");
   if(upfront)expense("One-time baby costs",upfront,when("on"));
   if(care)expense("Childcare",care,when("careFrom"),"monthly");
  }
 }else if(type==="expense"){
  const name=value("label"),amount=cash("amount"),d=when("first"),freq=choice("frequency"),last=freq==="once"?d:when("end");
  if(!name||name.length>60||/[<>\x00-\x1f]/.test(name))fail("Enter an expense name (up to 60 characters).");
  if(amount<=0||last<d)fail("Enter a positive payment amount and dates in order.");
  expense(name,amount,d,freq,last);
 }else if(type==="payoff"){
  const l=lookup("old","loan"),last=when("last",{allowBefore:true}),paid=when("on"),amount=cash("amount");
  if(paid<last||!amount)fail("Enter a positive payoff after the last kept payment. Same day counts both.");
  closeLoan(l,last);expense(l.name+" payoff",amount,paid);
  if(last===paid)notices.push("If a regular payment falls on the payoff date, both amounts count. Check your payoff quote.");
 }
 if(!changes.length)fail("Add at least one change to compare.");
 const candidate=M.calculate(next,today),net=c=>c.periods.reduce((a,p)=>a+p.net,0);
 function gap(c){
  const t=M.paycheckTiming(c,c.periods,c.periods[0].a,c.periods.at(-1).b);
  return {first:t.warnings[0]||null,undated:t.undated,hasPay:c.periods.some(p=>Object.values(p.paydays).some(x=>x.length))};
 }
 return {next,changes,notices,periods:candidate.periods,netBefore:net(calc),netAfter:net(candidate),gap:gap(candidate),gapBefore:gap(calc)};
}
g.TallyAskLife={spec,intent,answer,records,compose,fmt};
})(globalThis);
