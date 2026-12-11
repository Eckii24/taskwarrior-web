// Taskwarrior sync service: manual, debounced (after mutating commands) and periodic `task sync`.
// Syncs are serialized; the last result is kept in memory for GET /api/sync.

// Must stay longer than the UI undo window: TaskChampion can only undo unsynced operations.
const DEFAULT_DEBOUNCE_MS = 30 * 1000;
const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;
const DEFAULT_CONFIG_TTL_MS = 60 * 1000;

const MUTATING_COMMANDS = new Set([
    'add', 'annotate', 'append', 'delete', 'denotate', 'done', 'duplicate', 'import',
    'log', 'mod', 'modify', 'prepend', 'purge', 'start', 'stop', 'undo',
]);

// The command is the first plain word; rc overrides, ids, uuids and attribute filters are skipped.
function isMutatingCommand(args) {
    const command = (Array.isArray(args) ? args : [])
        .map((arg) => String(arg))
        .find((arg) => !arg.startsWith('rc.') && /^[a-z]+$/.test(arg));
    return MUTATING_COMMANDS.has(command);
}

// Taskwarrior echoes TASKRC/TASKDATA/rc overrides on stderr; keep only the actual messages.
function withoutOverrideNotices(text) {
    return String(text || '')
        .split('\n')
        .filter((line) => !/^(TASKRC override:|TASKDATA override:|Configuration override )/.test(line.trim()))
        .join('\n')
        .trim();
}

function createSyncService({
    execTask,
    auto = true,
    debounceMs = DEFAULT_DEBOUNCE_MS,
    intervalMs = DEFAULT_INTERVAL_MS,
    configTtlMs = DEFAULT_CONFIG_TTL_MS,
    timers = globalThis,
    now = Date.now,
}) {
    let lastSync = null;
    let queue = Promise.resolve();
    let configCache = { value: false, expiresAt: 0 };
    let debounceId = null;
    let intervalId = null;

    // Configured when any sync.* setting (server, local dir, cloud bucket, ...) has a value.
    async function isConfigured() {
        if (configCache.expiresAt > now()) return configCache.value;

        let value = false;
        try {
            const { stdout } = await execTask(['rc.hooks=0', '_show']);
            value = /^sync\.[^=\s]+=[ \t]*\S/m.test(String(stdout || ''));
        } catch {
            value = false;
        }

        configCache = { value, expiresAt: now() + configTtlMs };
        return value;
    }

    function invalidateConfig() {
        configCache = { value: false, expiresAt: 0 };
    }

    // Never rejects; resolves to { success, output, error }.
    function runSync(trigger) {
        const run = queue.then(async () => {
            try {
                const { stdout, stderr } = await execTask(['sync']);
                lastSync = { at: new Date(now()).toISOString(), success: true, error: null, trigger };
                return { success: true, output: stdout || '', error: withoutOverrideNotices(stderr) };
            } catch (error) {
                const message = withoutOverrideNotices(error?.stderr) || String(error?.message || '').trim() || 'Sync failed';
                lastSync = { at: new Date(now()).toISOString(), success: false, error: message, trigger };
                return { success: false, output: error?.stdout || '', error: message };
            }
        });
        queue = run;
        return run;
    }

    async function runIfConfigured(trigger) {
        if (!(await isConfigured())) return null;
        return await runSync(trigger);
    }

    function afterTaskCommand(args) {
        if (!auto || !isMutatingCommand(args)) return;
        if (debounceId !== null) timers.clearTimeout(debounceId);
        debounceId = timers.setTimeout(() => {
            debounceId = null;
            runIfConfigured('auto');
        }, debounceMs);
    }

    function start() {
        if (!auto || intervalId !== null) return;
        intervalId = timers.setInterval(() => runIfConfigured('periodic'), intervalMs);
    }

    function stop() {
        if (debounceId !== null) timers.clearTimeout(debounceId);
        if (intervalId !== null) timers.clearInterval(intervalId);
        debounceId = null;
        intervalId = null;
    }

    return {
        isConfigured,
        invalidateConfig,
        runSync,
        afterTaskCommand,
        start,
        stop,
        getLastSync: () => lastSync,
    };
}

module.exports = {
    isMutatingCommand,
    createSyncService,
};
