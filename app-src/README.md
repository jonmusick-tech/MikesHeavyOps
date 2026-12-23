# HeavyOps — HCSS Construction Suite

Client-side HCSS-style suite for heavy civil, earthmoving, utility, and DOT contractors. Unofficial and not affiliated with Heavy Construction Systems Specialists, LLC.

The app is a static Vite + React + TypeScript site. All data lives in the browser (`localStorage`). There is no sign-in wall and no backend.

## Modules

- **HeavyBid Estimate Entry** — estimate CRUD, bid item tree, activities, production rates, Rate Book resources, live totals
- **Bid Summary & Markup** — overhead, bond, tax, profit, CSV export, print/PDF bid sheet, and **Convert Won Bid → Active Job**
- **HeavyJob Job Costing** — jobs, cost codes, actual vs budget, projected cost at completion, profit variance
- **Foreman Timecard** — create/edit/delete daily cards with crew lines; posting recalculates job cost
- **Daily Diary / T&M** — field notes and extra-work tickets with live totals and CSV/print
- **Production History** — estimated vs actual production from time cards
- **Change Orders** — draft, submit, approve, edit, and delete
- **Resource Planner** — dispatch assignments, double-booking warnings, copy previous day
- **Fleet / Equipment360** — units, meters, fuel, work orders, PM closeout
- **Safety** — JHA, inspections, toolbox talks, incidents; failed inspections can open work orders
- **Rate Book** — company rates used by estimates and time cards
- **AI Copilot** — deterministic diagnostics and Q&A over live workspace data
- **Admin & Accounts** — users, roles, company profile, module catalog, and backups
- **Data Tools** — JSON backup, CSV exports, blank workspace, demo reset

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

The published app is served from the repository root on `main`: [https://jonmusick-tech.github.io/MikesHeavyOps/](https://jonmusick-tech.github.io/MikesHeavyOps/). Copy a production `dist/` build to the repo root (keep `.nojekyll`) and use GitHub Pages branch deployment from `main` `/ (root)`.
