const { describe, test, expect } = require('bun:test');

const fs = require('fs');
const os = require('os');
const path = require('path');
const { request } = require('../request.js');

const { createApp } = require('../../backend/server.js');
const { isMutatingCommand } = require('../../backend/sync.js');

function createFakeTimers() {
    const pending = new Map();
    let nextId = 1;
    const add = (kind) => (fn, ms) => {
        const id = nextId++;
        pending.set(id, { kind, fn, ms });
        return id;
    };
    const remove = (id) => pending.delete(id);
    return {
        pending,
        setTimeout: add('timeout'),
        setInterval: add('interval'),
        clearTimeout: remove,
        clearInterval: remove,
        ofKind: (kind) => [...pending.values()].filter((timer) => timer.kind === kind),
        fire(kind) {
            for (const [id, timer] of [...pending]) {
                if (timer.kind !== kind) continue;
                if (kind === 'timeout') pending.delete(id);
                timer.fn();
            }
        },
    };
}

async function waitFor(predicate) {
    for (let i = 0; i < 200; i++) {
        if (predicate()) return;
        await Bun.sleep(1);
    }
    throw new Error('waitFor timed out');
}

// Fake `task`: records calls; `_show` reports sync config, `sync` succeeds unless told otherwise.
function setup({ configured = true, syncImpl, ...syncOptions } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'taskwarrior-web-sync-'));
    const calls = [];
    const timers = createFakeTimers();
    const app = createApp({
        taskdataPath: dir,
        taskrcPath: path.join(dir, 'taskrc'),
        settingsDbPath: path.join(dir, 'settings.sqlite'),
        execTaskOverride: async (args) => {
            calls.push(args.join(' '));
            if (args.includes('_show')) {
                return { stdout: configured ? 'color=on\nsync.server.url=http://sync:8080\n' : 'sync.server.url=\ncolor=on\n', stderr: '' };
            }
            if (args.includes('sync') && syncImpl) return await syncImpl();
            return { stdout: args.includes('sync') ? 'Success!\n' : '', stderr: '' };
        },
        sync: { timers, ...syncOptions },
    });
    return { app, calls, timers, syncCalls: () => calls.filter((call) => call.endsWith(' sync')) };
}

