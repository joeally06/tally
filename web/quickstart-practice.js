(function(g){
"use strict";
const demoStart="2027-01-03",demoDate="2027-01-05";
const base=Object.freeze({pay:"1480",bill:"800",spending:"250"});
const format=new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"});
const usd=n=>format.format(n/100);
const valid=v=>v===""||(/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(v)&&Number(v)<=1000000);
let instance;
function mount({el}){
 if(instance)return instance;
 const doc=g.document;
 const title=el("h2",{id:"practice-heading",tabindex:"-1",autofocus:true},"Try one pay period");
 const resultText=el("strong",{class:"practice-remaining amount"});
 const resultLabel=el("p",{},"Planned money left");
 const resultNotice=el("p",{class:"hint"});
 const validation=el("p",{class:"hint negative",role:"status",hidden:true});
 const inputs={};
 function input(id,label,date){
  const control=el("input",{id:"practice-"+id,name:id,type:"number",min:"0",max:"1000000",step:".01",inputmode:"decimal",value:base[id],"aria-describedby":"practice-"+id+"-caption"});
  control.addEventListener("input",calculate);
  inputs[id]=control;
  return el("label",{},label,control,el("small",{id:"practice-"+id+"-caption",class:"hint"},date));
 }
 const rows={};
 function bar(key,label){
  const value=el("strong",{}),name=el("span",{},label);
  const meter=el("meter",{id:"practice-meter-"+key,min:"0",max:"1",value:"0","aria-label":label});
  rows[key]={value,meter};
  return el("div",{class:"practice-chart-row"},el("div",{class:"row"},name,value),meter);
 }
 const reset=el("button",{type:"button",id:"practice-reset"},"Reset sample");
 const closeButton=el("button",{type:"button",class:"primary",id:"practice-close"},"Close practice");
 const dialog=el("dialog",{id:"tally-practice",class:"tally-practice","aria-labelledby":title.id,"aria-describedby":"practice-description"},
  el("p",{class:"practice-kicker"},"Tally practice budget"),
  title,
  el("p",{id:"practice-description",class:"hint"},"January 3–16, 2027 · Sample data only. Nothing here is saved or applied to your budget."),
  el("div",{class:"practice-step"},el("h3",{},"1. Add a paycheck and a bill"),
   el("p",{class:"hint"},"Try changing a number to see how the plan responds."),
   el("div",{class:"grid practice-inputs"},
    input("pay","First paycheck","January 3"),
    input("bill","Rent bill","Due January 6"),
    input("spending","Groceries and other spending","For the two-week period")),
   validation),
  el("div",{class:"practice-results practice-step"},el("h3",{},"2. Read the Cash Flows summary"),
   el("div",{class:"practice-chart"},bar("income","Paycheck"),bar("bill","Bill"),bar("spending","Budgeted spending")),
   el("div",{"aria-live":"polite","aria-atomic":"true"},resultLabel,resultText,resultNotice)),
  el("div",{class:"controls practice-actions"},reset,closeButton));
 doc.body.append(dialog);
 let previousFocus;
 function calculate(){
  const M=g.BudgetModel;
  if(!M?.blank||!M?.calculate){
   validation.textContent="The sample calculation couldn’t load.";
   validation.hidden=false;
   return;
  }
  const values=Object.fromEntries(Object.entries(inputs).map(([id,input])=>[id,input.value]));
  if(Object.keys(values).some(id=>!valid(values[id])||inputs[id].validity?.badInput)){
   validation.textContent="Use a dollar amount from 0 to 1,000,000 with up to two decimal places.";
   validation.hidden=false;
   return;
  }
  validation.hidden=true;
  const synthetic={...M.blank(),start:demoStart,budgetCadence:"biweekly",incomeA:values.pay,needs:values.spending,
   bills:[{id:"practice-rent",name:"Rent",day:6,amount:values.bill}]};
  const p=M.calculate(synthetic,demoDate).periods[0];
  const amounts={income:p.income,bill:p.billsAndDebt,spending:p.needs+p.disc};
  const scale=Math.max(1,p.income,p.cost+p.needs+p.disc);
  for(const [key,n] of Object.entries(amounts)){
   const {meter,value}=rows[key];
   value.textContent=usd(n);
   // Meter exposes dollar units, while BudgetModel uses integer cents.
   meter.max=scale/100;
   meter.value=n/100;
   meter.setAttribute("aria-valuetext",usd(n));
  }
  resultLabel.textContent=p.net<0?"Planned shortfall":"Planned money left";
  resultText.classList.toggle("negative",p.net<0);
  resultText.classList.toggle("positive",p.net>0);
  resultText.textContent=usd(Math.abs(p.net));
  resultNotice.textContent=p.net<0?"The bill and spending add up to more than the paycheck.":
   p.net===0?"Every dollar is assigned in this sample.":"That’s what remains after the bill and planned spending, not a bank balance.";
 }
 function resetValues(){for(const [key,node] of Object.entries(inputs))node.value=base[key];calculate();}
 function focus(node){if(node?.focus)try{node.focus({preventScroll:true});}catch(_){node.focus();}}
 function restore(){
  const restoreTo=previousFocus;
  previousFocus=undefined;
  if(restoreTo?.isConnected&&restoreTo!==doc.body)focus(restoreTo);
 }
 function close(){
  if(!dialog.open)return false;
  if(typeof dialog.close==="function"){try{dialog.close();}catch(_){dialog.removeAttribute("open");}}
  else dialog.removeAttribute("open");
  restore();
  return true;
 }
 function open(){
  if(dialog.open)return false;
  previousFocus=doc.activeElement;
  resetValues();
  if(typeof dialog.showModal==="function"){
   try{dialog.showModal();}catch(_){previousFocus=undefined;return false;}
  }else dialog.setAttribute("open","");
  focus(title);
  return true;
 }
 reset.addEventListener("click",()=>{resetValues();focus(inputs.pay);});
 closeButton.addEventListener("click",close);
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 dialog.addEventListener("close",()=>{if(!dialog.open)restore();});
 dialog.addEventListener("keydown",e=>{
  if(e.key==="Escape"&&typeof dialog.showModal!=="function"){e.preventDefault();close();}
 });
 instance={open,close};
 return instance;
}
g.TallyPractice={mount};
})(window);
