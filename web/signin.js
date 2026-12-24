"use strict";
(()=>{
 const params=new URLSearchParams(location.search),error=params.get("error");
 // Keep a household invite link here during the trip to Google, so Google never receives it.
 if(!error&&(location.search||location.hash)){
  try{localStorage.setItem("tally-after-signin-v1",JSON.stringify({to:"/"+location.search+location.hash,at:Date.now()}));}catch{}
 }
 history.replaceState(null,"",error?"/signin?error="+encodeURIComponent(error):"/signin");
 if(error)document.getElementById("message").textContent=error==="denied"
  ?"That Google account isn’t on this Tally’s list. Ask the person who runs it to add your address."
  :"Sign-in didn’t finish. Please try again.";
})();
