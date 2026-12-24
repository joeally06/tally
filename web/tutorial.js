(()=>{
"use strict";
const $=id=>document.getElementById(id);
const dialog=$("tally-tutorial"),body=$("tutorial-content"),title=$("tutorial-title");
const back=$("tutorial-back"),next=$("tutorial-next"),skip=$("tutorial-skip"),chapter=$("tutorial-chapter");
const online=document.body.dataset.tallyMode==="online",phone=document.body.dataset.tallyMode==="phone";
const slides=[
 {tab:"Setup",title:"Start with one budget period",lead:"Enter the money you normally bring home and spend. You don’t need a whole year filled in to start.",
  steps:[
    ["Set your budget start date","In Setup → Income & pay schedules, choose a Budget start date. Use Setup → Budget frequency to choose weekly, every two weeks, or monthly. Paydays can still follow their own schedules."],
    ["Add your take-home pay","Use Edit paychecks & labels to set each income source’s own cadence and pay dates. For a scheduled source, enter the take-home amount per check."],
    ["Enter your usual spending","In Setup → Needs & discretionary, enter and save the usual amount for your budget period; you can adjust individual periods later."],
  ],demo:[["Take-home pay","$1,200 per check"],["Schedule","Every two weeks"],["Usual needs","$220 per period"]]},
 {tab:"Bills & Extras",title:"Schedule bills and handle exceptions",lead:"Set up the repeatable parts once. Change just the occurrence that’s different.",
  steps:[
    ["Monthly bills","In Setup → Monthly bills, add the name, amount and due day. A due day past the end of a short month uses that month’s last day."],
    ["Period overrides","In Setup → Period overrides, open the date range. Enter a one-period amount, leave it blank for the default, or enter 0 to replace the default. Move or skip an individual bill from its original period."],
    ["One-time and temporary costs","In Extras, enter one date or a start and end date for temporary recurring costs. An extra payment can cover later charges without changing the earlier ones."],
  ],demo:[["Monthly bill","Internet · $65"],["One bill only","Move to next Friday"],["Temporary expense","Ends May 31"]]},
 {tab:"Cash Flows",title:"Read the numbers in Cash Flows",lead:"Cash Flows shows what you expect to earn and spend. Net is what’s left in that plan, not your bank balance.",
  steps:[
    ["Pick the dates","Tap the date range to pick one budget period, two periods, or the whole year. Biweekly budgets can also show a weekly breakdown."],
    ["See where the money goes","Summary shows what’s left, By date shows the schedule, and Breakdown shows where the money goes. Included goal contributions reduce planned net."],
    ["Export if you need a copy","Export for Excel gives you a CSV for the full budget year, in weekly, biweekly, or monthly rows depending on your budget or view."],
  ],demo:[["Planned income","$1,200"],["Planned costs","−$980"],["Planned net","$220"]]},
 {tab:"Analysis",title:"Find tight spots before they happen",lead:"Use Analysis to see which upcoming period is tight and which entries might be missing from the plan.",
  steps:[
    ["Cash-flow watch","Open the tightest upcoming budget period in Cash Flows to see what’s driving it."],
    ["Upcoming bills","Look ahead 14 or 30 days. Moved bills show on the new date; skipped charges are left off. Tap Mark paid on a monthly bill to stop its reminder without changing budget totals."],
    ["Between paychecks","See when dated charges can come before your next paycheck. This is based on the plan, not a bank balance."],
    ["Budget Checkup","Open the collapsed section to check missing amounts, unscheduled paydays or loans, and expenses outside the budget dates. Select a flag to open the entry."],
  ],demo:[["Cash-flow watch","Projected $85 short"],["Upcoming bills","Next 14 days"],["Budget Checkup","Review 1 item"]]},
 {tab:"Debt",title:"See what extra payments would do",lead:"Debt estimates payoff dates and interest, and puts scheduled loan payments in your budget.",
  steps:[
    ["Add a loan","Enter its balance, rate, first due date and weekly, biweekly, or monthly frequency. Enter the required payment or use a term to estimate it."],
    ["Adjust a payment","Add a recurring extra per payment, or choose a specific due date to record a one-time extra. Open the amortization schedule to see principal and interest."],
    ["Try Debt What-If","Compare a one-time or recurring extra before you commit. A what-if does not edit your loan or send a payment."],
  ],demo:[["Payment frequency","Monthly"],["One-time extra","$100"],["Debt What-If","Preview only"]]},
 {tab:"Goals",title:"Save at a pace that fits",lead:"Set a target amount and optional date. Tally suggests what to set aside, but progress counts only what you log.",
  steps:[
    ["Pick a rule","Choose a fixed amount or a percentage of what’s left after spending and fixed goal contributions. A percentage contributes $0 when there’s no surplus."],
    ["Log it or skip it","Record the actual amount, mark a period skipped, or leave it unlogged. A dated goal updates its suggestion based on the periods still left."],
    ["Keep it track-only or include it","Track-only doesn’t change your budget. Include in Cash Flows reserves the contribution on paper. Neither option moves money."],
  ],demo:[["Left after spending","$400"],["Goal rule","25% of what’s left"],["Suggested set-aside","$100"]]},
 {tab:"Settings",title:"Keep the app as simple as you want",lead:"You can change what you see without changing or deleting your budget entries.",
  steps:[
    ["Customize Appearance","Change the theme, color, layout, and what opens in Cash Flows. Preview dashboard changes before you save."],
    ["Reorder or hide","Use Main tabs to reorder sections and Dashboard display to show, hide, or move cards. On iPhone, extra sections are under More and Settings stays at the top."],
    ["Edit your own labels","Use Categories & income for custom names and pay schedules. Undo and Redo in the top bar work on saved edits in the current year during this session."],
  ],demo:[["Theme","System or dark"],["Main tabs","Show what you use"],["On launch","Current budget period"]]},
 {tab:"Years & Backups",title:"Keep budgets safe year to year",lead:"Each budget year is separate. Moving to a new one doesn’t erase the old one.",
  steps:[
    ["Start the next year","Use the year picker to start blank or copy recurring defaults. You can switch back to the prior year anytime."],
    ["Back up before clearing","Settings → Sync & Backups can export one year or all years. Clear all for this year… requires typing the year and doesn’t affect other years. Exported files aren’t password-protected."],
    phone?["Keep a browser backup","This edition saves on this device unless you turn on optional sync. Clearing browser data can remove data saved only here. Keep a backup if you move devices."]:
    online?["Know which copy you’re in","Tally Online syncs between browsers on your phone and PC. Keep your sync key safe; the Windows offline file is separate."]:
           ["Know which copy you’re in","This Windows app stores your budget on this device. Lock clears a remembered sign-in. Tally Online is a separate copy."],
  ],demo:[["2027","Saved and available"],["2028","Start blank or copy defaults"],["Backup","Export before clearing"]]},
];
let index=0,initialDone=null,opener=null;
const node=(tag,text,className)=>{
 const el=document.createElement(tag);
 if(text)el.textContent=text;
 if(className)el.className=className;
 return el;
};
function paint(focus=true){
 const s=slides[index];
 $("tutorial-count").textContent="Slide "+(index+1)+" of "+slides.length;
 $("tutorial-progress").value=index+1;
 chapter.value=String(index);
 title.textContent=s.title;
 const lead=node("p",s.lead,"tutorial-lead");
 const walk=node("ol","","tutorial-steps");
 for(const [label,description] of s.steps){
  const row=node("li");row.append(node("strong",label),node("p",description));walk.append(row);
 }
 const example=node("div","","tutorial-example");
 example.append(node("div","Sample · "+s.tab,"tutorial-example-title"));
 const values=node("dl");
 for(const [label,amount] of s.demo)values.append(node("dt",label),node("dd",amount));
 example.append(values);
 body.replaceChildren(lead,walk,example);
 back.disabled=index===0;
 next.textContent=index===slides.length-1?"Finish":"Next";
 if(focus)title.focus();
}
function open(first=false,after=null,from=null){
 if(dialog.open)return;
 initialDone=first?after:null;opener=from;
 index=0;
 skip.textContent=first?"Skip tutorial":"Close";
 paint(false);dialog.showModal();title.focus();
}
for(const [i,s] of slides.entries()){
 const opt=node("option",s.tab);opt.value=String(i);chapter.append(opt);
}
$("tutorial-progress").max=slides.length;
chapter.addEventListener("change",()=>{index=+chapter.value;paint(false);});
back.addEventListener("click",()=>{if(index>0){index--;paint();}});
next.addEventListener("click",()=>{if(index<slides.length-1){index++;paint();}else dialog.close();});
skip.addEventListener("click",()=>dialog.close());
dialog.addEventListener("keydown",e=>{
 if(e.target===chapter||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
 if(e.key==="ArrowLeft"&&index>0){e.preventDefault();index--;paint();}
 if(e.key==="ArrowRight"&&index<slides.length-1){e.preventDefault();index++;paint();}
});
dialog.addEventListener("close",()=>{
 const after=initialDone,from=opener;
 initialDone=null;opener=null;
 if(after)after();
 else from?.focus();
});
$("open-tutorial").addEventListener("click",e=>open(false,null,e.currentTarget));
window.TallyTutorial={afterAccountSetup(after){open(true,after);}};
})();
