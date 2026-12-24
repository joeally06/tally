(()=>{
"use strict";
const utf=new TextEncoder(), decode=new TextDecoder("utf-8",{fatal:true});
const max=440000;
function b64(bytes){
 let s="";
 for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));
 return btoa(s).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
}
function from64(value,length){
 if(typeof value!=="string"||!/^[A-Za-z0-9_-]+$/.test(value))throw Error("Invalid cloud code.");
 const bytes=Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
 if((length&&bytes.length!==length)||b64(bytes)!==value)throw Error("Invalid cloud code.");
 return bytes;
}
const random=n=>b64(crypto.getRandomValues(new Uint8Array(n)));
function create(kind){
 if(!["personal","household"].includes(kind))throw Error("Invalid budget type.");
 return {kind,id:random(16),token:random(32),key:random(32),role:"owner"};
}
function code(c){
 if(["personal","household"].includes(c.kind)&&["invite","collaborator"].includes(c.role))
  return ["TALLY3",c.kind[0],c.role==="invite"?"i":"c",c.id,c.memberId,c.token,c.key].join(".");
 const next=c.deviceId&&["owner","device"].includes(c.role);
 return (next?["TALLY2",c.kind[0],c.role[0],c.id,c.deviceId,c.token,c.key]
             :["TALLY1",c.kind[0],c.role[0],c.id,c.token,c.key]).join(".");
}
function parse(input){
 const parts=String(input??"").trim().split(".");
 const [tag,k,r,id]=parts;
 if(tag==="TALLY3"){
  if(!["h","p"].includes(k)||!["i","c"].includes(r)||parts.length!==7)throw Error("Enter a complete Tally invite.");
  const memberId=parts[4],token=parts[5],key=parts[6];
  from64(id,16);from64(memberId,16);from64(token,32);from64(key,32);
  return {kind:k==="p"?"personal":"household",role:r==="i"?"invite":"collaborator",id,memberId,token,key};
 }
 const v2=tag==="TALLY2";
 if(!["p","h"].includes(k)||v2&&(!["o","d"].includes(r)||parts.length!==7)||
     !v2&&(tag!=="TALLY1"||!["o","m"].includes(r)||parts.length!==6||k==="p"&&r==="m"))throw Error("Enter a complete Tally cloud code.");
 const token=parts[v2?5:4],key=parts[v2?6:5];
 from64(id,16);from64(token,32);from64(key,32);
 const deviceId=v2?parts[4]:null;if(v2)from64(deviceId,16);
 return {kind:k==="p"?"personal":"household",role:{o:"owner",m:"member",d:"device"}[r],id,token,key,...(v2?{deviceId}:{})};
}
function canonical(v){
 if(v===null||typeof v!=="object")return JSON.stringify(v);
 if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
 return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
}
async function digest(book){
 // Navigating between years is not a budget edit and should not cause a conflict.
 const {active,...content}=book;
 return b64(new Uint8Array(await crypto.subtle.digest("SHA-256",utf.encode(canonical(content)))));
}
function decision({revision,remoteHash,baseHash,localHash,pendingJoin}){
 if(!revision)return "push";
 if(remoteHash===localHash)return "clean";
 if(pendingJoin||!baseHash)return "review";
 if(baseHash===localHash)return "pull";
 if(baseHash===remoteHash)return "push";
 return "review";
}
async function aes(c){
 const bytes=from64(c.key,32);
 try{return await crypto.subtle.importKey("raw",bytes,"AES-GCM",false,["encrypt","decrypt"]);}finally{bytes.fill(0);}
}
const aad=(c,n)=>utf.encode("tally-cloud:v1:"+c.kind+":"+c.id+":"+n);
async function seal(book,c,revision){
 const plain=utf.encode(JSON.stringify(book));
 try{
  if(plain.length>max)throw Error("This budget is too large for cloud backup. Use Back up all years to save a file.");
  const nonce=crypto.getRandomValues(new Uint8Array(12));
  const result=await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,additionalData:aad(c,revision)},await aes(c),plain);
  return {format:1,nonce:b64(nonce),sealed:b64(new Uint8Array(result))};
 }finally{plain.fill(0);}
}
async function open(envelope,c,revision){
 if(!Number.isSafeInteger(revision)||revision<1||envelope?.format!==1||typeof envelope.sealed!=="string"||envelope.sealed.length>590000)throw Error("Invalid cloud snapshot.");
 const plain=new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:from64(envelope.nonce,12),additionalData:aad(c,revision)},await aes(c),from64(envelope.sealed)));
 try{return JSON.parse(decode.decode(plain));}finally{plain.fill(0);}
}
function api(endpoint, fetcher=fetch){
 const origin=new URL(endpoint);
 if((origin.protocol!=="https:"&&!(origin.protocol==="http:"&&["localhost","127.0.0.1"].includes(origin.hostname)))||origin.pathname!=="/"||origin.search||origin.hash||origin.username||origin.password)throw Error("Cloud service isn’t configured.");
 return async (path,{method="GET",credential,data}={})=>{
  const headers={};
  if(credential)headers.Authorization="Bearer "+credential.token;
  if(data!==undefined)headers["Content-Type"]="application/json";
  let response;
  try{response=await fetcher(new URL("/v1"+path,origin),{method,mode:"cors",credentials:"same-origin",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:data===undefined?undefined:JSON.stringify(data),signal:AbortSignal.timeout?.(12000)});}
  catch{throw Error("Cloud unavailable. Your changes are still saved on this device.");}
  if(response.headers?.get("Tally-Sign-In")){globalThis.dispatchEvent?.(new Event("tally-signin"));throw Error("Sign in again to sync. Your changes are still saved on this device.");}
  if(!response.ok){
   const error=Error(({401:"Cloud code not accepted. Your local budget is unchanged.",403:"That cloud action is not allowed.",404:"Cloud budget or version not found.",409:"Another device saved a newer version. Check sync again.",413:"This backup is too large for the cloud.",429:"Cloud limit reached. Try again later."})[response.status]||"Cloud unavailable. Your local budget is unchanged.");
   error.status=response.status;
   try{error.code=(await response.json()).error;}catch{}
   throw error;
  }
  return response.status===204?null:response.json();
 };
}
globalThis.TallyCloudCore={create,code,parse,random,digest,decision,seal,open,api};
})();
