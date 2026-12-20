const { describe, test, expect } = require('bun:test');
const { TextDecoder, TextEncoder } = require('util');

global.TextEncoder = global.TextEncoder || TextEncoder;
global.TextDecoder = global.TextDecoder || TextDecoder;

const fs = require('fs');
const os = require('os');
const path = require('path');
const { request } = require('../request.js');

const { createApp: createAppWithSyncTimers } = require('../../backend/server.js');

// No background sync timers here; tests/backend/sync.test.js covers them with fake timers.
const createApp = (options = {}) => createAppWithSyncTimers({ sync: { auto: false }, ...options });

function tmpPath(prefix) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `taskwarrior-web-${prefix}-`));
    return dir;
}

describe('Backend API (Bun fetch)', () => {
    test('defaults taskrc to ~/.taskrc (not ~/.task/taskrc)', async () => {
        const originalHome = process.env.HOME;
        const originalTaskdata = process.env.TASKDATA;
        const originalTaskrc = process.env.TASKRC;

        const homeDir = tmpPath('home');

        process.env.HOME = homeDir;
        delete process.env.TASKDATA;
        delete process.env.TASKRC;

        delete require.cache[require.resolve('../../backend/server.js')];
        const { createApp } = require('../../backend/server.js');

        const app = createApp({
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
            sync: { auto: false },
        });

        const getRes = await request(app).get('/api/taskrc');
        expect(getRes.status).toBe(200);
        expect(getRes.text).toContain(`data.location=${path.join(homeDir, '.task')}`);

        expect(fs.existsSync(path.join(homeDir, '.taskrc'))).toBe(true);
        expect(fs.existsSync(path.join(homeDir, '.task', 'taskrc'))).toBe(false);

        process.env.HOME = originalHome;
        if (originalTaskdata === undefined) delete process.env.TASKDATA;
        else process.env.TASKDATA = originalTaskdata;
        if (originalTaskrc === undefined) delete process.env.TASKRC;
        else process.env.TASKRC = originalTaskrc;
    });

    test('does not expose the command API through wildcard CORS', async () => {
        const dir = tmpPath('cors');
        const app = createApp({
            taskdataPath: dir,
            taskrcPath: path.join(dir, 'taskrc'),
            settingsDbPath: path.join(dir, 'settings.sqlite'),
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const response = await request(app)
            .options('/api/task')
            .set('Origin', 'https://attacker.example')
            .set('Access-Control-Request-Method', 'POST');

        expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    test('taskrc roundtrip (GET then PUT)', async () => {
        const dir = tmpPath('taskrc');
        const taskrcPath = path.join(dir, 'taskrc');
        const dbPath = path.join(dir, 'settings.sqlite');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const getRes = await request(app).get('/api/taskrc');
        expect(getRes.status).toBe(200);
        expect(getRes.text).toContain('data.location=');

        const putRes = await request(app).put('/api/taskrc').set('Content-Type', 'text/plain').send('data.location=/tmp\n');
        expect(putRes.status).toBe(200);

        const getRes2 = await request(app).get('/api/taskrc');
        expect(getRes2.text).toContain('data.location=/tmp');
    });

    test('rejects malformed JSON request bodies', async () => {
        const dir = tmpPath('invalid-json');
        const app = createApp({
            taskdataPath: dir,
            taskrcPath: path.join(dir, 'taskrc'),
            settingsDbPath: path.join(dir, 'settings.sqlite'),
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const response = await request(app)
            .post('/api/task')
            .set('Content-Type', 'application/json')
            .send('{');

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ success: false, error: 'Invalid JSON request body' });
    });

    test('filters CRUD + reorder', async () => {
        const dir = tmpPath('filters');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const createA = await request(app).post('/api/filters').send({ name: 'A', filter: 'status:pending', icon: '🏠', group_by: 'project' });
        expect(createA.status).toBe(200);
        expect(createA.body.filter.icon).toBe('🏠');
        expect(createA.body.filter.group_by).toBe('project');
        const idA = createA.body.filter.id;

        const createB = await request(app).post('/api/filters').send({ name: 'B', filter: 'status:pending project:Home' });
        expect(createB.status).toBe(200);
        const idB = createB.body.filter.id;

        const list1 = await request(app).get('/api/filters');
        expect(list1.body.success).toBe(true);
        expect(list1.body.filters.map((f) => f.id)).toEqual([idA, idB]);
        expect(list1.body.filters[0].icon).toBe('🏠');
        expect(list1.body.filters[0].group_by).toBe('project');

        const reorder = await request(app).put('/api/filters/reorder').send({ ids: [idB, idA] });
        expect(reorder.status).toBe(200);
        expect(reorder.body.success).toBe(true);

        const list2 = await request(app).get('/api/filters');
        expect(list2.body.filters.map((f) => f.id)).toEqual([idB, idA]);

        const update = await request(app).put(`/api/filters/${idB}`).send({ name: 'B2', icon: '💼', group_by: 'tags' });
        expect(update.status).toBe(200);
        expect(update.body.filter.name).toBe('B2');
        expect(update.body.filter.icon).toBe('💼');
        expect(update.body.filter.group_by).toBe('tags');

        const clearGroup = await request(app).put(`/api/filters/${idB}`).send({ group_by: '' });
        expect(clearGroup.status).toBe(200);
        expect(clearGroup.body.filter.group_by).toBe(null);

        const del = await request(app).delete(`/api/filters/${idA}`);
        expect(del.status).toBe(200);

        const list3 = await request(app).get('/api/filters');
        expect(list3.body.filters).toHaveLength(1);
        expect(list3.body.filters[0].id).toBe(idB);
    });

    test('filters icon validation + clearing', async () => {
        const dir = tmpPath('filters-icon');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const tooLong = await request(app)
            .post('/api/filters')
            .send({ name: 'A', filter: 'status:pending', icon: 'x'.repeat(17) });
        expect(tooLong.status).toBe(400);
        expect(tooLong.body.success).toBe(false);

        const created = await request(app)
            .post('/api/filters')
            .send({ name: 'A', filter: 'status:pending', icon: '🏠' });
        const id = created.body.filter.id;

        const cleared = await request(app).put(`/api/filters/${id}`).send({ icon: null });
        expect(cleared.status).toBe(200);
        expect(cleared.body.success).toBe(true);
        expect(cleared.body.filter.icon).toBe(null);

        const list = await request(app).get('/api/filters');
        expect(list.body.filters[0].icon).toBe(null);

        const tooLongUpdate = await request(app).put(`/api/filters/${id}`).send({ icon: 'x'.repeat(17) });
        expect(tooLongUpdate.status).toBe(400);
        expect(tooLongUpdate.body.success).toBe(false);
    });



    test('filters: negative paths (reorder validation + invalid ids)', async () => {
        const dir = tmpPath('filters-invalid');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const createA = await request(app).post('/api/filters').send({ name: 'A', filter: 'status:pending' });
        const createB = await request(app).post('/api/filters').send({ name: 'B', filter: 'status:pending' });
        const idA = createA.body.filter.id;
        const idB = createB.body.filter.id;

        const emptyIds = await request(app).put('/api/filters/reorder').send({ ids: [] });
        expect(emptyIds.status).toBe(400);
        expect(emptyIds.body.success).toBe(false);

        const dupIds = await request(app).put('/api/filters/reorder').send({ ids: [idA, idA] });
        expect(dupIds.status).toBe(400);
        expect(dupIds.body.success).toBe(false);

        const unknownId = await request(app).put('/api/filters/reorder').send({ ids: [idA, 123456, idB] });
        expect(unknownId.status).toBe(404);
        expect(unknownId.body.success).toBe(false);

        const invalidUpdate = await request(app).put('/api/filters/not-a-number').send({ name: 'X' });
        expect(invalidUpdate.status).toBe(400);
        expect(invalidUpdate.body.success).toBe(false);

        const missingUpdate = await request(app).put('/api/filters/99999').send({ name: 'X' });
        expect(missingUpdate.status).toBe(404);
        expect(missingUpdate.body.success).toBe(false);

        const invalidDelete = await request(app).delete('/api/filters/not-a-number');
        expect(invalidDelete.status).toBe(400);
        expect(invalidDelete.body.success).toBe(false);

        const missingDelete = await request(app).delete('/api/filters/99999');
        expect(missingDelete.status).toBe(404);
        expect(missingDelete.body.success).toBe(false);
    });

    test('settings API returns and updates reschedule field', async () => {
        const dir = tmpPath('settings');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const getDefault = await request(app).get('/api/settings');
        expect(getDefault.status).toBe(200);
        expect(getDefault.body.success).toBe(true);
        expect(getDefault.body.settings.reschedule_field).toBe('due');
        expect(getDefault.body.settings.planner_date_field).toBe('scheduled');
        expect(getDefault.body.settings).toMatchObject({ planner_start: 'monday', planner_capacity: 0 });
        expect(getDefault.body.settings.planner_days).toBe(5);

        const invalidPutEmpty = await request(app).put('/api/settings').send({ reschedule_field: '' });
        expect(invalidPutEmpty.status).toBe(400);
        expect(invalidPutEmpty.body.success).toBe(false);

        const invalidPutValue = await request(app).put('/api/settings').send({ reschedule_field: 'nope' });
        expect(invalidPutValue.status).toBe(400);
        expect(invalidPutValue.body.success).toBe(false);

        const invalidPlanner = await request(app).put('/api/settings').send({ reschedule_field: 'due', planner_date_field: 'nope', planner_days: 5 });
        expect(invalidPlanner.status).toBe(400);

        const put = await request(app).put('/api/settings').send({ reschedule_field: 'schedule,wait,schedule', planner_date_field: 'scheduled', planner_days: 7 });
        expect(put.status).toBe(200);
        expect(put.body.success).toBe(true);
        expect(put.body.settings.reschedule_field).toBe('scheduled,wait');
        expect(put.body.settings.planner_date_field).toBe('scheduled');
        expect(put.body.settings.planner_days).toBe(7);

        const getUpdated = await request(app).get('/api/settings');
        expect(getUpdated.status).toBe(200);
        expect(getUpdated.body.success).toBe(true);
        expect(getUpdated.body.settings.reschedule_field).toBe('scheduled,wait');
        expect(getUpdated.body.settings.planner_date_field).toBe('scheduled');
        expect(getUpdated.body.settings.planner_days).toBe(7);
        expect(getUpdated.body.settings).toMatchObject({ completed_days: 30, nav_planner: true, nav_completed: true, nav_projects: true });

        // Partial updates keep the other values; booleans and choices are validated.
        const partial = await request(app).put('/api/settings').send({ nav_planner: false, completed_days: 90 });
        expect(partial.status).toBe(200);
        expect(partial.body.settings).toMatchObject({ reschedule_field: 'scheduled,wait', planner_days: 7, nav_planner: false, completed_days: 90 });
        expect((await request(app).put('/api/settings').send({ nav_projects: 'yes' })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ completed_days: 12 })).body.error).toBe('completed_days must be one of 7, 30, 90');
        expect((await request(app).put('/api/settings').send([])).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ planner_start: 'sunday' })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ planner_start: 'today', planner_capacity: 5 })).body.settings).toMatchObject({ planner_start: 'today', planner_capacity: 5 });
        expect((await request(app).get('/api/settings')).body.settings.nav_planner).toBe(false);

        // Calendar: sets of date types, kept in a fixed order, may be empty.
        expect(getDefault.body.settings).toMatchObject({ calendar_show: 'scheduled,due,wait', calendar_move: 'scheduled', nav_calendar: true });
        expect((await request(app).put('/api/settings').send({ calendar_show: 'completed, due,due' })).body.settings.calendar_show).toBe('due,completed');
        expect((await request(app).put('/api/settings').send({ calendar_move: '' })).body.settings.calendar_move).toBe('');
        expect((await request(app).put('/api/settings').send({ calendar_move: 'completed' })).status).toBe(400);

        // Sidebar order: every entry once; missing ones keep their default place at the end.
        expect(getDefault.body.settings).toMatchObject({ nav_filters: true, nav_order: 'planner,calendar,inbox,today,next,all,completed,filters,projects' });
        expect((await request(app).put('/api/settings').send({ nav_order: 'projects, today,today' })).body.settings.nav_order)
            .toBe('projects,today,planner,calendar,inbox,next,all,completed,filters');
        expect((await request(app).put('/api/settings').send({ nav_order: 'search' })).status).toBe(400);

        // Quick date buttons: three { label, value } with a space-free date expression.
        expect(getDefault.body.settings.reschedule_presets).toEqual([
            { label: 'Today', value: 'today' },
            { label: 'Tomorrow', value: 'tomorrow' },
            { label: 'Next week', value: 'sonw' },
        ]);
        const presets = [
            { label: ' Today ', value: 'today' },
            { label: '+1 day', value: '{field}+1d' },
            { label: '+1 week', value: ' {field}+1w ' },
        ];
        const savedPresets = await request(app).put('/api/settings').send({ reschedule_presets: presets });
        expect(savedPresets.status).toBe(200);
        expect(savedPresets.body.settings.reschedule_presets).toEqual([
            { label: 'Today', value: 'today' },
            { label: '+1 day', value: '{field}+1d' },
            { label: '+1 week', value: '{field}+1w' },
        ]);
        expect((await request(app).get('/api/settings')).body.settings.reschedule_presets[1].value).toBe('{field}+1d');
        expect((await request(app).put('/api/settings').send({ reschedule_presets: presets.slice(0, 2) })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ reschedule_presets: [presets[0], presets[1], { label: 'x', value: 'due:today rc.hooks=0' }] })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ reschedule_presets: [presets[0], presets[1], { label: '', value: 'eom' }] })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ reschedule_presets: [presets[0], presets[1], { label: 'x', value: 3 }] })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ reschedule_presets: 'nope' })).status).toBe(400);

        // Planning flows.
        expect(getDefault.body.settings).toMatchObject({ plan_evening_time: '17:00', plan_week_day: 'sunday', plan_week_done: '' });
        expect((await request(app).put('/api/settings').send({ plan_evening_time: '18:30', plan_week_day: 'monday', plan_week_done: '2026-W52' })).body.settings)
            .toMatchObject({ plan_evening_time: '18:30', plan_week_day: 'monday', plan_week_done: '2026-W52' });
        expect((await request(app).put('/api/settings').send({ plan_evening_time: '25:00' })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ plan_week_day: 'someday' })).status).toBe(400);
        expect((await request(app).put('/api/settings').send({ plan_week_done: 'W52' })).status).toBe(400);
    });

    test('projects API counts pending tasks per project', async () => {
        const dir = tmpPath('projects');
        const seen = [];
        const app = createApp({
            taskdataPath: dir,
            taskrcPath: path.join(dir, 'taskrc'),
            settingsDbPath: path.join(dir, 'settings.sqlite'),
            execTaskOverride: async (args) => {
                seen.push(args);
                return {
                    stdout: JSON.stringify([
                        { uuid: 'a', project: 'Home.Garden' },
                        { uuid: 'b', project: 'Home' },
                        { uuid: 'c', project: 'Home.Garden' },
                        { uuid: 'd' },
                        { uuid: 'e', project: 'Work' },
                    ]),
                    stderr: '',
                };
            },
        });

        const res = await request(app).get('/api/projects');
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
            success: true,
            projects: [{ name: 'Home', count: 1 }, { name: 'Home.Garden', count: 2 }, { name: 'Work', count: 1 }],
            unassigned: 1,
        });
        expect(seen[0]).toEqual(['rc.confirmation=off', 'rc.bulk=0', '+PENDING', 'export']);

        const failing = createApp({
            taskdataPath: dir,
            taskrcPath: path.join(dir, 'taskrc'),
            settingsDbPath: path.join(dir, 'settings.sqlite'),
            execTaskOverride: async () => { throw Object.assign(new Error('boom'), { stderr: 'task failed' }); },
        });
        const error = await request(failing).get('/api/projects');
        expect(error.status).toBe(500);
        expect(error.body).toEqual({ success: false, error: 'task failed' });
    });

    test('builtin filters API (seed + update)', async () => {
        const dir = tmpPath('builtin-filters');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const list = await request(app).get('/api/builtin-filters');
        expect(list.status).toBe(200);
        expect(list.body.success).toBe(true);
        expect(Array.isArray(list.body.filters)).toBe(true);

        const byKey = new Map(list.body.filters.map((f) => [f.key, f]));

        expect(byKey.has('today')).toBe(true);
        expect(byKey.has('inbox')).toBe(true);
        expect(byKey.has('next')).toBe(true);
        expect(byKey.has('all')).toBe(true);

        expect(byKey.get('today').filter).toBe('due:today +PENDING');
        expect(byKey.get('today').group_by).toBe(null);

        expect(byKey.get('inbox').filter).toBe('+PENDING project:');
        expect(byKey.get('inbox').group_by).toBe(null);

        const update = await request(app)
            .put('/api/builtin-filters/today')
            .send({ name: 'My Today', visible: false, filter: 'due:tomorrow status:pending', group_by: 'project' });
        expect(update.status).toBe(200);
        expect(update.body.success).toBe(true);
        expect(update.body.filter.key).toBe('today');
        expect(update.body.filter.name).toBe('My Today');
        expect(update.body.filter.filter).toBe('due:tomorrow status:pending');
        expect(update.body.filter.visible).toBe(0);
        expect(update.body.filter.group_by).toBe('project');

        const list2 = await request(app).get('/api/builtin-filters');
        const byKey2 = new Map(list2.body.filters.map((f) => [f.key, f]));
        expect(byKey2.get('today').name).toBe('My Today');
        expect(byKey2.get('today').visible).toBe(0);
        expect(byKey2.get('today').group_by).toBe('project');

        const clearGroup = await request(app)
            .put('/api/builtin-filters/today')
            .send({ group_by: '' });
        expect(clearGroup.status).toBe(200);
        expect(clearGroup.body.filter.group_by).toBe(null);

        const list3 = await request(app).get('/api/builtin-filters');
        const byKey3 = new Map(list3.body.filters.map((f) => [f.key, f]));
        expect(byKey3.get('today').group_by).toBe(null);
    });

    test('builtin filters: untouched status:pending defaults migrate to +PENDING', async () => {
        const dir = tmpPath('builtin-filters-migrate');
        const dbPath = path.join(dir, 'settings.sqlite');
        const { Database } = require('bun:sqlite');
        const old = new Database(dbPath);
        old.exec(`CREATE TABLE builtin_filters (key TEXT PRIMARY KEY, name TEXT NOT NULL, filter TEXT NOT NULL,
            visible INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
        const insert = old.prepare('INSERT INTO builtin_filters (key, name, filter, visible, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)');
        insert.run('today', 'Today', 'due:today status:pending', 'x', 'x');
        insert.run('inbox', 'Inbox', 'status:pending project: +inbox', 'x', 'x');
        insert.run('next', 'Next', 'status:pending limit:page', 'x', 'x');
        old.close();

        const app = createApp({
            taskdataPath: dir,
            taskrcPath: path.join(dir, 'taskrc'),
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });
        const list = await request(app).get('/api/builtin-filters');
        const byKey = new Map(list.body.filters.map((f) => [f.key, f.filter]));
        expect(byKey.get('today')).toBe('due:today +PENDING');
        expect(byKey.get('next')).toBe('+PENDING limit:page');
        // Edited by the user: left alone.
        expect(byKey.get('inbox')).toBe('status:pending project: +inbox');
    });

    test('builtin filters API: negative paths (missing/unknown key + empty name)', async () => {
        const dir = tmpPath('builtin-filters-invalid');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => ({ stdout: '', stderr: '' }),
        });

        const missingKey = await request(app).put('/api/builtin-filters/%20').send({ name: 'X' });
        expect(missingKey.status).toBe(400);
        expect(missingKey.body.success).toBe(false);

        const unknownKey = await request(app).put('/api/builtin-filters/unknown').send({ name: 'X' });
        expect(unknownKey.status).toBe(404);
        expect(unknownKey.body.success).toBe(false);

        const emptyName = await request(app).put('/api/builtin-filters/today').send({ name: '   ' });
        expect(emptyName.status).toBe(400);
        expect(emptyName.body.success).toBe(false);

        const invalidVisible = await request(app).put('/api/builtin-filters/today').send({ visible: 'false' });
        expect(invalidVisible.status).toBe(400);
        expect(invalidVisible.body.success).toBe(false);
    });

    test('/api/task proxies to execTaskOverride and tokenizes string args', async () => {
        const dir = tmpPath('task');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const calls = [];
        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (argsArray) => {
                calls.push(argsArray);
                return { stdout: JSON.stringify(argsArray), stderr: '' };
            },
        });

        const res = await request(app)
            .post('/api/task')
            .send({ args: "add 'Hello world' project:Home" });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toContain('add');
        expect(calls[0]).toContain('Hello world');
        expect(calls[0]).toContain('project:Home');

        const apostrophe = await request(app)
            .post('/api/task')
            .send({ args: "add Bob's task" });

        expect(apostrophe.status).toBe(200);
        expect(calls[1]).toContain("Bob's");
    });

    test('/api/task rejects missing args and returns success:false on exec error', async () => {
        const dir = tmpPath('task-invalid');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async () => {
                const err = new Error('boom');
                err.stderr = 'bad\n';
                throw err;
            },
        });

        const missing = await request(app).post('/api/task').send({});
        expect(missing.status).toBe(400);
        expect(missing.body.success).toBe(false);

        const emptyString = await request(app).post('/api/task').send({ args: '   ' });
        expect(emptyString.status).toBe(400);

        const emptyArray = await request(app).post('/api/task').send({ args: [] });
        expect(emptyArray.status).toBe(400);

        const invalidArray = await request(app).post('/api/task').send({ args: ['export', 1] });
        expect(invalidArray.status).toBe(400);

        const invalidAnnotation = await request(app).post('/api/task').send({ args: ['export'], annotation: 42 });
        expect(invalidAnnotation.status).toBe(400);

        const res = await request(app).post('/api/task').send({ args: ['export'] });
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('bad');
    });

    test('/api/complete returns suggestions from task completion helpers', async () => {
        const dir = tmpPath('complete');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                const str = args.join(' ');
                if (str.includes('_get rc.abbreviation.minimum')) return { stdout: '2\n', stderr: '' };
                if (str.includes('_projects')) return { stdout: 'Home\nWork\n', stderr: '' };
                if (str.includes('_tags')) return { stdout: 'groceries\nurgent\n', stderr: '' };
                if (str.includes('_columns')) return { stdout: 'project\ndue\nstatus\n', stderr: '' };
                if (str.includes('_config')) return { stdout: 'color\nverbose\n', stderr: '' };
                if (str.includes('_commands')) return { stdout: 'add\ninfo\n', stderr: '' };
                if (str.includes('_aliases')) return { stdout: 'ls\n', stderr: '' };
                if (str.includes('_ids')) return { stdout: '1\n2\n', stderr: '' };
                return { stdout: '', stderr: '' };
            },
        });

        const proj = await request(app).get('/api/complete').query({ token: 'project:Ho', limit: 20 });
        expect(proj.status).toBe(200);
        expect(proj.body.success).toBe(true);
        expect(proj.body.suggestions).toEqual(['project:Home']);

        const tag = await request(app).get('/api/complete').query({ token: '+ur', limit: 20 });
        expect(tag.body.suggestions).toEqual(['+urgent']);

        const status = await request(app).get('/api/complete').query({ token: 'status:co', limit: 20 });
        expect(status.body.suggestions).toEqual(['status:completed']);

        const generic = await request(app).get('/api/complete').query({ token: 'rc.', limit: 20 });
        expect(generic.body.suggestions.some((s) => s.startsWith('rc.'))).toBe(true);
    });

    test('/api/reports returns report names from _config output', async () => {
        const dir = tmpPath('reports');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                const str = args.join(' ');
                if (str.includes('_config')) {
                    return {
                        stdout: [
                            // Some Taskwarrior versions emit `key=value`, others only the key.
                            'report.next.description',
                            'report.next.filter',
                            'report.today.filter',
                            'report.all.filter',
                            'color.due.today',
                            '',
                        ].join('\n'),
                        stderr: '',
                    };
                }
                return { stdout: '', stderr: '' };
            },
        });

        const res = await request(app).get('/api/reports');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.reports).toEqual(['all', 'next', 'today']);
    });

    test('/api/complete respects limit and returns 500 on exec error', async () => {
        const dir = tmpPath('complete-invalid');
        const dbPath = path.join(dir, 'settings.sqlite');
        const taskrcPath = path.join(dir, 'taskrc');

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                const str = args.join(' ');
                if (str.includes('_get rc.abbreviation.minimum')) return { stdout: '1\n', stderr: '' };
                if (str.includes('_columns')) return { stdout: 'alpha\nalphabet\nalpine\n', stderr: '' };
                throw new Error('task-failed');
            },
        });

        const limited = await request(app).get('/api/complete').query({ token: 'a', limit: 1 });
        expect(limited.status).toBe(200);
        expect(limited.body.success).toBe(true);
        expect(limited.body.suggestions).toHaveLength(1);

        const errorRes = await request(app).get('/api/complete').query({ token: 'project:x', limit: 5 });
        expect(errorRes.status).toBe(500);
        expect(errorRes.body.success).toBe(false);
    });

    test('POST /api/task with annotation field', async () => {
        const dir = tmpPath('task-annotation');
        const taskrcPath = path.join(dir, 'taskrc');
        const dbPath = path.join(dir, 'settings.sqlite');

        let taskAddCalled = false;
        let annotateCalledForTask = null;
        let annotateCalledWithText = null;

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                // args will have rc.confirmation=off prepended
                // For 'add': [rc.confirmation=off, 'add', ...]
                // For 'annotate': [rc.confirmation=off, '42', 'annotate', 'annotation text']
                const nonRcArgs = args.filter(arg => !arg.startsWith('rc.'));
                
                if (nonRcArgs[0] === 'add') {
                    taskAddCalled = true;
                    return { stdout: 'Created task 42.', stderr: '' };
                }
                
                if (nonRcArgs[0] === '_get') {
                    return { stdout: nonRcArgs[1] === '42.uuid' ? '0f8fad5b-d9cb-469f-a165-70867728950e\n' : '', stderr: '' };
                }

                if (nonRcArgs[1] === 'annotate') {
                    // nonRcArgs: ['42', 'annotate', 'annotation text']
                    annotateCalledForTask = nonRcArgs[0];
                    annotateCalledWithText = nonRcArgs[2];
                    return { stdout: 'Annotated task 42.', stderr: '' };
                }
                
                return { stdout: '', stderr: '' };
            },
        });

        // Test task creation with annotation
        const res = await request(app)
            .post('/api/task')
            .send({ 
                args: 'add Test task with annotation',
                annotation: "This is my first annotation's text",
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(taskAddCalled).toBe(true);
        expect(annotateCalledForTask).toBe('42');
        expect(annotateCalledWithText).toBe("This is my first annotation's text");
        // The new task's uuid, for a link to it.
        expect(res.body.uuid).toBe('0f8fad5b-d9cb-469f-a165-70867728950e');
    });

    test('POST /api/task without annotation field works normally', async () => {
        const dir = tmpPath('task-no-annotation');
        const taskrcPath = path.join(dir, 'taskrc');
        const dbPath = path.join(dir, 'settings.sqlite');

        let annotateWasCalled = false;

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                const command = args.find(arg => !arg.startsWith('rc.'));
                
                if (command === 'annotate') {
                    annotateWasCalled = true;
                }
                
                if (command === 'add') {
                    return { stdout: 'Created task 42.', stderr: '' };
                }
                
                return { stdout: '', stderr: '' };
            },
        });

        // Test task creation without annotation
        const res = await request(app)
            .post('/api/task')
            .send({ args: 'add Test task without annotation' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(annotateWasCalled).toBe(false);
    });

    test('POST /api/task with empty annotation does not add annotation', async () => {
        const dir = tmpPath('task-empty-annotation');
        const taskrcPath = path.join(dir, 'taskrc');
        const dbPath = path.join(dir, 'settings.sqlite');

        let annotateWasCalled = false;

        const app = createApp({
            taskdataPath: dir,
            taskrcPath,
            settingsDbPath: dbPath,
            execTaskOverride: async (args) => {
                const command = args.find(arg => !arg.startsWith('rc.'));
                
                if (command === 'annotate') {
                    annotateWasCalled = true;
                }
                
                if (command === 'add') {
                    return { stdout: 'Created task 42.', stderr: '' };
                }
                
                return { stdout: '', stderr: '' };
            },
        });

        // Test task creation with empty annotation
        const res = await request(app)
            .post('/api/task')
            .send({ 
                args: 'add Test task',
                annotation: '  '  // empty/whitespace only
            });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(annotateWasCalled).toBe(false);
    });
});
