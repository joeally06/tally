(()=>{
"use strict";
// JSON snapshot merger: no storage, network or DOM dependencies.
const absent=Symbol("absent");
const safe=k=>k!=="__proto__"&&k!=="constructor"&&k!=="prototype";
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const own=(v,k)=>obj(v)&&safe(k)&&Object.hasOwn(v,k)?v[k]:absent;
const keys=v=>obj(v)?Object.keys(v).filter(safe).sort():[];
const union=(...items)=>[...new Set(items.flat())].filter(safe).sort();
const each=v=>Array.isArray(v)?v:[];
const table=()=>Object.create(null);
const isFieldId=id=>Object.hasOwn(stock,id)||/^custom_[a-z0-9]{1,40}$/.test(id);
const isId=k=>typeof k==="string"&&safe(k)&&/^[a-zA-Z0-9_-]{1,64}$/.test(k);
const isDate=k=>/^\d{4}-\d{2}-\d{2}$/.test(k);
const isYear=k=>/^\d{4}$/.test(k)&&+k>=1900&&+k<=9900;
const slots=["weekly","biweekly","monthly"];
const stock={incomeA:"Income source 1",incomeM:"Income source 2",needs:"Needs",discA:"Discretionary 1",discM:"Discretionary 2"};
const entities={bills:["Bill",300],loans:["Loan",100],expenses:["Extra expense",1000],goals:["Savings goal",100],fields:["Category or income source",85]};
function same(a,b){
 if(a===b)return true;
 if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]));
 if(!obj(a)||!obj(b))return false;
 const ka=keys(a),kb=keys(b);
 return ka.length===kb.length&&ka.every((k,i)=>k===kb[i]&&same(a[k],b[k]));
}
function copy(v){
 if(v===absent)return null;
 if(Array.isArray(v))return v.map(copy);
 if(obj(v))return Object.fromEntries(keys(v).map(k=>[k,copy(v[k])]));
 return v;
}
function write(target,k,v){if(v!==absent&&safe(k))target[k]=v;}
function title(v){return typeof v?.name==="string"?v.name:"";}
function datedCount(v){return keys(v).length;}
function money(v){
 if((typeof v==="number"||typeof v==="string"&&v.trim()!=="")&&Number.isFinite(+v))
  return new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(+v);
 return null;
}
function summary(value){
 if(value===absent)return "Removed or not set";
 if(value===null||value==="")return "Not set";
 if(typeof value==="boolean")return value?"Yes":"No";
 if(typeof value!=="object")return money(value)||String(value);
 if(Array.isArray(value))return value.length?value.map(v=>title(v)||String(v)).join(", ").slice(0,170):"None";
 if(Object.hasOwn(value,"record")){
  const extra=datedCount(value.moves)+datedCount(value.paid);
  return summary(value.record)+(extra?" · "+extra+" payment changes":"");
 }
 if(Object.hasOwn(value,"field")){
  const f=value.field, amount=value.amount===absent?"Default amount not set":summary(value.amount);
  return (value.removed?"Removed":f===absent?"Default category":summary(f))+" · "+amount+
   ((datedCount(value.overrides)+datedCount(value.cadenceOverrides))?" · Includes period edits":"");
 }
 if(Object.hasOwn(value,"move")&&Object.hasOwn(value,"paid")){
  return (value.move===absent?"Normal date":summary(value.move))+(value.paid===true?" · Marked paid":" · Not marked paid");
 }
 if(value.action==="skip")return "Skip this charge";
 if(value.action==="move")return "Move to "+value.date;
 if(Object.hasOwn(value,"start")&&Array.isArray(value.bills))
  return (value.budgetCadence||"biweekly")+" · Starts "+value.start+" · "+value.bills.length+" bills · "+
   each(value.loans).length+" loans · "+each(value.expenses).length+" extras · "+each(value.goals).length+" goals";
 if(title(value)){
  const detail=[];
  if(Object.hasOwn(value,"amount"))detail.push(summary(value.amount));
  if(Object.hasOwn(value,"day"))detail.push("Due day "+value.day);
  if(value.date)detail.push(value.date+(value.endDate?" to "+value.endDate:""));
  if(value.first)detail.push("Starts "+value.first);
  if(value.balance)detail.push(summary(value.balance)+" balance");
  if(Object.hasOwn(value,"rate")&&value.rate!=="")detail.push(value.rate+"% APR");
  if(value.term)detail.push(value.term+" months");
  if(value.frequency)detail.push(value.frequency);
  if(value.payment)detail.push(summary(value.payment)+" payment");
  if(value.extra)detail.push(summary(value.extra)+" recurring extra");
  if(datedCount(value.once))detail.push(keys(value.once).slice(0,2).map(d=>summary(value.once[d])+" extra on "+d).join(", "));
  if(value.extraPayment)detail.push(value.extraPayment.mode==="full"?"Pay off on "+value.extraPayment.date:
     summary(value.extraPayment.amount)+" extra on "+value.extraPayment.date);
  if(value.paused===true)detail.push("Paused");
  if(value.mode==="fixed"&&value.fixed)detail.push(summary(value.fixed)+" per period");
  if(value.mode==="percent"&&value.percent)detail.push(value.percent+"% of what’s left");
  if(datedCount(value.log))detail.push(datedCount(value.log)+" logged contributions");
  if(value.target)detail.push(summary(value.target)+" target");
  if(value.pay?.mode)detail.push(value.pay.mode==="manual"?each(value.pay.dates).length+" specific dates":value.pay.mode);
  return title(value)+(detail.length?" · "+detail.join(" · "):"");
 }
 return keys(value).slice(0,6).map(k=>k+": "+(obj(value[k])?"Changed":summary(value[k]))).join(" · ").slice(0,150)||"No entries";
}
function byId(array,accept=isId){
 const map=new Map();
 for(const entry of each(array)){
  if(!obj(entry)||!accept(entry.id)||map.has(entry.id))throw Error("A budget item is missing a unique ID.");
  map.set(entry.id,entry);
 }
 return map;
}
const fromMap=(m,k)=>m.has(k)?m.get(k):absent;
const moneyEntry=v=>v===""||v===null||v===undefined?absent:v;
function stripSource(map,field){
 const result=table();
 for(const date of keys(map).filter(isDate))write(result,date,moneyEntry(own(map[date],field)));
 return result;
}
function putSource(map,field,source){
 for(const date of keys(source)){
  if(!Object.hasOwn(map,date))map[date]=table();
  map[date][field]=source[date];
 }
}
function billDependencies(map){
 const result=new Map();
 for(const key of keys(map)){
  const [bill,date,...rest]=key.split(":");
  if(!isId(bill)||!isDate(date)||rest.length)continue;
  if(!result.has(bill))result.set(bill,table());
  result.get(bill)[date]=map[key];
 }
 return result;
}
function hasContent(y){
 for(const collection of ["bills","loans","expenses","goals","removedFields"])if(each(y[collection]).length)return true;
 const fields=each(y.fields);
 if(fields.some(f=>f.name!==stock[f.id]||f.hidden||f.pay&&f.pay.mode!=="period"))return true;
 if([...Object.keys(stock),...fields.map(f=>f.id)].some(k=>{const v=moneyEntry(own(y,k));return v!==absent;}))return true;
 return ["actual","overrides","cadenceOverrides","paidBills","billOverrides"].some(k=>keys(y[k]).length>0);
}
const shapes=["start","planYear","budgetCadence","version"];
const shape=y=>Object.fromEntries(shapes.flatMap(k=>own(y,k)!==absent?[[k,y[k]]]:[]));
function weave(existing,other){
 const out=[...existing];
 for(let i=0;i<other.length;i++){
  if(out.includes(other[i]))continue;
  const previous=other.slice(0,i).reverse().find(k=>out.includes(k));
  const later=other.slice(i+1).find(k=>out.includes(k));
  // If both queues append new entries, a repeated insertion at the same
  // anchor preserves the sequence within one device's additions.
  const here=previous!==undefined?out.indexOf(previous)+1:later!==undefined?out.indexOf(later):out.length;
  out.splice(here,0,other[i]);
 }
 return out;
}
function merge(base,local,remote,resolutions={}){
 for(const book of [base,local,remote]){
  if(!obj(book)||!obj(book.years)||!keys(book.years).length||keys(book.years).some(k=>!isYear(k)||!obj(book.years[k])))
   throw Error("Three valid budget snapshots are required to merge changes.");
  if(book.format!==local.format||book.version!==local.version)throw Error("These budget backup versions cannot be merged.");
 }
 const conflicts=[];
 function cell(b,l,r,path,label,details={}){
  if(same(l,r))return l;
  if(same(l,b))return r;
  if(same(r,b))return l;
  const id=JSON.stringify(path),resolution=own(resolutions,id);
  if(resolution==="local"||resolution==="remote")return resolution==="local"?l:r;
  conflicts.push({id,label,local:copy(l),remote:copy(r),localSummary:summary(l),remoteSummary:summary(r),localDeleted:l===absent,remoteDeleted:r===absent,...details});
  return l;
 }
 function walkMap(b,l,r,path,label,filter=()=>true){
  const out=table();
  for(const k of union(keys(b),keys(l),keys(r)).filter(filter))write(out,k,cell(own(b,k),own(l,k),own(r,k),[...path,k],label(k)));
  return out;
 }
 function order(maps,result,path,label){
  const available=result instanceof Map?result:new Map();
  const lists=maps.map(m=>[...m.keys()].filter(id=>available.has(id)));
  const [baseIDs,localIDs,remoteIDs]=lists;
  const common=new Set(baseIDs.filter(id=>localIDs.includes(id)&&remoteIDs.includes(id)));
  const [a,b,c]=lists.map(ids=>ids.filter(id=>common.has(id)));
  // Only competing orderings of mutually present base items require a choice.
  // Deletions and independent additions are not treated as reordering.
  const picked=cell(a,b,c,[...path,"@order"],label+" order",{kind:"order"});
  const chosen=weave(picked,baseIDs);
  const extra=[localIDs,remoteIDs].sort((x,y)=>JSON.stringify(x).localeCompare(JSON.stringify(y)));
  return weave(weave(chosen,extra[0]),extra[1]).map(k=>available.get(k));
 }
 function simpleCollection(which,y,path){
  const [kind]=entities[which],maps=y.map(s=>byId(s[which])),result=new Map();
  for(const id of union(...maps.map(m=>[...m.keys()]))){
   const [b,l,r]=maps.map(m=>fromMap(m,id)),name=title(l)||title(r)||title(b)||id;
   const v=cell(b,l,r,[...path,which,id],kind+": "+name);
   if(v!==absent)result.set(id,v);
  }
  return order(maps,result,[...path,which],kind);
 }
 function mergeBills(y,path,out){
  const maps=y.map(s=>byId(s.bills)),moves=y.map(s=>billDependencies(s.billOverrides)),paid=y.map(s=>billDependencies(s.paidBills));
  const result=new Map();out.billOverrides=table();out.paidBills=table();
  for(const id of union(...maps.map(m=>[...m.keys()]))){
   const v=maps.map((m,i)=>({record:fromMap(m,id),moves:moves[i].get(id)||table(),paid:paid[i].get(id)||table()}));
   const [b,l,r]=v,name=title(l.record)||title(r.record)||title(b.record)||id,n=["Bill: ",name].join("");
   const base=[...path,"bills",id],key=x=>x.record===absent?absent:x.record.day;
   let record, move, mark;
   if(!same(l,b)&&!same(r,b)&&!same(key(l),key(r))&&(!same(l.moves,b.moves)||!same(r.moves,b.moves)||!same(l.paid,b.paid)||!same(r.paid,b.paid))){
    ({record,moves:move,paid:mark}=cell(b,l,r,[...base,"@schedule"],n+" and linked payment dates",{kind:"linked"}));
   }else{
    record=cell(b.record,l.record,r.record,base,n);
    move=table();mark=table();
    if(record!==absent){
     for(const date of union(...v.flatMap(x=>[keys(x.moves),keys(x.paid)]))){
      const [bb,ll,rr]=v.map(x=>({move:own(x.moves,date),paid:own(x.paid,date)}));
      const next=cell(bb,ll,rr,[...base,"@payment",date],n+" on "+date);
      write(move,date,next.move);
      if(next.paid===true)mark[date]=true;
     }
    }
   }
   if(record===absent)continue;
   result.set(id,record);
   for(const d of keys(move))write(out.billOverrides,id+":"+d,move[d]);
   for(const d of keys(mark))if(mark[d]===true)out.paidBills[id+":"+d]=true;
  }
  out.bills=order(maps,result,[...path,"bills"],"Bills");
 }
 function mergeFields(y,path,out){
  const maps=y.map(s=>byId(s.fields,id=>isId(id)&&isFieldId(id))),result=new Map(),removed=[];
  const ids=union(Object.keys(stock),...maps.map(m=>[...m.keys()])).filter(isId);
  out.overrides=table();out.cadenceOverrides=table();
  for(const id of ids){
   const v=y.map((s,i)=>{
    const cadence=table();
    for(const c of slots)if(Object.hasOwn(s.cadenceOverrides||{},c))cadence[c]=stripSource(s.cadenceOverrides[c],id);
    return {field:fromMap(maps[i],id),amount:moneyEntry(own(s,id)),overrides:stripSource(s.overrides,id),
     cadenceOverrides:cadence,removed:each(s.removedFields).includes(id)};
   });
   const [b,l,r]=v,n=title(l.field)||title(r.field)||title(b.field)||stock[id]||id;
   const base=[...path,"fields",id];
   const fieldShape=x=>[x.removed,x.field!==absent?x.field.kind:stock[id]?"stock":absent,x.field===absent?null:x.field.pay??null];
   let next;
   if(!same(l,b)&&!same(r,b)&&!same(fieldShape(l),fieldShape(r))
       &&(!same(fieldShape(l),fieldShape(b))||!same(fieldShape(r),fieldShape(b)))){
    next=cell(b,l,r,[...base,"@category"],n+" and its schedule or amounts",{kind:"linked"});
   }else{
    next={
     field:cell(b.field,l.field,r.field,base,"Category or income source: "+n),
     removed:cell(b.removed,l.removed,r.removed,[...base,"@hidden-stock"],"Remove "+n),
     amount:cell(b.amount,l.amount,r.amount,[...base,"@default"],"Default amount: "+n),
     overrides:walkMap(b.overrides,l.overrides,r.overrides,[...base,"@period"],d=>n+" on "+d,isDate),
     cadenceOverrides:table()
    };
    for(const c of slots){
     if([b,l,r].some(x=>Object.hasOwn(x.cadenceOverrides,c)))
      next.cadenceOverrides[c]=walkMap(b.cadenceOverrides[c],l.cadenceOverrides[c],r.cadenceOverrides[c],
       [...base,"@archived-period",c],d=>n+" on "+d+" ("+c+" budget)",isDate);
    }
   }
   if(next.removed&&Object.hasOwn(stock,id)){removed.push(id);continue;}
   if(next.field!==absent)result.set(id,next.field);
   // A deleted custom category cannot retain a default or orphaned overrides.
   if(!Object.hasOwn(stock,id)&&next.field===absent)continue;
   out[id]=next.amount===absent?"":next.amount;
   putSource(out.overrides,id,next.overrides);
   for(const c of keys(next.cadenceOverrides)){
    if(!Object.hasOwn(out.cadenceOverrides,c))out.cadenceOverrides[c]=table();
    putSource(out.cadenceOverrides[c],id,next.cadenceOverrides[c]);
   }
  }
  out.removedFields=removed;
  out.fields=order(maps,result,[...path,"fields"],"Categories and income sources");
  return ids;
 }
 function mergeYear(b,l,r,year){
  const path=["years",year],header=year+" budget";
  if(same(l,r)||same(l,b)||same(r,b)||[b,l,r].some(x=>!obj(x)))return cell(b,l,r,path,header,{kind:"year"});
  if(!same(shape(l),shape(b))||!same(shape(r),shape(b))||(hasContent(b)&&(!hasContent(l)||!hasContent(r))))
   return cell(b,l,r,path,header+" (date, frequency or reset differs)",{kind:"year"});
  const initial=conflicts.length,out=table(),y=[b,l,r];
  mergeBills(y,path,out);
  for(const k of ["loans","expenses","goals"])out[k]=simpleCollection(k,y,path);
  const fieldIds=mergeFields(y,path,out);
  out.actual=table();
  for(const d of union(...y.map(s=>keys(s.actual))).filter(isDate)){
   const actual=walkMap(...y.map(s=>own(s.actual,d)),[...path,"actual",d],k=>"Actual "+k+" on "+d);
   if(keys(actual).length)out.actual[d]=actual;
  }
  const grouped=new Set([...Object.keys(out),...fieldIds]);
  for(const k of union(...y.map(keys)).filter(k=>!grouped.has(k)))
   write(out,k,cell(own(b,k),own(l,k),own(r,k),[...path,k],header+" "+k));
  if(Object.entries(entities).some(([name,[,max]])=>out[name].length>max)||
     keys(out.overrides).length>1000||keys(out.billOverrides).length>10000||keys(out.paidBills).length>10000||
     keys(out.cadenceOverrides).some(c=>keys(out.cadenceOverrides[c]).length>1000)){
   conflicts.splice(initial);
   return cell(b,l,r,path,header+" (combined entries exceed Tally’s limit)",{kind:"year"});
  }
  return out;
 }
 function appearance(b,l,r){
  if([b,l,r].some(x=>!obj(x)))return cell(b,l,r,["appearance"],"Appearance settings",{kind:"settings"});
  const out=table();
  const groups=[["accent","accentHex"],["tabOrder","hiddenTabs"],["cardOrder","hiddenCards"]];
  const grouped=new Set(groups.flat());
  for(const group of groups){
   const tuple=x=>Object.fromEntries(group.flatMap(k=>own(x,k)!==absent?[[k,x[k]]]:[]));
   Object.assign(out,cell(tuple(b),tuple(l),tuple(r),["appearance",group[0]],"Appearance: "+({accent:"accent color",tabOrder:"main tabs",cardOrder:"dashboard cards"})[group[0]],{kind:"settings"}));
  }
  for(const k of union(keys(b),keys(l),keys(r)).filter(k=>!grouped.has(k)))
   write(out,k,cell(own(b,k),own(l,k),own(r,k),["appearance",k],"Appearance: "+k,{kind:"settings"}));
  return out;
 }
 const result=table();
 const yearValues=[base.years,local.years,remote.years],yearIDs=union(...yearValues.map(keys));
 const years=table();
 for(const y of yearIDs)write(years,y,mergeYear(...yearValues.map(x=>own(x,y)),y));
 if(!keys(years).length){
  // Concurrent deletions cannot leave an invalid zero-year budget.
  conflicts.splice(0);
  result.years=cell(base.years,local.years,remote.years,["years"],"Saved years (keep at least one budget year)",{kind:"years"});
 }else result.years=years;
 result.active=[String(local.active),String(remote.active),...keys(result.years).reverse()].find(y=>Object.hasOwn(result.years,y));
 write(result,"appearance",appearance(own(base,"appearance"),own(local,"appearance"),own(remote,"appearance")));
 for(const k of union(keys(base),keys(local),keys(remote)).filter(k=>!["years","active","appearance"].includes(k)))
  write(result,k,cell(own(base,k),own(local,k),own(remote,k),[k],"Budget "+k));
 return {book:copy(result),conflicts};
}
globalThis.TallyCloudMerge={merge};
})();
