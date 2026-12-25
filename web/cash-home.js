(function (win) {
  "use strict";
  const entered = v => v !== "" && v != null && Number.isFinite(+v);

  function hasPlan(state, fields) {
    return fields.some(f => entered(state[f.id])) ||
      Object.values(state.overrides || {}).some(o => o && fields.some(f => entered(o[f.id]))) ||
      ["bills", "loans", "expenses"].some(k => !!state[k]?.length) ||
      !!state.goals?.some(g => g.include);
  }

  function render(ctx) {
    const { el, calc, rows } = ctx;
    const money = ctx.money || (c => (c / 100).toLocaleString("en-US",{style:"currency",currency:"USD"}));
    const hint = s => el("p",{class:"hint"},s);
    const heading = s => el("h2",{},s);
    const button = (s, fn, attrs = {}) => {
      const btn = el("button",{type:"button",...attrs},s);
      btn.addEventListener("click", e=>{e.stopPropagation();fn();});
      return btn;
    };
    const page = el("div",{class:"cash-home","aria-label":"Home summary"});
    const addMenu = () => {
      const menu = el("details",{class:"home-add","data-keep-open":"home-add"});
      const summary = el("summary",{},"+ Add");
      // Focus stays on + Add, so a dialog opened from here can hand it back.
      const pick = fn => () => { menu.open = false; summary.focus(); fn(); };
      menu.append(summary, el("div",{class:"home-add-options"},
        button("Bill", pick(() => ctx.add("bill"))),
        button("Income", pick(() => ctx.add("income"))),
        button("One-time expense", pick(() => ctx.add("expense"))),
        ...(ctx.logPurchase ? [button("Purchase", pick(ctx.logPurchase))] : [])));
      return menu;
    };

    if (!hasPlan(ctx.state, calc.fields)) {
      const controls = [
        ctx.openQuickstart && button("+ Start", ctx.openQuickstart, {class:"primary"}),
        ctx.openSample && button("Try the sample budget", ctx.openSample)
      ].filter(Boolean);
      page.append(el("section",{class:"card empty-plan cash-home-start"},
        heading("Start your budget"), hint("Add a paycheck or a bill to see your first cash-flow estimate."),
        el("ol",{},
          el("li",{},"Enter your take-home income and pay dates."),
          el("li",{},"Add the bills and expenses you plan to pay."),
          el("li",{},"See what’s left for each pay period.")),
        ...(controls.length ? [el("div",{class:"controls"},...controls)] : [])));
      if (ctx.canEdit) page.append(addMenu());
      return page;
    }

    const { income, outflows, left, unpaid } = win.BudgetModel.rangeTotals(rows);
    const unit = ctx.cadence === "monthly" ? "month" : ctx.cadence === "weekly" ? "week" : "pay period";
    const weekly = rows.length === 1 && rows[0].b - rows[0].a < 7 * 86400000;
    const scope = rows.length > 1 ? "over these two " + unit + "s" : "this " + (weekly ? "week" : unit);
    const label = ctx.hideAmounts ? "Your plan" : (left < 0 ? "Short " : "Left ") + scope;
    const incomplete = win.BudgetModel.budgetCheckup(ctx.state, calc).some(x => x.level === "review");
    const warning = income === 0 ? "No income is planned for these dates." :
      incomplete ? "Some entries are incomplete and may not be included." :
      outflows === 0 ? "No expenses are planned for these dates." : "";
    // The bar shows how much of the money coming in is already spoken for.
    const used = income > 0 ? Math.min(100, Math.round(100 * outflows / income)) : outflows > 0 ? 100 : 0;
    const bar = el("div",{class:"flow-bar" + (left < 0 ? " over" : ""),"aria-hidden":"true"},el("div",{style:"width:" + used + "%"}));

    page.append(el("section",{class:"card hero cash-home-estimate"},
      heading(label),
      ...(ctx.hideAmounts ? [hint("Amounts are hidden. Settings → Appearance can show them.")] : [
        el("div",{class:"amount " + (left < 0 ? "negative" : "")},money(Math.abs(left))),
        bar,
        el("p",{class:"cash-home-totals"},money(income) + " in · " + money(outflows) + " going out")]),
      hint("Estimate, not your bank balance"),
      ...(warning ? [hint(warning)] : [])));

    if (ctx.canEdit) page.append(addMenu());

    // A payday or bill just past these dates would otherwise take several taps to find.
    const later = Math.max(Date.parse(ctx.today), rows[0].a);
    const next = win.BudgetModel.comingUp(calc, new Date(later).toISOString().slice(0, 10));
    const beyond = x => x && (x.t < rows[0].a || x.t > rows.at(-1).b);
    const ahead = (title, x, text) => el("div",{class:"row line"},el("span",{},title),el("strong",{},ctx.date(x.t) + " · " + text));
    const comingUp = beyond(next.payday) || beyond(next.bill) ? el("section",{class:"card home-next"},
      heading("Coming up outside these dates"),
      ...(beyond(next.payday) ? [ahead("Next payday", next.payday, ctx.hideAmounts ? "Payday" : money(next.payday.cents))] : []),
      ...(beyond(next.bill) ? [ahead("Next unpaid bill", next.bill, next.bill.name + (ctx.hideAmounts ? "" : " · " + money(next.bill.paid)))] : [])) : null;

    const view = id => ({"data-home-view":id,"aria-pressed":String(ctx.view === id)});
    page.append(el("div",{class:"home-views",role:"group","aria-label":"How to show these dates"},
      button("List", () => ctx.setView("list"), view("list")),
      button("Timeline", () => ctx.setView("timeline"), view("timeline"))));

    const amount = (text, kind) => el("strong",{class:kind || false},text);
    const about = (name, detail) => el("div",{class:"home-row-name"},el("strong",{},name),el("small",{},detail));
    const details = x => ctx.date(x.t) + " · " + x.chargeKind +
      (x.originalT != null && x.originalT !== x.t ? " · moved from " + ctx.date(x.originalT) : "") +
      (x.settled ? " · Paid" : "");

    if (ctx.view === "timeline") {
      const { entries } = win.BudgetModel.timeline(calc, rows);
      const items = entries.map(x => el("li",{},
        about(x.name, x.kind === "charge" ? details(x) :
          x.kind === "income" ? (x.t === null ? "Income · no pay date" : ctx.date(x.t) + " · Paycheck") :
          x.kind === "goal" ? "Planned goal contribution" : "Planned spending"),
        el("div",{class:"home-row-money"},
          amount((x.cents < 0 ? "−" : "+") + money(Math.abs(x.cents)), x.cents < 0 ? "" : "positive"),
          el("small",{class:x.running < 0 ? "negative" : false},
            (x.running < 0 ? "−" : "") + money(Math.abs(x.running)) + " after"))));
      page.append(el("section",{class:"card home-timeline"},heading("Timeline"),
        items.length ? el("ul",{class:"home-rows"},items) : hint("Nothing is planned for these dates.")));
      if (comingUp) page.append(comingUp);
      return page;
    }

    const due = rows.flatMap(p => p.items).sort((a,b) => a.t - b.t);
    const items = due.map(x => el("li",{class:x.settled ? "is-paid" : false},
      // Only monthly bills have a paid mark; the app's click handler picks it up by data-paid-bill.
      x.chargeKind === "Bill" && x.key ? el("button",{type:"button",class:"paid-box",role:"checkbox",
        "aria-checked":String(!!x.settled),"data-paid-bill":x.key,
        "aria-label":"Paid: " + x.name + " due " + ctx.date(x.t)},x.settled ? "✓" : "") : el("span",{class:"paid-gap"}),
      about(x.name, details(x)),
      amount(money(x.paid))));
    page.append(el("section",{class:"card home-due"},heading("What’s due"),
      items.length ? el("ul",{class:"home-rows"},items) : hint("Nothing is due in these dates."),
      ...(items.length ? [el("div",{class:"row line"},el("span",{},"Still to pay"),el("strong",{},money(unpaid)))] : [])));
    if (comingUp) page.append(comingUp);
    return page;
  }

  win.TallyCashHome=Object.freeze({ render, hasPlan });
})(window);
