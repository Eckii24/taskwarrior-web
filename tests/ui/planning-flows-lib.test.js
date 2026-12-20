const { describe, expect, test } = require('bun:test');
const lib = require('../../public/js/lib/planning-flows.js');

// Noon UTC: the same local day in every European/American time zone.
const at = (day) => `${day.replaceAll('-', '')}T120000Z`;
const ctx = { today: '2026-12-16', now: new Date('2026-12-16T15:00:00Z').getTime(), field: 'scheduled' };
const task = (uuid, extra = {}) => ({ uuid, description: uuid, status: 'pending', urgency: 1, ...extra });

describe('planning flow helpers', () => {
    test('open: pending or iterative, not waiting, someday or done', () => {
        expect(lib.isOpen(task('a'), ctx.now)).toBe(true);
        expect(lib.isOpen(task('w', { wait: at('2026-12-20') }), ctx.now)).toBe(false);
        expect(lib.isOpen(task('s', { wait: '99991230T000000Z' }), ctx.now)).toBe(false);
        expect(lib.isOpen(task('r', { wait: at('2026-12-10') }), ctx.now)).toBe(true);
        expect(lib.isOpen(task('d', { status: 'completed' }), ctx.now)).toBe(false);
        // Taskwarrior 3.6 iterative tasks (iter:) are open like pending ones.
        expect(lib.isOpen(task('i', { status: 'iterative', iter: 'weekly' }), ctx.now)).toBe(true);
        expect(lib.isSomeday(task('s', { wait: '99991230T000000Z' }))).toBe(true);
    });

    test('Top 3 are +next tasks planned on the day; violations and planned days follow', () => {
        const tasks = [
            task('t1', { tags: ['next'], scheduled: at('2026-12-16') }),
            task('t2', { tags: ['next'], scheduled: at('2026-12-16'), status: 'completed', end: at('2026-12-16') }),
            task('loose', { tags: ['next'] }),
            task('past', { tags: ['next'], scheduled: at('2026-12-10') }),
            task('plain', { scheduled: at('2026-12-16') }),
            ...['a', 'b', 'c', 'd'].map((id) => task(`f${id}`, { tags: ['next'], scheduled: at('2026-12-18') })),
        ];
        expect(lib.topTasks(tasks, '2026-12-16', ctx).map((t) => t.uuid)).toEqual(['t1', 't2']);
        expect(lib.topIsFull(tasks, '2026-12-18', ctx)).toBe(true);
        expect(lib.topIsFull(tasks, '2026-12-16', ctx)).toBe(false);
        expect(lib.topViolations(tasks, ctx).map((t) => t.uuid)).toEqual(['loose', 'past', 'fa', 'fb', 'fc', 'fd']);
        // 'past' is overdue, so the day is not planned yet.
        expect(lib.isDayPlanned(tasks, ctx)).toBe(false);
        expect(lib.isDayPlanned(tasks.filter((t) => t.uuid !== 'past'), ctx)).toBe(true);
    });

    test('step task lists', () => {
        const tasks = [
            task('over', { scheduled: at('2026-12-14'), urgency: 2 }),
            task('today', { scheduled: at('2026-12-16'), urgency: 5 }),
            task('later', { scheduled: at('2026-12-20') }),
            task('backlog', { urgency: 3 }),
            task('backlog2', { urgency: 4, postponed: '6.000000' }),
            task('someday', { wait: '99991230T000000Z' }),
            task('back', { wait: at('2026-12-12') }),
            task('oldwait', { wait: at('2026-11-01') }),
            task('done', { status: 'completed', end: at('2026-12-16'), scheduled: at('2026-12-16') }),
            task('doneOld', { status: 'completed', end: at('2026-12-15') }),
        ];
        const ids = (step) => lib.stepTasks(step, tasks, ctx).map((t) => t.uuid);
        expect(ids('overdue')).toEqual(['over']);
        expect(ids('open')).toEqual(['today', 'over']);
        expect(ids('done')).toEqual(['done']);
        expect(ids('someday')).toEqual(['someday', 'back']);
        expect(ids('distribute')).toEqual(['backlog2', 'backlog', 'back', 'oldwait']);
        expect(ids('postponers')).toEqual(['backlog2']);
        expect(ids('top-today')).toEqual(['today', 'done']);
        expect(ids('top-tomorrow')).toEqual([]);
        expect(lib.flowSteps('evening', tasks, ctx)).toEqual(['done', 'open', 'top-tomorrow']);
        expect(lib.flowSteps('day', tasks, ctx)).toEqual(['overdue', 'top-today']);
        expect(lib.flowSteps('week', [], ctx)).toEqual(['distribute']);
    });

    test('weeks: ISO keys and the week a planning prepares', () => {
        expect(lib.isoWeekKey('2026-12-16')).toBe('2026-W51');
        expect(lib.isoWeekKey('2027-01-01')).toBe('2026-W53');
        expect(lib.isoWeekKey('2027-01-04')).toBe('2027-W01');
        expect(lib.weekdayIndex('2026-12-20')).toBe(6);
        expect(lib.targetWeekStart('2026-12-20', 'sunday')).toBe('2026-12-21');
        expect(lib.targetWeekStart('2026-12-16', 'monday')).toBe('2026-12-14');
        expect(lib.weekDays('2026-12-21')).toHaveLength(7);
    });

    test('planningHint: week, then evening, then day', () => {
        const planned = [task('t1', { tags: ['next'], scheduled: at('2026-12-16') })];
        const settings = { plan_week_day: 'sunday', plan_evening_time: '17:00', plan_week_done: '' };
        expect(lib.planningHint({ tasks: [], ctx, time: '09:00', settings })).toBe('day');
        expect(lib.planningHint({ tasks: planned, ctx, time: '09:00', settings })).toBeNull();
        expect(lib.planningHint({ tasks: planned, ctx, time: '18:00', settings })).toBe('evening');
        expect(lib.planningHint({ tasks: [], ctx, time: '18:00', settings, dismissed: ['evening'] })).toBeNull();
        const withTomorrow = [...planned, task('t2', { tags: ['next'], scheduled: at('2026-12-17') })];
        expect(lib.planningHint({ tasks: withTomorrow, ctx, time: '18:00', settings })).toBeNull();
        const sunday = { ...ctx, today: '2026-12-20' };
        expect(lib.planningHint({ tasks: [], ctx: sunday, time: '09:00', settings })).toBe('week');
        expect(lib.planningHint({ tasks: [], ctx: sunday, time: '09:00', settings: { ...settings, plan_week_done: '2026-W52' } })).toBe('day');
        expect(lib.planningHint({ tasks: [], ctx: { ...ctx, today: '2026-12-14' }, time: '09:00', settings })).toBe('day');
    });
});
