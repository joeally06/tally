(function(g){
"use strict";
const M=g.BudgetModel, DAY=86400000;
const defaults={name:"Tally",theme:"light",accent:"blue",accentHex:"#3C77A2",layout:"dashboard",openingView:"annual",textSize:"standard",chart:"pie",chartLabels:"both",stripe:"no",sticky:"no",decimals:"cents",negatives:"minus",dateStyle:"words"};
const choices={theme:["light","dark","system"],accent:["blue","teal","violet","amber","rose","other"],layout:["dashboard","stacked","compact"],openingView:["annual","current","week","last"],textSize:["small","standard","large","largest"],chart:["pie","donut","bars"],chartLabels:["both","dollars","percent"],stripe:["yes","no"],sticky:["yes","no"],decimals:["cents","whole"],negatives:["minus","parentheses"],dateStyle:["words","numeric"]};
function hex(value){
 if(typeof value!=="string")return null;
 let raw=value.trim().replace(/^#/,"");
 if(!/^(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(raw))return null;
 if(raw.length===3)raw=raw.split("").map(x=>x+x).join("");
 return "#"+raw.toUpperCase();
}
function rgb(value){return hex(value).slice(1).match(/../g).map(x=>parseInt(x,16));}
function rgbHex(values){return "#"+values.map(x=>Math.round(x).toString(16).padStart(2,"0")).join("").toUpperCase();}
function mix(a,b,t){return rgbHex(rgb(a).map((x,i)=>x*(1-t)+rgb(b)[i]*t));}
function luma(c){
 return rgb(c).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((v,x,i)=>v+x*[.2126,.7152,.0722][i],0);
}
function themeColors(c){
 const luminance=luma(c);
 let primary=c;
 for(let step=1;luma(primary)>.12;step++)primary=mix(c,"#000000",step*.05);
 return {primary,sampleInk:luminance>.179?"#000000":"#FFFFFF"};
}
function toHSV(c){
 const [r,g,b]=rgb(c).map(x=>x/255),v=Math.max(r,g,b),d=v-Math.min(r,g,b);
 const hue=!d?0:v===r?(g-b)/d:v===g?(b-r)/d+2:(r-g)/d+4;
 return {h:(hue*60+360)%360,s:v?d/v:0,v};
}
function fromHSV(h,s,v){
 const c=v*s,x=c*(1-Math.abs(h/60%2-1)),m=v-c;
 return rgbHex(([[c,x,0],[x,c,0],[0,c,x],[0,x,c],[x,0,c],[c,0,x]][Math.min(5,Math.floor(h/60))]).map(n=>(n+m)*255));
}
const mainTabs={plan:"Cash Flows",analysis:"Analysis",overview:"Setup",debt:"Debt",expenses:"Extras",goals:"Goals"};
const dashboardCards={summary:"At a glance",chart:"Where it goes",categories:"Income and category totals",expenses:"Scheduled expenses",schedule:"Schedule"};
const themeKeys=["theme","accent","accentHex","layout","textSize"];
const cardIDs=Object.keys(dashboardCards), tabIDs=Object.keys(mainTabs);
function cleanIDs(values,allowed){
 return [...new Set((Array.isArray(values)?values:[]).filter(id=>allowed.includes(id)))];
}
function cleanCards(values){return cleanIDs(values,cardIDs);}
function visibleTabs(appearance){return appearance.tabOrder.filter(id=>!appearance.hiddenTabs.includes(id));}
function savedThemes(values){
 const out=[],seen=new Set();
 for(const t of (Array.isArray(values)?values.slice(0,24):[])){
  const name=typeof t?.name==="string"?t.name.trim().slice(0,32):"";
  if(!name||seen.has(name.toLowerCase()))continue;
  const values=Object.fromEntries(themeKeys.map(k=>[k,k==="accentHex"?(hex(t[k])||defaults[k]):choices[k].includes(t[k])?t[k]:defaults[k]]));
  out.push({name,...values});seen.add(name.toLowerCase());
 }
 return out;
}
function settings(p={}){
 p=p||{};
 const name=typeof p.name==="string"?p.name.trim().slice(0,48):"";
 const tabOrder=cleanIDs([...(Array.isArray(p.tabOrder)?p.tabOrder:[]),...tabIDs],tabIDs);
 const hiddenTabs=cleanIDs(p.hiddenTabs,tabIDs);
 // An old or edited backup must never hide every route into the budget.
 if(hiddenTabs.length===tabIDs.length)hiddenTabs.splice(hiddenTabs.indexOf(tabOrder[0]),1);
 return {name:name||defaults.name,tabOrder,hiddenTabs,cardOrder:cleanCards([...(Array.isArray(p.cardOrder)?p.cardOrder:[]),...cardIDs]),hiddenCards:cleanCards(p.hiddenCards),themes:savedThemes(p.themes),accentHex:hex(p.accentHex)||defaults.accentHex,...Object.fromEntries(Object.entries(choices).map(([k,list])=>[k,list.includes(p[k])?p[k]:defaults[k]]))};
}
const validYear=y=>/^\d{4}$/.test(String(y))&&+y>=1900&&+y<=9900;
const yearOf=s=>validYear(s.planYear)?String(s.planYear):s.start.slice(0,4);
function startFits(start,year,rollover){
 const t=Date.parse(start), jan=Date.UTC(+year,0,1);
 return M.validDate(start)&&t>=jan-(rollover?13*DAY:0)&&t<Date.UTC(+year+1,0,1);
}
function clearYear(source){
 const blank={...M.blank(),start:source.start,budgetCadence:M.budgetCadence(source)};
 if(Number.isInteger(source.planYear))blank.planYear=source.planYear;
 return blank;
}
function makeNext(source,year,copy){
 if(!validYear(year)||+year!==+yearOf(source)+1)throw Error("Invalid next year.");
 const periods=M.periodRanges(source),cadence=M.budgetCadence(source),step=(cadence==="weekly"?7:14)*DAY;
 const end=periods.at(-1).b+DAY,jan=Date.UTC(+year,0,1);
 const start=cadence==="monthly"?jan:end<jan-(step-DAY)?end+Math.ceil((jan-end)/step)*step:end;
 const first=startFits(M.iso(start),year,true)?start:jan;
 const next={...M.blank(),start:M.iso(first),budgetCadence:cadence,planYear:+year};
 if(!copy)return next;
 next.removedFields=M.removedStockFields(source);
 for(const id of next.removedFields)delete next[id];
 next.fields=M.budgetFields(source).map(f=>f.pay?.mode==="manual"?{...f,pay:{mode:"manual",dates:f.pay.dates.filter(d=>Date.parse(d)>=first)}}:f);
 for(const f of next.fields)next[f.id]=source[f.id]??"";
 next.bills=structuredClone(source.bills);
 next.loans=structuredClone(source.loans.filter(l=>{
  const r=M.schedule(l).at(-1);return !r||r.bal>0||r.t>=first;
 }));
 next.expenses=structuredClone(source.expenses.filter(e=>M.expenseFrequency(e.repeat)==="once"?Date.parse(e.date)>=first:Date.parse(e.endDate)>=first));
 return next;
}
const rolloverGroups=Object.freeze({
 income:"Income amounts and pay schedules",categories:"Spending categories and amounts",bills:"Recurring bills",loans:"Continuing loans",
 expenses:"Extras scheduled in the new year",goals:"Unfinished goals and saved progress"
});
function guidedNext(source,year,choices,today){
 const next=makeNext(source,year,false),src=makeNext(source,year,true);
 const start=next.start,finish=M.iso(M.periodRanges(next).at(-1).b),priorEnd=M.iso(Date.parse(start)-DAY);
 const cutoff=M.validDate(today)&&today<priorEnd?today:priorEnd;
 const stock=M.budgetFields(M.blank()),stockById=new Map(stock.map(f=>[f.id,f]));
 const include=f=>f.kind==="income"?choices.income===true:choices.categories===true;
 next.removedFields=src.removedFields.filter(id=>stockById.has(id)&&include(stockById.get(id)));
 for(const id of next.removedFields)delete next[id];
 next.fields=structuredClone([...src.fields.filter(include),...stock.filter(f=>!include(f))]);
 for(const f of next.fields)next[f.id]=include(f)?(src[f.id]??""):"";
 next.bills=choices.bills===true?src.bills:[];
 next.loans=choices.loans===true?src.loans.filter(l=>!l.whatIfStopAfter||l.whatIfStopAfter>=start):[];
 next.expenses=choices.expenses===true?src.expenses.filter(e=>M.expenseOccurrences(e,Date.parse(start),Date.parse(finish)+DAY).length>0):[];
 const goals=M.calculate(source,cutoff).goalProgress;
 next.goals=choices.goals===true?goals.filter(({goal,left})=>left>0&&(!goal.deadline||goal.deadline>=start))
  .map(({goal,saved})=>({...goal,saved:String(saved/100),log:{}})):[];
 return {next,start,finish,cutoff,excluded:{
  loans:source.loans.length-next.loans.length,expenses:(source.expenses||[]).length-next.expenses.length,
  goals:goals.length-next.goals.length,
 }};
}
function openingPeriod(plan,preference,today){
 if(!["current","week"].includes(preference)||!M.validDate(today)||!M.validDate(plan.start))return null;
 const t=Date.parse(today),ranges=M.periodRanges(plan);
 const i=ranges.findIndex(p=>t>=p.a&&t<=p.b);
 if(i<0)return null;
 return preference==="week"&&M.budgetCadence(plan)==="biweekly"?i*2+Number(t>=ranges[i].a+7*DAY):i;
}
g.BudgetYears={mainTabs,visibleTabs,dashboardCards,themeKeys,openingPeriod,hex,mix,luma,themeColors,toHSV,fromHSV,settings,validYear,yearOf,startFits,clearYear,makeNext,guidedNext,rolloverGroups};
})(globalThis);
