"use strict";
(()=>{
 // Put back the address someone was opening before they had to sign in. This runs
 // before the other scripts, which read the address when they load.
 try{
  const key="tally-after-signin-v1",saved=JSON.parse(localStorage.getItem(key));
  localStorage.removeItem(key);
  if(saved&&Date.now()-saved.at<600000&&/^\/[?#]/.test(saved.to)&&!location.search&&!location.hash)history.replaceState(null,"",saved.to);
 }catch{}
 let banner=null,touched=Date.now();
 function ended(){
  if(banner)return;
  banner=document.createElement("p");banner.setAttribute("role","alert");
  banner.style.cssText="position:sticky;top:0;z-index:50;margin:0;padding:.75rem 16px;background:#16334e;color:#fff;text-align:center";
  const link=document.createElement("a");link.href="/signin";link.textContent="Sign in again";link.style.cssText="color:#fff;font-weight:700";
  banner.append("Your sign-in ended, so nothing is syncing. ",link);
  document.body.prepend(banner);
 }
 async function ask(path,method){
  try{if((await fetch(path,{method,credentials:"same-origin",cache:"no-store"})).headers.get("Tally-Sign-In"))ended();}catch{}
 }
 // Using the app keeps you signed in. Leaving it open does not.
 function used(){
  if(Date.now()-touched<60000)return;
  touched=Date.now();ask("/auth/touch","POST");
 }
 addEventListener("pointerdown",used,{passive:true});
 addEventListener("keydown",used);
 addEventListener("tally-signin",ended);
 // The account page is not part of the offline copy.
 document.addEventListener("click",e=>{
  if(!navigator.onLine&&e.target.closest?.('a[href="/account"]')){e.preventDefault();alert("Account needs a connection to your Tally server.");}
 });
 document.addEventListener("visibilitychange",()=>{if(!document.hidden)ask("/auth/me","GET");});
})();
