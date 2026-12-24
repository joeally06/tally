# Tally, self-hosted

The Tally 1.4 web app and its backend, running on your own machine.

## Run locally

Needs Node 24 or newer. There are no packages to install.

    npm start        # http://localhost:8787
    npm test

Or with Docker: `docker compose up --build`.

Data is stored in `data/` (Docker: the `tally-data` volume).

| Setting | Default | Meaning |
|---|---|---|
| `PUBLIC_ORIGIN` | `http://localhost:$PORT` | The exact address people use |
| `PORT`, `HOST` | `8787`, `127.0.0.1` | Where to listen |
| `DATA_DIR` | `./data` | Database folder |
| `TRUST_PROXY` | `false` | Believe `CF-Connecting-IP`; only behind Cloudflare Tunnel |

**Not ready for the internet yet.** There is no sign-in. See [docs/PLAN.md](docs/PLAN.md).
