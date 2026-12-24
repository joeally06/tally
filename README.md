# Tally, self-hosted

The Tally 1.4 web app and its backend on your own machine: PostgreSQL, Google
sign-in for the people you choose, and optional AI from your own Ollama server.

Outside your machine: Google (sign-in), Cloudflare if you use the tunnel (it
carries the traffic and can read it, though synced budgets are encrypted), and
Apple (iPhone notifications).

## Install on Ubuntu

On Ubuntu 22.04, 24.04, 26.04 or 26.10, as your normal user:

    git clone https://github.com/joeally06/tally.git
    cd tally
    bash setup.sh

The script installs Docker if needed, asks for your settings, checks the Google
client ID and secret with Google, creates the database passwords, starts Tally,
checks that it refuses visitors who are not signed in, and offers to run the
tests. Create the Google OAuth client first
(step 1 below); the script shows the redirect URI to add.

It asks how you will open Tally. Google refuses addresses such as
`http://192.168.1.20:8787`, so choose one of:

- **Local test:** on your PC, run `ssh -L 8787:localhost:8787 you@server`, leave
  it open and browse to <http://localhost:8787>. Stop any Tally on the PC first.
- **Your domain:** the script can
  [create the Cloudflare tunnel](#put-it-online-with-cloudflare-tunnel) for you.

To update, run `git pull && bash setup.sh` and keep your settings. The script
does not add you to the `docker` group, so use `sudo docker compose ...` for the
commands on this page.

## Set up by hand

You need Docker.

1. In [Google Cloud Console](https://console.cloud.google.com/), set up the
   sign-in screen with audience **External**, then create an OAuth client of type
   **Web application** with these authorized redirect URIs (use your domain):
   - `http://localhost:8787/auth/google/callback`
   - `https://your.domain/auth/google/callback`
2. Copy `.env.example` to `.env`. Set the two database passwords, the Google
   client ID and secret, and `ADMIN_EMAILS` (your Google address).
3. Run `docker compose up -d --build` and open <http://localhost:8787>.

Tally asks Google only for name and email address, so family members do not need
to be listed as test users in Google. If Google does block one, publish the app
on the same sign-in screen.

| Setting | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD`, `TALLY_DB_PASSWORD` | required | Database passwords, letters and digits only. Set before the first start |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | required | Your Google OAuth client |
| `ADMIN_EMAILS` | required | Comma-separated Google addresses that manage people |
| `PUBLIC_ORIGIN` | `http://localhost:8787` | The exact address people use. Must be https unless it is localhost |
| `OLLAMA_URL` | none | Your Ollama server, such as `http://192.168.1.50:11434`. Unset keeps AI off |
| `OLLAMA_MODEL` | `llama3.1:8b` | A model already pulled on that server |
| `TRUST_PROXY` | `false` | Believe `CF-Connecting-IP`; only behind Cloudflare Tunnel |
| `TUNNEL_TOKEN` | none | Used by the `cloudflared` container |
| `TALLY_PORT` | `8787` | Docker only: the port on this machine |
| `DATABASE_URL`, `PORT`, `HOST` | | Only when running without Docker (`npm ci`, then `npm start`) |

## People and sign-in

- Only addresses in `ADMIN_EMAILS`, or added on the admin page, can sign in.
  Open **Settings > Sync & Backups > Account and sign-out**.
- Removing someone or signing out their devices takes effect at once. It does not
  delete their encrypted backups or cancel reminders already set on their phone,
  and budgets saved on their device stay there.
- A sign-in ends after 30 minutes without use. Background sync does not count as
  use. Budgets on the device keep working; sync resumes after signing in again.
- Tally remembers which Google account first used an address. If someone's account
  was recreated with the same address, remove and add them again. For an admin,
  run `docker compose exec backup psql -h db -U tally -d tally -c "update users set google_sub=null where email='you@gmail.com'"`.
- Adding someone lets them use this server. To share a household budget, also
  send them a household invite from inside Tally.
- The whole server holds at most 20 synced budgets, 6 new ones a day.

## Put it online with Cloudflare Tunnel

The domain must be on Cloudflare. No Cloudflare Access application is needed:
Tally does its own sign-in, so finish the setup above **before** adding the route.

On Ubuntu, `bash setup.sh` does this: choose your domain, then **Create it for
me**. Open the link it shows on any device, sign in to Cloudflare and pick your
domain. The script creates the tunnel and the DNS record and saves the token. It
asks before replacing an existing DNS record and never deletes a tunnel. The
sign-in stays in `~/.cloudflared/cert.pem`; it can manage every tunnel in your
account, and Tally does not need it to run.

To do it by hand instead:

1. Add your domain's redirect URI to the Google client (step 1 above).
2. In the dashboard, **Networking > Tunnels:** create a tunnel and copy its token.
3. In `.env` set `PUBLIC_ORIGIN=https://your.domain`, `TRUST_PROXY=true` and
   `TUNNEL_TOKEN=...`, then run `docker compose --profile tunnel up -d --build`.
4. On the tunnel, add a published application route from your domain to
   `http://tally:8787`.

Then check, ideally on the iPhone first:

- A private window shows the Tally sign-in page.
- A Google account that is not listed is refused.
- Add to Home Screen, sign in from there, close and reopen, then open it in
  airplane mode.
- Encrypted sync turns on and a second browser can pair.

The address `http://localhost:8787` stops working for sign-in once
`PUBLIC_ORIGIN` is your domain.

## Backups

The `backup` container writes `backups/tally-YYYY-MM-DD.dump` daily, never over an
existing file, and keeps 14.
They are on the same machine, so copy them somewhere else too. To restore one:

    docker compose stop tally
    docker compose exec backup pg_restore -h db -U tally -d tally --clean --if-exists --single-transaction /backups/tally-YYYY-MM-DD.dump
    docker compose start tally

Synced budgets are encrypted with a key only your devices hold. A restore brings
back the data, not a lost pairing code.

## Test

Needs Node 24 and Docker.

    npm ci
    npm run test:db    # throwaway PostgreSQL on port 55432
    npm test
    docker stop tally-test-db
