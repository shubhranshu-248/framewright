# Framewright website

Static product site (plan card W1): home, download with the "Will it run on my PC?" check, privacy draft. Built with Astro; no cookies, no analytics, no third-party requests (fonts and images are served from the site itself).

```
pnpm --filter @framewright/site dev      # http://localhost:4321
pnpm --filter @framewright/site build    # static files in apps/site/dist
```

The latest build shown on the pages comes from `src/data/release.json`, which the release workflow will write. The compatibility check reuses the editor's tier rules from `apps/web/src/perf/tier.ts`.

Screenshots in `public/screens/` are taken from the editor itself.
