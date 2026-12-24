# CLAUDE.md
**Tally (self-hosted)**: a personal budgeting web app (installable on iPhone) and its backend, run on the owner's own machine. A copy of Tally 1.4, written by the owner's son, plus a small Node server, PostgreSQL and Google sign-in. Languages: plain JavaScript (ES modules on the server, classic scripts in the browser), SQL, HTML, CSS. No framework, no build step, one npm dependency (`postgres`). Runtime: Node 24, PostgreSQL 18.

## Commands

Test (also the final gate):
- `npm test`: server tests in `test/selfhost.test.mjs`, using throwaway databases. Start PostgreSQL first with `npm run test:db`; stop it with `docker stop tally-test-db`
- `node --check <file>`: syntax check for a touched `.js` / `.mjs` file

There is no build, lint, typecheck, preflight script, CI or Stop hook.

Run: `docker compose up --build` serves http://localhost:8787 and needs the user's go-ahead because it creates containers, images and volumes. `npm start` needs `DATABASE_URL` and the settings in `.env`.

The tests do not run the browser code. After changing `web/`, check the changed screen in a real browser with a fresh profile and made-up data, or say it was not checked.

## Repository

- Key directories:
  - `web/`: the browser app. `model.js` and `years.js` do the budget arithmetic
  - `backend/worker.mjs`: the API (encrypted sync, sharing, reminders, Ask Tally), written for Cloudflare Workers
  - `server/`: `server.mjs` (serves `web/`, runs the worker), `auth.mjs` and `google.mjs` (sign-in), `account-data.mjs` (what follows a person's account, locked with `TALLY_DATA_KEY`), `db.mjs` (stands in for Cloudflare's database), `ollama.mjs`, `schema.sql`
  - `docker/`: database setup and backup scripts
  - `setup.sh`: Ubuntu installer. Check with `bash -n` and ShellCheck (`koalaman/shellcheck` image); try it only in a throwaway container
  - `test/`; `docs/PLAN.md` (what is done and what comes next)
- Architecture: browser → `server/server.mjs` → session check → `backend/worker.mjs` → PostgreSQL. Do not add a framework or another dependency.
- Git: `main`; remote `github.com/joeally06/tally`, which was **public** when last checked (December 2026).
- OS: dev host is Windows. `.gitattributes` is `* -text`, so keep each file's existing line endings.
- Live data: the `tally-pg` volume and `backups/`. `data/` and the `tally-data` volume hold the old SQLite database.
- Sign-in: Google, with an allow list (`ADMIN_EMAILS` plus the `users` table), in `server/auth.mjs`. Everything except the few public files needs a session, also on localhost. Do not weaken that.

### Project-specific rules

- **`backend/worker.mjs` is mostly bundled, minified code** (line 1 is very long). Make small exact-string edits, do not reformat it, and check `git diff --word-diff`. Put new server behaviour in `server/` where possible.
- **Money is calculated in whole cents.** Keep it that way, and keep the arithmetic in `model.js` / `years.js`.
- **Do not hardcode addresses.** `web/index.html` uses `__TALLY_ORIGIN__`, filled in by the server from `PUBLIC_ORIGIN`.
- **Offline shell:** the server reads `web/` once at startup and builds `/phone-release.json` from those bytes, so restart after editing. Keep `web/` flat (no subfolders) with lowercase file names.
- **Schema:** `server/schema.sql` was reconstructed from the worker's queries. It only creates what is missing, so changing an existing table also needs a written upgrade step for existing databases.
- **Origins:** the worker only accepts `PUBLIC_ORIGIN` and the Windows app's loopback address. Any new API path must be added to `API` in `server/server.mjs`, and any new page to `PAGES`.
- **Privacy:** budgets are encrypted in the browser before sync; the server keeps each account's keys, locked with `TALLY_DATA_KEY`. Do not log request bodies, tokens or error messages that may contain them.
- **Env vars:** document any new one in `README.md`.
- **Tests:** new server behaviour gets a test in `test/selfhost.test.mjs`.
- **Docs:** keep `README.md` and `docs/PLAN.md` in step with behaviour.
- **Versions:** the release name and build number are in a `meta` tag in `web/index.html`. Change them only when the user asks for a release.
- **Commit scopes:** `web`, `backend`, `server`, `db`, `test`, `docker`, `docs`.

