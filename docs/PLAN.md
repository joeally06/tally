# Self-hosting plan

## 1. Self-contained server (built)
- One Node server serves `web/` and runs `backend/worker.mjs` on PostgreSQL.
  `server/schema.sql` was reconstructed from the worker's queries, so it may
  differ from the original database.
- Google sign-in with an allow list and an admin page. Every page and API call
  needs a session, apart from the sign-in page and its files.
- Ask Tally's AI answers come from an Ollama server. It opens from a round button
  on every personal budget screen, sends right away and has no daily limit.
- Home shows one pay period: what is left, a checklist of what is due or a
  timeline, and + Add. The whole-year cards are in Reports.
- Four tabs. Bills & pay is one list of sections, including one-time costs;
  Goals & debt switches between the two, with forms closed until you add one.
- Daily database dumps with a tested restore.
- Budgets, What-Ifs, spending history and the welcome name follow the Google
  account (`server/account-data.mjs`, `web/account-sync.js`), with offline copies.
- `setup.sh` installs, starts and checks all of it on Ubuntu, and can create the
  Cloudflare tunnel.
- Rate limits are in memory, with chosen numbers. The originals are unknown.
- The old SQLite database (`data/`, or the `tally-data` volume) is no longer
  read. It held no records when this changed.

## 2. Still to check on the live site
- Run `setup.sh` on the real Ubuntu server, and check Tally returns after a reboot.
- Create the Google OAuth client and set the Ollama address.
- On an iPhone: Google sign-in from the Home Screen app (the riskiest step), the
  icon and manifest, offline use, an expired session, and reminders.
- Ask Tally with the real Ollama model.

## 3. Real data
- Copy backups off the machine.
- Move budgets from the old address with a backup file. What-If and spending
  history at the old address need the separate transfer feature.
- Keep a copy of `.env` (it holds `TALLY_DATA_KEY`) away from the backups.

## 4. Later
- Windows app: new address, sign-in support and its own update signing key.
