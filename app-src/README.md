# HeavyOps — HCSS Construction Suite Demo

Interactive, client-side demo of an HCSS-style suite for heavy civil, earthmoving, utility, and DOT contractors. It is an unofficial educational clone inspired by HeavyBid, HeavyJob, Resource Planner, Equipment360, and HeavyJob Safety. It is not affiliated with Heavy Construction Systems Specialists, LLC.

The app is a static Vite + React + TypeScript site. All data lives in the browser (`localStorage`). There is no sign-in wall and no backend.

## Modules

- **HeavyBid Estimate Entry** — biditem tree, activity/crew/production, editable resource detail with live totals
- **Bid Summary & Markup** — direct cost buckets, bond/overhead/profit sliders, balanced vs unbalanced pricing, competitor spread, and **Push Estimate to HeavyJob**
- **HeavyJob Job Costing** — actual vs budget, earned value, projected cost-at-completion, variance charts
- **Foreman Timecard** — daily hours, equipment, and quantities that immediately update job cost and payroll CSV export
- **Production History** — estimated crew/rate vs field timecards
- **Change Orders / T&M** — Draft → Submitted → Approved, rolling into revised contract value
- **Resource Planner** — weekly crew and equipment dispatch with double-booking warnings
- **Fleet / Equipment360** — hour meters, PM, pre-trip, shop work orders
- **HeavyJob Safety** — JHA / toolbox talks, sign-off counts, incident-free days

Demo jobs are Arizona heavy-civil / DOT work: I-10 Tangerine Rd Interchange, Marana Storm Drain & Box Culvert Phase II, and Avra Valley 12" Water Main Extension.

## Run locally

```bash
npm install
npm run dev
```

## Production build

```bash
npm run build
```

`vite.config.ts` sets `base: './'` so `dist/` works from a GitHub Pages project subpath as well as from the site root. `public/.nojekyll` keeps Pages from ignoring asset folders.

## GitHub Pages

The published demo is served from the repository root on `main`: [https://jonmusick-tech.github.io/MikesHeavyOps/](https://jonmusick-tech.github.io/MikesHeavyOps/). Copy a production `dist/` build to the repo root (keep `.nojekyll`) and use GitHub Pages branch deployment from `main` `/ (root)`.