## Forbidden commands

Never run these.

### Universal (all repositories)

- `git add` (any form)
- `git commit` (any form, including `--amend`)
- `git push` (any form, including `--force`)
- `git stash` (any form, including `pop`, `apply`, `drop`)
- Any other git command that stages, commits, pushes, or stashes changes

What gets staged, committed, pushed, or stashed is the user's decision; the commit message at the end of every change is what the user runs. Read-only git (`status`, `log`, `diff`, `show`) is allowed.

### Project-specific

- Deleting, overwriting or moving `data/`, `backups/`, or the `tally-data` or `tally-pg` volumes (including `docker compose down -v`): they hold real budgets and the reminder signing key. Ask the user.
- Printing, committing or pasting secrets: `.env`, anything in `data/`, private keys, Cloudflare tokens. Use names only.
- Testing against the son's live services (`*.workers.dev`, `*.chatgpt.site`) or deploying to any Cloudflare account. Ask the user.
- `git reset`, `git checkout`, `git restore`, `git clean`: they discard uncommitted work. Use `git diff` and `git status`.
- Editing the original handoff folder `C:\Tally`: it is the son's work, read-only for reference.

## How to work

### Task size

State the tier in one line before starting.

- **Tier 1 — ask or explore** (questions, reading code, anything that changes no files): just answer. No commit message.
- **Tier 2 — standard change** (bug fix, small feature, config or docs change, tests; a few files, no new dependency, no change to a public interface, schema, or Docker/deploy config): research → brief plan in chat (goal, assumptions, docs consulted, steps with how each is verified) → implement → verify → commit message.
- **Tier 3 — major change** (new dependency; many files or modules; public interface or database schema; security-sensitive code; Docker, tunnel, or deploy config; hard to reverse): in plan mode: research → full plan (including docs consulted) → **wait for approval** (the user approving the plan) → implement → verify → independent review → final gate → commit message.

If a task fits two tiers, use the larger. If a Tier 2 task grows, stop, say so, and continue as Tier 3. The user can ask for more or less process ("just do it", "full process"); verification, forbidden commands, and the commit message still apply.

Plan mode: for Tier 3, and before any new feature or design decision with real tradeoffs, enter plan mode yourself if you can; otherwise ask the user to switch (Shift+Tab) before planning. With the `opusplan` model setting, planning then runs on Opus and implementation on Sonnet.

### Principles

1. **Think before coding.** State your assumptions. If a request has several valid readings, present them or ask; never pick one silently. If a simpler approach exists, say so.
2. **Simplicity first.** Write the minimum code that solves the problem: no extra features, no abstractions for single-use code, no unrequested configurability, no handling for cases that cannot happen. If 200 lines could be 50, rewrite it.
3. **Surgical changes.** Every changed line must trace to the request. Do not refactor or tidy adjacent code; match the existing style. Remove only the imports, variables, and functions your change orphaned. Mention unrelated dead code instead of deleting it.
4. **Goal-driven.** Turn the task into a check you can run before you start: bug fix → a failing test first, then make it pass; new behaviour → tests for it; refactor → tests pass before and after. For multi-step work, list the steps with "→ verify: …" for each.

### Done means verified

- Do not call work finished until the tests have actually run and you have reported the real output. Never write "passes" for something you did not run.
- After a scripted or multi-file edit, confirm it applied (`git diff`) before running checks. Formatters can change lines between your edit and the check.
- Final gate: `npm test` must exit 0. A failure means the work is not finished.
- Mechanical bugs in tooling or scripts that block a check (a shell error, a typo, a broken path) are fixed without asking, reported in one line, and listed in the commit message. Anything that changes behaviour still needs the user.
- If your first attempt at a bug fix fails, stop and re-plan before the next attempt (plan mode for Tier 3, a revised plan in chat for Tier 2). Do not stack more edits on an approach that did not work.
- Do not create spec, plan, or review files in the repository unless asked.

### Review findings

