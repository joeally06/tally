"use strict";
if(document.body.dataset.tallyMode==="phone"&&navigator.serviceWorker){
 navigator.serviceWorker.register("/tally-push-sw.js",{scope:"/",updateViaCache:"none"}).catch(()=>{});
}
