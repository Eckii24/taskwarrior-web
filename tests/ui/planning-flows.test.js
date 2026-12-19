const { describe, expect, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest } = require('./helpers.js');
const { addDays, dateKey } = require('../../public/js/lib/planner.js');
const { isoWeekKey, targetWeekStart } = require('../../public/js/lib/planning-flows.js');

const today = () => dateKey(new Date());
const tomorrow = () => addDays(today(), 1);

// Settings that keep the week and evening hints quiet unless a test wants them.
function quietBackend() {
    const backend = createMockBackend();
    backend.state.settings.planner_date_field = 'scheduled';
    backend.state.settings.plan_evening_time = '23:59';
    backend.state.settings.plan_week_done = isoWeekKey(targetWeekStart(today(), 'sunday'));
    return backend;
}

const task = (uuid, extra = {}) => ({ uuid, description: uuid, status: 'pending', urgency: 1, ...extra });
const byUuid = (backend, uuid) => backend.state.tasks.find((t) => t.uuid === uuid);
const button = (root, text) => Array.from(root.querySelectorAll('button')).find((btn) => btn.textContent.trim() === text);
const flowView = () => document.querySelector('.flow-view');

describe('Planning flows', () => {
    setupUiTest();

    test('hint banner: day not planned, later dismisses it, a Top 3 today plans the day', async () => {
        const backend = quietBackend();
        backend.state.tasks.push(task('a', { scheduled: today() }));
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const hint = () => document.querySelector('.planning-hint');
        expect(hint().textContent).toContain('Today is not planned yet.');
        button(hint(), 'Later').click();
        await settle(vm);
        expect(hint()).toBeNull();

        localStorage.clear();
        vm.planning.dismissed = {};
        byUuid(backend, 'a').tags = ['next'];
        await vm.loadPlanningData();
        await settle(vm);
        expect(hint()).toBeNull();

        // In the evening: close the day until tomorrow has a Top 3.
        vm.settingsAppLoaded = { ...vm.settingsAppLoaded, plan_evening_time: '00:00' };
        await settle(vm);
        expect(hint().textContent).toContain("Close the day and pick tomorrow's Top 3.");
    });

    test('close the day: done list, decide open tasks, pick tomorrow\'s Top 3', async () => {
        const backend = quietBackend();
        backend.state.tasks.push(
            task('finished', { status: 'completed', end: today(), scheduled: today(), tags: ['next'] }),
            task('left', { scheduled: today(), urgency: 5 }),
            task('planned', { scheduled: tomorrow() }),
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.openPlanningFlow('evening');
        await settle(vm);
        expect(vm.flow.steps).toEqual(['done', 'open', 'top-tomorrow']);
        expect(flowView().querySelector('.flow-step-title').textContent).toBe('Done today');
        expect(flowView().querySelector('.flow-list').textContent).toContain('finished');

        button(flowView(), 'Next').click();
        await settle(vm);
        const card = flowView().querySelector('.flow-card');
        expect(card.querySelector('.flow-card-title').textContent).toBe('left');
        expect(Array.from(card.querySelectorAll('.flow-action')).map((btn) => btn.textContent.trim()))
            .toEqual(['Tomorrow', 'Date…', 'Someday', 'Done', 'Delete', 'Skip']);
        button(card, 'Tomorrow').click();
        await settle(vm);
        expect(byUuid(backend, 'left').scheduled).toBe(tomorrow());
        expect(flowView().querySelector('.flow-empty').textContent).toBe('All decided here.');

        button(flowView(), 'Next').click();
        await settle(vm);
        expect(flowView().querySelector('.flow-step-title').textContent).toBe("Tomorrow's Top 3");
        const toggle = flowView().querySelector('input[aria-label="Top 3: left"]');
        toggle.click();
        await settle(vm);
        expect(byUuid(backend, 'left').tags).toEqual(['next']);
        expect(flowView().querySelector('.flow-count').textContent).toBe('1 / 3 picked');

        button(flowView(), 'Finish').click();
        await settle(vm);
        expect(flowView()).toBeNull();
        expect(vm.toast.text).toBe('Day closed');
    });

    test('plan today: moving a +next task asks to keep it; a full day drops +next; the limit is hard', async () => {
        const backend = quietBackend();
        backend.state.tasks.push(
            task('late', { scheduled: addDays(today(), -2), tags: ['next'], urgency: 9 }),
            task('late2', { scheduled: addDays(today(), -1), tags: ['next'], urgency: 8 }),
            task('t1', { scheduled: today() }),
            task('t2', { scheduled: today() }),
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.openPlanningFlow('day');
        await settle(vm);
        expect(vm.flow.steps).toEqual(['overdue', 'top-cleanup', 'top-today']);
        let card = flowView().querySelector('.flow-card');
        expect(card.textContent).toContain('late');
        button(card, 'Today').click();
        await settle(vm);
        expect(flowView().querySelector('.flow-question-text').textContent).toBe('Keep it in the Top 3 on Today?');
        button(flowView().querySelector('.flow-card'), 'Keep +next').click();
        await settle(vm);
        expect(byUuid(backend, 'late')).toMatchObject({ scheduled: today(), tags: ['next'] });

        // Fill today's Top 3, then move the second one: its +next goes without asking.
        byUuid(backend, 't1').tags = ['next'];
        byUuid(backend, 't2').tags = ['next'];
        await vm.loadPlanningData();
        await settle(vm);
        card = flowView().querySelector('.flow-card');
        expect(card.textContent).toContain('late2');
        button(card, 'Today').click();
        await settle(vm);
        expect(byUuid(backend, 'late2').scheduled).toBe(today());
        expect(byUuid(backend, 'late2').tags).toEqual([]);
        expect(vm.toast.text).toContain('Top 3 of that day is full, removed +next');

        vm.flow.stepIndex = 2;
        await settle(vm);
        expect(flowView().querySelector('.flow-count').textContent).toBe('3 / 3 picked');
        expect(flowView().querySelector('input[aria-label="Top 3: late2"]').disabled).toBe(true);
        expect(flowView().querySelector('input[aria-label="Top 3: t1"]').disabled).toBe(false);
    });

    test('someday parks a task: wait:someday, no plan date, no +next', async () => {
        const backend = quietBackend();
        backend.state.tasks.push(task('old', { scheduled: addDays(today(), -3), tags: ['next', 'home'] }));
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.openPlanningFlow('day');
        await settle(vm);
        button(flowView().querySelector('.flow-card'), 'Someday').click();
        await settle(vm);
        const old = byUuid(backend, 'old');
        expect(old.wait).toBe('someday');
        expect(old.scheduled).toBeUndefined();
        expect(old.tags).toEqual(['home']);
    });

    test('plan the week: distribute the backlog, review postponers, remember the week', async () => {
        const backend = quietBackend();
        backend.state.settings.plan_week_done = '';
        backend.state.tasks.push(
            task('loose', { urgency: 3, due: addDays(today(), 10) }),
            task('dodger', { scheduled: addDays(today(), 3), postponed: '6.000000' }),
            task('parked', { status: 'waiting', wait: '99991230T000000Z' }),
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.openPlanningFlow('week');
        await settle(vm);
        expect(vm.flow.steps).toEqual(['someday', 'distribute', 'postponers']);
        expect(flowView().querySelector('.flow-card').textContent).toContain('parked');
        expect(button(flowView().querySelector('.flow-card'), 'Someday')).toBeUndefined();
        button(flowView().querySelector('.flow-card'), 'Keep').click();
        await settle(vm);

        button(flowView(), 'Next').click();
        await settle(vm);
        const monday = targetWeekStart(today(), 'sunday');
        const chips = flowView().querySelectorAll('.flow-distribute-row .flow-day-chip');
        expect(chips).toHaveLength(8);
        chips[0].click();
        await settle(vm);
        expect(byUuid(backend, 'loose').scheduled).toBe(monday);

        button(flowView(), 'Next').click();
        await settle(vm);
        const card = flowView().querySelector('.flow-card');
        expect(card.querySelector('.flow-badge-postponed').textContent).toBe('Postponed 6×');
        button(card, 'Split').click();
        await settle(vm);
        expect(vm.modal).toMatchObject({ open: true, type: 'add', project: '' });
        vm.closeModal();
        await settle(vm);

        button(flowView(), 'Finish').click();
        await settle(vm);
        expect(backend.state.settings.plan_week_done).toBe(isoWeekKey(monday));
        expect(vm.toast.text).toBe('Week planned');
    });

    test('planner header starts the flows', async () => {
        const backend = quietBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectPlanner();
        await settle(vm);
        button(document.querySelector('.planner-flow-buttons'), 'Plan week').click();
        await settle(vm);
        expect(flowView().getAttribute('aria-label')).toBe('Plan the week');
        document.querySelector('.flow-view [aria-label="Close planning"]').click();
        await settle(vm);
        expect(flowView()).toBeNull();
    });
});
