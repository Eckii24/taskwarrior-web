const os = require('os');
const path = require('path');

const { createCompletion } = require('./completion.js');
const { createRouter } = require('./router.js');
const { createSettingsDbAccessor } = require('./settings-db.js');
const { serveStatic } = require('./static.js');
const { createTaskExecutor } = require('./taskwarrior.js');
const { registerCompletionRoutes } = require('./routes/complete.js');
const { registerFilterRoutes } = require('./routes/filters.js');
const { registerSettingsRoutes } = require('./routes/settings.js');
const { registerTaskRoutes } = require('./routes/task.js');
const { registerTaskrcRoutes } = require('./routes/taskrc.js');

const PORT = process.env.PORT || 3000;

const HOME_DIR = process.env.HOME || os.homedir();

// Taskwarrior defaults:
// - config: ~/.taskrc
// - data: ~/.task
const DEFAULT_TASKDATA_PATH = path.join(HOME_DIR, '.task');
const DEFAULT_TASKRC_PATH = path.join(HOME_DIR, '.taskrc');

const TASKDATA_PATH_DEFAULT = process.env.TASKDATA || DEFAULT_TASKDATA_PATH;
const TASKRC_PATH_DEFAULT = process.env.TASKRC || DEFAULT_TASKRC_PATH;

const SETTINGS_DB_PATH_DEFAULT = process.env.SETTINGS_DB || path.join(TASKDATA_PATH_DEFAULT, 'taskwarrior-web.sqlite');

const TASK_EXEC_TIMEOUT_MS = (() => {
    const raw = Number(process.env.TASK_TIMEOUT_MS);
    if (Number.isFinite(raw) && raw > 0) return raw;
    return 60000;
})();

function createApp({
    taskdataPath = TASKDATA_PATH_DEFAULT,
    taskrcPath = TASKRC_PATH_DEFAULT,
    settingsDbPath = SETTINGS_DB_PATH_DEFAULT,
    execTaskOverride,
} = {}) {
    const app = createRouter(serveStatic);

    const ensureSettingsDb = createSettingsDbAccessor(settingsDbPath);
    const execTask = createTaskExecutor({
        taskrcPath,
        taskdataPath,
        timeoutMs: TASK_EXEC_TIMEOUT_MS,
        execTaskOverride,
    });
    const { cachedCompletionLines, getCompletionSuggestions } = createCompletion(execTask);

    registerTaskrcRoutes(app, { taskrcPath, taskdataPath });
    registerSettingsRoutes(app, { ensureSettingsDb });
    registerFilterRoutes(app, { ensureSettingsDb });
    registerCompletionRoutes(app, { cachedCompletionLines, getCompletionSuggestions });
    registerTaskRoutes(app, { execTask });

    return app;
}

if (require.main === module) {
    const app = createApp();
    Bun.serve({ port: PORT, fetch: app.fetch });
    console.log(`Taskwarrior Web Server running on port ${PORT}`);
    console.log(`Frontend: http://localhost:${PORT}`);
    console.log(`API: http://localhost:${PORT}/api`);
    console.log(`TASKRC: ${TASKRC_PATH_DEFAULT}`);
}

module.exports = {
    createApp,
};
