# AGENTS.md — taskwarrior-web

This file is guidance for agentic coding agents working in this repository.

## Project Overview

- Bun backend in `backend/` (CommonJS, `Bun.serve`):
  - `server.js`: env defaults, `createApp()` wiring, entry point.
  - `router.js` (Fetch router + req/res helpers; a thrown handler error becomes
    `500 { success: false, error }`, per-route `{ maxBodyBytes }`), `static.js` (serves `public/`),
    `taskwarrior.js` (execFile, `tokenizeShellArgs`, default taskrc),
    `settings-db.js` (SQLite open/migrate/seed), `app-settings.js` (schema for the
    `app_settings` key/value rows), `completion.js`,
    `sync.js` (serialized `task sync`: manual, debounced after mutations, periodic).
  - `routes/*.js`: one `registerXRoutes(app, ctx)` per API area (task, filters,
    settings, projects, completion, sync, taskrc).
- Static Vue 3 frontend in `public/` (no bundler; native ES modules):
  - `index.html` holds the in-DOM template; loads `vue.js` (global build) and
    `js/main.js` as `<script type="module">`.
  - `js/app.js` composes `js/features/*.js` (option fragments
    `createXFeature(services) -> { data, computed, watch, methods, mounted, beforeUnmount }`,
    merged by `js/lib/compose-features.js`; a name used twice across data/computed/methods
    throws, hooks run in feature order) and `js/components/*.js`. A feature owns its
    listeners and timers: register them in its `mounted`, clean up in its `beforeUnmount`.
  - `js/views/view-types.js`: registry of main view types (builtin, filter, search,
    planner, completed, project): title, query, loader, grouping (and where it is
    saved), identity (`same`), availability, URL.
  - `js/api/` (TaskApiClient: every backend call goes through it; methods never reject and
    resolve to `{ success: false, error }` on failure), `js/services/` (query/command),
    `js/lib/` (pure helpers).
  - `js/index.js` re-exports the public API used by tests.

## Extending

- New main view: add a definition to `js/views/view-types.js` (and its URL keys to
  `URL_KEYS`), a `selectX()` wrapper calling `selectView()`, and a sidebar entry in
  `js/lib/sidebar.js` (`NAV_ENTRIES`, icon, the key in `nav_order` and a `nav_x` flag in
  `backend/app-settings.js`, `selectNavView()`). Do not
  branch on `selectedView.type` for behavior; ask the registry (`viewTypeOf(view)`,
  `isViewActive(view)`). Only a panel that belongs to one view (search bar, completed
  stats) checks the type in the template.
- New app setting: add it to `backend/app-settings.js` (default, parse, serialize) and
  its default to `DEFAULT_APP_SETTINGS` in `js/features/settings.js` (and to the mock
  backend's settings), then a row in the settings page. The backend validates and
  always returns every key; `PUT /api/settings` accepts partial updates.
- New API route: `app.get|post|put|delete(pattern, handler, options?)` in a
  `routes/*.js` module; validate input with early `400` returns and let unexpected
  errors propagate to the router. Add the client method to `TaskApiClient`.
- Single-task commands: use `runTaskCommand(uuid, { run, status, success, failure })`
  (busy state, optimistic status, toasts, refresh) instead of hand-rolled flows.
- Planning flows (close the day, plan today, plan the week; `docs/planning-flows.md`):
  rules in `js/lib/planning-flows.js`, the step panel inside the planner, the hint
  banner and the Top 3 star in `js/features/planning-flows.js` + `<planning-flow-card>`;
  backlog cards get step actions through `<planner-task-card>`'s slot. The planner
  backlog filter is a Taskwarrior filter (`runBacklogFilter`, debounced). They read
  `status:pending`, `+WAITING` and today's completed tasks (`loadPlanningData`, also run
  by `refreshCurrentPanel`). Top 3 = `+next` on the plan day, at most 3 per day.
- Month calendar (`docs/calendar.md`): the planner's Month mode (Week | Month switch,
  `setPlannerMode`/`openPlanner` in `js/features/planner.js`; no sidebar entry of its own):
  `js/features/calendar.js` (view type `calendar`, mode `calendar`), pure logic in `js/lib/calendar.js` and `js/lib/recurrence.js`
  (interval parsing and previews for `recur` and `iter`). The Unplanned backlog is the
  shared `<planner-backlog>` component (planner and calendar).
- List rendering: `<task-card>` (main list), `<planner-task-card>`, `<project-tree-node>`;
  components read shared state through `$root`.
- Controls: choices with few options are a `.segmented` group of `aria-pressed` buttons;
  longer lists and action menus use `<dropdown-menu>` (v-model for a choice, `@select`
  for actions). No native `<select>`. Planner and calendar share the toolbar layout
  (`.view-toolbar`, `.view-options`); a toolbar choice is saved at once with
  `saveAppSetting(key, value)`.
- After any change to tasks call `refreshCurrentPanel()`; it keeps the list in place
  and refreshes the project counts.
- Bun tests live in `tests/`:
  - Backend: `tests/backend/*.test.js` (Bun Fetch harness).
  - UI: `tests/ui/*.test.js` (jsdom preload; `tests/setup.js` sets `globalThis.Vue`;
    mounts via `require('../../public/js/index.js')`).

## Agent Rules (Cursor/Copilot)

- No Cursor/Copilot rule files found (`.cursor/rules/`, `.cursorrules`, `.github/copilot-instructions.md` absent).

## Setup

- Install: `bun install` (postinstall copies Vue to `public/vue.js`).
- Run: `bun run start` (starts `bun backend/server.js`).
- Port: `3000` by default (override via `PORT`).

