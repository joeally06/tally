# Self-hosting plan

## 1. Run and test locally (this stage)
- One Node server serves `web/` and runs `backend/worker.mjs`.
- D1 is replaced by SQLite. `server/schema.sql` was reconstructed from the
  worker's queries, so it may differ from the original database.
- Rate limits are in memory, with chosen numbers. The originals are unknown.
- Ask Tally's cloud AI is off.

Check by hand: add a budget, reload, back up, turn on sync, pair a second
browser profile, share a view-only invite, reload while the server is stopped.

## 2. Domain and sign-in
- Cloudflare Tunnel to the server; no router ports opened.
- Cloudflare Access with an allow list of email addresses.
- The server verifies the `Cf-Access-Jwt-Assertion` token on every request.
- **Required change:** `web/cloud-core.js`, `web/ask-tally.js`, `web/alerts.js`
  and `web/offline-shell.js` must send cookies (several use
  `credentials: "omit"`), or Access will block them.
- Decide what happens when a session expires while the app is offline.
- Check the manifest and icon load when adding to the iPhone Home Screen.
- Set `TRUST_PROXY=true`.

## 3. Real data
- Database backups, and a tested restore.
- Test reminders on an actual iPhone.
- Move budgets from the old address. What-If and spending history need the
  separate transfer feature.

## 4. Later
- Ask Tally with a local or Cloudflare model.
- Windows app: new address, sign-in support and its own update signing key.
