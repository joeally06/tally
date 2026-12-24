((g)=>{
"use strict";
const key="tally-what-if-budgets-v1",idPattern=/^[a-zA-Z0-9_-]{8,64}$/,limit=12;
const validId=id=>typeof id==="string"&&idPattern.test(id);
const clone=x=>JSON.parse(JSON.stringify(x));
const clampName=x=>String(x??"").trim().slice(0,48);
function newId(){return g.crypto.randomUUID?.()||Array.from(g.crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");}
const blank=()=>({version:1,rev:"",entries:[]});
function validate(record){
 if(record==null)return blank();
 if(record.version!==1||!validId(record.rev)||!Array.isArray(record.entries)||record.entries.length>100|| // merged devices can hold more than may be created
 record.entries.some(e=>!e||!validId(e.id)||!e.book?.appearance||!e.book?.years)||new Set(record.entries.map(e=>e.id)).size!==record.entries.length)
  throw Error("What-If budgets couldn’t be opened. The saved copy hasn’t been changed.");
 return record;
}
function createStore(load,save){
 const read=()=>validate(load());
 function write(edit,expected){
  const old=read();
  if(expected!==undefined&&old.rev!==expected)throw Error("What-If budgets changed in another window. Reopen this budget before saving.");
  const entries=edit(old.entries);
  const next={version:1,rev:newId(),entries};
  save(next,old.rev);
  return next;
 }
 return {read,write};
}
function browserStore(local){
 function load(){const raw=local.getItem(key);return raw===null?null:JSON.parse(raw);}
 return {load,save(next,expected){
  if(validate(load()).rev!==expected)throw Error("What-If budgets changed in another window.");
  local.setItem(key,JSON.stringify(next));
 }};
}
function capture(M,s,today){
 const calc=M.calculate(s,today),p=calc.periods;
 const timing=M.paycheckTiming(calc,p,p[0].a,p.at(-1).b);
 return {start:M.iso(p[0].a),end:M.iso(p.at(-1).b),cadence:M.budgetCadence(s),
  net:p.reduce((n,q)=>n+q.net,0),negative:p.filter(q=>q.net<0).length,periods:p.length,undated:timing.undated,
  timing:timing.warnings.map(x=>({date:M.iso(x.date),nextPay:M.iso(x.nextPay),amount:x.amount})).sort((a,b)=>a.date.localeCompare(b.date)),
  loans:calc.loanCoverage.map(({loan,last})=>({id:loan.id,name:loan.name||"Unnamed loan",date:last?.bal===0?M.iso(last.t):null,...(M.validDate(loan.whatIfStopAfter)?{stopAfter:loan.whatIfStopAfter}:{})}))};
}
function create(M,Y,original,{name,copy,scope,today}){
 name=clampName(name);
 if(!name)throw Error("Enter a name for this What-If budget.");
 const year=original.active, state=original.years[year], appearance=Y.settings({...original.appearance,name});
 const start={...M.blank(),planYear:+year,start:year+"-01-01"};
 return {id:newId(),scope:scope==="household"?"household":"personal",
  source:copy?{year,name:original.appearance.name,metrics:capture(M,state,today)}:null,
  book:{format:"lewis-budget-years",version:1,branding:"tally",active:year,years:{[year]:copy?clone(state):start},appearance}};
}
function url(location,id,scope,picker=false){
 const u=new URL(location.href);
 const token=scope==="household"?"household":scope==="shared-personal"?"shared-personal":null;
 u.search="";
 if(token)u.searchParams.set("budget",token);
 if(id)u.searchParams.set("what-if",id);
 if(picker)u.searchParams.set("budgets","1");
 // A Windows launch capability is needed for local vault operations; never carry web invites.
 if(!/^http:\/\/127\.0\.0\.1(?::\d+)?$/.test(u.origin))u.hash="";
 return u.href;
}
const api={validId,limit,createStore,browserStore,capture,create,url};
if(typeof module==="object"&&module.exports)module.exports=api;else g.TallyWhatIf=api;
})(globalThis);
