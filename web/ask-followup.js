((root, build) => {
  "use strict";
  const api = build();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.TallyAskFollowup = api;
})(typeof globalThis === "object" ? globalThis : this, () => {
  "use strict";
  const MAX_SEND = 220;
  const MAX_SHORT = 105;
  const MAX_EXTRA_CENTS = 100000000;
  const PRIVATE = /[@<>\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\b(?:\d[ -.]*?){7,}\b/;
  const clean = (value, max = MAX_SEND, localCurrency = false) => {
    if (typeof value !== "string" || PRIVATE.test(localCurrency ? value.replace(/\$\s*[0-9.,]+/g, "$") : value)) return null;
    const trimmed = value.trim();
    if (trimmed.length < 3 || trimmed.length > max) return null;
    return trimmed;
  };
  const oneLine = s => s.replace(/\s+/g, " ");
  const classify = s => oneLine(s)
    .toLowerCase()
    .replace(/[’]/g, "'")
    .replace(/[‐‑–—]/g, "-")
    .replace(/[?!.]+$/, "")
    .trim();

  function validYear(y) {
    return (typeof y === "number" && Number.isInteger(y) && y >= 1000 && y <= 9999)
      || (typeof y === "string" && /^[1-9]\d{3}$/.test(y));
  }
  function sameScope(prior, scope) {
    return prior && scope && prior.who !== "assistant" && prior.role !== "assistant" && typeof prior.budgetId === "string"
      && prior.budgetId.length <= 200 && !!prior.budgetId.trim()
      && prior.budgetId === scope.budgetId
      && validYear(prior.year) && validYear(scope.year) && String(prior.year) === String(scope.year);
  }

  const REF = "(?:it|that|this|(?:that|this|the same) (?:setting|option|button|feature|tab|section|menu|view|screen|page))";
  const DEVICE = "(?:iphone|ipad|ios|android|windows|mac|macos|safari|desktop|mobile|phone|browser|web)";
  const PLATFORM = "(?: (?:on|in|from|with) (?:(?:my|the|an?) )?" + DEVICE + ")?";
  const helpFollowups = [
    "where (?:is|are) " + REF + PLATFORM,
    "where (?:do|can|should|would) i (?:find|see|open|change|enable|disable|set|edit|check|view|use|turn on|turn off|do) " + REF + PLATFORM,
    "where (?:do|would|should) i (?:go to|get to) " + REF + PLATFORM,
    "how (?:do|can|would|should) i (?:get to|find|open|change|add|edit|save|remove|undo|redo|use|do|see|turn on|turn off|set(?: up)?|enable|disable|check|view|apply|fix|delete|move|switch to) " + REF + PLATFORM,
    "how (?:does|will|would) " + REF + " work" + PLATFORM,
    "(?:can|could|would) i (?:find|open|change|edit|save|remove|undo|redo|use|do|see|turn on|turn off|set(?: up)?|enable|disable|check|view|apply|fix|delete|move) " + REF + PLATFORM,
    "(?:does|will|would|can) " + REF + " work" + PLATFORM,
    "(?:what (?:does|would) " + REF + " mean|why (?:does|did|would) " + REF + " happen)",
    "(?:can|could|would) you (?:show|tell) me where " + REF + " is" + PLATFORM,
    "(?:can|could|would) you (?:show|tell) me how to (?:do|find|change|use|edit|open|save) " + REF + PLATFORM,
    "(?:can|could|would) you (?:give|show) me (?:an example|the steps)(?: (?:of|for) " + REF + ")?",
    "(?:and |then )?(?:where exactly|which tab is that|which menu is that|how so)",
    "(?:what|how) about (?:on|in|from|with) (?:(?:my|the|an?) )?" + DEVICE,
  ].map(s => new RegExp("^(?:(?:and|then) )?(?:" + s + ")$"));

  function referential(text) {
    const question = clean(text, MAX_SHORT);
    if (!question) return false;
    const q = classify(question);
    return helpFollowups.some(pattern => pattern.test(q));
  }

  // Permit the displayed text of a prior question only when it looks like
  // generic navigation/use of the public interface. Do not inspect a budget
  // to decide: personal titles, numbers, amounts, URLs and custom labels
  // are never needed to resolve an app-help pronoun.
  const publicWords = new Set((
    "a about access actuals add adjust after alerts all alternate amount an and annual any app " +
    "appearance apply archive at automatic available back backup backups balance before biweekly bill bills both box " +
    "browser budget budgeting budgets button by can cadence card category categories change chart check choose close cloud " +
    "color compact compare configure connect controls copy could current custom dark data date dates day debt default defaults " +
    "delete describe desktop device devices difference disable display do does done dropdown due each easy edit end enter " +
    "enable enough example export extra faq feature file find first folder for form from frequency fullscreen general get goes " +
    "goal goals go help hide history home horizon how i if import in income information install instructions ios iphone ipad " +
    "is label labels last layout learn light limit link list loan loans local login look mac macos make management manual mean menu message mobile my " +
    "mode monthly move more multiple name navigate needs net next no notification notifications off offline on one online only " +
    "open option options or order other out overview override overrides over pay payday paycheck paychecks payment payments payoff " +
    "period periods phone pie pin plan planned planning private privacy projection public range ranges recurring redo refresh remove rename " +
    "reorder replace report reset restore review role row run safari safely save saved savings schedule scheduled schedules screen search " +
    "section select selector set settings setup shared sharing shortcut shortcuts show sign simple skip slot snapshot sort " +
    "spreadsheet start starting step steps summary support swap switch sync tab table tally target template temporary test text " +
    "than that the theme them then there these they thing this time to toggle top total track transfer turn two under undo update " +
    "upload use used using version view was web weekly welcome were what when where which why wide will window windows with without " +
    "work works would year years you your"
  ).trim().split(/\s+/));
  const publicFeature = /\b(?:tally|settings|setup|overview|dashboard|budget plan|plan tab|annual view|annual option|current pay period|date (?:range|ranges|selector)|biweekly defaults|biweekly view|period selector|dark mode|light mode|appearance|custom color|layout|welcome screen|home screen|debt what if|debt tab|actuals|goals tab|expenses tab|one time expense|one time bill|starting cash|scheduled bills|overrides?|alerts?|notifications?|budget history|backups?|sync|cloud|offline|undo|redo|net|export|import|share|sharing|device management|linked devices|linked device|menu|dropdown|pie chart)\b/;
  const publicObject = /\b(?:a|an|the|another|new|existing) (?:new |existing |scheduled |recurring |one time )?(?:budget|bill|bills|loan|loans|goal|goals|payment|payments|expense|expenses|category|categories|paycheck|paychecks|device|devices|year|years|label|labels|setting|settings|option|options|override|overrides)\b/;
  function validHelpAnchor(text) {
    const s = clean(text, 170);
    if (!s || referential(s)) return false;
    const q = classify(s).replace(/-/g, " ");
    if (!/^(?:how|where|what|which|when|why|can|could|does|do|is|are|show|explain|tell)\b/.test(q)
      || !/^[a-z][a-z '?,.]*$/.test(q)
      || !(publicFeature.test(q) || publicObject.test(q))) return false;
    const words = q.match(/[a-z]+(?:'[a-z]+)?/g) || [];
    return words.length >= 3 && words.every(word => publicWords.has(word));
  }

  function help(text, prior, scope) {
    const question = clean(text);
    if (!question || !referential(question) || !sameScope(prior, scope) || prior.topic !== "help"
      || !validHelpAnchor(prior.question)) return null;
    const sentQuestion = "Previous app question: " + oneLine(prior.question.trim()) + " Follow-up: " + oneLine(question);
    return sentQuestion.length <= MAX_SEND
      ? {question,sentQuestion,reuse:"Includes your immediately previous app question. Review both before sending."}
      : null;
  }

  const dollar = "\\$\\s*((?:\\d{1,3}(?:,\\d{3})+)|\\d+)(?:\\.(\\d{1,2}))?";
  const dollarPhrases = [
    "(?:what|how) about " + dollar + "(?: (?:instead|more))?",
    "what if i (?:pay|paid|put|add|added|use|used|did) " + dollar + "(?: (?:extra|more))?(?: instead)?",
    "(?:could|can) i (?:do|try|pay|put|add|use) " + dollar + "(?: (?:extra|more))?(?: instead)?",
    "(?:try|use|make it) " + dollar + "(?: instead)?",
    dollar + " instead",
  ].map(s => new RegExp("^(?:and )?(?:" + s + ")$"));
  const goalPhrases = /^(?:and )?(?:how much (?:is that |would that be )?per (?:budget )?period|how much (?:is )?(?:still )?left|how much (?:more )?do i (?:still )?need|how much (?:more )?should i (?:still )?(?:save|set aside)(?: per (?:budget )?period)?)$/;
  // For the local classification only, detect amounts with a plausible form
  // but do not accept ambiguous phrasing or recurring deposits.
  const orphanDollar = /^(?:(?:and )?(?:(?:what|how) about|what if i (?:pay|paid|put|add|added|use|used|did)|(?:could|can) i (?:do|try|pay|put|add|use)|try|use|make it) \$\s*[\d.,]+(?: (?:extra|more))?(?: instead)?|\$\s*[\d.,]+ instead)$/;
  const MAX_EXTRA = (MAX_EXTRA_CENTS / 100);

  function localReferential(text) {
    const raw = typeof text === "string" && text.trim();
    if (!raw || raw.length > MAX_SHORT) return null;
    const q = classify(raw);
    if (orphanDollar.test(q)) return "debt";
    return goalPhrases.test(q) ? "goal" : null;
  }
  const validId = v => typeof v === "string" && /^[A-Za-z0-9_:-]{1,96}$/.test(v);
  function local(text, prior, scope) {
    const question = clean(text, MAX_SHORT, true);
    if (!question || !clean(prior?.question, MAX_SEND, true) || !sameScope(prior,scope)) return null;
    const topic = localReferential(question);
    const q = classify(question);
    if (topic === "debt" && prior.topic === "debt" && validId(prior.loanId)) {
      const match = dollarPhrases.map(pattern => pattern.exec(q)).find(Boolean);
      if (!match) return null;
      const dollars = Number(match[1].replace(/,/g,""));
      const cents = Number((match[2] ?? "").padEnd(2,"0"));
      if (!Number.isSafeInteger(dollars) || dollars > MAX_EXTRA || dollars*100+cents < 1
        || dollars*100+cents > MAX_EXTRA_CENTS) return null;
      const extra = cents ? dollars + "." + String(cents).padStart(2,"0") : String(dollars);
      return {question,topic,loanId:prior.loanId,extra,reuse:"Uses the loan from your previous question on this device."};
    }
    if (topic === "goal" && prior.topic === "goal" && validId(prior.goalId)) {
      return {question,topic,goalId:prior.goalId,reuse:"Uses the goal from your previous question on this device."};
    }
    return null;
  }

  return Object.freeze({help,local,referential,localReferential,validHelpAnchor,MAX_SEND});
});
