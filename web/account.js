"use strict";
(()=>{
 const $=id=>document.getElementById(id);
 async function call(path,method="GET",body){
  const res=await fetch(path,{method,credentials:"same-origin",cache:"no-store",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined});
  if(res.headers.get("Tally-Sign-In")){location.assign("/signin");throw Error();}
  if(!res.ok)throw Error();
  return res.status===204?null:res.json();
 }
 const fail=()=>{$("status").textContent="That didn’t work. Check your connection and try again.";};
 function button(label,action){
  const b=document.createElement("button");b.type="button";b.textContent=label;b.addEventListener("click",action);return b;
 }
 function draw(users){
  $("list").replaceChildren(...users.map(u=>{
   const item=document.createElement("li"),name=document.createElement("strong"),note=document.createElement("div");
   name.textContent=u.name?u.name+" · "+u.email:u.email;
   note.className="hint";
   note.textContent=[u.admin?"Admin (set in the server’s settings)":"",u.lastSignIn?"Last signed in "+new Date(u.lastSignIn).toLocaleString():"Has not signed in yet",u.sessions?"Signed in now on "+u.sessions+(u.sessions===1?" device":" devices"):""].filter(Boolean).join(" · ");
   item.append(name,note);
   const change=(path)=>async()=>{try{draw((await call(path,"DELETE")).users);$("status").textContent="Done.";}catch{fail();}};
   if(u.id&&u.sessions)item.append(button("Sign out their devices",change("/auth/users/"+u.id+"/sessions")));
   if(u.id&&!u.admin)item.append(button("Remove",()=>{if(confirm("Remove "+u.email+"? They will be signed out. Their saved budgets are kept in case you add them again."))change("/auth/users/"+u.id)();}));
   return item;
  }));
 }
 $("signout").addEventListener("click",async()=>{try{await call("/auth/signout","POST");location.assign("/signin");}catch{fail();}});
 $("add").addEventListener("submit",async e=>{
  e.preventDefault();
  try{draw((await call("/auth/users","POST",{email:$("email").value})).users);$("email").value="";$("status").textContent="Added. They can now sign in with Google.";}catch{fail();}
 });
 (async()=>{
  const me=await call("/auth/me");
  $("who").textContent="Signed in as "+me.email;
  if(me.admin){$("people").hidden=false;draw((await call("/auth/users")).users);}
 })().catch(fail);
})();
