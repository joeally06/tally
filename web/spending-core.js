(function (g) {
"use strict";
const maxCents=999999999,maxRows=1000,maxEntries=6000;
const kinds={expense:"Purchase",refund:"Refund",transfer:"Transfer / credit card payment"};
const validDate=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
function cents(value) {
  if (typeof value!=="number"&&typeof value!=="string") return null;
  let x=String(value).trim();
  if (/^\(.*\)$/.test(x)) x="-"+x.slice(1,-1);
  x=x.replace(/^(\s*[-+]?\s*)\$\s*/,"$1").replace(/\s/g,"");
  if (/^[+-]?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(x)) x=x.replaceAll(",","");
  if (!/^[+-]?(\d+(\.\d{1,2})?|\.\d{1,2})$/.test(x)) return null;
  const n=Math.round(Number(x)*100);
  return Number.isSafeInteger(n)&&Math.abs(n)<=maxCents?n:null;
}
const note=x=>String(x??"").replace(/[\s\u0000-\u001f\u007f]+/g," ").trim().slice(0,120);
const goodRow=x=>x&&Object.hasOwn(kinds,x.kind)&&typeof x.category==="string"&&validDate(x.date)&&Number.isSafeInteger(x.cents)&&x.cents>0&&x.cents<=maxCents;
const between=(t,a,b)=>goodRow(t)&&t.date>=a&&t.date<=b;
const idShape=/^[A-Za-z0-9_-]{8,64}$/;
const uuid=()=>g.crypto.randomUUID?.()||Array.from(g.crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
const blank=()=>({version:1,rev:"",enabled:false,entries:[]});
function normalizeRecord(data){
 if(data==null)return blank();
 if(data.version!==1||typeof data.rev!=="string"||!idShape.test(data.rev)||typeof data.enabled!=="boolean"||!Array.isArray(data.entries)||data.entries.length>maxEntries*2|| // two devices' histories can merge past one device's limit

 data.entries.some(t=>!goodRow(t)||typeof t.id!=="string"||!idShape.test(t.id)||!/^\d{4}$/.test(t.year)||typeof t.description!=="string"||t.description.length>120||t.category.length>80||(t.importKey!=null&&(typeof t.importKey!=="string"||t.importKey.length>768)))||
 new Set(data.entries.map(t=>t.id)).size!==data.entries.length)throw Error("Spending history couldn’t be read. Your saved entries were not changed.");
 return data;
}
function browserStore(storage,scope){
 const key="tally-spending-v1:"+scope;
 return {load(){const raw=storage.getItem(key);return raw===null?null:JSON.parse(raw);},save(next,expected){
  if(normalizeRecord(this.load()).rev!==expected)throw Error("Spending changed in another window. Reopen it before saving.");
  storage.setItem(key,JSON.stringify(next));
 }};
}
function saveRecord(adapter,expected,change){
 const before=normalizeRecord(adapter.load());
 if(before.rev!==expected)throw Error("Spending changed in another window. Reopen it before saving.");
 const next=normalizeRecord({...change(before),version:1,rev:uuid()});
 adapter.save(next,expected);
 return next;
}
function entry(raw,year,id=uuid()){
 const amount=typeof raw.cents==="number"?raw.cents:cents(raw.amount);
 const row={id,year:String(year),date:raw.date,description:note(raw.description),cents:amount,kind:raw.kind,category:String(raw.category||"").slice(0,80)};
 if(raw.importKey)row.importKey=String(raw.importKey).slice(0,768);
 if(row.kind==="transfer")row.category="";
 if(!row.description||!goodRow(row))throw Error("Enter a valid date, description and positive amount.");
 return row;
}
function summarize({fields,selected,start,end,year,entries}){
 const rows=fields.filter(f=>f.kind==="needs"||f.kind==="disc").map(f=>({
  id:f.id,name:f.name,planned:selected.reduce((n,p)=>n+(p.values[f.id]||0),0),spent:0,count:0
 }));
 const lookup=new Map(rows.map(r=>[r.id,r])),other={id:"",name:"Uncategorized",planned:0,spent:0,count:0};
 for(const t of entries){
  if(t.year!==year||!between(t,start,end)||t.kind==="transfer")continue;
  const r=lookup.get(t.category)||other;r.spent+=t.kind==="refund"?-t.cents:t.cents;r.count++;
 }
 if(other.count)rows.push(other);
 return rows.filter(r=>r.planned||r.count).map(r=>({...r,left:r.planned-r.spent}));
}
function addImports(current,rows,year){
 const keys=new Set(current.map(e=>e.importKey).filter(Boolean)),out=current.slice();
 for(const raw of rows){
  if(keys.has(raw.importKey))continue;
  const t=entry(raw,year);out.push(t);if(t.importKey)keys.add(t.importKey);
 }
 if(out.length>maxEntries)throw Error("This device’s spending history is full.");
 return out;
}
function readCSV(text) {
  if (typeof text!=="string"||text.length>2000000) throw Error("Choose a CSV smaller than 2 MB.");
  const input=text.replace(/^\uFEFF/,""),result=[];
  let row=[],field="",quoted=false,closed=false;
  function closeField(){row.push(field);field="";closed=false;if(row.length>100)throw Error("This CSV has too many columns.");}
  function closeRow(){closeField();if(row.some(x=>x.trim()!==""))result.push(row);row=[];if(result.length>maxRows+1)throw Error("Import no more than 1,000 rows at a time.");}
  for(let i=0;i<input.length;i++){
    const c=input[i];
    if(quoted){
      if(c==='"'){if(input[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}
      else field+=c;
    }else if(c===",")closeField();
    else if(c==="\n"||c==="\r"){if(c==="\r"&&input[i+1]==="\n")i++;closeRow();}
    else if(c==='"'&&!field&&!closed)quoted=true;
    else if(closed&&c!==" "&&c!=="\t")throw Error("A quoted CSV field has unexpected text.");
    else if(!closed)field+=c;
  }
  if(quoted)throw Error("A quoted CSV field is missing its closing quote.");
  if(field||row.length||closed)closeRow();
  return result;
}
function parseDate(value) {
  const x=String(value??"").trim();
  if(validDate(x))return x;
  const m=x.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if(!m)return null;
  const out=(m[3].length===2?"20"+m[3]:m[3])+"-"+m[1].padStart(2,"0")+"-"+m[2].padStart(2,"0");
  return validDate(out)?out:null;
}
const signature=(date,description,amount)=>JSON.stringify([date,description.toLowerCase(),amount]);
function parseCSV(text,{positiveExpenses=false,start="0000-01-01",end="9999-12-31",existing=[]}={}) {
  const [header,...lines]=readCSV(text);
  if(!header)throw Error("The CSV is empty.");
  const labels=header.map(x=>x.toLowerCase().trim().replace(/[^a-z0-9]/g,""));
  const col=(...names)=>names.map(x=>labels.indexOf(x)).find(i=>i>=0)??-1;
  const date=col("date","transactiondate","postingdate","posteddate","postdate"), desc=col("description","payee","merchant","memo","name","transactiondescription");
  const amount=col("amount","transactionamount","netamount"), debit=col("debit","debits","withdrawal","withdrawals","moneyout"), credit=col("credit","credits","deposit","deposits","moneyin");
  const type=col("type","transactiontype","category"), reference=col("transactionid","fitid","referenceid");
  if(date<0||desc<0||(amount<0&&debit<0&&credit<0))throw Error("Include Date, Description and Amount columns (or Debit and Credit).");
  const known=new Set(existing.map(t=>t.importKey).filter(Boolean));
  const manual=new Set(existing.filter(t=>!t.importKey&&goodRow(t)).map(t=>JSON.stringify([t.date,note(t.description).toLowerCase(),t.cents])));
  const seen=new Map(),knownFileRefs=new Set(),rows=[];
  let invalid=0,outside=0,duplicates=0;
  for(const raw of lines){
    const day=parseDate(raw[date]),description=note(raw[desc]),direction=String(raw[type]??"").trim();
    const debitValue=debit<0||!String(raw[debit]??"").trim()?0:cents(raw[debit]);
    const creditValue=credit<0||!String(raw[credit]??"").trim()?0:cents(raw[credit]);
    const hasSplit=debit>=0||credit>=0;
    const value=hasSplit?(debitValue===null||creditValue===null||(debitValue&&creditValue)?null:Math.abs(creditValue)-Math.abs(debitValue)):cents(raw[amount]);
    if(!day||!description||!value){invalid++;continue;}
    if(day<start||day>end){outside++;continue;}
    const moneyOut=hasSplit||!positiveExpenses?value<0:value>0;
    const label=description+" "+direction;
    const transfer=/\b(?:transfer|credit card payment|card payment|payment thank you|thank you payment|payment received|autopay payment)\b/i.test(label);
    const refund=!moneyOut&&/\b(?:refund|return|chargeback|reversal|rebate)\b/i.test(label);
    const kind=transfer?"transfer":moneyOut?"expense":refund?"refund":"";
    const key=signature(day,description,value);
    const ref=note(raw[reference]);
    const index=(seen.get(key)||0)+1;
    seen.set(key,index);
    const importKey=ref?JSON.stringify(["bank-id",ref,day,value]):JSON.stringify(["csv",key,index]);
    if(known.has(importKey)||(ref&&knownFileRefs.has(importKey))){duplicates++;continue;}
    if(ref)knownFileRefs.add(importKey);
    const possibleMatch=manual.has(JSON.stringify([day,description.toLowerCase(),Math.abs(value)]));
    rows.push({date:day,description,cents:Math.abs(value),kind,category:"",importKey,possibleMatch});
  }
  return {rows,invalid,outside,duplicates};
}
const api={cents,readCSV,parseCSV,summarize,normalizeRecord,browserStore,saveRecord,entry,addImports,validDate,between,kinds};
if(typeof module==="object"&&module.exports)module.exports=api;
else g.TallySpendingCore=api;
})(globalThis);
