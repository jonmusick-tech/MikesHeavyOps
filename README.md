# HeavyOps

Unofficial HCSS-style civil construction suite demo. HeavyOps is a client-side Vite + React app inspired by HeavyBid, HeavyJob, Resource Planner, Equipment360, and HeavyJob Safety. It is not affiliated with Heavy Construction Systems Specialists, LLC.

**Live demo:** [https://jonmusick-tech.github.io/MikesHeavyOps/](https://jonmusick-tech.github.io/MikesHeavyOps/)

## Modules

- **HeavyBid** — estimate entry, bid summary, markup, and push-to-job
- **HeavyJob** — job costing, foreman timecards, production history, and change orders
- **Resource Planner** — weekly crew and equipment dispatch
- **Equipment360** — fleet hour meters, PM, pre-trip, and shop work orders
- **Safety** — JHAs, toolbox talks, sign-off counts, and incident-free days

Demo jobs are Arizona heavy-civil / DOT work. All data stays in the browser (`localStorage`); there is no backend.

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
