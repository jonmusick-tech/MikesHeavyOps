# HeavyOps

Unofficial HCSS-style civil construction suite. HeavyOps is a client-side Vite + React app inspired by HeavyBid, HeavyJob, Resource Planner, Equipment360, and HeavyJob Safety. It is not affiliated with Heavy Construction Systems Specialists, LLC.

**Live app:** [https://jonmusick-tech.github.io/MikesHeavyOps/](https://jonmusick-tech.github.io/MikesHeavyOps/)

## Modules

- **HeavyBid** — create, edit, duplicate, and delete estimates; bid items and activities with production rates; Rate Book resource assignments; live bid math; convert a won bid to an active job; CSV and print/PDF bid sheet
- **HeavyJob** — jobs and cost codes, daily time cards, production history, daily diary, T&M tickets, and change orders with live job-cost rollups
- **Resource Planner** — daily/weekly crew and equipment dispatch, conflict detection, copy previous day, and filters
- **Equipment360** — fleet units, meter readings, fuel, PM, and work orders
- **Safety** — JHAs, pre-trip inspections that can open work orders, toolbox talks, and incident / near-miss reports
- **Rate Book** — employees, labor classes, equipment classes, materials, and subcontractors
- **AI Copilot** — live bid, job-cost, dispatch, and fleet diagnostics plus grounded Q&A (local rules engine; cloud LLM ready)
- **Admin & Accounts** — users and roles, company profile, module catalog, auth/sync readiness, and backups
- **Data Tools** — JSON backup/restore, module CSVs, blank workspace, and demo reset

Sample jobs are Arizona heavy-civil / DOT work. All data stays in the browser (`localStorage`); there is no backend.

## Repository layout

- `/` — production static build served by GitHub Pages from `main` root (`index.html`, `assets/`, `.nojekyll`)
- `app-src/` — full Vite + React + TypeScript + Tailwind source

## Run locally

```bash
cd app-src
npm install
npm run dev
```

Production build uses `base: './'` so the same files work from a GitHub Pages project path.

## GitHub Pages

This repository is set up for simple branch deployment: GitHub Pages serves `main` from `/ (root)`. After merge, enable Pages with **Deploy from a branch** → `main` / `/ (root)`.
