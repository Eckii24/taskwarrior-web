# taskwarrior-web
Web Interface for Task Warrior

A simple web interface that wraps the taskwarrior CLI, allowing you to manage your tasks through a browser while maintaining full CLI syntax compatibility.

## Features

- ✅ **Taskwarrior Backend**: Secure command endpoint plus filter, settings, completion, and taskrc APIs
- ✅ **Vue.js Frontend**: Modern reactive UI with CQRS architecture
- ✅ **CQRS Pattern**: Separate query (read) and command (write) services
- ✅ **Add tasks with CLI syntax**: Full support for taskwarrior's powerful command syntax
- ✅ **Edit tasks with CLI syntax**: Modify tasks using the same syntax as the command line
- ✅ **Custom report commands**: Execute any taskwarrior report command (list, next, pending, all, etc.)
- ✅ **Task management**: View, add, edit, complete, and delete tasks
- ✅ **Execute custom commands**: Advanced users can execute any taskwarrior command directly
- ✅ **Automatic sync**: TaskChampion sync after changes, every 15 minutes, and on demand

## Architecture

### Backend (Simplified)
- **Command Endpoint**: `POST /api/task` accepts Taskwarrior command arguments
- **Direct CLI Execution**: Uses `execFile()` for secure command execution
- **Taskwarrior as Source of Truth**: Tasks remain managed by the Taskwarrior CLI and taskrc

### Frontend (Vue.js + CQRS)
- **TaskQueryService**: Handles read operations (queries)
- **TaskCommandService**: Handles write operations (commands)
- **TaskApiClient**: Single point of communication with backend
- **Reactive UI**: Vue.js 3 Composition API

## Prerequisites

### Option 1: Docker (Recommended)
- Docker
- Docker Compose


