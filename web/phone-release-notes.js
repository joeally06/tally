(()=>{
 "use strict";
 const doc=document, $=id=>doc.getElementById(id), meta=doc.querySelector('meta[name="tally-phone-release"]');
 if(!meta||doc.body.dataset.tallyMode!=="phone")return;
 const build=Number(meta.dataset.build), name=meta.content, seenKey="tally-phone-last-release-v1";
 const get=k=>{try{return localStorage.getItem(k);}catch{return null;}};
 const remember=()=>{try{localStorage.setItem(seenKey,String(build));}catch{}};
 const existing=["tally-phone-budget-v1","tally-phone-budget-v1:household","tally-phone-budget-v1:shared-personal","lewis-budget-welcome-v1","tally-what-if-budgets-v1"].some(k=>get(k)!==null);
 const seen=Number(get(seenKey)||0);
 let pending=(seen>0&&seen<build)||(!seen&&existing), connected=false;
 if(!seen&&!pending)remember();
 window.TallyPhoneReleaseNotes={connect(hasUnfinishedWork){
  if(connected)return;connected=true;
  const about=$("phone-release-notes");$("phone-notes-version").textContent=name;
  let showed=false;
  function showIfReady(){
   if(pending&&!showed&&doc.visibilityState!=="hidden"&&!doc.querySelector("dialog[open]")&&!hasUnfinishedWork()){
    showed=true;about.showModal();
   }
  }
  about.addEventListener("close",()=>{
   if(pending){pending=false;remember();}
  });
  about.querySelectorAll("[data-phone-notes-close]").forEach(b=>b.addEventListener("click",()=>about.close()));
  $("phone-show-notes").addEventListener("click",()=>{if(!about.open)about.showModal();});
  if(pending){
   const observer=new MutationObserver(showIfReady);
   for(const dialog of doc.querySelectorAll("dialog"))if(dialog!==about)observer.observe(dialog,{attributes:true,attributeFilter:["open"]});
   doc.addEventListener("visibilitychange",showIfReady);
  }
  showIfReady();
 }};
})();
