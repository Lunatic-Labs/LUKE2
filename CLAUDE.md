# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev                       # dev server on 127.0.0.1:3000 (localhost only)
npm run build                     # next build (output: "standalone")
npm run lint                      # eslint
npm test                          # jest
npm run test:watch
npm run test:ci                   # --ci --coverage
npx jest path/to/file.test.ts     # single file
npx jest -t "test name substring" # single test by name
docker compose -f docker-compose.dev.yml up     # dev in a container, hot reload via bind mount
docker compose up --build                       # production image
sudo ./deploy/ubuntu/setup.sh          # Ubuntu kiosk appliance: build + install systemd services (run on the kiosk machine)
sudo ./deploy/ubuntu/setup.sh refresh  # rebuild + redeploy an existing kiosk install
```

For the Ubuntu boot-to-kiosk setup (systemd services, the cage Wayland kiosk compositor, no desktop/GDM), see [deploy/ubuntu/README.md](deploy/ubuntu/README.md).

`RAPIDAPI_KEY` is expected in `.env.local` (see `.env.local.example`) for any feature that calls the RapidAPI news endpoints — not currently wired into any route in this boilerplate state.

`CAMERA_DIR` (optional) sets where `app/api/photos` saves camera-scene photos; it defaults to `data/camera-pics` relative to the working directory, which is gitignored and mounted as the `camera-pics` volume in `docker-compose.yml`. The camera needs a secure context (https or localhost) for `getUserMedia`. A photo is saved only when the visitor taps upload on the snapshot preview card, and each upload carries a snapshot key (`x-photo-id`, `x-photo-taken-at`) so a repeat upload of the same snapshot isn't saved twice; see `features/scenes/camera/README.md`.

`OPTIONS_FILE` (optional) sets where this machine's `options.txt` is read from; it defaults to `data/options.txt` relative to the working directory, which is gitignored. It's read when the page is served, so one build can run on every kiosk, and a missing file means the defaults in `features/kiosk/options.ts`.

`VIDEOS_DIR` (optional) sets where `app/api/videos` lists the Video Player's videos and `app/api/videos/[name]` streams them from (with byte ranges, for seeking); it defaults to `public/videos`. The Ubuntu kiosk points it outside the release, at `~/luke2-data/videos`, so redeploys don't copy the videos. `features/scenes/video/video-store.ts` is server-only.

`TRIVIA_SCORES_DIR` (optional) sets where `app/api/scores` keeps the trivia leaderboard, a `scores.csv` table of `tag,score` rows; it defaults to `data/trivia-scores` and is mounted as the `trivia-scores` volume in `docker-compose.yml`. `features/scenes/trivia/score-store.ts` is server-only, like `camera/photo-store.ts`.

## Architecture

This is a Next.js (App Router) + React 19 + TypeScript (strict) + Tailwind v4 app hosting **L.U.K.E.** (Lipscomb University Kiosk Experience), ported from the Processing/Java sketch at https://github.com/Lunatic-Labs/Kiosk (`src/luke_java/`). The shell architecture is ported; most individual scenes are registered placeholders awaiting implementation.

The kiosk is one full-screen route that swaps scenes client-side, mirroring the original single-window sketch — not a route per scene. `features/kiosk/KioskShell` is the `DisplayManager.pde` equivalent: it owns the carousel, the idle clock (a session idle for 60s returns to the attract screen; scenes never advance on their own), and per-scene dwell logging.

To implement a scene, replace its component in `features/scenes/<name>/` and drop `placeholder: true` from its entry in `features/kiosk/registry.ts`. Doc comments in each file name the Processing source they came from.

Four top-level directories define the structure, each documented by its own README:

- [app/](app/) — routing and layout configuration only (pages, layouts, route handlers). Business logic should not live here.
- [components/](components/) — reusable design system / UI primitives, not feature-specific.
- [features/](features/) — business logic grouped by domain, meant to scale as feature areas are added.
- [hooks/](hooks/) — global custom React hooks shared across features.

`tsconfig.json` maps `@/*` to the repo root, and `jest.config.ts` mirrors that mapping for tests, so imports should use the `@/` alias rather than relative paths across these directories.

`next.config.ts` sets `output: "standalone"`, and the Dockerfile/docker-compose files build against that standalone output — keep them in sync if this setting changes.

## Testing

Jest is configured via `next/jest` (`jest.config.ts`) with `jest-environment-jsdom` as the default test environment and `@testing-library/jest-dom` matchers loaded in `jest.setup.ts`. Tests are matched under `__tests__/` or as `*.test.ts(x)` anywhere in the tree. A route handler or other server-only test needs a `@jest-environment node` docblock at the top of the file to override the default jsdom environment.

## Gotchas

`npm test` currently fails before running any test: Jest needs `ts-node` to load `jest.config.ts`, and `ts-node` isn't in `package.json`. Until it's added as a dev dependency, run tests with Node's type stripping instead: `NODE_OPTIONS=--experimental-strip-types npx jest` (the same arguments work for a single file or `-t`).

`react-hooks/refs` is enforced as an error: writing `ref.current` during render fails `npm run lint`. The "latest value" ref pattern must sync inside a `useEffect` — see `hooks/useIdleTimer.ts`.

Two ESLint configs have existed in this repo at different points: `eslint.config.mjs` (Next.js core-web-vitals + TypeScript config) is the one ESLint actually resolves. If an `eslint.config.mts` reappears, confirm it isn't a stray duplicate before editing it — verify with `npx eslint --debug <file>` and check which config file it reports loading.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
