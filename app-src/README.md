# HeavyOps web app

Vite, React, and TypeScript. Runs as a static site with no backend, or against the API in `../backend`.

```bash
npm ci
npm run dev            # http://localhost:5173
npm test               # engine tests
npm run lint
npm run build          # typecheck, then dist/
npm run verify         # headless Chrome over dist/, served at /MikesHeavyOps/
npm run publish:pages  # build, then replace the GitHub Pages files at the repository root
```

`npm run verify` needs Chrome. Set `CHROME_PATH` if it is not in a usual place. Add `-- --shots <dir>` for screenshots or `-- --video <dir>` for recordings.

`scripts/verify-api.mjs` runs the same app against a live backend with several people signed in. Its header has the steps.

## Two modes, one build switch

| | `VITE_API_BASE_URL` empty | `VITE_API_BASE_URL` set |
|---|---|---|
| Sign-in | None. A role switcher | The backend |
| Data | This browser, one storage prefix per client | Postgres, per record |
| Speech | Web Speech API, typed notes, sample notes | Backend speech service |
| Reading a note | Local bilingual rules | Backend model, with the same rules as a check |
| Photos and video | IndexedDB on this device | Private object storage |
| Fleet GPS | Simulated | Simulated until a provider is connected |

The switch happens in `src/services/adapters/index.ts`. Screens only see the interfaces in `src/services/adapters/types.ts`.

## Layout

- `src/lib/` pure logic. `cascade.ts` projects the schedule, `opt/` holds the optimizers, `voice/` reads notes, `risk.ts`, `portfolio.ts`, `harness.ts`, `economics.ts`, `location.ts`, `rbac.ts`
- `src/config/` editable settings: `harness/*.json` for each role's AI pipeline and `pricing.json` for vendor prices
- `src/store/` state. Every write goes through `AppStore.tsx`, which checks permissions, blocks tagged-out machines, removes location when nobody is clocked in, and writes the audit log
- `src/modules/` screens
- `public/sw.js` offline shell. Pages load from the network first, so a new deployment is picked up right away

Files the backend shares are copied from here by `../backend/scripts/sync-shared.mjs`. Run `npm run sync:shared` in `backend/` after changing one.

## Things to know

- Role checks in the demo shape the app. They do not protect data from someone with browser developer tools. The backend enforces the same rules.
- Sample clients keep their dates centered on today, so the board is never stale.
- Data from the first release (`heavyops-v2` in local storage) moves into the first client on first load. The old key is left in place.
- Two tabs on the same client overwrite each other in demo mode.
