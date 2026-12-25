(function(g){
"use strict";
const M=g.BudgetModel,DAY=86400000;
const modes={
 weekly:"Weekly · every 7 days",
 biweekly:"Biweekly · every 14 days",
 semimonthly:"Twice a month · two calendar days",
 monthly:"Monthly · once a month"
};
const iso=t=>new Date(t).toISOString().slice(0,10);
const dateDay=s=>Number(s?.slice(-2));
const nameText=(s,max=60)=>String(s??"").replace(/[\s\u0000-\u001f\u007f]+/g," ").trim().slice(0,max);
const isDay=n=>String(n??"").trim()!==""&&Number.isInteger(+n)&&+n>=1&&+n<=31;
function dollars(s){
 const text=String(s??"").trim();
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(text))return null;
 const n=Number(text);
 return Number.isFinite(n)&&n>0&&n<=1e9?String(n):null;
}
function dateBounds(state,year){
 const jan=year+"-01-01",last=year+"-12-31";
 const first=M.periodRanges(state)[0];
 const initial=iso(first.a);
 const daysBefore=(Date.parse(jan)-first.a)/DAY;
 const rollover=+state.planYear===+year&&daysBefore>=1&&daysBefore<=13;
 return {min:rollover?initial:jan,max:last,initial};
}
function payDetails(input){
 const first=input.date,name=nameText(input.name),mode=input.mode,amount=dollars(input.amount);
 if(!name)throw Error("Enter an income source name, such as Main job.");
 if(!amount)throw Error("Enter the take-home amount greater than zero, with up to two decimal places.");
 if(!Object.hasOwn(modes,mode))throw Error("Choose a paycheck frequency.");
 if(!M.validDate(first))throw Error("Enter a valid next payday.");
 const day=dateDay(first);
 if(mode==="monthly"){
  const nominal=input.monthlyDay||day,d=new Date(first+"T00:00:00Z");
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  if(!isDay(nominal)||Math.min(+nominal,last)!==day)throw Error("Next payday must match the monthly day. A shorter month uses its last day.");
  return {name,amount,pay:{mode,days:[+nominal],first}};
 }
 if(mode==="semimonthly"){
  const a=input.day1,b=input.day2;
  if(!isDay(a)||!isDay(b)||+a===+b)throw Error("Choose two different paydays from the 1st through the 31st.");
  const d=new Date(first+"T00:00:00Z"),last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  const days=[+a,+b].sort((x,y)=>x-y);
  if(!days.some(x=>Math.min(x,last)===day))throw Error("Next payday must match one of those days. A shorter month uses its last day.");
  return {name,amount,pay:{mode,days,first}};
 }
 return {name,amount,pay:{mode,first}};
}
function previewPayDates(input,count=3){
 // Preview with the same calendar-day adjustment as the budget calculation.
 const {pay}=payDetails({...input,name:input.name||"Preview",amount:input.amount||"1"});
 const t=Date.parse(pay.first);
 if(!pay.days)return Array.from({length:count},(_,i)=>iso(t+i*(pay.mode==="weekly"?7:14)*DAY));
 const d=new Date(t),out=[];
 for(let i=0;out.length<count&&i<=count;i++){
  const y=d.getUTCFullYear(),m=d.getUTCMonth()+i,last=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  for(const day of pay.days){
   const candidate=Date.UTC(y,m,Math.min(day,last));
   if(candidate>=t)out.push(iso(candidate));
   if(out.length>=count)break;
  }
 }
 return out;
}
function billDetails(input){
 if(!input)return null;
 const name=nameText(input.name,80),amount=dollars(input.amount),day=input.day;
 if(!name)throw Error("Give this bill a name, such as Rent or Phone.");
 if(!amount)throw Error("Enter a monthly bill amount greater than zero.");
 if(!isDay(day))throw Error("Choose a due day from the 1st through the 31st.");
 return {name,amount,day:+day};
}
function spendingDetails(input){
 if(!input)return null;
 const name=nameText(input.name),amount=dollars(input.amount);
 if(!name)throw Error("Give the spending category a name, such as Groceries.");
 if(!amount)throw Error("Enter a planned amount greater than zero, or skip this step.");
 const kind=input.kind==="disc"?"disc":"needs";
 return {name,amount,kind};
}
const hasValue=v=>v!==""&&v!==null&&v!==undefined;
function isBlank(state,fields=M.budgetFields(state)){
 const maps=[state.overrides,state.billOverrides,state.paidBills,state.actual,...Object.values(state.cadenceOverrides||{})];
 return !fields.some(f=>hasValue(state[f.id]))&&!maps.some(o=>Object.keys(o||{}).length)&&!["bills","loans","goals","expenses"].some(k=>state[k]?.length);
}
function placeField(state,fields,kind,details,idFactory){
 const overrides=[state.overrides||{},...Object.values(state.cadenceOverrides||{})];
 const generic=f=>f.kind==="income"?/^Income source [12]$/.test(f.name)&&f.pay.mode==="period":f.kind==="needs"?f.name==="Needs":/^Discretionary [12]$/.test(f.name);
 const same=fields.find(f=>f.kind===kind&&f.name.toLowerCase()===details.name.toLowerCase());
 const unused=f=>!hasValue(state[f.id])&&!overrides.some(byDate=>Object.values(byDate||{}).some(v=>hasValue(v?.[f.id])));
 if(same&&(same.hidden||!unused(same)||!generic(same)))throw Error("“"+details.name+"” is already set up. Use a different name so it won’t be overwritten.");
 const slot=same||(fields.find(f=>f.kind===kind&&!f.hidden&&unused(f)&&generic(f)));
 const id=slot?.id||("custom_"+idFactory());
 const edit={id,name:details.name,kind,hidden:false,...(kind==="income"?{pay:details.pay}:{})};
 if(slot)fields.splice(fields.indexOf(slot),1,edit);
 else{
  if(fields.length>=85)throw Error("This budget has reached its category and income limit.");
  if(fields.some(f=>f.id===id))throw Error("Try saving again so Tally can pick a new entry ID.");
  fields.push(edit);
 }
 state[id]=details.amount;
}
const uid=()=>g.crypto?.randomUUID?.().replace(/-/g,"")||Math.random().toString(36).slice(2)+Date.now().toString(36);
function buildPlan(original,year,draft,idFactory=uid){
 if(!/^\d{4}$/.test(String(year))||+year<1900||+year>9900)throw Error("This budget year isn’t supported.");
 const bounds=dateBounds(original,year);
 const details=payDetails(draft.pay),bill=billDetails(draft.bill),spending=spendingDetails(draft.spending);
 const first=details.pay.first;
 if(first<bounds.min||first>bounds.max)throw Error("Pick a payday in this budget year.");
 const next={...original,fields:M.budgetFields(original),bills:[...(original.bills||[])]};
 const canShift=isBlank(original,next.fields);
 if(first<bounds.initial&&!canShift)throw Error("Next payday is before this budget starts. Pick a date inside your current budget range.");
 if(first<bounds.initial)next.start=first;
 let period=M.periodRanges(next).find(p=>p.a<=Date.parse(first)&&p.b>=Date.parse(first));
 // Legacy short 26-period schedules can miss a date at the end of a year.
 if(!period&&canShift){
  next.planYear=+year;
  period=M.periodRanges(next).find(p=>p.a<=Date.parse(first)&&p.b>=Date.parse(first));
 }
 if(!period)throw Error("Pick a payday inside the budget’s current date range.");
 placeField(next,next.fields,"income",details,idFactory);
 if(bill){
  if(next.bills.length>=300)throw Error("This budget already has 300 monthly bills.");
  if(next.bills.some(b=>b.name.trim().toLowerCase()===bill.name.toLowerCase()&&+b.day===bill.day))throw Error("This bill is already listed on that due day. Use Bills & pay to edit it.");
  let id="quick-"+idFactory();
  if(next.bills.some(b=>b.id===id))throw Error("Try saving again so Tally can pick a new entry ID.");
  next.bills.push({id,...bill});
 }
 if(spending)placeField(next,next.fields,spending.kind,spending,idFactory);
 return {next,first,period,details,bill,spending};
}
function defaultPayDate(state,year,today){
 const {min,max,initial}=dateBounds(state,year);
 const convenient=initial<min||initial>max?min:initial;
 if(!M.validDate(today)||today<min||today>max)return convenient;
 return today<convenient?convenient:today;
}
function render(ctx){
 const {el,state,year,today,money,complete,close,openSample}=ctx;
 const wrap=el("div",{class:"tally-quickstart"}),draft={
  pay:{name:"",amount:"",mode:"biweekly",date:defaultPayDate(state,year,today),day1:"15",day2:"31",monthlyDay:""},
  bill:{name:"",amount:"",day:""},spending:{name:"",amount:"",kind:"needs"}
 };
 let step=1,review=false,skipBill=false,skipSpend=false,submitting=false;
 const bound=dateBounds(state,year);
 const nice=s=>new Intl.DateTimeFormat(undefined,{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(s+"T00:00:00Z"));
 const label=(text,control)=>el("label",{},text,control);
 const button=(text,onClick,cls="")=>el("button",{type:"button",class:cls,onclick:onClick},text);
 const choose=(opts,value,onChange)=>{const n=el("select",{onchange:e=>{wrap.dataset.quickstartDirty="true";onChange(e.target.value);}},...opts.map(([v,t])=>el("option",{value:v},t)));n.value=value;return n;};
 const input=(obj,key,attrs={})=>{
  const n=el("input",{...attrs,oninput:e=>{obj[key]=e.target.value;wrap.dataset.quickstartDirty="true";}});
  n.value=obj[key];
  return n;
 };
 const textAttrs={type:"text",maxlength:"60",autocomplete:"off"};
 const moneyAttrs={type:"text",inputmode:"decimal",maxlength:"14",autocomplete:"off",placeholder:"0.00"};
 const dayAttrs={type:"number",inputmode:"numeric",min:"1",max:"31",step:"1",placeholder:"1 to 31"};
 const describe=()=>({
  1:["Set up your paycheck","Set your usual take-home pay and the dates you’ll actually get paid."],
  2:["Add a recurring bill","Start with one monthly bill. You can add the rest later in Bills & pay."],
  3:review?["Review your first budget period","Nothing is added until you save this setup."]:["Plan everyday spending","Add one category you use often, or skip for now."]
 })[step];
 function draw(focus=true){
  const [title,sub]=describe();
  const heading=el("h2",{id:"tally-quickstart-title",tabindex:"-1"},title);
  const form=el("form",{novalidate:true,"data-quickstart-step":step});
  const error=el("p",{class:"negative",role:"alert",hidden:true});
  const showError=x=>{error.textContent=x.message||"Check the highlighted entries.";error.hidden=false;};
  function check(){
   if(step===1){
    const p=payDetails(draft.pay);
    if(p.pay.first<bound.min||p.pay.first>bound.max)throw Error("Pick a payday in this budget year.");
    if(p.pay.first<bound.initial&&!isBlank(state))throw Error("Choose a payday on or after this budget’s start date.");
   }else if(step===2&&!skipBill)billDetails(draft.bill);
   else if(step===3&&!skipSpend)spendingDetails(draft.spending);
  }
  if(step===1){
   const preview=el("output",{class:"card quickstart-preview","aria-live":"polite"});
   const twice=el("div",{class:"grid quickstart-pay-days"},label("First day of month",input(draft.pay,"day1",dayAttrs)),label("Second day of month",input(draft.pay,"day2",dayAttrs)));
   const monthly=label("Monthly pay day (optional)",input(draft.pay,"monthlyDay",dayAttrs));
   const update=()=>{
    twice.hidden=draft.pay.mode!=="semimonthly";
    monthly.hidden=draft.pay.mode!=="monthly";
    monthly.querySelector("input").placeholder=M.validDate(draft.pay.date)?String(dateDay(draft.pay.date)):"1 to 31";
    try{
     const dates=previewPayDates({...draft.pay,name:"Preview",amount:"1"});
     if(dates[0]<bound.min||dates[0]>bound.max)throw Error();
     const actual=dates.slice(0,3).map(nice);
     preview.replaceChildren(el("strong",{},"Payday preview"),el("p",{},actual.join(" · ")));
    }catch{preview.textContent="Pick a valid payday to preview the next dates.";}
   };
   form.append(label("Income source name",input(draft.pay,"name",{...textAttrs,placeholder:"e.g. Main job"})),
    label("Take-home per paycheck",input(draft.pay,"amount",moneyAttrs)),el("p",{class:"hint"},"Enter the amount that normally lands in your account, after taxes and deductions."),
    label("How often are you paid?",choose(Object.entries(modes),draft.pay.mode,v=>{draft.pay.mode=v;update();})),
    label("Next payday",input(draft.pay,"date",{type:"date",required:true,min:bound.min,max:bound.max})),el("p",{class:"hint"},"Choose the date your next check is expected to arrive."),twice,monthly,preview,
    el("p",{class:"hint"},"Pay frequency is separate from the "+M.cadenceNames[M.budgetCadence(state)].toLowerCase()+" budget view."));
   form.addEventListener("input",update);update();
  }else if(step===2){
   form.append(label("Bill name",input(draft.bill,"name",{...textAttrs,maxlength:"80",placeholder:"e.g. Rent"})),
    label("Monthly amount",input(draft.bill,"amount",moneyAttrs)),label("Due day of the month",input(draft.bill,"day",dayAttrs)),
    el("p",{class:"hint"},"A due day past the end of a shorter month uses the last day of that month."));
  }else if(!review){
   form.append(label("Category name",input(draft.spending,"name",{...textAttrs,placeholder:"e.g. Groceries"})),
    label("Category type",choose([["needs","Needs"],["disc","Discretionary"]],draft.spending.kind,v=>{draft.spending.kind=v;})),
    label("Planned amount per "+M.cadenceUnit(state),input(draft.spending,"amount",moneyAttrs)));
  }else{
   try{
    const p=buildPlan(state,year,{pay:draft.pay,bill:skipBill?null:draft.bill,spending:skipSpend?null:draft.spending});
    const left=iso(p.period.a),right=iso(p.period.b);
    form.append(el("section",{class:"card quickstart-preview"},
      el("strong",{},"First budget range with this paycheck"),el("p",{},nice(left)+" to "+nice(right)),
      el("p",{},p.details.name+" · "+money(M.cents(p.details.amount))+" per paycheck"),
      el("p",{},"First paycheck: "+nice(p.first)),
      el("p",{},p.bill?p.bill.name+" · "+money(M.cents(p.bill.amount))+" on day "+p.bill.day:"No bill yet"),
      el("p",{},p.spending?p.spending.name+" · "+money(M.cents(p.spending.amount))+" per "+M.cadenceUnit(state):"No everyday spending category yet")),
     el("p",{class:"hint"},"Add more income, bills, and categories any time in Bills & pay."));
   }catch(e){showError(e);}
  }
  const actions=el("div",{class:"controls quickstart-actions"});
  if(step>1||review)actions.append(button("Back",()=>{if(review)review=false;else step--;draw();}));
  if(!review&&step>1)actions.append(button("Skip for now",()=>{if(step===2){skipBill=true;step++;}else{skipSpend=true;review=true;}draw();}));
  const done=el("button",{type:"submit",class:"primary"},review?"Save and open Home":step===3?"Review":"Continue");
  actions.append(done);form.append(error,actions);
  form.addEventListener("submit",e=>{
   e.preventDefault();e.stopPropagation();
   if(submitting)return;
   error.hidden=true;
   try{
    if(step===2&&!review)skipBill=false;
    if(step===3&&!review)skipSpend=false;
    check();
    if(!review){if(step<3)step++;else review=true;draw();return;}
    const p=buildPlan(state,year,{pay:draft.pay,bill:skipBill?null:draft.bill,spending:skipSpend?null:draft.spending});
    submitting=true;
    if(complete(p.next,p.first)===false){submitting=false;throw Error("Couldn’t save this setup. Your budget wasn’t changed.");}
   }catch(x){submitting=false;showError(x);}
  });
  const footer=el("div",{class:"controls quickstart-footer"},button("Cancel",()=>close()));
  if(typeof openSample==="function")footer.append(button("Try a sample budget",openSample));
  wrap.replaceChildren(el("p",{class:"hint"},"QUICK START · STEP "+step+" OF 3"),heading,el("p",{class:"hint"},sub),form,footer);
  if(focus)heading.focus?.({preventScroll:true});
 }
 draw(false);
 return wrap;
}
g.TallyQuickstart={render,buildPlan,previewPayDates,defaultPayDate};
if(typeof module!=="undefined"&&module.exports)module.exports={buildPlan,previewPayDates,defaultPayDate};
})(typeof window==="undefined"?globalThis:window);