- Tier 3: before the final gate, have an independent reviewer (a `reviewer` subagent, or the sol loop when the user asks for it) review the diff. Give it the approved plan and the changed files, not your conclusions. If it is unavailable, review `git diff` yourself and say it was a self-review.
- Fix every in-scope finding, CRITICAL or RECOMMENDED, without asking. Then re-run the checks and the review. Repeat until the review has nothing left that needs a code change.
- Ask the user before fixing a finding only if the fix would change behaviour the user specified, add or upgrade a dependency, touch state outside the repository, or go beyond the task's scope.
- After 3 fix cycles that still fail (a failed review or test run, fixed, failed again), STOP and report everything. Do not loop silently.
- Done means nothing in scope is left to fix. Do not end with "not implemented", "known issues", or "things I didn't touch" lists. Anything genuinely out of scope gets one line.

### Outside the repository

- Never change state outside the repository without asking: containers, volumes, database roles or passwords, images, installed packages, system or user configuration. Reading it is fine.
- If the harness or a permission rule denies a command, do not work around it with another command. Say what was denied and ask.

### Do not guess state

Before saying what is committed, pushed, or up to date, check: `git status`; `git log --oneline origin/$(git branch --show-current)..HEAD` (empty output means fully pushed); `stat <lockfile>`. Never tell the user to push, commit, or update without checking first.

### Research before changing

For Tier 2 and Tier 3, research comes before the plan, and the plan shows what you found.

1. **Read the code first.** Read the files you will change and the nearest existing code that does something similar. Reuse its patterns and helpers.
2. **Check current docs for every external library, framework, CLI, or API the change uses or touches, including ones already in the lock file.** Look up the version in use (the manifest or lock file says which). Use the Context7 MCP if available (resolve the library, then query its docs); otherwise the official documentation. Do not rely on memory for signatures, options, flags, or default behaviour. When a failure involves a library, search its docs and issue tracker for the error before choosing a fix. You may hand lookups to the `docs` subagent (if present); it returns quoted excerpts with source and version. Check the excerpt supports its answer before relying on it.
3. **Tier 3 only:** for any dependency being added or upgraded, also read its release notes or changelog and check for deprecations and known advisories. When choosing between libraries, compare at least two.
4. **Show it.** The plan has a line `Docs consulted:` naming each source and what it settled. Write `Docs consulted: none needed — <reason>` only when the change uses no external library or API (pure internal logic, comments, docs, formatting). If a lookup fails or the docs contradict the code, say so and ask; do not guess.

### Communication

- Lead with the answer or result. Use short sentences and plain words.
- Include only what the user needs: the result, what changed, what they must decide, and real check output. Do not restate the request, narrate your steps, or summarize what you just showed.
- Prefer plain wording to jargon and abbreviations. If a technical term is needed, explain it once.
- Use a list only for three or more parallel items. No headings in short replies.
- This does not shorten required content: the plan, the `Docs consulted:` line, failure output, and the commit message stay complete.

### Commit message (final step of every change)

Every change that modifies files ends with a commit message, however small (a one-line typo fix included). It is the last thing in your reply. You never run `git commit`; the user does.

The user commits all changed files at once, so give exactly **one** commit message covering every uncommitted change in the working tree, including work from earlier tasks that has not been committed yet. Never split the work into several messages.

Format, ready to paste into `git commit`:

```
<type>(<scope>): <description — MAX 72 characters total>

<PARAGRAPH EXPLAINING WHAT CHANGED AND WHY>

Modified Files:
- path/to/file1
- path/to/file2
- path/to/file3

✔ Tests passed
✔ Review approved
```

Valid types: `feat`, `fix`, `chore`, `refactor`, `docs`, `test`, `perf`. Example first line: `fix(server): reject oversized sync uploads`

Inside the message: no "Commit Message" heading, no "Edited" summary, no diff statistics, nothing outside the template. List new files under Modified Files too.

Checkmark lines appear only for checks that actually ran and passed on the final code in this session; never include a line for a skipped check. `✔ Review approved` means the Tier 3 review returned PASS (write `✔ Review approved (self-review)` if no independent reviewer was used).

After the message, if every check that ran passed, add one line:
> All checks passed. Code is ready to push to GitHub.
