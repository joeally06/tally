(function(){
"use strict";
function el(tag,attrs={},...children){
 const node=document.createElement(tag);
 for(const [key,v] of Object.entries(attrs||{})){
  if(typeof v==="function"&&key.startsWith("on"))node.addEventListener(key.slice(2).toLowerCase(),v);
  else if(v!=null&&v!==false)node.setAttribute(key==="className"?"class":key,v===true?"":String(v));
 }
 for(const child of children.flat(Infinity))if(child!=null&&child!==false)node.append(child instanceof Node?child:String(child));
 return node;
}
function mount({openSetup,openPractice,openTutorial,seen}){
 const head=el("h2",{id:"quick-intro-title",tabindex:"-1"},"Start with one paycheck");
 const dialog=el("dialog",{id:"quick-intro","aria-labelledby":"quick-intro-title"});
 const btn=(label,callback,css)=>el("button",{type:"button",onclick:callback,class:css},label);
 let opener=null,active=false;
 function close(callback){
  if(!active)return;
  active=false;seen?.();dialog.close();
  if(callback)callback();else opener?.focus();
 }
 dialog.append(el("p",{class:"quick-kicker"},"Tally Quick Start"),head,
  el("p",{class:"hint"},"Start with one pay period. You can add the rest later."),
  el("ol",{class:"quick-checklist"},el("li",{},el("strong",{},"Add your paycheck"),el("p",{},"Enter take-home pay and when it lands.")),
   el("li",{},el("strong",{},"Add a bill"),el("p",{},"Start with the amount and due day.")),
   el("li",{},el("strong",{},"See what’s planned left"),el("p",{},"The estimate is not your bank balance."))),
  el("div",{class:"quick-intro-actions"},btn("Set up my first paycheck",()=>close(openSetup),"primary"),
   btn("Try a sample budget",()=>close(openPractice))),
  el("p",{class:"hint"},"Sample practice never changes your saved budget."),
  el("div",{class:"controls"},btn("Skip for now",()=>close()),btn("Full walkthrough",()=>close(openTutorial))));
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 document.body.append(dialog);
 return {open(){
  if(active||dialog.open)return;
  opener=document.activeElement;active=true;dialog.showModal();head.focus();
 }};
}
window.TallyQuickUI={el,mount};
})();