### Option 2: Local Installation
- [Taskwarrior](https://taskwarrior.org/) installed on your system
- [Bun](https://bun.sh/) (v1.3 or higher)

### Installing Taskwarrior (Local Installation Only)

**Ubuntu/Debian:**
```bash
sudo apt-get install taskwarrior
```

**macOS:**
```bash
brew install task
```

**Other systems:** See [Taskwarrior installation guide](https://taskwarrior.org/download/)

## Installation

### Using Docker (Recommended)

1. Clone the repository:
```bash
git clone https://github.com/Eckii24/taskwarrior-web.git
cd taskwarrior-web
```

2. Start with Docker Compose:
```bash
docker compose up -d
```

3. Access the application:
- Web Interface: http://localhost:3000
- Sync Server: http://localhost:8080


### Local Installation

1. Clone the repository:
```bash
git clone https://github.com/Eckii24/taskwarrior-web.git
cd taskwarrior-web
```

2. Install dependencies:
```bash
bun install
```

## Usage

### Docker

```bash
# Start services
docker compose up -d

# View logs
docker compose logs -f

# Stop services
docker compose down
```

### Local Installation

1. Start the server:
```bash
bun run start
```

2. Open your browser and navigate to:
```
http://localhost:3000
```

## Interface Guide

### Adding Tasks

Use the "Add Task" section with full taskwarrior CLI syntax:

```
Buy milk project:groceries +shopping due:tomorrow
Write report project:work priority:H due:friday
Call dentist +phone +urgent
```

**Repeat** creates a Taskwarrior 3.6 iterative task. Set a due, scheduled or
wait date and choose Fixed (default), Fixed+ (skip missed intervals) or Chained
(count from completion). Editing a legacy `recur` series keeps its original format.

### Viewing Tasks

Drag a task from the list onto a project in the sidebar to change its project.

Select a view/report to view your tasks:
- **next**: Next tasks (Taskwarrior report)
- **today**: Tasks due today (Taskwarrior report)
- **all**: All tasks (Taskwarrior report)

Or enter a filter/report expression.

Rules:
- If the **last token** matches a Taskwarrior report name (from `/api/reports`), it runs: `task <filters...> export <report>`
- Otherwise it runs: `task <filter> export` (or `task export` when empty)

### Editing Tasks

Click the "Edit" button on any task and use CLI syntax:
- `priority:H` - Set high priority
- `project:work due:tomorrow` - Change project and due date
- `+urgent` - Add tag
- `-shopping` - Remove tag
- `New description text` - Change description

An open task is in the URL (`?task=<uuid>`), so it can be linked to; opening
such a link opens the task. The "Added task" and "Updated task" messages have an
**Open** link to the task.

### Quick date buttons

Every date picker starts with three quick buttons (default: Today, Tomorrow,
Next week). Set their label and value under Settings → Dates. The value is a
Taskwarrior date expression; `{field}` stands for the task's current date of the
field being changed:

- `fri`, `eom`, `today+3d` - absolute dates
- `{field}+1d`, `{field}+1w` - move the current date one day / week later
  (`due:due+1d`); a task without that date counts from today

Buttons with the values `today`, `tomorrow` and `sonw` keep their icons, others
show their label.

### Planning flows

Three guided flows help to plan with Taskwarrior's own data (details:
`docs/planning-flows.md`):

- **Close day** (evening): what got done, decide each task still open, pick
  tomorrow's Top 3.
- **Plan today** (fallback when the evening was skipped): overdue tasks, clean
  up `+next`, pick today's Top 3.
- **Plan week**: overdue, someday and resurfaced tasks, give unplanned tasks a
  day of the week, review tasks postponed 5 times or more.

The Top 3 of a day are the tasks tagged `+next` and scheduled that day, at most
three per day. Someday means `wait:someday` (plan date and `+next` removed).
A flow runs inside the planner: a step panel above the day columns, while the
Unplanned backlog below offers the step's actions (day buttons, Someday and
Keep while distributing the week; "Plan today/tomorrow" while picking a Top 3).
The star on a planner card adds or removes it from its day's Top 3; day headers
show `★ 2/3`.

The backlog filter is a Taskwarrior filter (like the search, with the same
completion), e.g. `+phone due.before:eow`. "Projects" narrows it with a project
tree, "By project" groups it into collapsible projects.

Start a flow from the planner header or from the hint banner, which asks to
plan the week (from a weekday), close the day (from a time, until tomorrow has
a Top 3) or plan today (when something is overdue or today has no Top 3).
Both are set under Settings → Planning.

### Calendar

The month calendar (Planner → Month) shows
per day the tasks of the chosen date types: scheduled, due, wait, completed, and
computed previews of repeating tasks (`recur` templates and Taskwarrior 3.6
`iter` tasks). Each day shows colored counts per type and its first tasks; click
a day for its full list. Drag a task onto a day or its open list
(from the month, the day list or
the Unplanned backlog below) to set the dates chosen under "Move sets"
(default: scheduled). Both choices are saved as app settings. Details:
`docs/calendar.md`.

### Postponed counter (Taskwarrior hook)

`hooks/on-modify-postponed.py` counts in the numeric UDA `postponed` how often
a task was moved to a later day. It counts `scheduled` (or `due` for tasks
without a scheduled date) only when a date that was already set moves to a
later calendar day: first planning, pulling earlier, clearing and
`wait:someday` do not count, recurring templates are skipped. It runs in
Taskwarrior itself, so the CLI, schedule and the web app all count; hooks do
not run on sync, so every client that reschedules needs the hook.

- Docker: the image ships the hook and the entrypoint links it into
  `$TASKDATA/hooks` (set `TASKWARRIOR_WEB_HOOKS=0` to skip).
- Other clients: copy the file into your hooks folder (`hooks.location`,
  default `~/.task/hooks`) and make it executable; needs `python3`.
- Define the UDA in every taskrc to filter (`task postponed.above:2 list`) and
  show it:

```
uda.postponed.type=numeric
uda.postponed.label=Postponed
```

### Undo

After a change that runs a single Taskwarrior command (done, mark pending,
delete, add, edit, reschedule, plan/unplan, bulk edit, add or delete an
annotation), the confirmation shows an **Undo** button for 8 seconds. It runs
`task undo`, which reverts the last command. Actions that run several commands
(bulk done/delete/reschedule, add with an annotation, editing an annotation) do
not offer Undo. Undo fails once the change is synced. Undo is not tied to a
specific task: a newer change from another client, or a recurring instance
created in the meantime, can become the latest change instead.

### Custom Commands

For advanced operations, use the "Execute Custom Command" section:
- `1 modify priority:H` - Modify task 1
- `2 annotate 'Important note'` - Add annotation to task 2
- `project:work done` - Mark all work tasks as done

### Sync

Configure TaskChampion sync in the taskrc (Settings), e.g. `sync.server.url`,
`sync.server.client_id` and `sync.encryption_secret` (any non-empty `sync.*`
setting counts as configured). The server then runs `task sync` itself, no cron
job needed:

- 30 seconds after the last change (`add`, `modify`, `done`, `delete`,
  `annotate`, `undo`, ...) made through `POST /api/task`. The delay is longer
  than the undo button, because Taskwarrior can only undo changes that are not
  synced yet.
- every 15 minutes,
- when you press the sync button in the sidebar. Its tooltip shows the last
  sync, e.g. `Sync — last: 11.12.2026 10:03 (ok)`.

Syncs never run in parallel. The last result is kept in memory (lost on restart).

## API Endpoint

The backend provides this primary command endpoint:

### `POST /api/task`

Execute any taskwarrior command by passing arguments.

**Request Body:**
```json
{
  "args": "add Buy milk project:groceries +shopping"
}
```

**Response:**
```json
{
  "success": true,
  "output": "Created task 1.\n",
  "error": "",
  "uuid": "0f8fad5b-d9cb-469f-a165-70867728950e"
}
```

`uuid` is set for `add` commands: the new task's uuid.

**Examples:**

```bash
# Add a task
curl -X POST http://localhost:3000/api/task \
  -H "Content-Type: application/json" \
  -d '{"args": "add Buy milk project:groceries +shopping"}'

# List tasks (export as JSON)
curl -X POST http://localhost:3000/api/task \
  -H "Content-Type: application/json" \
  -d '{"args": "status:pending export"}'

# Modify a task
curl -X POST http://localhost:3000/api/task \
  -H "Content-Type: application/json" \
  -d '{"args": "1 modify priority:H"}'

# Mark task as done
curl -X POST http://localhost:3000/api/task \
  -H "Content-Type: application/json" \
  -d '{"args": "1 done"}'
```

### `GET /api/sync` / `POST /api/sync`

`GET` returns the sync status; `POST` runs `task sync` now.

```json
{
  "success": true,
  "configured": true,
  "lastSync": { "at": "2026-12-11T09:03:00.000Z", "success": true, "error": null, "trigger": "manual" }
}
```

`trigger` is `auto` (after a change), `periodic` or `manual`. `POST` also returns
`output` and `error` of `task sync`; `lastSync` is `null` until the first sync.

## CQRS Architecture

The frontend implements Command Query Responsibility Segregation:

### Query Service (Read Operations)
```javascript
class TaskQueryService {
  async getTasks(filterOrReport) {
    // If last token is a known report: task <filters...> export <report>
    // Otherwise: task <filter> export (or task export)
    // Returns parsed JSON array of tasks
  }
}
```

### Command Service (Write Operations)
```javascript
class TaskCommandService {
  async addTask(description) { }
  async modifyTask(taskId, modifications) { }
  async completeTask(taskId) { }
  async deleteTask(taskId) { }
  async executeCustom(command) { }
}
```

### API Client
```javascript
class TaskApiClient {
  async execute(args) {
    // Calls POST /api/task with args
  }
}
```

## Technical Details

### Backend
- **Command Endpoint**: `POST /api/task` executes Taskwarrior commands
- **Security**: Uses `execFile()` to prevent command injection
- **No Business Logic**: Frontend controls all task operations

### Frontend (Vue.js)
- **Vue.js 3**: Options API; features are composed option fragments (no build step)
- **CQRS Pattern**: Separated read/write operations
- **Service Layer**: TaskQueryService, TaskCommandService, TaskApiClient
- **Responsive Design**: Works on desktop and mobile
- **CLI Syntax First**: Maintains taskwarrior's command syntax

## Security

The app has no built-in authentication and can modify tasks and taskrc settings. Keep it on a trusted network, behind a VPN, or behind an authenticated reverse proxy. Do not expose port 3000 directly to the public internet.

## Configuration

The application uses your existing taskwarrior configuration (`~/.taskrc`). Any custom reports, filters, or settings defined in your taskwarrior configuration will be available in the web interface.

Task cards use the `color.*` rules of the taskrc. When several rules match, the
first matching entry of Taskwarrior's `rule.precedence.color` wins (default:
`deleted,completed,active,keyword.,tag.,project.,overdue,scheduled,due.today,due,blocked,blocking,recurring,tagged,uda.`).
One rule is applied as a whole (colors are not merged); `keyword.` and
`blocking` rules are not supported.

