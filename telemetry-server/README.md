# Coopanion telemetry server (`server.mjs`, `stats.mjs`)

Receives the app's anonymous usage statistics. The client is the desktop pet's `src/companion/telemetry.ts` (`packages/cortico-world-desktop-pet`); every field is listed in [docs/TELEMETRY.md](../docs/TELEMETRY.md). Two files (`server.mjs`, and `stats.mjs` for the summary, run in a worker thread), Node's built-in SQLite, no dependencies. Client IP addresses are used only for rate limiting in memory and are never stored.

## Run

```bash
mkdir -p data && chown 1000:1000 data
echo "STATS_TOKEN=$(openssl rand -hex 24)" > .env && chmod 600 .env
docker compose --env-file .env up -d --build
```

It listens on `127.0.0.1:8790`; put an HTTPS reverse proxy in front (the production one is Caddy on `survey.palailab.org`). The rate limit counts per address, an IPv6 address per /64, and takes the address from the last `X-Forwarded-For` entry, the one the proxy writes; behind a CDN that entry is the CDN's, and the server has to read the CDN's client header instead. Reports must be sent as `application/json`.

## Summary

```bash
curl -s -H "Authorization: Bearer $STATS_TOKEN" https://survey.palailab.org/v1/stats
```

Installs, installs active (with something done with Coo) in the last 1/7/30 days, new installs and daily actives per day, retention on day 1/7/30 by first date (both "did something" and "opened"), sources, versions, platforms, models, model failures by HTTP status (`failures`), crashes grouped by source, error, code, top frame and exit code (`crashes`) and extensions. In `models`, an endpoint that is not one of the built-in services shows as `custom-remote via <module>` or `custom-local via <module>` (e.g. `custom-remote via coo`: the Coo provider module pointed at an address outside its vendor list), with model `custom`. For anything else, query `data/telemetry.sqlite` directly: `installs`, `events` (one row per event, the raw event in `data`) and `days` (one row per install and local date, the raw record in `data`), and `day_models` / `day_extensions` (each day record's `models` and `extensions` entries, one row apiece, rewritten with the record).
