# Framewright Console

Owner-only admin (plan card C1) on Cloudflare's free tier: a Worker with D1 and static assets, behind Cloudflare Access. It holds release and update-channel data and an audit log. It never sees user media, projects or file names, and the Editor works without it.

## What it does (C1)

- **Dashboard:** installer downloads per GitHub release, number of releases and live releases, recent changes.
- **Releases and update channels:** import a GitHub release by tag (the `*-setup.exe`, its updater `.sig`, size and SHA-256), move it between Nightly, Beta and Stable, set a staged rollout (0 to 100 %), pause or resume.
- **Update feeds:** `GET /feed/<nightly|beta|stable>.json` in the Tauri updater's static format; 204 when nothing is live. Each channel serves the newest live release on that channel or a more stable one. `framewright.rollout` is applied by the Editor against its own random bucket, so the server never learns who updated.
- **Audit log:** every change with who and when.
- **Access:** every `/api/` request must carry a valid Cloudflare Access JWT (RS256 signature, audience, issuer and expiry are checked in the Worker), and the email must be on `OWNER_EMAILS` (changes) or `MODERATOR_EMAILS` (read only for now).

Signing stays out of the Console: the release workflow signs installers with the updater key, and the Console only passes the signature on. A compromised Console cannot make the Editor install something unsigned.

## Platform modules (C2 to C5)

| Module | Owner | Moderator | Public endpoint (no sign-in) |
|---|---|---|---|
| Feature flags and kill switches | change | read | `GET /config/<channel>.json` (signed) |
| In-app messages | change | read | inside `/config/<channel>.json` |
| AI model registry (allowed licences only) | change | read | `GET /registry/models.json` (signed) |
| Asset catalogue (SFX, music, LUTs, templates) | change | read | `GET /registry/assets.json` (signed) |
| Reviews and showcase | moderate | moderate | `POST /api/public/submissions`, approved ones in `GET /site/content.json` |
| Contact inbox | read, done, delete | same | `POST /api/public/contact` |
| Website text (announcement, extra questions) | change | change | inside `GET /site/content.json` |
| Crash reports (opt-in, grouped by signature) | mark fixed / ignored | read | `POST /api/public/crash` |
| Usage counts (opt-in, daily totals) | read | read | `POST /api/public/usage` |

- Nothing stored identifies a person: no IP addresses (rate limits use a salted hash that changes daily), no install ids. Crash text is scrubbed of paths, file URLs, emails and long numbers on arrival.
- A daily cron deletes crash groups and counters after 90 days and contact messages after a year.
- Config and registry feeds are signed with Ed25519 when the `CONFIG_SIGNING_KEY` secret is set (`node apps/console/scripts/config-key.mjs` makes a pair). The Editor ignores unsigned feeds and uses its built-in defaults.
- Public POSTs accept CORS only from `ALLOWED_ORIGINS` (the website and the web editor).

## Develop

```
pnpm --filter @framewright/console dev:local   # http://localhost:8788, signed in as owner, with example data
```

The local server runs the real Worker code on an in-memory SQLite database (`scripts/dev-local.mjs`; add `--moderator` to see the moderator view). Nothing it does reaches Cloudflare or GitHub. Set `CONFIG_SIGNING_KEY` (from `scripts/config-key.mjs`) to sign the feeds as the deployed Worker does, and `ALLOWED_ORIGINS` (comma separated) to let a local editor build send reports to it.

```
pnpm --filter @framewright/console test        # handlers on SQLite, Access checks with real RS256 tokens
pnpm --filter @framewright/console typecheck
```

## Deploy (owner steps, free tier)

1. In the Cloudflare dashboard, create a D1 database named `framewright-console` and put its id in `wrangler.toml`.
2. `npx wrangler d1 migrations apply framewright-console --remote`
3. Zero Trust > Access > Applications: add a self-hosted app for `console.framewright.shubhranshusahu.in` with a policy that allows only your email (and a second factor). Copy the team domain and the application's audience tag into `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`.
4. Set `OWNER_EMAILS` to your email, then `npx wrangler deploy` and add the custom domain to the Worker.
5. Leave `/feed/*`, `/config/*`, `/registry/*`, `/site/*` and `/api/public/*` reachable without Access (bypass rules for those paths), because installed apps, the website build and website visitors use them.
6. `npx wrangler secret put CONFIG_SIGNING_KEY` and `npx wrangler secret put RATE_SALT`; set `ALLOWED_ORIGINS` to the website and web editor addresses.