## Development

### UI tests

Run Bun backend and UI tests (jsdom + mocked backend):

```bash
bun test --preload ./tests/setup.js
```

### Code layout

No bundler and no build step: the backend is CommonJS on Bun, the frontend is
native ES modules loaded by the browser (`<script type="module" src="js/main.js">`)
with Vue as the global build (`public/vue.js`, copied on `bun install`).

```
backend/
  server.js          createApp() wiring, env defaults, Bun.serve entry
  router.js          minimal Fetch router + Express-like req/res helpers
  static.js          serves public/ (incl. subdirectories)
  taskwarrior.js     execFile wrapper, tokenizeShellArgs, default taskrc
  settings-db.js     SQLite settings DB (open, migrate, seed)
  completion.js      completion suggestions + report discovery
  sync.js            sync service: debounced/periodic/manual `task sync`
  routes/            taskrc, settings, filters (+ builtin), complete/reports, task, sync
public/
  index.html         in-DOM Vue template
  styles.css
  js/
    main.js          browser entry: mounts the app
    index.js         public module API (used by tests)
    app.js           createTaskwarriorApp(): composes features + components
    api/             TaskApiClient (REST transport)
    services/        TaskQueryService (read), TaskCommandService (write)
    lib/             pure helpers: task args, dates, report sort, colors, ...
    components/      task-reschedule-control, planner-task-card
    features/        root-component option fragments per feature
                     (modal, completion, planner, filters, settings, ...)
```

A feature module exports `createXFeature({ apiClient, fetchFn, queryService,
commandService })` returning `{ data, computed, watch, methods }`;
`lib/compose-features.js` merges them into one root component and rejects
duplicate keys. Add a new feature to `FEATURES` in `public/js/app.js`.

## License

ISC

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
