(()=>{
"use strict";
const scope=new URLSearchParams(location.search).get("budget");
const key="tally-phone-budget-v1"+(["household","shared-personal"].includes(scope)?":"+scope:"");
let raw=null;
window.TallyVault={
 start(boot,blank){
  const open=()=>{
   try{
    if(window.TallyWrongPerson)throw Error("Another person's budget is saved here.");
    raw=localStorage.getItem(key);
    const data=raw===null?blank():JSON.parse(raw);
    if(!boot(data))throw Error("Invalid saved budget.");
   }catch{
    const notice=document.getElementById("phone-storage-error");
    notice.hidden=false;
    document.querySelector("nav").hidden=true;
    document.querySelector("#budget-menu").hidden=true;
    document.querySelector("#choose-year").hidden=true;
    document.querySelector(".history-actions").hidden=true;
   }
  };
  const wait=window.TallyAccount?.prepare(key,["household","shared-personal"].includes(scope)?scope:"personal");
  if(!wait){open();return;}
  const status=document.createElement("p");
  status.setAttribute("role","status");status.textContent="Opening your budget…";
  document.body.prepend(status);
  wait.finally(()=>{status.remove();open();});
 },
 hasSaved(){return raw!==null;},
 isCurrent(){return localStorage.getItem(key)===raw;},
 save(data){
  if(localStorage.getItem(key)!==raw)throw Error("This budget was changed in another tab.");
  const next=JSON.stringify(data);
  localStorage.setItem(key,next);
  raw=next;
 },
 bindLock(hasDraft){
  addEventListener("beforeunload",event=>{
   if(hasDraft()){event.preventDefault();event.returnValue="";}
  });
 }
};
})();