describe('sync service', () => {
    test('detects mutating commands by their first plain word', () => {
        expect(isMutatingCommand(['0f1e2d3c-aaaa-bbbb-cccc-0123456789ab', 'done'])).toBe(true);
        expect(isMutatingCommand(['rc.confirmation=off', 'uuid-1', 'uuid-2', 'mod', 'due:today'])).toBe(true);
        expect(isMutatingCommand(['1-3', 'annotate', 'export'])).toBe(true);
        expect(isMutatingCommand(['add', 'buy', 'milk'])).toBe(true);
        expect(isMutatingCommand(['undo'])).toBe(true);
        expect(isMutatingCommand(['status:pending', '+work', 'export', 'next'])).toBe(false);
        expect(isMutatingCommand(['rc.hooks=0', '_get', 'rc.uda.team.values'])).toBe(false);
        expect(isMutatingCommand(['sync'])).toBe(false);
        expect(isMutatingCommand([])).toBe(false);
    });

    test('GET /api/sync reports configuration (cached, invalidated by taskrc saves) and no last sync', async () => {
        const { app, calls } = setup({ configured: false });
        try {
            const first = await request(app).get('/api/sync');
            expect(first.body).toEqual({ success: true, configured: false, lastSync: null });

            await request(app).get('/api/sync');
            expect(calls.filter((call) => call.includes('_show'))).toHaveLength(1);

            await request(app).put('/api/taskrc').set('Content-Type', 'text/plain').send('sync.server.url=http://x\n');
            await request(app).get('/api/sync');
            expect(calls.filter((call) => call.includes('_show'))).toHaveLength(2);
        } finally {
            app.sync.stop();
        }
    });

    test('POST /api/sync runs a manual sync and records the result', async () => {
        let fail = false;
        const { app, syncCalls } = setup({
            syncImpl: async () => {
                if (!fail) return { stdout: 'Success!\n', stderr: '' };
                throw Object.assign(new Error('Command failed'), {
                    stdout: '',
                    stderr: 'TASKRC override: /x/taskrc\nConfiguration override rc.confirmation=off\nCould not connect\n',
                });
            },
        });
        try {
            const ok = await request(app).post('/api/sync');
            expect(ok.body.success).toBe(true);
            expect(ok.body.output).toContain('Success!');
            expect(ok.body.configured).toBe(true);
            expect(ok.body.lastSync).toMatchObject({ success: true, error: null, trigger: 'manual' });
            expect(Number.isNaN(Date.parse(ok.body.lastSync.at))).toBe(false);
            expect(syncCalls()).toEqual(['rc.confirmation=off rc.bulk=0 sync']);

            fail = true;
            const failed = await request(app).post('/api/sync');
            expect(failed.body.success).toBe(false);
            expect(failed.body.error).toBe('Could not connect');
            expect(failed.body.lastSync).toMatchObject({ success: false, error: 'Could not connect', trigger: 'manual' });

            const status = await request(app).get('/api/sync');
            expect(status.body.lastSync).toMatchObject({ success: false, trigger: 'manual' });
        } finally {
            app.sync.stop();
        }
    });

    test('debounces an auto sync after successful mutating commands only', async () => {
        const { app, timers, syncCalls } = setup({ debounceMs: 30000 });
        try {
            await request(app).post('/api/task').send({ args: ['status:pending', 'export'] });
            expect(timers.ofKind('timeout')).toHaveLength(0);

            await request(app).post('/api/task').send({ args: ['uuid-1', 'done'] });
            await request(app).post('/api/task').send({ args: ['uuid-2', 'modify', 'due:today'] });
            const debounced = timers.ofKind('timeout');
            expect(debounced).toHaveLength(1);
            expect(debounced[0].ms).toBe(30000);
            expect(syncCalls()).toHaveLength(0);

            timers.fire('timeout');
            await waitFor(() => app.sync.getLastSync());
            expect(syncCalls()).toHaveLength(1);
            expect(app.sync.getLastSync()).toMatchObject({ success: true, trigger: 'auto' });
        } finally {
            app.sync.stop();
        }
    });

    test('skips auto and periodic syncs when sync is not configured', async () => {
        const { app, timers, calls, syncCalls } = setup({ configured: false });
        try {
            await request(app).post('/api/task').send({ args: ['add', 'x'] });
            timers.fire('timeout');
            timers.fire('interval');
            await waitFor(() => calls.some((call) => call.includes('_show')));
            await Bun.sleep(5);
            expect(syncCalls()).toHaveLength(0);
            expect(app.sync.getLastSync()).toBeNull();
        } finally {
            app.sync.stop();
        }
    });

    test('runs periodic syncs and stop() clears all timers', async () => {
        const { app, timers, syncCalls } = setup({ intervalMs: 900000 });
        const interval = timers.ofKind('interval');
        expect(interval).toHaveLength(1);
        expect(interval[0].ms).toBe(900000);

        timers.fire('interval');
        await waitFor(() => app.sync.getLastSync());
        expect(syncCalls()).toHaveLength(1);
        expect(app.sync.getLastSync().trigger).toBe('periodic');

        await request(app).post('/api/task').send({ args: ['uuid-1', 'done'] });
        expect(timers.pending.size).toBe(2);
        app.sync.stop();
        expect(timers.pending.size).toBe(0);
    });

    test('auto: false schedules no timers', async () => {
        const { app, timers } = setup({ auto: false });
        await request(app).post('/api/task').send({ args: ['uuid-1', 'done'] });
        expect(timers.pending.size).toBe(0);
    });

    test('serializes concurrent syncs', async () => {
        let active = 0;
        let maxActive = 0;
        const { app } = setup({
            syncImpl: async () => {
                active++;
                maxActive = Math.max(maxActive, active);
                await Bun.sleep(5);
                active--;
                return { stdout: 'Success!\n', stderr: '' };
            },
        });
        try {
            const results = await Promise.all([
                app.sync.runSync('manual'),
                app.sync.runSync('auto'),
                request(app).post('/api/sync'),
            ]);
            expect(maxActive).toBe(1);
            expect(results[2].body.success).toBe(true);
        } finally {
            app.sync.stop();
        }
    });
});