## Build / Lint / Test

### Build

- No build step (static frontend, no bundler); ensure deps installed: `bun install`.

### Lint

- No linter is configured; keep changes consistent with existing style.

### Test (Bun)

- Run all tests: `bun test --preload ./tests/setup.js`
- Run one file: `bun test --preload ./tests/setup.js tests/backend/server.test.js`
- Filter by name: `bun test --preload ./tests/setup.js --test-name-pattern "filters CRUD"`
- Watch: `bun test --watch --preload ./tests/setup.js`

### Docker (optional)

- Start: `docker compose up -d`  •  Logs: `docker compose logs -f`  •  Stop: `docker compose down`

## Runtime Configuration

Backend env vars used by `backend/server.js`:
- `PORT` (default `3000`), `TASK_TIMEOUT_MS` (default `60000`).
- `TASKDATA` (default `~/.task`), `TASKRC` (default `~/.taskrc`).
- `SETTINGS_DB` (default `${TASKDATA}/taskwarrior-web.sqlite`).

## Code Style Guidelines

### General

- Language: plain JavaScript (no TypeScript).
- Modules:
  - Backend uses CommonJS (`require`, `module.exports`) on Bun.
  - Frontend uses native ES modules (`import`/`export`) under `public/js/`;
    Bun tests `require()` them directly. Vue comes from `globalThis.Vue`.
- Indentation: 4 spaces.
- Quotes: single quotes for strings; use template literals for interpolation.
- Semicolons: used consistently.
- Trailing commas: used in multiline object/array literals.

### Imports / Requires

- Prefer `const X = require('pkg')` at the top of the file.
- In Node backend, prefer built-ins first, then third-party, then local:
  - built-in: `path`, `os`, `util`, `child_process`, `fs/promises`.
  - Bun built-ins: `bun:sqlite`, `Bun.serve`.
  - local: project modules.

### Naming

- Classes: `PascalCase` (e.g., `TaskApiClient`, `TaskQueryService`).
- Functions/vars: `camelCase` (e.g., `ensureTaskrcExists`).
- Constants: `UPPER_SNAKE_CASE` for module-level constants (e.g., `PORT`).
- Filenames:
  - Runtime JS: `.js`.
  - Bun tests: `.test.js`.

### Formatting Patterns to Follow

- Prefer early-return validation blocks for request input.
- Prefer small helper functions for repeated logic (e.g., token parsing,
  positive int parsing).
- Keep API JSON responses consistent:
  - success path: `{ success: true, ... }`
  - failure path: `{ success: false, error: <message> }`

### Types / Defensive Programming (JS)

- Validate external input aggressively:
  - `req.body` may be missing or wrong type.
  - `req.params` and `req.query` arrive as strings.
- Use `typeof x === 'string'` / `Array.isArray(x)` checks.
- When coercing to numbers:
  - Use `Number(...)` then `Number.isFinite(...)` / `Number.isSafeInteger(...)`.
- Optional chaining is used (`req.body?.name`, `task?.status`).

### Error Handling

Backend (`backend/routes/*.js`):
- Unexpected errors may propagate: the router answers `500 { success: false, error }`
  (Taskwarrior stderr when present). Use `try/catch` only for a different answer
  (e.g. `/api/task` reports exec failures as `success: false`, taskrc routes use text).
- Return appropriate status codes:
  - `400` for validation errors.
  - `404` for missing resources.
  - `500` for unexpected errors.
- Return error messages with `error.message` (or `error.stderr` when proxying
  task execution failures).

Frontend (`public/js/`):
- API layer (`TaskApiClient`) converts transport failures into
  `{ success: false, error: error.message }`.
- UI methods typically show a toast on error and keep UI state consistent.

### Security / Shell Execution

- Backend executes Taskwarrior via `execFile` (not `exec`) to prevent shell
  injection. Bun provides Node-compatible `child_process` APIs.
- Keep/extend this pattern when adding new task invocations.
- When supporting string commands, tokenize safely (see `tokenizeShellArgs`).

## Testing Conventions

- Backend tests:
  - Use `request(app)` from `tests/request.js` against the Fetch router returned by `createApp({...})`.
  - Prefer injecting `execTaskOverride` to avoid depending on a real `task`
    installation.
  - `createApp()` starts background sync timers; pass `sync: { auto: false }`
    (or fake `sync.timers`) and call `app.sync.stop()` so tests leave no timers.
  - Temporary directories use `fs.mkdtempSync(os.tmpdir())`.

- UI tests:
  - jsdom is set up by the `tests/setup.js` preload; fetch is faked by `tests/ui/mockBackend.js`.
  - One file per area (`views`, `planner`, `planning-flows`, `calendar`, `task-actions`, `task-modal`,
    `filters`, `settings-sync`, `shell`, `taskrc-colors`, `query-and-lib`); pure helpers get
    their own file.
  - Use `tests/ui/helpers.js`: `setupUiTest()` (fresh DOM/URL, fake timers, Berlin TZ,
    unmounts apps after each test), `mountWithBackend(backend)`, and `await settle(vm)`
    after every action: it waits until no mock request is in flight. Do not count ticks;
    `flushPromises(vm, n)` is only for asserting a state before a held request answers,
    `waitFor(vm, () => condition)` for waiting on a specific state.
  - Advance debounces and polling with `jest.advanceTimersByTime(ms)`.

## When Making Changes

- Prefer minimal, localized changes; update/add Bun tests when changing behavior.
- Don’t add new tooling (ESLint/Prettier/build pipeline) unless explicitly asked.
