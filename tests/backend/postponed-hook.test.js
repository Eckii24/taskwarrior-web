const { describe, expect, test } = require('bun:test');
const path = require('path');

const HOOK = path.join(__dirname, '../../hooks/on-modify-postponed.py');

// Runs the on-modify hook like Taskwarrior does: old and new task as JSON lines on stdin.
function runHook(oldTask, newTask) {
    const result = Bun.spawnSync(['python3', HOOK], {
        stdin: Buffer.from(`${JSON.stringify(oldTask)}\n${JSON.stringify(newTask)}\n`),
        env: { ...process.env, TZ: 'Europe/Berlin' },
    });
    expect(result.exitCode).toBe(0);
    return JSON.parse(result.stdout.toString());
}

const base = { uuid: 'u1', description: 'Task', status: 'pending' };
// 2026-12-20 00:00 and 2026-12-21 00:00 in Europe/Berlin.
const DAY1 = '20261219T230000Z';
const DAY2 = '20261220T230000Z';

describe('on-modify-postponed hook', () => {
    test('counts a scheduled date moved to a later day', () => {
        expect(runHook({ ...base, scheduled: DAY1 }, { ...base, scheduled: DAY2 }).postponed).toBe(1);
        expect(runHook({ ...base, scheduled: DAY1, postponed: '2.000000' }, { ...base, scheduled: DAY2, postponed: '2.000000' }).postponed).toBe(3);
    });

    test('ignores first planning, pulling earlier, clearing and moves within the same day', () => {
        expect(runHook(base, { ...base, scheduled: DAY2 }).postponed).toBeUndefined();
        expect(runHook({ ...base, scheduled: DAY2 }, { ...base, scheduled: DAY1 }).postponed).toBeUndefined();
        expect(runHook({ ...base, scheduled: DAY1 }, base).postponed).toBeUndefined();
        expect(runHook({ ...base, scheduled: DAY1 }, { ...base, scheduled: '20261220T100000Z' }).postponed).toBeUndefined();
        expect(runHook({ ...base, scheduled: DAY1 }, { ...base, scheduled: DAY1, wait: '99991230T000000Z' }).postponed).toBeUndefined();
    });

    test('uses due only for tasks without a scheduled date, and counts once', () => {
        expect(runHook({ ...base, due: DAY1 }, { ...base, due: DAY2 }).postponed).toBe(1);
        // Planned by scheduled: a later deadline alone is no postponement.
        expect(runHook({ ...base, scheduled: DAY1, due: DAY1 }, { ...base, scheduled: DAY1, due: DAY2 }).postponed).toBeUndefined();
        expect(runHook({ ...base, scheduled: DAY1, due: DAY1 }, { ...base, scheduled: DAY2, due: DAY2 }).postponed).toBe(1);
    });

    test('skips recurring templates and leaves other changes untouched', () => {
        const template = { ...base, status: 'recurring', recur: 'weekly' };
        expect(runHook({ ...template, due: DAY1 }, { ...template, due: DAY2 }).postponed).toBeUndefined();
        const unchanged = runHook({ ...base, scheduled: DAY1 }, { ...base, scheduled: DAY1, priority: 'H', description: 'Grüße' });
        expect(unchanged).toEqual({ ...base, scheduled: DAY1, priority: 'H', description: 'Grüße' });
    });
});
