(()=>{
"use strict";
const day=86400000;
const currency=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const dates=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"});
const money=n=>currency.format(n/100);
const date=t=>dates.format(t);
const safe=(value,fallback="Unnamed item")=>String(value||fallback).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,"").slice(0,90);
const sum=(rows,key)=>rows.reduce((acc,p)=>acc+(p[key]||0),0);
const tally=(periods)=>{
 const out={income:sum(periods,"income"),needs:sum(periods,"needs"),disc:sum(periods,"disc"),
  goals:sum(periods,"goals"),net:sum(periods,"net"),bill:0,debt:0,expense:0};
 for(const p of periods)for(const x of p.items){
  if(x.chargeKind==="Bill")out.bill+=x.paid;
  else if(x.chargeKind==="Debt")out.debt+=x.paid;
  else out.expense+=x.paid;
 }
 out.outflows=out.needs+out.disc+out.goals+out.bill+out.debt+out.expense;
 return out;
};
const sorts=(a,b)=>b.amount-a.amount||a.name.localeCompare(b.name);
// Spending is not transaction history. Never label essentials, utilities, phones,
// medical coverage or loan minimums as expenses the user can safely cancel.
const optionalName=/\b(?:netflix|hulu|disney|peacock|spotify|paramount|apple\s+(?:music|tv)|streaming|gym|fitness\s+membership|gaming\s+(?:pass|subscription)|game\s+pass|entertainment\s+subscription|audible|youtube\s+premium|hbo|prime\s+video)\b/i;
const protectedName=/\b(?:rent|mortgage|utilities|electric|water|insurance|medic(?:al|ine|are|aid)|health|school|tuition|tax|loan|debt|phone|internet|childcare)\b/i;
function intent(question,previousReview=false){
 const q=String(question||"").trim().toLowerCase();
 if(!q||/\b(?:what\s+if|versus|vs\.?|instead of)\b/.test(q)&&!/\b(?:analy[sz]e|review|audit)\b/.test(q))return null;
 if(/\b(?:how (?:do|can|should) i (?:add|edit|enter|set up|set a|use|enable|find|turn on|import|export|log|open|change|connect)|where (?:do|can) i (?:find|view|add|enter|log|change|set|open)|what does|how does tally)\b/.test(q))return null;
 if(/\bextra\b/.test(q)&&/\$?\d/.test(q)&&/\b(?:loan|debt|principal|payoff|payment)\b/.test(q))return null;
 if(!/\b(analy[sz]e|audit|review|recommend|suggest)\b/.test(q)&&/\b(?:goal|target)\b/.test(q)&&/\b(?:left|progress|how much|remaining|on track)\b/.test(q))return null;
 if(/\b(?:before|until)\s+(?:(?:my|our|the|next)\s+){0,2}(?:payday|paycheck)\b/.test(q)&&/\b(?:gap|short|cover)\b/.test(q)&&!/(?:review|analy[sz]e|save)/.test(q))return null;
 const budgetReview=/\b(?:analy[sz](?:e|ing|is)|review|audit|check\s*up|assess|look (?:at|over|through)|go through|break down|evaluate|check|look for)\b[\s\S]{0,65}\b(?:budget|cash flows?|spending|expenses?|bills?|debts?|financial plan|finances|goals?)\b/.test(q)||
   /\b(?:budget|spending|expenses?)\s+(?:review|analysis|audit|checkup|recommendations|suggestions)\b/.test(q);
 const costSaving=/\b(?:sav(?:e|ing)\s+(?:(?:me|us|more|some|extra)\s+){0,3}money|save\s+(?:more|on\b)|cut (?:back|costs?|spending|expenses?|bills?)|reduce (?:my |our )?(?:expenses?|bills?|spending|costs?)|spend less|(?:what|where) (?:can|could|should) (?:i|we) cut|lower (?:my |our )?(?:bills?|expenses?|spending)|more room in (?:my|our|the) budget)\b/.test(q);
 const improve=/\b(?:recommend\w*|suggest\w*|improv\w*|prioriti[sz]\w*|tips|advice|feedback|how (?:am|are) (?:i|we) doing)\b/.test(q)&&
  /\b(?:budget|cash flow|spending|expenses?|bills?|loans?|debts?|goals?|savings)\b/.test(q);
 const follow=previousReview&&/^(?:(?:and |what about |how about |focus on |show me |check |review |any |tell me about |anything |look at |which )(?:my |the |our )?)?(?:bills?|debt|loans?|savings|goals?|income|spending|extra expenses|subscripti\w*|other\b|more\b|else\b)[\w !?.-]*$/.test(q);
 if(!(budgetReview||costSaving||improve||follow||/\bhow much (?:could|can|should) (?:i|we) save\b/.test(q)))return null;
 let focus="all";
 if(!/\b(?:budget|financial plan|finances|everything|everything else)\b/.test(q)){
  if(/\b(?:bills?|subscriptions?|memberships?|extra expenses)\b/.test(q))focus="bills";
  else if(/\b(?:loans?|debts?|apr)\b/.test(q))focus="debt";
  else if(/\b(?:goals?|emergency fund|target)\b/.test(q))focus="goals";
  else if(/\b(?:discretionary|spending|cut|spend less)\b/.test(q))focus="spending";
 }
 return {focus};
}
function discretionaryChange({M,s,calc,today},periods){
 const ranked=calc.fields.filter(f=>f.kind==="disc").map(f=>({id:f.id,name:safe(f.name,"Discretionary"),
  amount:periods.reduce((n,p)=>n+(p.values[f.id]||0),0)})).filter(x=>x.amount>0).sort(sorts);
 const top=ranked[0];
 if(!top)return null;
 const copy=JSON.parse(JSON.stringify(s));
 copy.overrides||={};
 let saved=0;
 for(const p of periods){
  const v=p.values[top.id]||0, cut=Math.floor(v/10);
  if(cut<1)continue;
  const k=M.iso(p.a);
  copy.overrides[k]={...(copy.overrides[k]||{}),[top.id]:String((v-cut)/100)};
  saved+=cut;
 }
 if(!saved)return null;
 const revised=M.calculate(copy,today);
 const selected=new Set(periods.map(p=>p.a));
 const before=sum(periods,"net"),after=sum(revised.periods.filter(p=>selected.has(p.a)),"net");
 return {top,saved,netDelta:after-before,periodCount:periods.length};
}
function review(ctx,{focus="all"}={}){
 const {M,s,calc,today}=ctx;
 if(!M||!s||!calc?.periods?.length||!M.validDate(today))return null;
 const planned=tally(calc.periods), start=calc.periods[0].a,end=calc.periods.at(-1).b, now=Date.parse(today);
 const asOf=Math.max(start,now),inRange=asOf<=end;
 const futurePeriods=calc.periods.filter(p=>p.a>=asOf);
 const flags=M.budgetCheckup(s,calc).filter(f=>f.level!=="timing");
 const plannedDebt=calc.loanCoverage.filter(x=>x.loan&&M.cents(x.loan.balance)>0);
 const allGoals=calc.goalProgress;
 const facts=[], detail=[], candidates=[];
 const section=(kind,title,text,target)=>candidates.push({kind,title,text,target});
 const window=date(start)+" – "+date(end);
 if(!planned.income&&!planned.outflows&&!plannedDebt.length&&!allGoals.length&&!flags.length&&!(calc.opening>0)){
  return {scope:window,text:"There aren’t enough entries to identify savings yet. Add take-home pay and its pay dates in Bills & pay, then enter regular bills and discretionary spending. I’ll compare them and show where to start.",facts:[],actions:[],details:[],target:{kind:"spending"}};
 }
 const activePeriod=calc.periods.find(p=>p.a<=asOf&&p.b>=asOf);
 facts.push("Planned income: "+money(planned.income)+" · Planned outflows: "+money(planned.outflows));
 facts.push(planned.income?"Planned net: "+money(planned.net):"No income is entered for these budget dates. The net can’t tell you what you can afford yet.");
 detail.push("Regular bills "+money(planned.bill)+" · Loan payments "+money(planned.debt)+" · Extra expenses "+money(planned.expense));
 detail.push("Needs "+money(planned.needs)+" · Discretionary "+money(planned.disc)+" · Goal contributions included in your plan "+money(planned.goals));
 const largest=new Map();
 for(const p of calc.periods)for(const item of p.items){
  if(item.chargeKind!=="Bill"||item.paid<=0)continue;
  const name=safe(item.name),key=String(item.key||"").split(":")[0]||name;
  const bucket=largest.get(key)||{name,amount:0};
  bucket.amount+=item.paid;largest.set(key,bucket);
 }
 const topBills=[...largest.values()].sort(sorts).slice(0,3);
 if(topBills.length)detail.push("Largest bills by planned cost: "+topBills.map(x=>x.name+" "+money(x.amount)).join(" · ")+".");
 if(calc.opening)detail.push("An additional "+money(calc.opening)+" falls before the first budget period and isn’t included in these net totals.");
 if(flags.length)detail.push("Budget checks: "+flags.slice(0,3).map(f=>safe(f.name)+": "+f.detail).join(" "));
 if(!planned.income)section("all","Enter your take-home pay first","Add it in Bills & pay so Tally can compare these expenses to what’s coming in.",{kind:"review-income"});
 if(inRange){
  const watchEnd=Math.min(end,asOf+29*day);
  const timing=M.paycheckTiming(calc,calc.periods,asOf,watchEnd);
  const dated=[...timing.warnings].sort((a,b)=>a.date-b.date)[0];
  const nextShort=calc.periods.find(p=>p.b>=asOf&&p.net<0);
  if(dated)section("all","Cover the next timing gap first",
   "Tally projects a "+money(dated.amount)+" dated gap on "+date(dated.date)+" before the next dated paycheck on "+date(dated.nextPay)+
   ". Check which bill dates can move or set aside cash beforehand. This isn’t your bank balance.",{kind:"period",date:M.iso(dated.date)});
  else if(timing.undated)detail.push("Some income in the next 30 days has no usable pay dates. Add dates in Bills & pay to check timing between paychecks.");
  if(nextShort){
   const when=date(nextShort.a)+" – "+date(nextShort.b);
   detail.push("First upcoming negative period: "+when+" ("+money(nextShort.net)+").");
   if(!dated)section("all","Start with the next negative period","The plan is short "+money(-nextShort.net)+" for "+when+
    ". Check income and flexible spending there before committing to extra payments.",{kind:"period",date:M.iso(nextShort.a)});
  }
 }
 if(flags.length)section("all","Fix missing inputs before trusting the forecast",
  flags.length+" "+(flags.length===1?"entry needs":"entries need")+" review. Start with "+safe(flags[0].name)+". "+flags[0].detail,{kind:"review-checkup"});
 const samplePeriods=futurePeriods.slice(0,4);
 const trial=discretionaryChange(ctx,samplePeriods);
 if(planned.disc&&samplePeriods.length===0)detail.push("There are no full future budget periods in this selection to model a spending cut.");
 if(trial){
  const label=trial.periodCount===1?"the next full period":"the next "+trial.periodCount+" full periods";
  const impact=trial.netDelta===trial.saved?"":" Because goal allocations also change, the amount left in your plan rises by "+
    money(trial.netDelta)+".";
  section("spending","Test a smaller "+trial.top.name+" budget",
   "A 10% cut to this discretionary category across "+label+" would reduce planned spending by "+money(trial.saved)+"."+impact,
   {kind:"spending"});
 }
 if(!trial&&activePeriod&&inRange&&activePeriod.a<asOf&&activePeriod.disc>0){
  const lower=activePeriod.disc-Math.floor(activePeriod.disc/10);
  section("spending","Set a smaller discretionary cap",
   "This full period has "+money(activePeriod.disc)+" planned for discretionary spending. A 10% lower cap would be "+
   money(lower)+". Check what you’ve already spent first; the remaining amount isn’t known.",{kind:"spending"});
 }
 const maybeOptional=new Map((s.bills||[]).filter(b=>b.id&&optionalName.test(b.name)&&!protectedName.test(b.name))
  .map(b=>[b.id,{id:b.id,name:safe(b.name),amount:0,count:0}]));
 for(const p of calc.periods)for(const item of p.items){
  if(item.t<asOf||item.settled||item.chargeKind!=="Bill")continue;
  const rec=maybeOptional.get(String(item.key||"").split(":")[0]);
  if(rec){rec.amount+=item.paid;rec.count++;}
 }
 const optional=[...maybeOptional.values()].filter(x=>x.amount>0).sort(sorts)[0];
 if(optional)section("bills","Check whether you still use "+optional.name,
  money(optional.amount)+" is scheduled across "+optional.count+" "+(optional.count===1?"remaining charge":"remaining charges")+
  ". If it’s optional and you can cancel it without a fee, that’s what’s left on this plan. Otherwise keep it budgeted.",
  {kind:"review-bills"});
 const upcomingExtra=calc.periods.flatMap(p=>p.items).filter(x=>x.expenseType&&x.t>=asOf&&x.paid>0).sort((a,b)=>b.paid-a.paid)[0];
 if(upcomingExtra)detail.push("Largest upcoming extra expense payment: "+safe(upcomingExtra.name)+" · "+money(upcomingExtra.paid)+" on "+date(upcomingExtra.t)+".");
 const debt=plannedDebt.filter(x=>x.covered&&Number(x.loan.rate)>0&&x.last?.t>=asOf)
  .sort((a,b)=>Number(b.loan.rate)-Number(a.loan.rate))[0];
 if(debt)section("debt","Compare extra payments on "+safe(debt.loan.name),
  "At "+Number(debt.loan.rate).toLocaleString("en-US",{maximumFractionDigits:3})+"% APR, it’s the highest-rate loan with a payment schedule in this budget. Keep required payments covered; then use Debt What-If to compare an extra payment.",
  {kind:"loan",id:debt.loan.id});
 if(plannedDebt.length)detail.push(plannedDebt.length+" "+(plannedDebt.length===1?"loan with":"loans with")+" a positive entered balance. Balances and payoff dates are estimates, not lender records.");
 const goal=allGoals.filter(g=>g.left>0&&!g.goal.paused&&g.goal.deadline&&g.goal.deadline>=today&&g.projectedLeft>0)
  .sort((a,b)=>a.goal.deadline.localeCompare(b.goal.deadline))[0];
 if(goal)section("goals","Review the contribution for "+safe(goal.goal.name),
  money(goal.projectedLeft)+" is still projected to be unfunded under this plan for the target dated "+date(Date.parse(goal.goal.deadline))+". "+
  (goal.goal.include?"Check whether a higher contribution fits, or give the goal a later date.":"It’s not included in your plan, so its planned contributions don’t reduce the displayed net."),
  {kind:"goal",id:goal.goal.id});
 if(allGoals.length)detail.push(allGoals.length+" "+(allGoals.length===1?"goal checked":"goals checked")+" using logged progress and planned contributions.");
 if(!inRange)detail.push("This budget range has ended. Switch to a current budget year for forward-looking suggestions.");
 else if(activePeriod&&activePeriod.a<asOf)detail.push("The current partial period is excluded from discretionary cut estimates; its spending to date is unknown.");
 let chosen=focus==="all"?candidates.slice(0,4):candidates.filter(x=>x.kind===focus||x.kind==="all").slice(0,4);
 if(!chosen.length&&inRange){
  const labels={all:"",bills:" in bills",spending:" in discretionary categories",debt:" in the loan schedules",goals:" in active savings goals"};
  section(focus,"Review what’s missing","I didn’t find a supported change"+labels[focus]+". Check that your current amounts, due dates, and goal entries are up to date before making decisions.",{kind:"review-checkup"});
  chosen=candidates.slice(-1);
 }
 return {scope:window,text:"Here’s what stands out in your "+(focus==="all"?"budget":"budget’s "+({bills:"bills",debt:"debt",spending:"discretionary spending",goals:"goals"})[focus])+
  ". These are planned amounts, not actual bank transactions. Nothing was changed.",
  facts,actions:chosen,more:focus==="all"?candidates.filter(x=>!chosen.includes(x)):[],details:detail,target:null};
}
globalThis.TallyAskReview={intent,review};
})();
