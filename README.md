# HeavyOps

Software that keeps heavy civil jobs under budget. Crews talk to it in English or Spanish, the schedule recalculates when something slips, and every hour lost or saved is priced.

**Live demo:** [https://jonmusick-tech.github.io/MikesHeavyOps/](https://jonmusick-tech.github.io/MikesHeavyOps/). No login, no API key, nothing to install. Sample data only.

Not affiliated with Heavy Construction Systems Specialists, LLC.

## What is in it

**For each role**
- **Day Worker:** My Day in English or Spanish, with start time, tasks, gear, safety talk, clock-in, and time sign-off
- **Site Boss:** Daily Huddle that recalculates every crew when one task slips, a seven-day board, and tomorrow's sheets written in each person's language
- **Superintendent:** 30-day lookahead with drag to re-sequence, equipment contention, and readiness gates
- **Project Manager:** forecast profit, profit at risk, unbilled changes with voice evidence, and savings waiting for a decision
- **Admin:** client instances, permissions, location policy, audit log, snapshots, unit economics, and AI harness settings

**For everyone**
- **Voice capture** that keeps the exact words, flags likely mishearings ("clutch" for "caliche", 15 for 50), asks before it guesses, and posts only what a person approves
- **Quality flags** anyone can raise on any task, with an owner and a clock
- **Photo, video, and PDF evidence** with a SHA-256 hash and time

**Optimizers that show their math:** machine fit, pipe and rebar cuts, weather and cure windows, overtime and crew load, idle fuel, haul tickets, and a scored risk radar

**The original suite:** estimating, job costing, timecards, diary, T&M, change orders, dispatch, fleet, safety, rate book, and exports

## Repository

| Path | What it is |
|---|---|
| `/` (`index.html`, `assets/`, `sw.js`) | Built site that GitHub Pages serves from `main` |
| `app-src/` | Web app source. See [app-src/README.md](app-src/README.md) |
| `backend/` | API for paying clients: Postgres row-level security, auth, AI gateway, spend caps. See [backend/README.md](backend/README.md) and [backend/DEPLOY.md](backend/DEPLOY.md) |

The public site never needs the backend. To publish a change, run `npm run publish:pages` in `app-src/` and commit the result.

## What is real in the demo

Real: the optimizer math, schedule cascade, live Open-Meteo forecast, browser speech recognition, device location at clock-in, file hashing, and offline use.

Simulated or local: fleet GPS is generated, notes are read by rules instead of a language model, and all data stays in your browser. Wage rates, production factors, risk odds, and savings are planning values, not anyone's history.
