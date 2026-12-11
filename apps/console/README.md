# Framewright Console

Owner-only admin (plan card C1) on Cloudflare's free tier: a Worker with D1 and static assets, behind Cloudflare Access. It holds release and update-channel data and an audit log. It never sees user media, projects or file names, and the Editor works without it.

## What it does (C1)

- **Dashboard:** installer downloads per GitHub release, number of releases and live releases, recent changes.
- **Releases and update channels:** import a GitHub release by tag (the `*-setup.exe`, its updater `.sig`, size and SHA-256), move it between Nightly, Beta and Stable, set a staged rollout (0 to 100 %), pause or resume.
- **Update feeds:** `GET /feed/<nightly|beta|stable>.json` in the Tauri updater's static format; 204 when nothing is live. Each channel serves the newest live release on that channel or a more stable one. `framewright.rollout` is applied by the Editor against its own random bucket, so the server never learns who updated.
- **Audit log:** every change with who and when.
- **Access:** every `/api/` request must carry a valid Cloudflare Access JWT (RS256 signature, audience, issuer and expiry are checked in the Worker), and the email must be on `OWNER_EMAILS` (changes) or `MODERATOR_EMAILS` (read only for now).

Signing stays out of the Console: the release workflow signs installers with the updater key, and the Console only passes the signature on. A compromised Console cannot make the Editor install something unsigned.

## Develop

```
pnpm --filter @framewright/console test        # handlers on SQLite, Access checks with real RS256 tokens
pnpm --filter @framewright/console typecheck
```

## Deploy (owner steps, free tier)

1. In the Cloudflare dashboard, create a D1 database named `framewright-console` and put its id in `wrangler.toml`.
2. `npx wrangler d1 migrations apply framewright-console --remote`
3. Zero Trust > Access > Applications: add a self-hosted app for `console.framewright.shubhranshusahu.in` with a policy that allows only your email (and a second factor). Copy the team domain and the application's audience tag into `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`.
4. Set `OWNER_EMAILS` to your email, then `npx wrangler deploy` and add the custom domain to the Worker.
5. Leave `/feed/*` reachable without Access (an Access bypass rule for that path), because installed apps read it.
