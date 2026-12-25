(()=>{
"use strict";
const S=window.TallySpendingCore;
function connect({scope,el,money,active,feedback,render}){
 const $=id=>document.getElementById(id),setting=$("spending-setting"),toggle=$("spending-toggle"),dialog=$("spending-dialog");
 if(!S||!setting||!toggle||!dialog)return null;
 const head=$("spending-dialog-title"),body=$("spending-dialog-body");
 let ctx=null,record=null,editing=false,dirty=false,opener=null,filter=null;
 function adapter(){
  if(document.body.dataset.tallyMode==="windows"){
   if(window.TallyVault.spending)return window.TallyVault.spending;
   throw Error("Local spending storage is unavailable.");
  }
  return S.browserStore(localStorage,scope);
 }
 const load=()=>S.normalizeRecord(adapter().load());
 function save(change,error,after){
  if(!active()){error.textContent="This budget can’t record spending here.";return;}
  try{
   record=S.saveRecord(adapter(),record.rev,change);dirty=false;
   render();after?.();feedback("Saved.");
  }catch(err){error.textContent=err.message||"Spending couldn’t be saved. No entries were changed.";}
 }
 function available(){
  setting.hidden=!active();
  if(setting.hidden)return false;
  try{record=load();toggle.checked=record.enabled;toggle.disabled=false;return true;}
  catch{toggle.checked=false;toggle.disabled=true;return false;}
 }
 toggle.addEventListener("change",()=>{
  const prev=record?.enabled===true;
  try{
   if(!active())throw Error("Spending isn’t available in this budget.");
   record=S.saveRecord(adapter(),record.rev,before=>({...before,enabled:toggle.checked}));
   feedback(record.enabled?"Planned vs. Spent is shown.":"Card hidden. Your logged spending was kept.");render();
  }catch(err){toggle.checked=prev;feedback(err.message);}
 });
 const btn=(label,action,cls)=>el("button",{type:"button",onclick:action,class:cls},label);
 const options=(name,list,value)=>{const out=el("select",{name},list.map(([k,n])=>el("option",{value:k},n)));out.value=value;return out;};
 const field=(label,input)=>el("label",{},label,input);
 const human=x=>new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"}).format(Date.parse(x));
 const dateLabel=()=>human(ctx.start)+" – "+human(ctx.end);
 const kindName=k=>S.kinds[k]||k;
 const status=()=>el("p",{class:"hint",role:"status"});
 const rows=entries=>S.summarize({...ctx,entries});
 function setPanel(title,elems){head.textContent=title;body.replaceChildren(...[elems].flat(Infinity).filter(Boolean));if(!dialog.open)dialog.showModal();}
 function open(view,select=null,row=null){
  if(!active()||!ctx)return;
  try{record=load();}catch(err){feedback(err.message);return;}
  if(!record.enabled)return;
  if(!dialog.open)opener=document.activeElement;
  filter=select;
  if(view==="history")history();
  if(view==="editor")editor(row);
  if(view==="import")importer();
 }
 function done(){
  if(dirty&&!confirm("Close without saving your spending changes?"))return;
  dirty=false;editing=false;dialog.close();
  (opener?.isConnected?opener:document.querySelector(opener?.matches?.(".home-add > summary")?".home-add > summary":"[data-spend-card] button"))?.focus?.({preventScroll:true});
 }
 $("spending-close").addEventListener("click",done);
 dialog.addEventListener("cancel",e=>{e.preventDefault();done();});
 dialog.addEventListener("close",()=>{editing=false;dirty=false;});
 function renderCard(slot,next){
  ctx=next;
  if(!slot||!available()||!record.enabled)return;
  const totals=rows(record.entries);
  const card=el("section",{class:"card spending-card","data-spend-card":true,"aria-labelledby":"spending-card-title"},
   el("h2",{id:"spending-card-title"},"Planned vs. Spent"),
   el("p",{class:"hint"},"Needs and discretionary spending you logged for "+dateLabel()+"."));
  if(!totals.length)card.append(el("p",{class:"hint"},"No spending logged for these dates yet."));
  else{
   const titles=el("div",{class:"spending-grid spending-grid-labels","aria-hidden":"true"},el("span",{},"Category"),el("span",{},"Planned"),el("span",{},"Spent"),el("span",{},"Left / Over"));
   card.append(titles);
   for(const r of totals){
    const caption=r.left<0?money(-r.left)+" over":money(r.left)+" left";
    const cells=[el("strong",{},r.name,!r.planned&&r.spent>0?el("small",{class:"spending-unplanned"},"Unplanned"):null),
     el("span",{},money(r.planned)),el("span",{},money(r.spent)),el("strong",{class:r.left<0?"negative":"positive"},caption)];
    const link=el("button",{type:"button",class:"spending-grid spending-row","aria-label":r.name+" spending history: "+money(r.planned)+" planned, "+money(r.spent)+" spent, "+caption,
     onclick:()=>open("history",r.id)},cells);
    card.append(link);
   }
  }
  card.append(el("div",{class:"controls"},btn("+ Log purchase",()=>open("editor"),"primary"),btn("Spending history",()=>open("history")),btn("Import CSV",()=>open("import"))),
   el("p",{class:"hint spending-footer"},"Scheduled bills, loan payments and transfers aren’t counted here. Entries are saved to your account."));
  slot.replaceChildren(card);
 }
 function matchingCategory(t){
  return ctx.fields.some(f=>f.id===t.category)?t.category:"";
 }
 function history(){
  editing=false;dirty=false;
  const category=filter===null?null:ctx.fields.find(f=>f.id===filter)?.name||"Uncategorized";
  const hint=el("p",{class:"hint"},dateLabel()+" · "+(category||"All categories"));
  const message=status();
  const items=record.entries.filter(t=>t.year===ctx.year&&S.between(t,ctx.start,ctx.end)&&(filter===null||(matchingCategory(t)===filter&&t.kind!=="transfer"))).sort((a,b)=>b.date.localeCompare(a.date));
  const holder=el("div",{class:"spending-history-list"});let shown=0;
  const more=btn("Show more",populate);
  function populate(){
   for(const t of items.slice(shown,shown+30)){
    const amount=(t.kind==="refund"?"+":t.kind==="expense"?"−":"")+money(t.cents);
    holder.append(el("div",{class:"line"},el("div",{class:"row"},el("strong",{},t.description),el("strong",{},amount)),
     el("p",{class:"hint"},human(t.date)+" · "+kindName(t.kind)),
     el("div",{class:"controls"},btn("Edit",()=>open("editor",filter,t)),
      btn("Remove",()=>{if(confirm("Remove this entry from your spending history? Your plan won’t change."))save(x=>({...x,entries:x.entries.filter(e=>e.id!==t.id)}),message,history);},"danger"))));
   }
   shown+=30;more.hidden=shown>=items.length;
  }
  populate();
  const summary=category?rows(record.entries).find(x=>x.id===filter):null;
  const total=summary?el("p",{class:summary.left<0?"negative":"hint"},money(summary.spent)+" spent · "+(summary.left<0?money(-summary.left)+" over":money(summary.left)+" left")):null;
  setPanel(category?category+" spending":"Spending history",[hint,total,message,items.length?holder:el("p",{class:"hint"},"No recorded entries for these dates."),more,
   el("div",{class:"controls"},btn("+ Log purchase",()=>open("editor",filter),"primary"),
    category?btn("All spending",()=>open("history")):btn("Import CSV",()=>open("import")))]);
 }
 function categories(value){
  return options("category",[["","Uncategorized"],...ctx.fields.map(f=>[f.id,f.name])],ctx.fields.some(f=>f.id===value)?value:"");
 }
 function editor(prior){
  editing=true;dirty=false;
  const date=el("input",{name:"date",type:"date",required:true,min:ctx.yearStart,max:ctx.yearEnd});
  date.value=prior?.date||(ctx.today<ctx.start?ctx.start:ctx.today>ctx.end?ctx.end:ctx.today);
  const description=el("input",{name:"description",type:"text",required:true,maxlength:120,placeholder:"e.g. Grocery store"});
  description.value=prior?.description||"";
  const amount=el("input",{name:"amount",type:"number",required:true,min:".01",step:".01",inputmode:"decimal"});amount.value=prior?(prior.cents/100).toFixed(2):"";
  const type=options("type",Object.entries(S.kinds),prior?.kind||"expense"),category=categories(prior?.category??filter);
  const categoryField=field("Category",category);
  const preview=el("p",{class:"spending-preview",role:"status"}),error=status();
  const form=el("form",{},el("div",{class:"grid"},field("Amount",amount),field("Category type",type),categoryField,field("Date",date),field("Description",description)),
   preview,error,el("div",{class:"controls"},el("button",{type:"submit",class:"primary"},prior?"Save changes":"Save purchase"),btn("Cancel",()=>{if(!dirty||confirm("Discard this spending edit?")){dirty=false;history();}})));
  const data=()=>({amount:amount.value,date:date.value,kind:type.value,category:category.value,description:description.value,importKey:prior?.importKey});
  function showEstimate(){
   category.disabled=categoryField.hidden=type.value==="transfer";
   const n=S.cents(amount.value);
   if(!n||n<0||type.value==="transfer"){preview.textContent="Transfers and card payments are not counted as spending.";return;}
   if(date.value<ctx.start||date.value>ctx.end){preview.textContent="This date is outside the range you’re viewing.";return;}
   const sample={...data(),cents:n,description:description.value||"New entry",year:ctx.year};
   const previewRow=rows([...record.entries.filter(e=>e.id!==prior?.id),sample]).find(r=>r.id===category.value);
   preview.textContent=previewRow?"After saving: "+(previewRow.left<0?money(-previewRow.left)+" over plan":money(previewRow.left)+" left")+" for "+previewRow.name+".":"";
  }
  form.addEventListener("input",()=>{dirty=true;showEstimate();});
  form.addEventListener("change",()=>{dirty=true;showEstimate();});
  form.addEventListener("submit",e=>{
   e.preventDefault();
   try{
    if(date.value<ctx.yearStart||date.value>ctx.yearEnd)throw Error("Choose a date within this budget year.");
    const row=S.entry(data(),ctx.year,prior?.id);
    save(x=>({...x,entries:prior?x.entries.map(i=>i.id===prior.id?row:i):[...x.entries,row]}),error,history);
   }catch(err){error.textContent=err.message;}
  });
  setPanel(prior?"Edit spending":"Log a purchase",form);showEstimate();amount.focus?.();
 }
 function importer(){
  editing=true;dirty=false;
  const chooser=el("input",{type:"file",accept:".csv,text/csv"}), sign=options("sign",[["negative","Negative amounts are purchases"],["positive","Positive amounts are purchases"]],"negative");
  const message=status(),content=el("div");let sequence=0;
  setPanel("Review a CSV",[
   el("p",{class:"hint"},"Choose the purchases or refunds to log. Leave out scheduled bills and loans. This file is read on this device, not uploaded."),
   field("CSV file",chooser),field("Amount format",sign),message,content,
   btn("Back to spending history",()=>{if(!dirty||confirm("Discard this import review?"))history();})]);
  async function review(){
   const file=chooser.files?.[0],run=++sequence;content.replaceChildren();if(!file)return;
   dirty=true;
   try{
    if(file.size>2e6)throw Error("Choose a CSV smaller than 2 MB.");
    const text=await file.text();if(run!==sequence||!content.isConnected)return;
    const parsed=S.parseCSV(text,{positiveExpenses:sign.value==="positive",start:ctx.yearStart,end:ctx.yearEnd,existing:record.entries});
    message.textContent=parsed.rows.length+" to review · "+parsed.duplicates+" duplicate · "+parsed.outside+" outside this budget year · "+parsed.invalid+" invalid.";
    if(!parsed.rows.length)return;
    const controls=parsed.rows.map(x=>{
     const take=el("input",{type:"checkbox","aria-label":"Include "+x.description});
     const type=options("type",[["","Skip"],...Object.entries(S.kinds)],x.kind);
     const cat=categories("");
     const update=()=>{cat.disabled=type.value==="transfer"||!type.value;};
     type.addEventListener("change",update);update();
     const row=el("details",{},el("summary",{},human(x.date)+" · "+x.description+" · "+money(x.cents)),field("Include",take),field("Type",type),field("Category",cat),
      x.possibleMatch?el("p",{class:"hint"},"This looks like a purchase you already recorded. Leave it unchecked unless it’s separate."):null);
     content.append(row);return{x,take,type,cat};
    });
    content.append(btn("Import selected",()=>{
     const chosen=controls.filter(r=>r.take.checked&&Object.hasOwn(S.kinds,r.type.value)).map(r=>({...r.x,kind:r.type.value,category:r.cat.value}));
     if(!chosen.length){message.textContent="Select at least one purchase or refund to import.";return;}
     save(x=>({...x,entries:S.addImports(x.entries,chosen,ctx.year)}),message,history);
    },"primary"));
   }catch(err){if(run===sequence)message.textContent=err.message;}
  }
  chooser.addEventListener("change",review);sign.addEventListener("change",review);
 }
 return {available,renderCard,enabled:()=>available()&&record.enabled,log:()=>open("editor"),dirty:()=>dialog.open&&editing&&dirty};
}
window.TallySpendingUI={connect};
})();
