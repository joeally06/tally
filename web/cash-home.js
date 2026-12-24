(function (win) {
  "use strict";
  const validDate = x => typeof x === "string" && /^\d{4}-\d\d-\d\d$/.test(x) &&
    Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0, 10) === x;
  const entered = v => v !== "" && v != null && Number.isFinite(+v);
  const timestamp = x => validDate(x) ? Date.parse(x) : NaN;
  const dateLabel = (t, year = false) => Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", {
    month:"short", day:"numeric", ...(year ? { year:"numeric" } : {}), timeZone:"UTC"
  }).format(t) : "";
  const rangeLabel = (a, b) => a === b ? dateLabel(a, true) :
    new Date(a).getUTCFullYear() === new Date(b).getUTCFullYear() ?
      dateLabel(a) + " to " + dateLabel(b, true) :
      dateLabel(a, true) + " to " + dateLabel(b, true);

  function hasPlan(state, fields) {
    return fields.some(f => entered(state[f.id])) ||
      Object.values(state.overrides || {}).some(o => o && fields.some(f => entered(o[f.id]))) ||
      ["bills", "loans", "expenses"].some(k => !!state[k]?.length) ||
      !!state.goals?.some(g => g.include);
  }

  function paydays(calc) {
    const groups = new Map();
    for (const period of calc.periods || []) for (const source of calc.fields || []) {
      if (source.kind !== "income") continue;
      const amount = period.values?.[source.id], days = period.paydays?.[source.id];
      if (!Number.isSafeInteger(amount) || amount <= 0 || !days?.length) continue;
      const cents = Math.floor(amount / days.length), spare = amount % days.length;
      days.forEach((date,i) => {
        if (!Number.isFinite(date) || cents + Number(i < spare) <= 0) return;
        const row = groups.get(date) || { date, cents:0, names:[] };
        row.cents += cents + Number(i < spare);
        row.names.push(source.name);
        groups.set(date, row);
      });
    }
    return [...groups.values()].sort((a,b) => a.date - b.date);
  }

  function snapshot({ state, calc, start, end, today }) {
    const a = timestamp(start), b = timestamp(end), now = timestamp(today);
    const periods = calc.periods || [];
    const byPeriod = periods.filter(p => p.a >= a && p.b <= b);
    const selected = byPeriod[0]?.a === a && byPeriod.at(-1)?.b === b ? byPeriod :
      (calc.weeks || []).filter(p => p.a >= a && p.b <= b);
    const sum = k => selected.reduce((acc, p) => acc + (Number.isFinite(p[k]) ? p[k] : 0), 0);
    const complete = selected.length > 0 && selected[0].a === a && selected.at(-1).b === b;
    const from = Number.isFinite(now) ? (b < now ? now : Math.max(now, a)) : a;
    const people = paydays(calc);
    const payday = people.find(e => e.date >= from) || null;
    const bill = (calc.scheduled || []).filter(e => e.chargeKind === "Bill" && !e.settled && e.paid > 0 && e.t >= from)
      .sort((x,y) => x.t - y.t)[0] || null;
    const withScope = (e, date) => e ? { ...e, outside:date < a || date > b } : null;
    return {
      empty:!hasPlan(state, calc.fields || []),
      exact:complete,
      net:complete ? sum("net") : null,
      income:complete ? sum("income") : null,
      outflows:complete ? sum("cost") + sum("needs") + sum("disc") : null,
      outflows:complete ? sum("income")-sum("net") : null,
      anyDatedPay:people.length > 0,
      payday:withScope(payday,payday?.date), bill:withScope(bill,bill?.t),
      past:b < now, from, range:Number.isFinite(a) && Number.isFinite(b) ? rangeLabel(a,b) : ""
    };
  }

  function render(ctx) {
    const { el } = ctx, result = snapshot(ctx);
    const money = ctx.money || (c => (c / 100).toLocaleString("en-US",{style:"currency",currency:"USD"}));
    const hint = s => el("p",{class:"hint"},s);
    const heading = s => el("h2",{},s);
    const button = (s, fn, primary = false) => {
      const btn = el("button",{type:"button", ...(primary ? {class:"primary"} : {})},s);
      if (typeof fn === "function") btn.addEventListener("click", e=>{e.stopPropagation();fn();});
      return btn;
    };
    const action = (label, fn, primary = false) => typeof fn === "function" ? button(label, fn, primary) : null;
    const page = el("div",{class:"cash-home","aria-label":"Cash Flows summary"});
    if (result.empty) {
      const controls = [action("+ Start", ctx.openQuickstart, true), action("Try the sample budget", ctx.openSample)].filter(Boolean);
      page.append(el("section",{class:"card empty-plan cash-home-start"},
        heading("Start your budget"), hint("Add a paycheck or a bill to see your first cash-flow estimate."),
        el("ol",{},
          el("li",{},"Enter your take-home income and pay dates."),
          el("li",{},"Add the bills and expenses you plan to pay."),
          el("li",{},"Choose a date range to see what’s left.")),
        ...(controls.length ? [el("div",{class:"controls"},...controls)] : [])));
      return page;
    }

    const label = ctx.hideAmounts ? "Your plan" :
      result.net == null ? "Planned estimate" : result.net < 0 ? "Planned shortfall" : "Planned left after expenses";
    const incomplete = win.BudgetModel?.budgetCheckup && ctx.calc.periods?.length && ctx.calc.loanCoverage &&
      win.BudgetModel.budgetCheckup(ctx.state,ctx.calc).some(x=>x.level==="review");
    const warning = result.income === 0 ? "No income is planned for these dates." :
      incomplete ? "Some entries are incomplete and may not be included." :
      result.outflows === 0 && result.income > 0 ? "No expenses are planned for these dates." : "";

    page.append(el("section",{class:"card hero cash-home-estimate"},
      heading(label),
      ...(!ctx.hideAmounts ? [el("div",{class:"amount "+(result.net < 0 ? "negative" : "")},
        result.net == null ? "No estimate" : money(Math.abs(result.net)))] : []),
      ...(!ctx.hideAmounts&&result.income!=null?[el("p",{class:"cash-home-totals"},money(result.income)+" income · "+money(result.outflows)+" planned outflows")]:[]),
      ...(result.range ? [el("p",{class:"cash-home-range"},result.range)] : []),
      hint(ctx.hideAmounts ? "See By date or Breakdown for more detail." : "Estimate, not your bank balance"),
      ...(warning ? [hint(warning)] : [])));

    const nextEntry = (title, event, date, description, emptyText) => el("div",{class:"row line cash-home-next-row"},
      el("span",{},title),
      event ? el("strong",{},dateLabel(date,true)+(description ? " · "+description : "")+
        (event.outside ? " (outside selected dates)" : "")) : el("span",{},emptyText));
    page.append(el("section",{class:"card cash-home-next"},heading("Coming up"),
      nextEntry("Next payday",result.payday,result.payday?.date,
        result.payday && !ctx.hideAmounts ? money(result.payday.cents) : "",
        result.anyDatedPay ? "None remaining in this budget year" : "No dated paychecks set up"),
      nextEntry("Next unpaid bill",result.bill,result.bill?.t,
        result.bill ? result.bill.name + (!ctx.hideAmounts ? " · "+money(result.bill.paid) : "") : "",
        "None remaining in this budget year"),
      ...(result.past ? [hint("These dates have passed. Coming up looks forward from today.")] : [])));

    const controls = [
      action("By date",typeof ctx.showCashPane==="function" ? ()=>ctx.showCashPane("dates") : null),
      action("Breakdown",typeof ctx.showCashPane==="function" ? ()=>ctx.showCashPane("breakdown") : null),
      action("See upcoming bills",ctx.showUpcoming)
    ].filter(Boolean);
    if(ctx.showUpcoming)controls.at(-1)?.setAttribute("data-cash-bills","");
    if (controls.length) page.append(el("div",{class:"controls cash-home-links"},...controls));
    return page;
  }

  win.TallyCashHome=Object.freeze({ render, snapshot, paydays, hasPlan });
})(window);
