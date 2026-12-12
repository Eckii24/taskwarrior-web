const { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } = require('bun:test');
const fs = require('fs');
const path = require('path');
const { createMockBackend } = require('./mockBackend.js');

function loadIndexHtml() {
    const htmlPath = path.join(__dirname, '..', '..', 'public', 'index.html');
    return fs.readFileSync(htmlPath, 'utf8');
}

function taskArgsText(body) {
    return Array.isArray(body?.args) ? body.args.join(' ') : String(body?.args || '');
}

async function flushPromises(vm, ticks = 1) {
    const count = Math.max(1, Number(ticks) || 1);
    for (let i = 0; i < count; i++) {
        await Promise.resolve();
        if (vm && typeof vm.$nextTick === 'function') {
            await vm.$nextTick();
        }
        await Promise.resolve();
    }
}

function mountWithBackend(backend) {
    const TaskwarriorWeb = require('../../public/js/index.js');
    const { vm } = TaskwarriorWeb.mountTaskwarriorApp({ element: '#app', fetchImpl: backend.fetchImpl });
    return { vm, TaskwarriorWeb };
}

describe('Taskwarrior Web UI (component-style)', () => {
    const originalTz = process.env.TZ;

    beforeAll(() => {
        // Ensure we run with a non-UTC timezone so Zulu timestamps
        // are validated against local rendering.
        process.env.TZ = 'Europe/Berlin';
    });

    afterAll(() => {
        process.env.TZ = originalTz;
    });

    beforeEach(() => {
        jest.useFakeTimers();
        document.documentElement.innerHTML = loadIndexHtml();

        // Reset URL between tests.
        window.history.replaceState({}, '', 'http://localhost/');
        jest.restoreAllMocks();
    });

    afterEach(() => {
        jest.runOnlyPendingTimers();
        jest.clearAllTimers();
        jest.useRealTimers();
    });

    function dispatchKey(el, key, opts = {}) {
        const event = {
            key,
            target: el,
            preventDefault: jest.fn(),
            stopPropagation: jest.fn(),
            ...opts,
        };
        return event;
    }

    test('mounts and loads initial tasks', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        expect(vm.tasks).toHaveLength(1);
        expect(Array.isArray(vm.taskGroups)).toBe(true);
        expect(document.body.textContent).toContain('Hello');
    });

    test('Planner shows urgency only in fixed Unplanned and writes noninteractive date mutations', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 7 };
        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const dates = vm.plannerDates();
        backend.state.tasks.push(
            { uuid: 'planned', description: 'Planned', status: 'pending', urgency: 10, scheduled: `${dates[0].replaceAll('-', '')}T120000Z` },
            { uuid: 'unplanned', description: 'Unplanned', status: 'pending', urgency: 2 },
        );

        await vm.selectPlanner();
        await flushPromises(vm, 4);
        expect(vm.mainMode).toBe('planner');
        expect(vm.plannerDates()).toHaveLength(7);
        expect(vm.plannerTasksForDate(dates[0]).map((task) => task.uuid)).toEqual(['planned']);
        expect(vm.unplannedPlannerTasks().map((task) => task.uuid)).toEqual(['unplanned']);
        expect(document.querySelector('.planner-day-column .urgency')).toBeFalsy();
        const unplannedUrgency = document.querySelector('.planner-unplanned .urgency');
        expect(unplannedUrgency).toBeTruthy();
        expect(unplannedUrgency.querySelector('svg.meta-icon')).toBeTruthy();
        expect(unplannedUrgency.querySelector('.urgency-value').textContent).toBe('2.00');
        expect(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'styles.css'), 'utf8')).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.planner-unplanned \.urgency\s*\{\s*display:\s*inline-flex;/);

        await vm.planTasksOnDate(['unplanned'], dates[1]);
        expect(backend.state.tasks.find((task) => task.uuid === 'unplanned').scheduled).toBe(dates[1]);
        expect(seen).toContainEqual(['rc.recurrence.confirmation=no', 'unplanned', 'mod', `scheduled:${dates[1]}`]);
        await vm.unplanTasks(['unplanned']);
        expect(backend.state.tasks.find((task) => task.uuid === 'unplanned').scheduled).toBeUndefined();
        expect(seen).toContainEqual(['rc.recurrence.confirmation=no', 'unplanned', 'mod', 'scheduled:']);
    });

    test('Planner headings remain outside independently scrolling task lists', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 5 };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push(
            { uuid: 'planned-list', description: 'Planned list', status: 'pending', urgency: 1, scheduled: today },
            { uuid: 'unplanned-list', description: 'Unplanned list', status: 'pending', urgency: 1 },
        );

        await vm.selectPlanner();
        await flushPromises(vm, 4);

        const desktopDay = document.querySelector('.planner-day-column');
        const unplanned = document.querySelector('.planner-unplanned');
        const mobileDay = document.querySelector('.planner-mobile-day');
        for (const section of [desktopDay, unplanned, mobileDay]) {
            expect(section.children[0].matches('header, h2, .planner-backlog-header')).toBe(true);
            expect(section.children[1].classList.contains('planner-task-list')).toBe(true);
            expect(section.children[1].querySelector('.planner-card')).toBeTruthy();
        }

        const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
        desktopDay.children[1].dispatchEvent(dropEvent);
        expect(dropEvent.defaultPrevented).toBe(true);

        const styles = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'styles.css'), 'utf8');
        expect(styles).toMatch(/\.planner-task-list\s*\{[^}]*overflow-y:\s*auto;/);
        expect(styles).not.toMatch(/\.planner-day-column > header\s*\{[^}]*position:\s*sticky/);
        expect(styles).not.toMatch(/\.planner-unplanned h2, \.planner-mobile-day h2\s*\{[^}]*position:\s*sticky/);
    });

    test('Planner highlights active drop targets and uses a compact ghost for Unplanned tasks', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 5 };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const [today, tomorrow] = vm.plannerDates();
        backend.state.tasks.push(
            { uuid: 'day-task', description: 'Day task', status: 'pending', scheduled: today },
            { uuid: 'unplanned-task', description: 'Unplanned task', status: 'pending', urgency: 3 },
        );
        await vm.selectPlanner();
        await flushPromises(vm, 4);

        vm.onPlannerDragStart('day-task', { dataTransfer: { effectAllowed: '', setData: jest.fn() } });
        vm.onPlannerDragOver(tomorrow);
        await flushPromises(vm, 1);
        const dayColumns = Array.from(document.querySelectorAll('.planner-day-column:not(.planner-before-today)'));
        expect(dayColumns.find((column) => column.textContent.includes(vm.formatPlannerDate(tomorrow))).classList.contains('planner-drop-target')).toBe(true);
        expect(document.querySelector('.planner-unplanned').classList.contains('planner-drop-target')).toBe(false);

        const dataTransfer = { effectAllowed: '', setData: jest.fn(), setDragImage: jest.fn() };
        const unplannedCard = document.querySelector('.planner-unplanned .planner-card');
        vm.onPlannerDragStart('unplanned-task', { dataTransfer, currentTarget: unplannedCard }, true);
        const [preview] = dataTransfer.setDragImage.mock.calls[0];
        expect(preview.classList.contains('planner-drag-preview')).toBe(true);
        expect(preview.style.width).toBe('160px');
        expect(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'styles.css'), 'utf8')).toMatch(/\.planner-drag-preview \.urgency\s*\{\s*display:\s*none;/);

        vm.onPlannerDragOver(today);
        await flushPromises(vm, 1);
        expect(dayColumns.find((column) => column.textContent.includes(vm.formatPlannerDate(today))).classList.contains('planner-drop-target')).toBe(true);
        vm.onPlannerDragOver('');
        await flushPromises(vm, 1);
        expect(document.querySelector('.planner-unplanned').classList.contains('planner-drop-target')).toBe(true);

        vm.onPlannerDragEnd();
        await flushPromises(vm, 1);
        expect(document.querySelector('.planner-drop-target')).toBeFalsy();
    });

    test('Planner skips drops on their source day or Unplanned', async () => {
        const backend = createMockBackend();
        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            const args = pathname === '/api/task' && method === 'POST' ? JSON.parse(String(init.body)).args : [];
            if (args.includes('mod')) commands.push(args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push(
            { uuid: 'same-day', description: 'Same day', status: 'pending', due: today },
            { uuid: 'same-unplanned', description: 'Same Unplanned', status: 'pending' },
        );
        await vm.selectPlanner();
        await flushPromises(vm, 4);

        const dataTransfer = { effectAllowed: '', setData: jest.fn(), getData: jest.fn(() => 'same-day') };
        vm.onPlannerDragStart('same-day', { dataTransfer });
        await vm.onPlannerDrop(today, { dataTransfer });
        dataTransfer.getData.mockReturnValue('same-unplanned');
        vm.onPlannerDragStart('same-unplanned', { dataTransfer });
        await vm.onPlannerDrop('', { dataTransfer });

        expect(commands).toEqual([]);
        expect(vm.planner.draggedUuid).toBeNull();
        expect(vm.planner.dragSource).toBeNull();
    });

    test('Planner renders urgency-sorted before-today tasks only when present', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 5 };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const dates = vm.plannerDates();
        const yesterday = new Date(`${dates[0]}T12:00:00`);
        yesterday.setDate(yesterday.getDate() - 1);
        const priorDate = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
        backend.state.tasks.push(
            { uuid: 'prior-low', description: 'Prior low', status: 'pending', urgency: 1, scheduled: priorDate },
            { uuid: 'prior-high', description: 'Prior high', status: 'pending', urgency: 9, scheduled: priorDate },
            { uuid: 'today-low', description: 'Today low', status: 'pending', urgency: 2, scheduled: dates[0] },
            { uuid: 'today-high', description: 'Today high', status: 'pending', urgency: 7, scheduled: dates[0] },
        );

        await vm.selectPlanner();
        await flushPromises(vm, 4);
        expect(vm.beforeTodayPlannerTasks().map((task) => task.uuid)).toEqual(['prior-high', 'prior-low']);
        expect(vm.plannerTasksForDate(dates[0]).map((task) => task.uuid)).toEqual(['today-high', 'today-low']);
        expect(document.querySelectorAll('.planner-columns .planner-day-column')).toHaveLength(6);
        expect(Array.from(document.querySelectorAll('.planner-columns .planner-before-today .task-desc-text')).map((el) => el.textContent)).toEqual(['Prior high', 'Prior low']);

        const mobileSection = document.querySelector('.planner-mobile-before-today');
        expect(mobileSection).toBeTruthy();
        expect(mobileSection.textContent).toContain('Before today (2)');
        expect(mobileSection.querySelectorAll('.planner-card')).toHaveLength(0);
        mobileSection.querySelector('button').click();
        await flushPromises(vm, 2);
        expect(Array.from(mobileSection.querySelectorAll('.planner-card .task-desc-text')).map((el) => el.textContent)).toEqual(['Prior high', 'Prior low']);

        vm.planner.tasks = [];
        await flushPromises(vm, 2);
        expect(document.querySelector('.planner-columns .planner-before-today')).toBeFalsy();
        expect(document.querySelector('.planner-mobile-before-today')).toBeFalsy();
    });

    test('Planner shows a week from Monday with Later, carry-over, day load and deadlines', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, planner_date_field: 'scheduled', planner_days: 7, planner_start: 'monday', planner_capacity: 3 };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const { addDays } = require('../../public/js/lib/planner.js');
        const today = vm.plannerTodayKey();
        const week = vm.plannerDates();
        expect(week).toHaveLength(7);
        expect(new Date(`${week[0]}T12:00:00`).getDay()).toBe(1);
        expect(week).toContain(today);
        const later = addDays(week[6], 3);
        const overdue = addDays(today, -10);
        backend.state.tasks.push(
            { uuid: 'd1', description: 'One', status: 'pending', urgency: 4, scheduled: today, estimate: 'PT1H' },
            { uuid: 'd2', description: 'Two', status: 'pending', urgency: 3, scheduled: today, estimate: 'PT30M', due: addDays(today, -1) },
            { uuid: 'd3', description: 'Three', status: 'pending', urgency: 2, scheduled: today },
            { uuid: 'd4', description: 'Four', status: 'pending', urgency: 1, scheduled: today, due: addDays(today, 2) },
            { uuid: 'late', description: 'Far away', status: 'pending', urgency: 1, scheduled: later },
            { uuid: 'old', description: 'Forgotten', status: 'pending', urgency: 1, scheduled: overdue },
        );

        await vm.selectPlanner();
        await flushPromises(vm, 6);

        // Tasks after the range are no longer invisible.
        expect(vm.laterPlannerTasks().map((task) => task.uuid)).toEqual(['late']);
        expect(document.querySelector('.planner-later .meta-planned')).toBeTruthy();
        expect(vm.beforeTodayPlannerTasks().map((task) => task.uuid)).toEqual(['old']);

        const todayColumn = document.querySelector('.planner-day-column.planner-today');
        expect(todayColumn.classList.contains('planner-overloaded')).toBe(true);
        expect(todayColumn.querySelector('.planner-day-meta').textContent).toBe('4 tasks · 1h 30m · over limit');
        const deadline = (uuid) => todayColumn.querySelector(`[data-task-uuid="${uuid}"] .meta-deadline`);
        expect(deadline('d2').classList.contains('late')).toBe(true);
        expect(deadline('d4').classList.contains('late')).toBe(false);
        expect(deadline('d1')).toBeNull();
        expect(document.querySelector('.planner-day-column:not(.planner-today):not(.planner-before-today):not(.planner-later) .planner-drop-hint').textContent).toBe('Drop tasks here');

        // Paging moves by a week and back.
        document.querySelector('[aria-label="Next range"]').click();
        await flushPromises(vm, 2);
        expect(vm.plannerDates()[0]).toBe(addDays(week[0], 7));
        expect(vm.earlierPlannerLabel()).toBe('Earlier');
        Array.from(document.querySelectorAll('.planner-range button')).find((btn) => btn.textContent.trim() === 'Today').click();
        await flushPromises(vm, 2);
        expect(vm.plannerDates()).toEqual(week);

        // Carry over everything planned before today.
        const carry = document.querySelector('.planner-carry-over');
        expect(carry.textContent.trim()).toBe(`Move ${vm.overduePlannerTasks().length} overdue to today`);
        carry.click();
        await flushPromises(vm, 8);
        expect(backend.state.tasks.find((task) => task.uuid === 'old').scheduled).toBe(today);
        expect(document.querySelector('.planner-carry-over')).toBeNull();
    });

    test('Planner plans from the popover, completes cards and filters the backlog', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 5, planner_start: 'today' };
        backend.state.tasks.push(
            { uuid: 'b1', description: 'Water plants', status: 'pending', urgency: 1, project: 'Home.Garden' },
            { uuid: 'b2', description: 'Write report', status: 'pending', urgency: 5, project: 'Work', due: '20991231T000000Z' },
            { uuid: 'b3', description: 'Call bank', status: 'pending', urgency: 3, tags: ['phone'] },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        await vm.selectPlanner();
        await flushPromises(vm, 6);

        const backlog = () => Array.from(document.querySelectorAll('.planner-unplanned .task-desc-text')).map((el) => el.textContent);
        expect(backlog()).toEqual(['Write report', 'Call bank', 'Water plants']);
        expect(document.querySelector('.planner-backlog-header .planner-day-meta').textContent).toBe('3');
        vm.planner.backlogQuery = '+phone';
        await flushPromises(vm, 1);
        expect(backlog()).toEqual(['Call bank']);
        vm.planner.backlogQuery = 'nothing-like-this';
        await flushPromises(vm, 1);
        expect(document.querySelector('.planner-unplanned .empty-state').textContent).toBe('No unplanned tasks match the filter.');
        vm.planner.backlogQuery = '';
        vm.planner.backlogSort = 'project';
        await flushPromises(vm, 1);
        expect(backlog()).toEqual(['Water plants', 'Write report', 'Call bank']);

        // The calendar button plans by the planner field (scheduled), not the reschedule attribute (due).
        document.querySelector('.planner-unplanned [data-task-uuid="b1"] .reschedule button').click();
        await flushPromises(vm, 2);
        const choices = Array.from(document.querySelectorAll('.reschedule-pop-teleported .plan-choice'));
        expect(choices.map((btn) => btn.textContent.trim()).slice(0, 2)).toEqual(['Today', 'Tomorrow']);
        expect(choices).toHaveLength(7);
        choices[1].click();
        await flushPromises(vm, 8);
        const { addDays } = require('../../public/js/lib/planner.js');
        expect(backend.state.tasks.find((task) => task.uuid === 'b1')).toMatchObject({ scheduled: addDays(vm.plannerTodayKey(), 1) });
        expect(backend.state.tasks.find((task) => task.uuid === 'b1').due).toBeUndefined();
        expect(vm.reschedule.open).toBe(false);

        // Cards in the planner can be completed directly.
        const checkbox = document.querySelector('.planner-card[data-task-uuid="b3"] .task-check input');
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change'));
        await flushPromises(vm, 8);
        expect(backend.state.tasks.find((task) => task.uuid === 'b3').status).toBe('completed');
        expect(document.querySelector('.planner-card[data-task-uuid="b3"]')).toBeNull();
    });

    test('Planner cards reuse task cards and use the global reschedule UI', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due,scheduled,wait', planner_date_field: 'due', planner_days: 5 };
        const description = 'A deliberately long Planner task description that exceeds fifty characters for display';
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push({ uuid: 'planner-card', description, status: 'pending', urgency: 4, due: today, tags: ['work'], annotations: [{ description: 'note' }] });

        await vm.selectPlanner();
        await flushPromises(vm, 4);

        const card = document.querySelector('.planner-day-column .planner-card');
        expect(card.classList.contains('task-card')).toBe(true);
        expect(card.querySelector('.task-desc-text').textContent).toBe(`${description.slice(0, 50).trimEnd()}…`);
        expect(card.querySelectorAll('button')).toHaveLength(1);
        const trigger = card.querySelector('.reschedule button');
        expect(trigger.classList.contains('icon-btn')).toBe(true);
        expect(trigger.classList.contains('small')).toBe(true);
        expect(trigger.title).toBe('Reschedule task');
        expect(trigger.getAttribute('aria-label')).toBe(`Reschedule task: ${description}`);
        expect(card.getAttribute('role')).toBe('button');
        expect(card.getAttribute('tabindex')).toBe('0');
        expect(card.getAttribute('aria-label')).toBe(`Edit task: ${description}`);
        expect(card.querySelector('.meta-due, .meta-scheduled, .meta-wait, .urgency')).toBeFalsy();
        expect(card.querySelector('.meta-annotations svg.meta-icon')).toBeTruthy();
        expect(card.textContent).not.toContain('Notes');

        trigger.click();
        await flushPromises(vm, 2);
        expect(vm.modal.open).toBe(false);
        expect(vm.reschedule.taskUuid).toBe('planner-card');
        const popover = document.body.querySelector('.reschedule-pop-teleported');
        expect(popover).toBeTruthy();
        expect(card.contains(popover)).toBe(false);
        // In the planner the popover changes the planner field, not the reschedule attributes.
        expect(vm.reschedule.fields).toEqual(['due']);
        expect(popover.querySelector('.reschedule-title').textContent).toBe('Plan');
        expect(popover.querySelector('.reschedule-header-row button').textContent.trim()).toBe('Due');
        expect(Array.from(popover.querySelectorAll('.plan-choice')).slice(0, 2).map((chip) => chip.textContent.trim())).toEqual(['Today', 'Tomorrow']);
        expect(Array.from(popover.querySelectorAll('.reschedule-toolbar [aria-label]')).map((control) => control.getAttribute('aria-label'))).toEqual(['Today', 'Tomorrow', 'Next week', 'Calendar', 'Clear']);
        expect(popover.querySelector('[aria-label="Set"]')).toBeTruthy();

        trigger.click();
        card.click();
        await flushPromises(vm, 4);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.description).toBe(description);

        vm.closeModal();
        vm.toggleMultiSelectMode();
        await flushPromises(vm, 1);
        card.click();
        expect(vm.selectedTaskUuids.has('planner-card')).toBe(true);
    });

    test('treats last token as report and appends to export', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Urgent report', status: 'pending', urgency: 2, tags: ['urgent'] });

        backend.state.reports = ['newest'];

        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const body = init.body ? JSON.parse(String(init.body)) : {};
            if (Array.isArray(body.args)) {
                seen.push(body.args.join(' '));
            } else if (body.args) {
                seen.push(String(body.args));
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        // Simulate search selection (doesn't auto-load tasks).
        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending newest';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await flushPromises(vm, 6);

        expect(seen.some((args) => args.trim() === 'status:pending export newest')).toBe(true);
    });

    test('applies report.sort when export order is unstable', async () => {
        const backend = createMockBackend();
        backend.state.reports = ['prio'];

        // Return tasks in non-sorted order; UI should apply report.prio.sort
        // (Taskwarrior format, priority ordered by uda.priority.values H,M,L).
        backend.state.tasks = [
            { uuid: 'u1', description: 'Low', status: 'pending', urgency: 1, priority: 'L' },
            { uuid: 'u2', description: 'None', status: 'pending', urgency: 1 },
            { uuid: 'u3', description: 'High', status: 'pending', urgency: 1, priority: 'H' },
            { uuid: 'u4', description: 'Medium', status: 'pending', urgency: 1, priority: 'M' },
        ];

        backend.state.taskConfig['report.prio.sort'] = 'priority-,description+/';

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending prio';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await flushPromises(vm, 6);

        expect(vm.tasks.map((t) => t.description)).toEqual(['High', 'Medium', 'Low', 'None']);
    });

    test('defaults to urgency sorting when not using report', async () => {
        const backend = createMockBackend();
        backend.state.tasks = [
            { uuid: 'u1', description: 'Low', status: 'pending', urgency: 1 },
            { uuid: 'u2', description: 'High', status: 'pending', urgency: 3 },
        ];

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await flushPromises(vm, 6);

        expect(vm.tasks.map((t) => t.description)).toEqual(['High', 'Low']);
    });

    test('ignores stale task responses after a newer search', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const taskResponse = (description) => ({
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    output: JSON.stringify([{ uuid: description, description, status: 'pending', urgency: 1 }]),
                    error: '',
                };
            },
        });

        let resolveSlow;
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.includes('slow')) {
                return await new Promise((resolve) => {
                    resolveSlow = () => resolve(taskResponse('Slow result'));
                });
            }
            if (args.includes('fast')) return taskResponse('Fast result');
            return null;
        };

        vm.selectedView = { type: 'search' };
        vm.lastSearch = { term: 'slow', pendingOnly: false };
        const slowRequest = vm.refreshCurrentPanel();
        await flushPromises(vm, 2);

        vm.lastSearch = { term: 'fast', pendingOnly: false };
        await vm.refreshCurrentPanel();
        expect(vm.tasks.map((task) => task.description)).toEqual(['Fast result']);

        resolveSlow();
        await slowRequest;
        await flushPromises(vm, 2);
        expect(vm.tasks.map((task) => task.description)).toEqual(['Fast result']);
    });

    test('renders due, scheduled, and waiting dates in task list', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Dates',
            status: 'pending',
            urgency: 1.5,
            due: '2025-01-03',
            scheduled: '2025-01-04',
            wait: '2099-01-05',
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const card = document.querySelector('.task-card');
        expect(card).toBeTruthy();

        const dueEl = card.querySelector('.meta.meta-due');
        expect(dueEl).toBeTruthy();
        expect(dueEl.textContent).toContain('03.01.2025');

        const scheduledEl = card.querySelector('.meta.meta-scheduled');
        expect(scheduledEl).toBeTruthy();
        expect(scheduledEl.textContent).toContain('04.01.2025');

        const waitEl = card.querySelector('.meta.meta-wait');
        expect(waitEl).toBeTruthy();
        expect(waitEl.textContent).toContain('05.01.2099');
    });

    test('applies taskrc colors to due/scheduled tasks', async () => {
        // This test relies on Taskwarrior-style color rules like `color.due.today`.
        // With Jest fake timers, we must set the system time so "today" is stable.
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = [
            '# taskrc',
            'color.pending=white',
            'color.due.today=bold red',
            'color.scheduled.today=yellow on blue',
            '',
        ].join('\n');

        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Due task',
            status: 'pending',
            urgency: 1.5,
            due: '20250103T000000Z',
        });

        backend.state.tasks.push({
            uuid: 'uuid-2',
            description: 'Scheduled task',
            status: 'pending',
            urgency: 1.5,
            scheduled: '20250103T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        const cards = Array.from(document.querySelectorAll('.task-card'));
        expect(cards).toHaveLength(2);

        const dueText = cards.find((card) => card.textContent.includes('Due task'));
        expect(dueText).toBeTruthy();

        const dueDesc = dueText.querySelector('.task-desc-text');
        expect(dueDesc).toBeTruthy();
        expect(dueDesc.style.color).toBe('rgb(255, 0, 0)');
        expect(dueDesc.style.fontWeight).toBe('bold');

        const scheduledCard = cards.find((card) => card.textContent.includes('Scheduled task'));
        expect(scheduledCard).toBeTruthy();
        expect(scheduledCard.style.backgroundColor).toBe('rgb(0, 0, 255)');

        const scheduledDesc = scheduledCard.querySelector('.task-desc-text');
        expect(scheduledDesc.style.color).toBe('rgb(255, 255, 0)');
    });

    test('applies rule.precedence.color from the Taskwarrior config', async () => {
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = 'color.due.today=bold red\ncolor.scheduled=yellow on blue\n';
        backend.state.taskConfig['rule.precedence.color'] = 'due.today,scheduled';
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Due and scheduled',
            status: 'pending',
            urgency: 1.5,
            due: '20250103T000000Z',
            scheduled: '20250102T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 10);

        expect(vm.taskrcColorPrecedence).toBe('due.today,scheduled');
        const card = document.querySelector('.task-card');
        expect(card.querySelector('.task-desc-text').style.color).toBe('rgb(255, 0, 0)');
        expect(card.style.backgroundColor).toBe('');

        // Without a configured value Taskwarrior's default applies: scheduled before due.today.
        backend.state.taskConfig['rule.precedence.color'] = '';
        await vm.loadColorPrecedence();
        await flushPromises(vm, 2);
        expect(card.querySelector('.task-desc-text').style.color).toBe('rgb(255, 255, 0)');
        expect(card.style.backgroundColor).toBe('rgb(0, 0, 255)');
    });

    test('keeps taskrc-based colors after refresh with updated task data', async () => {
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = [
            '# taskrc',
            'color.pending=white',
            'color.due.today=bold red',
            'color.scheduled.today=yellow on blue',
            '',
        ].join('\n');

        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Becomes due today',
            status: 'pending',
            urgency: 1.5,
        });

        backend.state.tasks.push({
            uuid: 'uuid-2',
            description: 'Scheduled today stays colored',
            status: 'pending',
            urgency: 1.5,
            scheduled: '20250103T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 10);

        const scheduledCardBefore = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Scheduled today stays colored'));
        expect(scheduledCardBefore).toBeTruthy();
        expect(scheduledCardBefore.style.backgroundColor).toBe('rgb(0, 0, 255)');

        // Simulate that the backend now exports the task with a due date set to today.
        const updated = backend.state.tasks.find((task) => task.uuid === 'uuid-1');
        updated.due = '20250103T000000Z';

        await vm.refreshCurrentPanel();
        await flushPromises(vm, 8);

        const becomesDueCard = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Becomes due today'));
        expect(becomesDueCard).toBeTruthy();
        const becomesDueDesc = becomesDueCard.querySelector('.task-desc-text');
        expect(becomesDueDesc.style.color).toBe('rgb(255, 0, 0)');
        expect(becomesDueDesc.style.fontWeight).toBe('bold');

        const scheduledCardAfter = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Scheduled today stays colored'));
        expect(scheduledCardAfter).toBeTruthy();
        expect(scheduledCardAfter.style.backgroundColor).toBe('rgb(0, 0, 255)');
    });

    test('keeps taskrc colors when reloading the taskrc fails', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'color.pending=red\n';

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.loadTaskrc();
        await flushPromises(vm, 2);
        expect(vm.taskrcColorRules.pending).toBeDefined();

        backend.state.beforeFetch = async ({ pathname }) => {
            if (pathname === '/api/taskrc') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'disk error';
                    },
                };
            }
            return null;
        };

        await vm.loadTaskrc();
        await flushPromises(vm, 2);
        expect(vm.taskrcColorRules.pending).toBeDefined();
        expect(vm.taskrcColorRules.pending.color).toBe('#ff0000');
        expect(vm.toast.text).toContain('disk error');
    });

    test('hides urgency chip on mobile widths', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const urgencyEl = document.querySelector('.task-card .urgency');
        expect(urgencyEl).toBeTruthy();

        const stylesPath = path.join(__dirname, '..', '..', 'public', 'styles.css');
        const styles = fs.readFileSync(stylesPath, 'utf8');

        expect(styles).toMatch(/@media \(max-width: 768px\)[\s\S]*?\.urgency\s*\{[\s\S]*?display:\s*none;/);
    });

    test('opens drawer on left edge swipe', async () => {
        const backend = createMockBackend();

        // Force touch device detection.
        window.ontouchstart = () => {};

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        expect(vm.drawerOpen).toBe(false);

        const main = document.querySelector('main.main');
        expect(main).toBeTruthy();

        const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
        touchStart.touches = [{ clientX: 5, clientY: 40, identifier: 1 }];
        main.dispatchEvent(touchStart);

        const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
        touchMove.touches = [{ clientX: 90, clientY: 45, identifier: 1 }];
        touchMove.preventDefault = jest.fn();
        main.dispatchEvent(touchMove);

        await flushPromises(vm, 1);
        expect(vm.drawerOpen).toBe(true);
    });

    test('pulls down at top to sync and refresh', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Before', status: 'pending', urgency: 1.5 });

        // Force touch device detection.
        window.ontouchstart = () => {};

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        // Delay the actual sync request so we can observe the visual state.
        const commands = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') {
                commands.push('sync');
                await new Promise((resolve) => setTimeout(resolve, 50));
                return null;
            }
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            return null;
        };

        const main = document.querySelector('main.main');
        expect(main).toBeTruthy();

        // Ensure scroller is at top.
        main.scrollTop = 0;

        const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
        touchStart.touches = [{ clientX: 100, clientY: 10, identifier: 1 }];
        main.dispatchEvent(touchStart);

        const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
        touchMove.touches = [{ clientX: 100, clientY: 120, identifier: 1 }];
        touchMove.preventDefault = jest.fn();
        main.dispatchEvent(touchMove);

        const touchEnd = new Event('touchend', { bubbles: true, cancelable: true });
        touchEnd.changedTouches = [{ clientX: 100, clientY: 120, identifier: 1 }];
        main.dispatchEvent(touchEnd);

        await flushPromises(vm, 2);

        const indicator = document.querySelector('.pull-refresh-indicator');
        expect(indicator).toBeTruthy();
        expect(indicator.classList.contains('spinning')).toBe(true);

        jest.advanceTimersByTime(60);
        await flushPromises(vm, 6);

        expect(commands).toContain('sync');
        expect(commands.some((args) => args.includes('export'))).toBe(true);
        expect(indicator.classList.contains('spinning')).toBe(false);
    });

    test('opens add task modal from topbar plus button', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);

        await flushPromises(vm, 5);

        const addBtn = document.querySelector('header.topbar button[aria-label="Add task"]');
        expect(addBtn).toBeTruthy();

        addBtn.click();
        await flushPromises(vm, 2);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('add');
    });

    test('opens the edit modal when a pending task card is clicked', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Edit me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        expect(document.querySelector('button[aria-label="Edit task"]')).toBeFalsy();
        document.querySelector('.task-card').click();
        await flushPromises(vm, 4);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
    });

    test('task cards are keyboard buttons without hijacking keys of inner controls', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Edit me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const card = document.querySelector('.task-card');
        expect(card.getAttribute('role')).toBe('button');
        expect(card.getAttribute('tabindex')).toBe('0');
        expect(card.getAttribute('aria-label')).toBe('Edit task: Edit me');
        const checkbox = card.querySelector('.task-check input');
        expect(checkbox.getAttribute('aria-label')).toBe('Mark done: Edit me');
        const trigger = card.querySelector('.reschedule button');
        expect(trigger.getAttribute('aria-label')).toBe('Reschedule task: Edit me');

        const key = (target, keyName) => {
            const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        };

        expect(key(trigger, 'Enter').defaultPrevented).toBe(false);
        expect(key(checkbox, ' ').defaultPrevented).toBe(false);
        await flushPromises(vm, 4);
        expect(vm.modal.open).toBe(false);

        expect(key(card, 'Enter').defaultPrevented).toBe(true);
        await flushPromises(vm, 4);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
    });

    test('multi-select: toggle shows X, uses icon buttons, and no selection circles', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 10);

        expect(vm.multiSelectMode).toBe(false);

        const toggleBtn = document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]');
        expect(toggleBtn).toBeTruthy();

        toggleBtn.click();
        await flushPromises(vm, 2);

        expect(vm.multiSelectMode).toBe(true);

        const toggleBtnCancel = document.querySelector('.tasks-controls .control-btn[aria-label="Cancel multi-select mode"]');
        expect(toggleBtnCancel).toBeTruthy();

        const toolbar = document.querySelector('.multi-select-toolbar');
        expect(toolbar).toBeTruthy();

        const selectAllBtn = document.querySelector('.multi-select-actions button[aria-label="Select all pending tasks"]');
        expect(selectAllBtn).toBeTruthy();
        expect(selectAllBtn.classList.contains('icon-btn')).toBe(true);

        const deselectAllBtn = document.querySelector('.multi-select-actions button[aria-label="Deselect all"]');
        expect(deselectAllBtn).toBeFalsy();

        const completeSelectedBtn = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeSelectedBtn).toBeFalsy();

        const deleteSelectedBtn = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteSelectedBtn).toBeFalsy();

        const rescheduleBtn = document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]');
        expect(rescheduleBtn).toBeFalsy();

        const editBtn = document.querySelector('.multi-select-actions button[aria-label="Edit selected"]');
        expect(editBtn).toBeFalsy();

        expect(document.querySelector('.multi-select-actions button[aria-label="Cancel"]')).toBeFalsy();
        expect(document.querySelector('.task-select-indicator')).toBeFalsy();

        // Task completion checkbox is hidden while multi-select is enabled.
        expect(document.querySelector('.task-check input[type="checkbox"]')).toBeFalsy();

        // Clicking a task selects it via task card styling.
        document.querySelectorAll('.task-card')[0].click();
        await flushPromises(vm, 2);

        const deselectAllBtnAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Deselect all"]');
        expect(deselectAllBtnAfterSelect).toBeTruthy();
        expect(deselectAllBtnAfterSelect.classList.contains('icon-btn')).toBe(true);

        const completeSelectedAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeSelectedAfterSelect).toBeTruthy();
        expect(completeSelectedAfterSelect.classList.contains('icon-btn')).toBe(true);

        const deleteSelectedAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteSelectedAfterSelect).toBeTruthy();
        expect(deleteSelectedAfterSelect.classList.contains('icon-btn')).toBe(true);

        const rescheduleAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]');
        expect(rescheduleAfterSelect).toBeTruthy();
        expect(rescheduleAfterSelect.classList.contains('icon-btn')).toBe(true);

        const editAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Edit selected"]');
        expect(editAfterSelect).toBeTruthy();
        expect(editAfterSelect.classList.contains('icon-btn')).toBe(true);

        expect(vm.selectedTaskUuids.has('uuid-1')).toBe(true);
        const selectedCard = document.querySelectorAll('.task-card')[0];
        expect(selectedCard.classList.contains('task-selected')).toBe(true);

        // Toggle off multi-select clears selections.
        toggleBtnCancel.click();
        await flushPromises(vm, 2);

        expect(vm.multiSelectMode).toBe(false);
        expect(vm.selectedTaskUuids.size).toBe(0);
    });

    test.each([false, true])('calendar changes stay a draft until Set (bulk: %s)', async (bulk) => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        if (bulk) {
            vm.toggleMultiSelectMode();
            vm.selectAllTasks();
            await vm.rescheduleManyTasks();
        } else {
            document.querySelector('.task-card .reschedule button').click();
        }
        await flushPromises(vm, 3);

        const popover = document.querySelector('.reschedule-pop');
        const calendar = popover.querySelector('input[type="date"]');
        const set = popover.querySelector('[aria-label="Set"]');
        expect(set.disabled).toBe(true);
        calendar.click();
        calendar.value = '2030-01-03';
        calendar.dispatchEvent(new Event('change', { bubbles: true }));
        await flushPromises(vm, 6);
        expect(backend.state.tasks.map((task) => task.due)).toEqual([undefined, undefined]);
        expect(popover.querySelector('.reschedule-custom input').value).toBe('2030-01-03');
        expect(set.disabled).toBe(false);

        set.click();
        await flushPromises(vm, 10);
        expect(backend.state.tasks.map((task) => task.due)).toEqual(['2030-01-03', bulk ? '2030-01-03' : undefined]);
    });

     test('multi-reschedule can override default fields per action', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
         backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await flushPromises(vm, 10);

         document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
         await flushPromises(vm, 2);

         const cards = document.querySelectorAll('.task-card');
         cards[0].click();
         cards[1].click();
         await flushPromises(vm, 2);

         document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]').click();
         await flushPromises(vm, 2);

         expect(vm.reschedule.open).toBe(true);
         expect(vm.reschedule.multiSelect).toBe(true);
         expect(vm.reschedule.fields).toEqual(['due', 'wait']);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         // Override for this bulk reschedule: only schedule.
         vm.reschedule.fields = ['schedule'];

         await vm.applyMultiReschedulePreset('today');
         await flushPromises(vm, 6);

         expect(backend.state.tasks[0].schedule).toBe('today');
         expect(backend.state.tasks[1].schedule).toBe('today');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

     test('multi-edit applies free-form and structured fields', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 10);

        document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
        await flushPromises(vm, 2);

        // Select both tasks.
        const cards = document.querySelectorAll('.task-card');
        cards[0].click();
        cards[1].click();
        await flushPromises(vm, 2);

        expect(vm.selectedTaskUuids.size).toBe(2);

        // Open bulk edit modal.
        document.querySelector('.multi-select-actions button[aria-label="Edit selected"]').click();
        await flushPromises(vm, 2);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit-multi');

        const modalInput = document.querySelector('.modal-form input.text-input');
        expect(modalInput).toBeTruthy();

        vm.modal.value = '+bulk';
        vm.modal.project = 'Bulk Project';
        vm.modal.priority = 'H';
        vm.modal.due = 'tomorrow';
        await vm.submitModal();
        await flushPromises(vm, 8);

        const t1 = vm.tasks.find((t) => t.uuid === 'uuid-1');
        const t2 = vm.tasks.find((t) => t.uuid === 'uuid-2');
        expect(t1.project).toBe('Bulk Project');
        expect(t2.project).toBe('Bulk Project');
        expect(t1.priority).toBe('H');
        expect(t2.priority).toBe('H');
        expect(t1.due).toBe('tomorrow');
        expect(t2.due).toBe('tomorrow');
        expect(t1.tags).toContain('bulk');
        expect(t2.tags).toContain('bulk');
    });

    test('multi-select toolbar applies complete and delete to all selected tasks', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 10);

        // Enable multi select and select both tasks.
        document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
        await flushPromises(vm, 2);

        const cards = document.querySelectorAll('.task-card');
        cards[0].click();
        cards[1].click();
        await flushPromises(vm, 2);

        const completeBtn = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeBtn).toBeTruthy();

        completeBtn.click();
        await flushPromises(vm, 10);

        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('completed');
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-2').status).toBe('completed');

        // Delete the same tasks (even though they might not be visible in the default view).
        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        await flushPromises(vm, 2);

        global.confirm = jest.fn(() => true);

        const deleteBtn = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteBtn).toBeTruthy();

        deleteBtn.click();
        await flushPromises(vm, 10);

        expect(backend.state.tasks).toHaveLength(0);
        expect(global.confirm).toHaveBeenCalled();
    });

    test('adds a task with attributes via modal submit', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);

        await flushPromises(vm, 5);

        vm.openAddTask();
        await flushPromises(vm, 1);

        vm.modal.description = "Buy Matthias' milk";
        vm.modal.project = 'Home Office';
        vm.modal.tags = 'groceries, urgent';
        vm.modal.priority = 'H';
        vm.modal.due = 'tomorrow';

        await vm.submitModal();
        await flushPromises(vm, 5);

        const added = vm.tasks.find((t) => t.description === "Buy Matthias' milk");
        expect(added).toBeTruthy();
        expect(added.project).toBe('Home Office');
        expect(Array.isArray(added.tags)).toBe(true);
        expect(added.tags.sort()).toEqual(['groceries', 'urgent']);
        expect(added.priority).toBe('H');
        expect(added.due).toBe('tomorrow');
    });

    test('defaults add-task attributes from active filtered views and allows clearing them', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({
            id: 1,
            name: 'Client work',
            filter: 'project:Client +focus priority:H due:tomorrow status:pending',
            order: 0,
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectedView = { type: 'builtin', key: 'today' };
        vm.openAddTask();
        expect(vm.modal.due).toBe('today');
        expect(vm.modal.project).toBe('');
        vm.closeModal();

        vm.selectedView = { type: 'filter', id: 1 };
        vm.openAddTask();
        expect(vm.modal.project).toBe('Client');
        expect(vm.modal.tags).toBe('focus');
        expect(vm.modal.priority).toBe('H');
        expect(vm.modal.due).toBe('tomorrow');
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.clearAttribute('project');
        vm.clearAttribute('tags');
        expect(vm.modal.project).toBe('');
        expect(vm.modal.tags).toBe('');
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        vm.closeModal();

        vm.selectedView = { type: 'search' };
        vm.lastSearch = { term: 'project:Personal +home priority:M due:eom', pendingOnly: true };
        vm.openAddTask();
        expect(vm.modal.project).toBe('Personal');
        expect(vm.modal.tags).toBe('home');
        expect(vm.modal.priority).toBe('M');
        expect(vm.modal.due).toBe('eom');
    });

    test('every form field in the template has an accessible name', () => {
        const unlabelled = Array.from(document.querySelectorAll('input, textarea, select'))
            .filter((el) => el.type !== 'hidden')
            .filter((el) => !el.closest('label'))
            .filter((el) => !['aria-label', ':aria-label', 'aria-labelledby'].some((name) => el.hasAttribute(name)))
            .map((el) => el.outerHTML.slice(0, 120));
        expect(unlabelled).toEqual([]);
    });

    test('task card date chips and priority expose their type', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1', description: 'Dated', status: 'pending', urgency: 1, priority: 'H',
            due: '20261211T100000Z', scheduled: '20261210T100000Z', wait: '20991209T100000Z',
        });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const card = document.querySelector('.task-card');
        expect(card.querySelector('.meta-due').textContent).toMatch(/due\s+\S/);
        expect(card.querySelector('.meta-due').getAttribute('title')).toMatch(/^Due \S/);
        expect(card.querySelector('.meta-scheduled').textContent).toContain('sched');
        expect(card.querySelector('.meta-scheduled').getAttribute('title')).toMatch(/^Scheduled \S/);
        expect(card.querySelector('.meta-wait').textContent).toContain('wait');
        expect(card.querySelector('.meta-wait').getAttribute('title')).toMatch(/^Wait \S/);
        expect(card.querySelector('.meta-priority').getAttribute('aria-label')).toBe('Priority H');
    });

    test('recurrence and loaded dependency badges appear on regular, grouped and planner cards', async () => {
        const backend = createMockBackend();
        const blocker = '00000000-0000-0000-0000-000000000001';
        const completed = '00000000-0000-0000-0000-000000000002';
        const missing = '00000000-0000-0000-0000-000000000003';
        backend.state.tasks.push(
            { uuid: blocker, description: 'Blocker', status: 'pending', urgency: 1 },
            { uuid: completed, description: 'Finished', status: 'completed', urgency: 1 },
            { uuid: 'uuid-9', description: 'Weekly', status: 'pending', urgency: 2, recur: 'weekly', parent: missing, depends: [blocker, completed, missing] },
            { uuid: 'uuid-8', description: 'Recurring instance', status: 'pending', parent: missing },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const checkBadges = (selector) => {
            const badges = [...document.querySelectorAll(`${selector} .task-relation-badge`)];
            const names = new Set(badges.map((el) => el.getAttribute('aria-label')));
            expect(names).toEqual(new Set(['Recurs weekly', 'Blocked by 1 task', 'Blocks 1 task', 'Recurring task instance']));
            for (const badge of badges) expect(badge.title).toBe(badge.getAttribute('aria-label'));
        };

        checkBadges('.task-list');
        await vm.updateGroupBy('project');
        await flushPromises(vm, 6);
        checkBadges('.task-list-grouped');
        vm.selectPlanner();
        await flushPromises(vm, 6);
        checkBadges('.planner-card');
    });

    test('edit modal resolves off-view relations and adds/removes dependencies without replacing others', async () => {
        const backend = createMockBackend();
        const [main, blocker, completed, waiting, candidate, reverse, parent] =
            Array.from({ length: 7 }, (_, index) => `00000000-0000-0000-0000-00000000000${index + 1}`);
        backend.state.filters.push({ id: 1, name: 'Visible', filter: 'project:Visible', order: 0 });
        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') commands.push(taskArgsText(JSON.parse(init.body)));
        };
        backend.state.tasks.push(
            { uuid: main, description: 'Weekly review', status: 'pending', project: 'Visible', recur: 'weekly', parent, until: '2099-12-11', depends: [blocker, completed, waiting] },
            { uuid: blocker, description: 'File notes', status: 'pending', project: 'Visible' },
            { uuid: completed, description: 'Old draft', status: 'completed' },
            { uuid: waiting, description: 'Wait for draft', status: 'waiting' },
            { uuid: candidate, description: 'Book venue', status: 'pending' },
            { uuid: reverse, description: 'Send summary', status: 'waiting', depends: [main] },
            { uuid: parent, description: 'Review template', status: 'recurring', recur: 'weekly' },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.selectCustomFilter(vm.filters[0]);
        await flushPromises(vm, 6);
        await vm.editTask(main);
        await flushPromises(vm, 2);

        const recurrence = document.querySelector('.modal-recurrence');
        expect(recurrence.textContent).toContain('Recurs weekly');
        expect(recurrence.textContent).toContain('Until 11.12.2099');
        expect(recurrence.textContent).toContain(parent);

        const toggle = [...document.querySelectorAll('.collapsible-header')].find((item) => item.textContent.trim() === 'Dependencies');
        toggle.click();
        await flushPromises(vm, 6);
        let panel = document.querySelector('#modal-dependencies');
        const rows = [...panel.querySelectorAll('li')].map((row) => [
            row.querySelector('.related-task').textContent.trim(),
            row.querySelector('.dependency-status').textContent,
        ]);
        expect(rows).toEqual([
            ['File notes', 'pending'], ['Old draft', 'completed'], ['Wait for draft', 'waiting'], ['Send summary', 'waiting'],
        ]);
        toggle.click();
        await flushPromises(vm, 2);
        toggle.click();
        await flushPromises(vm, 2);
        expect(commands.filter((command) => command === 'status:pending export')).toHaveLength(1);

        panel = document.querySelector('#modal-dependencies');
        const search = panel.querySelector('input[type="search"]');
        search.value = 'VENUE';
        search.dispatchEvent(new Event('input'));
        await flushPromises(vm, 2);
        expect(panel.querySelector('button[aria-label="Add dependency: Book venue"]')).not.toBeNull();
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flushPromises(vm, 6);
        expect(commands).toContain(`${main} modify depends:${candidate}`);
        expect(backend.state.tasks[0].depends).toEqual([blocker, completed, waiting, candidate]);
        expect(panel.querySelector('button[aria-label="Add dependency: Book venue"]')).toBeNull();

        panel.querySelector('[aria-label="Remove dependency: Old draft"]').click();
        await flushPromises(vm, 6);
        expect(commands).toContain(`${main} modify depends:-${completed}`);
        expect(backend.state.tasks[0].depends).toEqual([blocker, waiting, candidate]);

        [...panel.querySelectorAll('button.related-task')].find((button) => button.textContent.trim() === 'Send summary').click();
        await flushPromises(vm, 6);
        expect(vm.modal.taskId).toBe(reverse);
        expect(vm.modal.description).toBe('Send summary');
    });

    test('modal restores focus to its opener and focuses an input-less dialog', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Focus me', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const card = document.querySelector('.task-card[role="button"]');
        card.focus();
        card.click();
        await flushPromises(vm, 6);
        expect(vm.modal.open).toBe(true);
        expect(document.activeElement).not.toBe(card);

        vm.closeModal();
        await flushPromises(vm, 2);
        expect(document.activeElement).toBe(card);

        await vm.showTask('uuid-1');
        await flushPromises(vm, 4);
        expect(vm.modal.type).toBe('show');
        const dialog = document.querySelector('.modal[role="dialog"]');
        expect(dialog.getAttribute('tabindex')).toBe('-1');
        expect(document.activeElement).toBe(dialog);

        vm.closeModal();
        await flushPromises(vm, 2);
        expect(document.activeElement).toBe(card);
    });

    test('attribute clear controls are standalone labelled buttons', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.openAddTask();
        vm.modal.priority = 'H';
        await flushPromises(vm, 2);

        const clearBtn = document.querySelector('button.clear-btn[aria-label="Clear priority"]');
        expect(clearBtn).not.toBeNull();
        expect(clearBtn.parentElement.closest('button')).toBeNull();
        expect(document.querySelectorAll('button button')).toHaveLength(0);

        clearBtn.click();
        await flushPromises(vm, 2);
        expect(vm.modal.priority).toBe('');
        expect(vm.modal.activeAttributeDropdown).toBeFalsy();
    });

    test('edits a task (change and clear attributes)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Original',
            status: 'pending',
            urgency: 1,
            project: 'Home',
            tags: ['a', 'b'],
            priority: 'M',
            due: 'today',
        });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        await vm.editTask('uuid-1');
        await flushPromises(vm, 3);

        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
        expect(vm.modal.description).toBe('Original');

        vm.modal.description = 'Updated';
        vm.modal.project = '';
        vm.modal.priority = '';
        vm.modal.tags = 'b, c';
        vm.modal.due = '';

        await vm.submitModal();
        await flushPromises(vm, 5);

        const updated = vm.tasks.find((t) => t.uuid === 'uuid-1');
        expect(updated.description).toBe('Updated');
        expect(updated.project).toBeUndefined();
        expect(updated.priority).toBeUndefined();
        expect(updated.due).toBeUndefined();
        expect(updated.tags.sort()).toEqual(['b', 'c']);
    });

    test('completes and marks pending again', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        const task = vm.tasks[0];
        await vm.toggleTaskDone(task, { target: { checked: true } });
        await flushPromises(vm, 3);
        expect(vm.toast.text).toContain('Marked done');

        vm.selectBuiltin('all');
        await flushPromises(vm, 3);
        const completed = vm.tasks.find((t) => t.uuid === 'uuid-1');
        expect(completed.status).toBe('completed');

        await vm.toggleTaskDone(completed, { target: { checked: false } });
        await flushPromises(vm, 3);
        expect(vm.toast.text).toContain('Marked pending');
    });

    test('deletes a task (confirm)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Delete me', status: 'pending', urgency: 1.5 });

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        await vm.deleteTask('uuid-1');
        await flushPromises(vm, 5);

        expect(confirmSpy).toHaveBeenCalled();
        expect(backend.state.tasks).toHaveLength(0);
        expect(vm.toast.text).toContain('Deleted task');

        confirmSpy.mockRestore();
    });

    test('success toast offers Undo for ~8s and Undo runs task undo and refreshes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') commands.push(taskArgsText(JSON.parse(String(init.body))));
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await flushPromises(vm, 3);
        expect(vm.tasks[0].status).toBe('completed');

        const undoButton = document.querySelector('.toast button.toast-action');
        expect(undoButton.textContent.trim()).toBe('Undo');
        expect(undoButton.getAttribute('type')).toBe('button');

        jest.advanceTimersByTime(7000);
        await flushPromises(vm, 1);
        expect(document.querySelector('.toast button.toast-action')).toBeTruthy();

        undoButton.click();
        await flushPromises(vm, 8);

        expect(commands.filter((args) => args === 'undo')).toHaveLength(1);
        expect(backend.state.tasks[0].status).toBe('pending');
        expect(vm.tasks[0].status).toBe('pending');
        expect(vm.toast).toMatchObject({ text: 'Undone', type: 'success', undo: false });
        expect(document.querySelector('.toast button.toast-action')).toBeNull();

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await flushPromises(vm, 3);
        jest.advanceTimersByTime(8100);
        await flushPromises(vm, 1);
        expect(document.querySelector('.toast')).toBeNull();
    });

    test('Undo reports when Taskwarrior has nothing to undo', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await flushPromises(vm, 3);
        backend.state.undoStack = []; // e.g. already synced

        await vm.undoLastChange();
        await flushPromises(vm, 3);
        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Nothing to undo');
        expect(backend.state.tasks[0].status).toBe('completed');
    });

    test('Undo is offered only for single-command changes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        vm.openAddTask();
        vm.modal.description = 'Plain';
        await vm.submitModal();
        await flushPromises(vm, 4);
        expect(vm.toast).toMatchObject({ text: 'Added task', undo: true });

        vm.openAddTask();
        vm.modal.description = 'With note';
        vm.modal.initialAnnotation = 'note';
        await vm.submitModal();
        await flushPromises(vm, 4);
        expect(vm.toast).toMatchObject({ text: 'Added task', undo: false });

        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        await vm.completeSelectedTasks();
        await flushPromises(vm, 4);
        expect(vm.toast).toMatchObject({ text: 'Completed 2/2 tasks', undo: false });
    });

    test('Undo after an annotation keeps the edit modal below the toast and refreshes its annotations', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.editTask('uuid-1');
        await flushPromises(vm, 3);
        vm.modal.annotationDraft = 'note 1';
        await vm.addAnnotation();
        await flushPromises(vm, 3);
        expect(vm.modal.annotations).toHaveLength(1);
        expect(document.querySelector('section.modal').classList.contains('modal-below-toast')).toBe(true);
        expect(document.querySelector('.toast').classList.contains('toast-over-modal')).toBe(true);

        document.querySelector('.toast button.toast-action').click();
        await flushPromises(vm, 8);
        expect(vm.modal.open).toBe(true);
        expect(vm.modal.annotations).toHaveLength(0);
        expect(vm.toast.text).toBe('Undone');
        expect(document.querySelector('section.modal').classList.contains('modal-below-toast')).toBe(false);

        const styles = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'styles.css'), 'utf8');
        expect(styles).toMatch(/\.toast-action\s*\{[^}]*pointer-events:\s*auto;/);
        expect(styles).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.modal\.modal-below-toast\s*\{\s*max-height:/);
    });

     test('closes reschedule popover when clicking outside', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Reschedule me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.toggleReschedule('uuid-1');
        await flushPromises(vm, 2);

        vm.onGlobalClick({ target: document.querySelector('.reschedule-pop') });
        expect(vm.reschedule.open).toBe(true);

        vm.onGlobalClick({ target: document.body });
        expect(vm.reschedule.open).toBe(false);
    });

    test('reschedules a task and clears reschedule field', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due', status: 'pending', urgency: 1.5, due: 'today', wait: 'today' });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await flushPromises(vm, 6);

         vm.toggleReschedule('uuid-1');
         expect(vm.reschedule.open).toBe(true);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         await vm.applyReschedulePreset('uuid-1', 'tomorrow');
         await flushPromises(vm, 5);
         expect(vm.toast.text).toContain('Rescheduled task');
         expect(backend.state.tasks[0].due).toBe('tomorrow');
         expect(backend.state.tasks[0].wait).toBe('tomorrow');

         vm.toggleReschedule('uuid-1');
         await vm.clearRescheduleField('uuid-1');
         await flushPromises(vm, 5);
         expect(vm.toast.text).toContain('Cleared Due/Wait');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

     test('reschedule can override default fields per action', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'Override', status: 'pending', urgency: 1.5 });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await flushPromises(vm, 6);

         vm.toggleReschedule('uuid-1');
         expect(vm.reschedule.fields).toEqual(['due', 'wait']);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         // Override for this reschedule: only schedule.
         vm.reschedule.fields = ['schedule'];

         await vm.applyReschedulePreset('uuid-1', 'tomorrow');
         await flushPromises(vm, 5);

         expect(backend.state.tasks[0].schedule).toBe('tomorrow');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

    test('searches pending-only and includes completed', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'findme', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'findme done', status: 'completed', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.selectSearch();
        await flushPromises(vm, 4);
        expect(vm.modal.open).toBe(false);
        expect(vm.tasks).toEqual([]);
        expect(vm.emptyMessage).toBe('Type to search tasks.');
        expect(document.activeElement === vm.$refs.searchInput).toBe(true);

        // Typing filters the list after a short debounce.
        vm.searchQuery = 'findme';
        await flushPromises(vm, 2);
        expect(vm.tasks).toEqual([]);
        jest.advanceTimersByTime(300);
        await flushPromises(vm, 6);
        expect(vm.selectedView.type).toBe('search');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
        expect(window.location.search).toContain('q=findme');

        vm.searchPendingOnly = false;
        await flushPromises(vm, 1);
        jest.advanceTimersByTime(1);
        await flushPromises(vm, 6);
        expect(vm.tasks.map((t) => t.uuid).sort()).toEqual(['uuid-1', 'uuid-2']);
        expect(window.location.search).toContain('all=1');
    });

    test('live search reports a failing filter inline instead of a toast', async () => {
        const backend = createMockBackend();
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = taskArgsText(init.body ? JSON.parse(String(init.body)) : {});
            if (!args.includes('broken')) return null;
            return { ok: false, status: 500, async json() { return { success: false, error: 'Mismatched parentheses' }; } };
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.selectSearch();
        await flushPromises(vm, 2);
        vm.searchQuery = '( broken';
        await vm.runLiveSearch();
        await flushPromises(vm, 2);
        expect(vm.emptyMessage).toContain('Mismatched parentheses');
        expect(vm.toast.text || '').not.toContain('Mismatched');
    });

    test('shows grouping and multi-select controls for search results', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'findme', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.selectSearch();
        await flushPromises(vm, 2);
        vm.searchQuery = 'findme';
        await vm.runLiveSearch();
        await flushPromises(vm, 4);

        const multiSelect = document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]');
        expect(multiSelect).toBeTruthy();
        expect(document.querySelector('.tasks-controls .control-btn[aria-haspopup="listbox"]')).toBeTruthy();

        multiSelect.click();
        await flushPromises(vm, 2);
        expect(vm.multiSelectMode).toBe(true);
    });

    test('filter drag handle reorders with Alt+ArrowUp/ArrowDown', async () => {
        const backend = createMockBackend();
        backend.state.filters.push(
            { id: 1, name: 'Home', filter: 'project:Home', order: 0 },
            { id: 2, name: 'Work', filter: 'project:Work', order: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const handleFor = (name) => document.querySelector(`.filter-row .drag-handle[aria-label="Drag ${name} to reorder"]`);
        const press = (el, key, altKey) => el.dispatchEvent(new KeyboardEvent('keydown', { key, altKey, bubbles: true }));

        press(handleFor('Work'), 'ArrowUp', false);
        await flushPromises(vm, 3);
        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);

        handleFor('Work').focus();
        press(handleFor('Work'), 'ArrowUp', true);
        await flushPromises(vm, 4);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(backend.state.filters.slice().sort((a, b) => a.order - b.order).map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(document.activeElement).toBe(handleFor('Work'));

        press(handleFor('Work'), 'ArrowUp', true);
        await flushPromises(vm, 3);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);

        press(handleFor('Work'), 'ArrowDown', true);
        await flushPromises(vm, 4);
        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);
    });

    test('creates, edits, reorders, and deletes filters', async () => {
        const backend = createMockBackend();
        const fetchSpy = jest.fn(backend.fetchImpl);
        backend.fetchImpl = fetchSpy;

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openAddFilter();
        vm.modal.filterName = 'Home';
        vm.modal.filterValue = 'project:Home status:pending';
        vm.modal.filterIcon = '🏠';
        await vm.submitModal();
        await flushPromises(vm, 3);

        vm.openAddFilter();
        vm.modal.filterName = 'Work';
        vm.modal.filterValue = 'project:Work status:pending';
        vm.modal.filterIcon = '💼';
        await vm.submitModal();
        await flushPromises(vm, 3);

        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);
        expect(vm.filters.map((f) => f.icon)).toEqual(['🏠', '💼']);
        expect(document.body.textContent).toContain('🏠');

        const homeFilterId = vm.filters[0].id;
        const workFilterId = vm.filters[1].id;
        expect(Number.isFinite(homeFilterId)).toBe(true);
        expect(Number.isFinite(workFilterId)).toBe(true);
        expect(homeFilterId).not.toBe(workFilterId);

        const dataTransfer = {
            _data: {},
            setData: jest.fn(function (type, value) {
                this._data[type] = value;
            }),
            getData: jest.fn(function (type) {
                return this._data[type] || '';
            }),
        };

        // Reorder: drag Work above Home
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: homeFilterId }, { dataTransfer });
        await flushPromises(vm, 3);

        // Ensure reorder endpoint was called
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/filters/reorder',
            expect.objectContaining({ method: 'PUT' }),
        );

        // Ensure drag handles exist in DOM
        const dragHandles = Array.from(document.querySelectorAll('.filter-row .drag-handle'));
        expect(dragHandles).toHaveLength(2);
        expect(dragHandles[0].getAttribute('draggable')).toBe('true');
        expect(dragHandles[0].tagName).toBe('SPAN');

        const startDropZone = document.querySelector('.filters .filter-drop-zone.start');
        expect(startDropZone).toBeTruthy();
        expect(document.querySelectorAll('.filter-entry .filter-drop-zone')).toHaveLength(0);

        // Ensure order persists after refresh
        await vm.refreshFilters();
        await flushPromises(vm, 2);

        expect(vm.filters.map((f) => f.id)).toEqual([workFilterId, homeFilterId]);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);

        // A no-op drop must clear the drag state instead of leaving its handle highlighted.
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: workFilterId }, { dataTransfer });
        expect(vm.draggedFilterId).toBe(null);
        expect(vm.insertionTarget).toBe(null);

        // Dropping on lower half of a row inserts after it, not at list end.
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: homeFilterId }, {
            dataTransfer,
            clientY: 75,
            currentTarget: {
                getBoundingClientRect: () => ({ top: 0, height: 100 }),
            },
        });
        await flushPromises(vm, 3);
        expect(vm.filters.map((f) => f.id)).toEqual([homeFilterId, workFilterId]);

        // Edit a non-active filter
        const workFilter = vm.filters.find((filter) => filter.id === workFilterId);
        vm.openEditFilter(workFilter);
        vm.modal.filterName = 'Work2';
        vm.modal.filterIcon = '🧠';
        await vm.submitModal();
        await flushPromises(vm, 2);
        expect(vm.filters.find((filter) => filter.id === workFilterId).name).toBe('Work2');
        expect(vm.filters.find((filter) => filter.id === workFilterId).icon).toBe('🧠');

        // Edit active filter triggers reload
        vm.selectCustomFilter(vm.filters[0]);
        await flushPromises(vm, 3);
        vm.openEditFilter(vm.filters[0]);
        vm.modal.filterValue = 'project:Work status:pending';
        await vm.submitModal();
        expect(vm.modal.open).toBe(false);

        // Delete active filter returns to Next
        await vm.deleteFilter(vm.filters[0]);
        await flushPromises(vm, 3);
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });

        confirmSpy.mockRestore();
    });

    test('adds/edits/deletes annotations and shows details output', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home' });

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        await vm.editTask('uuid-1');
        await flushPromises(vm, 3);

        expect(String(vm.modal.taskDetailsOutput)).toContain('UUID: uuid-1');

        vm.modal.annotationDraft = 'note 1';
        expect(vm.renderMarkdown('**hi**')).toContain('<strong>hi</strong>');
        expect(vm.renderMarkdown('See https://example.com now')).toContain('<a href="https://example.com"');

        const markdownHost = document.createElement('div');
        markdownHost.innerHTML = vm.renderMarkdown('[Docs](https://example.com) and `https://code.example`');
        expect(markdownHost.querySelectorAll('a')).toHaveLength(1);
        expect(markdownHost.querySelector('a').textContent).toBe('Docs');
        expect(markdownHost.querySelector('code a')).toBeNull();
        await vm.addAnnotation();
        await flushPromises(vm, 3);
        expect(vm.toast.text).toContain('Added annotation');
        expect(vm.modal.annotations).toHaveLength(1);

        const anno = vm.modal.annotations[0];
        vm.startEditAnnotation(anno);
        vm.modal.annotationEditDraft = 'note 2';
        await vm.saveEditAnnotation(anno);
        await flushPromises(vm, 4);
        expect(vm.toast.text).toContain('Updated annotation');
        expect(vm.modal.annotations.some((a) => a.description === 'note 2')).toBe(true);

        const updatedAnno = vm.modal.annotations.find((a) => a.description === 'note 2');
        await vm.deleteAnnotation(updatedAnno);
        await flushPromises(vm, 3);
        expect(vm.toast.text).toContain('Deleted annotation');
        expect(vm.modal.annotations).toHaveLength(0);

        confirmSpy.mockRestore();
    });

    test('executes command and switches to output view', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openCommandModal('exec');
        vm.modal.value = 'rc.color=off diagnostics';
        await vm.submitModal();
        await flushPromises(vm, 2);

        expect(vm.mainMode).toBe('output');
        expect(vm.currentTitle).toBe('Command output');
        expect(vm.mainOutput).toContain('Executed:');
        expect(vm.modal.open).toBe(false);
    });

    test('runs sync and displays toast', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 2);

        await vm.runSync();
        await flushPromises(vm, 2);

        expect(vm.toast.text).toContain('Sync OK');
        expect(vm.syncStatus.lastSync).toMatchObject({ success: true, trigger: 'manual' });
        expect(document.querySelector('button.sync-btn').getAttribute('title')).toMatch(/^Sync — last: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} \(ok\)$/);
    });

    test('sync button label shows the last sync and refreshes on focus and every minute', async () => {
        const backend = createMockBackend();
        backend.state.lastSync = { at: '2026-12-11T09:03:00.000Z', success: true, error: null, trigger: 'auto' };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const button = document.querySelector('button.sync-btn');
        expect(button.getAttribute('title')).toBe('Sync — last: 11.12.2026 10:03 (ok)');
        expect(button.getAttribute('aria-label')).toBe('Sync — last: 11.12.2026 10:03 (ok)');

        backend.state.lastSync = { at: '2026-12-11T09:18:00.000Z', success: false, error: 'Could not connect', trigger: 'periodic' };
        window.dispatchEvent(new Event('focus'));
        await flushPromises(vm, 4);
        expect(button.getAttribute('title')).toBe('Sync — last: 11.12.2026 10:18 (failed: Could not connect)');

        backend.state.syncConfigured = false;
        jest.advanceTimersByTime(60 * 1000);
        await flushPromises(vm, 4);
        expect(button.getAttribute('aria-label')).toBe('Sync not configured');
    });

    test('sidebar sync refreshes tasks when task list visible', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        expect(vm.mainMode).toBe('tasks');
        expect(vm.showTaskrc).toBe(false);

        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') commands.push('sync');
            if (pathname === '/api/task' && method === 'POST') {
                const args = JSON.parse(String(init.body)).args;
                commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            }
            return null;
        };

        const syncButton = document.querySelector('button.sync-btn');
        expect(syncButton).toBeTruthy();

        syncButton.click();
        await flushPromises(vm, 3);

        expect(commands).toContain('sync');
        expect(commands.some((args) => args.includes('export'))).toBe(true);
    });

    test('sidebar sync does not refresh when output visible', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.mainMode = 'output';
        vm.mainOutput = 'Hello';
        await flushPromises(vm, 1);

        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') commands.push('sync');
            if (pathname === '/api/task' && method === 'POST') {
                const args = JSON.parse(String(init.body)).args;
                commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            }
            return null;
        };

        const syncButton = document.querySelector('button.sync-btn');
        expect(syncButton).toBeTruthy();

        syncButton.click();
        await flushPromises(vm, 3);

        expect(commands).toEqual(['sync']);
    });

    test('completions return suggestions (project/due/tags)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home', tags: ['groceries'] });

        const { vm, TaskwarriorWeb } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        const tokenInfo = TaskwarriorWeb.getTokenAtCursor('Ho', 2);
        const projectSuggestions = await vm.updateCompletion('modal.project', tokenInfo);
        expect(projectSuggestions).toEqual(['Home']);

        const dueSuggestions = await vm.updateCompletion('modal.due', TaskwarriorWeb.getTokenAtCursor('to', 2));
        expect(dueSuggestions).toContain('tomorrow');

        const tagSuggestions = await vm.updateCompletion('modal.tags', TaskwarriorWeb.getTokenAtCursor('gr', 2));
        expect(tagSuggestions).toEqual(['groceries']);
    });

    test('app settings save + reset work from settings panel', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'wait';

        const { vm } = mountWithBackend(backend);
        vm.openSettings();
        await flushPromises(vm, 6);

        expect(vm.settingsAppLoaded.reschedule_field).toEqual(['wait']);
        expect(vm.settingsAppDraft.reschedule_field).toEqual(['wait']);

        vm.settingsAppDraft.reschedule_field = ['schedule', 'due'];
        await flushPromises(vm, 1);

        vm.resetAppSettingsDraft();
        expect(vm.settingsAppDraft.reschedule_field).toEqual(['wait']);

        vm.settingsAppDraft.reschedule_field = ['schedule'];
        await vm.saveAppSettings();
        await flushPromises(vm, 4);

        expect(backend.state.settings.reschedule_field).toBe('scheduled');
        expect(vm.settingsAppLoaded.reschedule_field).toEqual(['scheduled']);
        expect(vm.toast.text).toContain('Saved app settings');
    });

    test('saves Inbox visibility with other built-in filters', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.settingsBuiltinVisibilityDraft.inbox.visible = false;
        await vm.saveBuiltinFilters();
        await flushPromises(vm, 4);

        expect(backend.state.builtinFilters.inbox.visible).toBe(false);
        expect(vm.builtinFilters.inbox.visible).toBe(false);
    });

    test('formatDate handles date-only, local and zulu timestamps', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 2);

        function pad2(value) {
            return String(value).padStart(2, '0');
        }

        function formatExpectedZulu(taskwarriorZulu) {
            const match = String(taskwarriorZulu || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
            if (!match) throw new Error(`Invalid zulu timestamp: ${taskwarriorZulu}`);

            const [, y, mon, d, h, min, s] = match;
            const date = new Date(`${y}-${mon}-${d}T${h}:${min}:${s}Z`);

            const dateText = `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
            const hour = date.getHours();
            const minute = date.getMinutes();

            if ((hour === 0 && minute === 0) || (hour === 23 && minute === 59)) {
                return dateText;
            }

            return `${dateText} ${pad2(hour)}:${pad2(minute)}`;
        }

        // Date-only
        expect(vm.formatDate('20251224')).toBe('24.12.2025');

        // Expired wait dates are hidden in task cards.
        expect(vm.isFutureDate('20200101T000000Z')).toBe(false);
        expect(vm.isFutureDate('29990101T000000Z')).toBe(true);
        expect(vm.isFutureDate('')).toBe(false);

        // Local timestamps keep their wall-clock time.
        expect(vm.formatDate('20251224T235900')).toBe('24.12.2025');
        expect(vm.formatDate('20251224T010500')).toBe('24.12.2025 01:05');

        // Zulu timestamps are converted to the runtime's local timezone.
        // Note: some CI images don't ship full tzdata, so `process.env.TZ`
        // may silently fall back to UTC.
        expect(vm.formatDate('20250102T003000Z')).toBe(formatExpectedZulu('20250102T003000Z'));

        // Midnight Zulu timestamps are often used as date-only placeholders.
        // These should stay date-only regardless of the runtime TZ.
        expect(vm.formatDate('20251231T000000Z')).toBe('31.12.2025');

        // Placeholder times are hidden even after conversion.
        expect(vm.formatDate('20250102T225900Z')).toBe(formatExpectedZulu('20250102T225900Z'));
    });

    test('TaskQueryService groups UDAs using configured order', async () => {
        const backend = createMockBackend();
        backend.state.taskConfig['uda.team.values'] = 'Bravo, Alpha';

        const { TaskwarriorWeb } = mountWithBackend(backend);

        const apiClient = new TaskwarriorWeb.TaskApiClient('/api', backend.fetchImpl);
        const queryService = new TaskwarriorWeb.TaskQueryService(apiClient);

        const tasks = [
            { uuid: '1', status: 'pending', urgency: 3, team: 'Charlie' },
            { uuid: '2', status: 'pending', urgency: 2, team: 'Alpha' },
            { uuid: '3', status: 'pending', urgency: 1, team: 'Bravo' },
        ];

        const groups = await queryService.groupTasks(tasks, 'team');
        expect(groups.map((g) => g.name)).toEqual(['Bravo', 'Alpha', 'Charlie']);

        // Verify caching (second call should not hit backend for _get again).
        const execSpy = jest.spyOn(apiClient, 'execute');
        const groups2 = await queryService.groupTasks(tasks, 'team');
        expect(groups2.map((g) => g.name)).toEqual(['Bravo', 'Alpha', 'Charlie']);
        expect(execSpy).not.toHaveBeenCalled();
        execSpy.mockRestore();
    });

    test('TaskQueryService does not cache failed report/config lookups', async () => {
        const backend = createMockBackend();
        backend.state.taskConfig['uda.team.values'] = 'B,A';
        const TaskwarriorWeb = require('../../public/js/index.js');
        const apiClient = new TaskwarriorWeb.TaskApiClient('/api', backend.fetchImpl);
        const queryService = new TaskwarriorWeb.TaskQueryService(apiClient);

        const reportsSpy = jest.spyOn(apiClient, 'getReports')
            .mockImplementationOnce(async () => ({ success: false, error: 'busy' }))
            .mockImplementationOnce(async () => { throw new Error('offline'); });
        expect((await queryService.getReportNamesCached()).size).toBe(0);
        expect((await queryService.getReportNamesCached()).size).toBe(0);
        expect(Array.from(await queryService.getReportNamesCached())).toEqual(['next', 'today', 'all']);
        reportsSpy.mockRestore();

        const execSpy = jest.spyOn(apiClient, 'execute')
            .mockImplementationOnce(async () => ({ success: false, error: 'busy' }));
        expect(await queryService.getGroupOrderForField('team')).toBe(null);
        execSpy.mockRestore();
        expect(await queryService.getGroupOrderForField('team')).toEqual(['B', 'A']);
    });

    test('sorts by Taskwarrior report.X.sort specs', () => {
        const { sortTasksByReportSort } = require('../../public/js/index.js');
        const tasks = [
            { description: 'a', urgency: 1, due: '20250102T000000Z', project: 'B' },
            { description: 'b', urgency: 5 },
            { description: 'c', urgency: 1, due: '20250101T000000Z', project: 'A' },
            { description: 'd', urgency: 1, due: '20250102T000000Z', project: 'A' },
        ];
        const names = (list) => list.map((task) => task.description);

        expect(names(sortTasksByReportSort(tasks, 'urgency-,due+,project+/'))).toEqual(['b', 'c', 'd', 'a']);
        expect(names(sortTasksByReportSort(tasks, 'urgency descending, project ascending'))).toEqual(['b', 'c', 'd', 'a']);

        const prio = [{ description: 'L', priority: 'L' }, { description: 'none' }, { description: 'H', priority: 'H' }];
        const order = { priority: ['H', 'M', 'L'] };
        expect(names(sortTasksByReportSort(prio, 'priority-', order))).toEqual(['H', 'L', 'none']);
        expect(names(sortTasksByReportSort(prio, 'priority+', order))).toEqual(['none', 'L', 'H']);
    });

    test('derives add-task defaults only from unambiguous filter terms', () => {
        const { getAddTaskDefaultsFromQuery } = require('../../public/js/index.js');
        const empty = { project: '', tags: '', priority: '', due: '', scheduled: '', wait: '', until: '' };

        expect(getAddTaskDefaultsFromQuery("status:pending '(due.before:tomorrow or scheduled.before:tomorrow)'")).toEqual(empty);
        expect(getAddTaskDefaultsFromQuery('status:pending (due:today or due:tomorrow)')).toEqual(empty);
        expect(getAddTaskDefaultsFromQuery('project:Work +OVERDUE +home due.before:eow priority:H'))
            .toEqual({ ...empty, project: 'Work', tags: 'home', priority: 'H' });
        expect(getAddTaskDefaultsFromQuery("not project:Work project:'Home Office' scheduled:today"))
            .toEqual({ ...empty, scheduled: 'today' });
    });

    test('completion token ignores apostrophes inside words', () => {
        const { getTokenAtCursor } = require('../../public/js/index.js');
        expect(getTokenAtCursor("Call Bob's pro", 14)).toEqual({ token: 'pro', start: 11, end: 14 });
        expect(getTokenAtCursor("note 'abc' +wo", 14)).toEqual({ token: '+wo', start: 11, end: 14 });
        expect(getTokenAtCursor('Say "it\'s pro', 13).token).toBe('');
    });

    test('splits CLI task input and escapes command args safely', () => {
        const { splitTaskArgs, sanitizeTaskCommandArg } = require('../../public/js/index.js');
        expect(splitTaskArgs('Buy "milk and eggs" C:\\tmp Bob\'s project:x')).toEqual(['Buy', 'milk and eggs', 'C:\\tmp', "Bob's", 'project:x']);
        expect(splitTaskArgs('Buy 12" monitor +tech')).toEqual(['Buy', '12"', 'monitor', '+tech']);
        expect(sanitizeTaskCommandArg("a\\b'c")).toBe("'a\\\\b\\'c'");
    });

    test('planner and list agree on the calendar day of date placeholders', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 2);

        expect(vm.localDateKey('20251229T235959Z')).toBe('2025-12-29');
        expect(vm.formatDate('20251229T235959Z')).toBe('29.12.2025');
        expect(vm.localDateKey('20251229T000000Z')).toBe('2025-12-29');
        expect(vm.localDateKey('2025-12-29')).toBe('2025-12-29');

        const real = new Date('2025-12-29T23:30:00Z');
        const pad = (value) => String(value).padStart(2, '0');
        expect(vm.localDateKey('20251229T233000Z')).toBe(`${real.getFullYear()}-${pad(real.getMonth() + 1)}-${pad(real.getDate())}`);
    });

    test('add task sends structured attributes as separate raw arguments', async () => {
        const backend = createMockBackend();
        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openAddTask();
        vm.modal.description = 'Fix share\\docs 12" screen';
        vm.modal.project = 'Home Office';
        vm.modal.tags = 'tech';
        await vm.submitModal();
        await flushPromises(vm, 5);

        expect(seen).toContainEqual(['add', 'Fix', 'share\\docs', '12"', 'screen', 'project:Home Office', '+tech']);
        const added = backend.state.tasks.find((task) => task.project === 'Home Office');
        expect(added.description).toBe('Fix share\\docs 12" screen');
    });

    test('prunes multi-selection to loaded tasks on view changes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 1, project: 'A' },
            { uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 1, project: 'B' },
        );
        backend.state.filters.push({ id: 1, name: 'A', filter: 'project:A', order: 0 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.multiSelectMode = true;
        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        vm.selectCustomFilter({ id: 1 });
        await flushPromises(vm, 6);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
        expect(Array.from(vm.selectedTaskUuids)).toEqual(['uuid-1']);

        vm.selectSearch();
        expect(vm.selectedTaskUuids.size).toBe(0);
        expect(vm.emptyMessage).toBe('Type to search tasks.');
    });

    test('planner includes waiting tasks for the wait field and ignores stale loads', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Listed', status: 'pending', urgency: 1 });
        const seen = [];
        let releasePlanner = null;
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = taskArgsText(JSON.parse(String(init.body)));
            seen.push(args);
            if (args.startsWith('status:pending export') && releasePlanner === null) {
                await new Promise((resolve) => { releasePlanner = resolve; });
                return {
                    ok: true,
                    status: 200,
                    async json() {
                        return { success: true, output: JSON.stringify([{ uuid: 'stale', description: 'Stale', status: 'pending' }]), error: '' };
                    },
                };
            }
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const plannerLoad = vm.loadPlanner();
        await flushPromises(vm, 2);
        vm.selectedView = { type: 'builtin', key: 'next' };
        await vm.loadTasksForSelection();
        releasePlanner();
        await plannerLoad;
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
        expect(vm.planner.tasks).toEqual([]);

        vm.settingsAppLoaded = { ...vm.settingsAppLoaded, planner_date_field: 'wait' };
        await vm.loadPlanner();
        expect(seen).toContain('( status:pending or status:waiting ) export');
    });

    test('attribute completion replaces only the current tag and Enter keeps typed values', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1, project: 'foobar', tags: ['home'] });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);
        vm.openAddTask();
        await flushPromises(vm, 2);

        const typeInto = async (attribute, value) => {
            if (vm.modal.activeAttributeDropdown !== attribute) vm.toggleAttributeDropdown(attribute);
            await flushPromises(vm, 4);
            const input = vm.$refs.attributeInput;
            vm.modal.attributeInputValue = value;
            input.value = value;
            input.selectionStart = value.length;
            input.selectionEnd = value.length;
            await vm.handleAttributeInput({ target: input });
            await flushPromises(vm, 2);
            return input;
        };

        await typeInto('tags', 'work, ho');
        expect(vm.completion.suggestions).toEqual(['home']);
        vm.selectAttributeSuggestion('home');
        expect(vm.modal.tags).toBe('work, home');

        let input = await typeInto('project', 'foo');
        expect(vm.completion.suggestions).toEqual(['foobar']);
        await vm.handleAttributeKeydown(dispatchKey(input, 'Enter'));
        expect(vm.modal.project).toBe('foo');

        input = await typeInto('project', 'fo');
        await vm.handleAttributeKeydown(dispatchKey(input, 'ArrowDown'));
        await vm.handleAttributeKeydown(dispatchKey(input, 'Enter'));
        expect(vm.modal.project).toBe('foobar');

        // A value still pending in an open dropdown is applied on submit.
        vm.modal.description = 'Pending value';
        await typeInto('project', 'Typed');
        await vm.submitModal();
        await flushPromises(vm, 4);
        expect(backend.state.tasks.find((task) => task.description === 'Pending value').project).toBe('Typed');
    });

    test('edit modal rejects an empty description and stays open', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Keep me', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.editTask('uuid-1');
        vm.modal.description = '';
        await vm.submitModal();
        expect(vm.modal.open).toBe(true);
        expect(vm.toast.type).toBe('error');
        expect(backend.state.tasks[0].description).toBe('Keep me');
    });

    test('editTask ignores responses from superseded requests', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        let releaseFirst = null;
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            if (Array.isArray(args) && args.length === 1 && args[0] === 'uuid-1') {
                await new Promise((resolve) => { releaseFirst = resolve; });
            }
            return null;
        };

        const first = vm.editTask('uuid-1');
        await flushPromises(vm, 2);
        await vm.editTask('uuid-2');
        releaseFirst();
        await first;
        expect(vm.modal.taskId).toBe('uuid-2');
    });

    test('bulk reschedule reports failures with an error toast', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 1 },
            { uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            if (Array.isArray(args) && args[0] === 'uuid-2' && args[1] === 'modify') {
                return { ok: true, status: 200, async json() { return { success: false, error: 'boom' }; } };
            }
            return null;
        };

        vm.reschedule.fields = ['due'];
        await vm.rescheduleMultipleTasks(['uuid-1', 'uuid-2'], 'tomorrow');
        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toBe('Rescheduled 1/2 tasks: boom');

        await vm.rescheduleMultipleTasks(['uuid-1'], 'today');
        expect(vm.toast.type).toBe('success');
    });

    test('view selection ignores unknown builtins and falls back to a visible one', async () => {
        const backend = createMockBackend();
        backend.state.builtinFilters.next.visible = false;
        backend.state.filters.push({ id: 1, name: 'Mine', filter: 'project:A', order: 0 });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectBuiltin('nope');
        vm.applyRestoredSelectedView({ type: 'builtin', key: 'nope' });
        expect(vm.selectedView.key).not.toBe('nope');

        global.confirm = jest.fn(() => true);
        vm.selectCustomFilter({ id: 1 });
        await vm.deleteFilterById(1);
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'today' });
    });

    test('filter modal treats an icon change as unsaved', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 4);

        vm.openEditFilter({ id: 1, name: 'F', filter: 'project:x', icon: '' });
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.modal.filterIcon = '🏠';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);

        vm.openAddFilter();
        vm.modal.filterIcon = '🏠';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
    });

    test('failed built-in visibility save resyncs settings from the server', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        backend.state.beforeFetch = ({ pathname, method }) => (
            method === 'PUT' && pathname === '/api/builtin-filters/next'
                ? { ok: false, status: 500, async json() { return { success: false, error: 'nope' }; } }
                : null
        );

        vm.settingsBuiltinVisibilityDraft.today.visible = false;
        vm.settingsBuiltinVisibilityDraft.next.visible = false;
        await vm.saveBuiltinFilters();
        expect(vm.toast.type).toBe('error');
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);
        expect(vm.settingsBuiltinVisibilityDraft.next.visible).toBe(true);
    });

    test('annotation refresh updates planner and grouped task copies', async () => {
        const backend = createMockBackend();
        const task = { uuid: 'uuid-1', description: 'Annotated', status: 'pending', urgency: 1, annotations: [{ entry: '1', description: 'note' }] };
        backend.state.tasks.push(task);
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        const stale = { ...task, annotations: [] };
        vm.planner.tasks = [stale];
        vm.taskGroups = [{ key: null, name: null, tasks: [stale] }];
        await vm.refreshTaskAnnotations('uuid-1');
        expect(vm.planner.tasks[0].annotations).toHaveLength(1);
        expect(vm.taskGroups[0].tasks[0].annotations).toHaveLength(1);
    });

    test('Escape closes drawer/reschedule/completion and respects modal safety', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.toggleDrawer(true);
        vm.toggleReschedule('uuid-1');
        vm.completion.visible = true;
        vm.groupDropdownOpen = true;

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.drawerOpen).toBe(false);
        expect(vm.reschedule.open).toBe(false);
        expect(vm.completion.visible).toBe(false);
        expect(vm.groupDropdownOpen).toBe(false);

        // Modal safety: first Esc shows hint, second closes.
        vm.openAddTask();
        await flushPromises(vm, 1);
        vm.modal.description = 'Dirty';

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.modal.open).toBe(true);
        expect(vm.modalEscHintVisible).toBe(true);

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.modal.open).toBe(false);
    });

    test('Modal X button respects unsaved-changes safety (double-press)', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openAddTask();
        await flushPromises(vm, 2);

        const closeBtn = document.querySelector('section.modal button[aria-label="Close"]');
        expect(closeBtn).toBeTruthy();

        // Clean modal closes immediately.
        closeBtn.click();
        await flushPromises(vm, 1);
        expect(vm.modal.open).toBe(false);

        // Dirty modal requires confirmation: first click shows hint.
        vm.openAddTask();
        await flushPromises(vm, 2);
        vm.modal.description = 'Dirty';
        await flushPromises(vm, 1);

        const closeBtnDirty = document.querySelector('section.modal button[aria-label="Close"]');
        expect(closeBtnDirty).toBeTruthy();

        closeBtnDirty.click();
        await flushPromises(vm, 1);
        expect(vm.modal.open).toBe(true);
        expect(vm.modalEscHintVisible).toBe(true);
        expect(closeBtnDirty.classList.contains('danger')).toBe(true);

        // Second click discards changes and closes.
        closeBtnDirty.click();
        await flushPromises(vm, 1);
        expect(vm.modal.open).toBe(false);
    });

    test('loads and saves taskrc in settings', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await flushPromises(vm, 5);

        expect(vm.currentTitle).toBe('Settings');
        expect(vm.taskrcText).toContain('data.location=/tmp');

        vm.taskrcText += '# comment\n';
        await vm.saveTaskrc();
        await flushPromises(vm, 1);

        expect(backend.state.taskrc).toContain('# comment');
        expect(vm.toast.text).toContain('Saved taskrc');
    });

    test('built-in filters: Today view, rename, and hide', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due today', status: 'pending', due: 'today', urgency: 10 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Due tomorrow', status: 'pending', due: 'tomorrow', urgency: 9 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectBuiltin('today');
        await flushPromises(vm, 4);
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
        expect(vm.currentTitle).toBe('Today');

        vm.openSettings();
        await flushPromises(vm, 3);

        vm.toggleBuiltinVisibility('today');
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);

        await vm.saveBuiltinFilters();
        await flushPromises(vm, 4);

        expect(vm.builtinFilters.today.name).toBe('Today');
        expect(vm.builtinFilters.today.visible).toBe(false);
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);

        vm.selectBuiltin('today');
        await flushPromises(vm, 2);
        expect(vm.selectedView).not.toEqual({ type: 'builtin', key: 'today' });

        vm.toggleBuiltinVisibility('today');
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(true);
        await vm.saveBuiltinFilters();
        await flushPromises(vm, 4);

        vm.selectBuiltin('today');
        await flushPromises(vm, 4);
        expect(vm.currentTitle).toBe('Today');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
    });

    test('groups tasks by project and persists per view', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 10, project: 'Home' });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 9, project: 'Work' });
        backend.state.tasks.push({ uuid: 'uuid-3', description: 'No project', status: 'pending', urgency: 8 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        // Default view: Next
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });
        expect(vm.currentGroupBy).toBe(null);

        // Set Group by Project for Next
        await vm.updateGroupBy('project');
        await flushPromises(vm, 6);

        expect(vm.currentGroupBy).toBe('project');
        expect(backend.state.builtinFilters.next.group_by).toBe('project');
        expect(vm.taskGroups.map((g) => g.name)).toEqual(['(No Project)', 'Home', 'Work']);
        expect(document.body.textContent).toContain('Home');
        expect(document.body.textContent).toContain('Work');

        // Switch view, then back: grouping should restore from backend
        vm.selectBuiltin('all');
        await flushPromises(vm, 4);
        expect(vm.currentGroupBy).toBe(null);

        vm.selectBuiltin('next');
        await flushPromises(vm, 5);
        expect(vm.currentGroupBy).toBe('project');

        await vm.resetGroupSettings();
        await flushPromises(vm, 6);
        expect(vm.currentGroupBy).toBe(null);
        expect(backend.state.builtinFilters.next.group_by).toBe(null);
    });

    test('persists selected view to URL (builtin/filter/search)', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({ id: 10, name: 'Home', filter: 'project:Home status:pending', order: 0 });

        const replaceSpy = jest.spyOn(window.history, 'replaceState');

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.selectBuiltin('all');
        await flushPromises(vm, 2);
        expect(replaceSpy).toHaveBeenCalled();
        expect(window.location.search).toContain('viewType=builtin');
        expect(window.location.search).toContain('viewKey=all');

        vm.selectCustomFilter(vm.filters[0]);
        await flushPromises(vm, 3);
        expect(window.location.search).toContain('viewType=filter');
        expect(window.location.search).toContain('filterId=10');

        vm.selectSearch();
        await flushPromises(vm, 3);
        expect(window.location.search).toContain('viewType=search');
    });

    test('restores selected view from URL on mount', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Pending', status: 'pending', urgency: 10 });
        backend.state.filters.push({ id: 10, name: 'Home', filter: 'status:pending', order: 0 });

        window.history.replaceState({}, '', 'http://localhost/?viewType=filter&filterId=10');

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        expect(vm.selectedView).toEqual({ type: 'filter', id: 10 });
        expect(vm.currentTitle).toBe('Home');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
    });

    test('settings reload replaces editor content and dirty state toggles Save', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await flushPromises(vm, 5);

        const saveBtn = Array.from(document.querySelectorAll('button')).find((btn) => btn.textContent === 'Save');
        const reloadBtn = Array.from(document.querySelectorAll('button')).find((btn) => btn.textContent === 'Reload');
        expect(saveBtn).toBeTruthy();
        expect(reloadBtn).toBeTruthy();

        expect(vm.taskrcDirty).toBe(false);
        expect(saveBtn.disabled).toBe(true);

        vm.taskrcText += '# changed\n';
        await flushPromises(vm, 2);
        expect(vm.taskrcDirty).toBe(true);
        expect(saveBtn.disabled).toBe(false);

        backend.state.taskrc = 'data.location=/var\n';
        reloadBtn.click();
        await flushPromises(vm, 4);
        expect(vm.taskrcText).toContain('data.location=/var');
        expect(vm.taskrcDirty).toBe(false);
        expect(saveBtn.disabled).toBe(true);
    });

    test('reschedule custom date and other presets', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due', status: 'pending', urgency: 1.5, due: 'today' });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.applyReschedulePreset('uuid-1', 'today');
        await flushPromises(vm, 4);
        expect(backend.state.tasks[0].due).toBe('today');

        await vm.applyReschedulePreset('uuid-1', 'sonw');
        await flushPromises(vm, 4);
        expect(backend.state.tasks[0].due).toBe('sonw');

        vm.toggleReschedule('uuid-1');
        vm.reschedule.custom = 'eom';
        await vm.applyRescheduleCustom('uuid-1');
        await flushPromises(vm, 4);
        expect(backend.state.tasks[0].due).toBe('eom');
    });

    test('reschedule uses configured settings field', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'wait';
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Wait', status: 'pending', urgency: 1.5, due: 'today' });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.toggleReschedule('uuid-1');
        await flushPromises(vm, 2);

        await vm.applyReschedulePreset('uuid-1', 'tomorrow');
        await flushPromises(vm, 4);

        expect(backend.state.tasks[0].wait).toBe('tomorrow');
        expect(backend.state.tasks[0].due).toBe('today');

        vm.toggleReschedule('uuid-1');
        await flushPromises(vm, 2);

        await vm.clearRescheduleField('uuid-1');
        await flushPromises(vm, 4);

        expect(backend.state.tasks[0].wait).toBeUndefined();
    });

    test('add/edit modal independently adds, changes, and clears dates through chips', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'scheduled';
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.openAddTask();
        await flushPromises(vm, 2);

        const chip = (field) => document.querySelector(`[data-date-field="${field}"]`);
        const addDate = () => document.querySelector('.date-picker button');
        expect(chip('scheduled').textContent.trim()).toBe('Scheduled date');
        expect(chip('due')).toBeNull();

        addDate().click();
        await flushPromises(vm, 2);
        expect(document.activeElement.textContent.trim()).toBe('Due');
        expect([...document.querySelectorAll('.date-picker-options button')].map((btn) => btn.textContent.trim()))
            .toEqual(['Due', 'Wait', 'Until']);
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flushPromises(vm, 2);
        expect(document.activeElement === addDate()).toBe(true);

        const typeDate = async (label, text) => {
            addDate().click();
            await flushPromises(vm, 2);
            [...document.querySelectorAll('.date-picker-options button')].find((btn) => btn.textContent.trim() === label).click();
            await flushPromises(vm, 2);
            const input = document.activeElement;
            expect(input.getAttribute('aria-label')).toBe(`${label} date`);
            input.value = text;
            input.dispatchEvent(new Event('input'));
            await flushPromises(vm, 2);
            return input;
        };

        vm.modal.description = 'Dated task';
        (await typeDate('Due', '2026-12-11')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flushPromises(vm, 2);
        expect(chip('due').textContent.trim()).toBe('Due 11.12.');
        const wait = await typeDate('Wait', 'to');
        expect(vm.completion.suggestions).toEqual(['today', 'tomorrow']);
        wait.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        wait.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await vm.submitModal();

        const created = backend.state.tasks.find((t) => t.description === 'Dated task');
        expect(created).toMatchObject({ due: '2026-12-11', wait: 'today' });
        expect(created.scheduled).toBeUndefined();

        await vm.editTask(created.uuid);
        await flushPromises(vm, 2);
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        const clear = document.querySelector('button.clear-btn[aria-label="Clear Due"]');
        expect(clear.previousElementSibling === chip('due')).toBe(true);
        clear.click();
        await typeDate('Until', 'eom');
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        await vm.submitModal();

        const updated = backend.state.tasks.find((t) => t.uuid === created.uuid);
        expect(updated).toMatchObject({ until: 'eom', wait: 'today' });
        expect(updated.due).toBeUndefined();
    });

    test('modal date dropdown offers the same quick picks as the list reschedule popover', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.openAddTask();
        await flushPromises(vm, 2);

        const chip = (field) => document.querySelector(`[data-date-field="${field}"]`);
        const dropdown = () => document.querySelector('.modal-form .attribute-dropdown');
        chip('due').click();
        await flushPromises(vm, 2);
        expect(Array.from(dropdown().querySelectorAll('.reschedule-toolbar [aria-label]')).map((control) => control.getAttribute('aria-label')))
            .toEqual(['Today', 'Tomorrow', 'Next week', 'Calendar', 'Clear']);
        expect(dropdown().querySelector('[aria-label="Set"]')).toBeTruthy();

        dropdown().querySelector('[aria-label="Tomorrow"]').click();
        await flushPromises(vm, 2);
        expect(vm.modal.due).toBe('tomorrow');
        expect(vm.modal.activeAttributeDropdown).toBeNull();

        // Calendar picks only fill the input until confirmed.
        chip('due').click();
        await flushPromises(vm, 2);
        const calendar = dropdown().querySelector('input[type="date"]');
        calendar.value = '2026-12-24';
        calendar.dispatchEvent(new Event('change'));
        await flushPromises(vm, 2);
        expect(vm.modal.attributeInputValue).toBe('2026-12-24');
        expect(vm.modal.due).toBe('tomorrow');
        jest.advanceTimersByTime(300);
        expect(vm.modal.activeAttributeDropdown).toBe('due');
        dropdown().querySelector('[aria-label="Set"]').click();
        await flushPromises(vm, 2);
        expect(vm.modal.due).toBe('2026-12-24');

        chip('due').click();
        await flushPromises(vm, 2);
        dropdown().querySelector('[aria-label="Clear"]').click();
        await flushPromises(vm, 2);
        expect(vm.modal.due).toBe('');
        expect(vm.modal.activeAttributeDropdown).toBeNull();

        vm.toggleAttributeDropdown('project');
        await flushPromises(vm, 2);
        expect(dropdown().querySelector('.reschedule-toolbar')).toBeNull();
    });

    test('refreshing after an action keeps the list rendered so it does not scroll to the top', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);
        expect(vm.tasks).toHaveLength(2);

        const seen = [];
        const refresh = vm.refreshCurrentPanel();
        seen.push(vm.tasks.length, vm.emptyMessage);
        await refresh;
        expect(seen).toEqual([2, '']);
        expect(vm.tasks).toHaveLength(2);
    });

    test('completing hides the task immediately and restores it when the command fails', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        backend.state.filters.push({ id: 1, name: 'Pending', filter: 'status:pending', order: 0 });
        let release = null;
        let fail = false;
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = taskArgsText(init.body ? JSON.parse(String(init.body)) : {});
            if (!args.includes('done')) return null;
            await new Promise((resolve) => { release = resolve; });
            if (!fail) return null;
            return { ok: false, status: 500, async json() { return { success: false, error: 'boom' }; } };
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.selectCustomFilter(vm.filters[0]);
        await flushPromises(vm, 6);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1', 'uuid-2']);

        const done = vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await flushPromises(vm, 2);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(document.body.textContent).not.toContain('First');
        release();
        await done;
        await flushPromises(vm, 4);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(vm.optimisticTasks).toEqual({});

        fail = true;
        const failing = vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await flushPromises(vm, 2);
        expect(vm.tasks).toEqual([]);
        release();
        await failing;
        await flushPromises(vm, 4);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(vm.toast.text).toContain('boom');
    });

    test('offers to reschedule overdue tasks through the bulk popover on their due date', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'late-1', description: 'Late one', status: 'pending', urgency: 3, due: '20200101T000000Z' },
            { uuid: 'late-2', description: 'Late two', status: 'pending', urgency: 2, due: '20200102T120000Z' },
            { uuid: 'future', description: 'Future', status: 'pending', urgency: 1, due: '20991231T000000Z' },
        );
        backend.state.settings.reschedule_field = 'scheduled';
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        const banner = document.querySelector('.overdue-banner');
        expect(banner.textContent).toContain('2 overdue tasks');
        banner.querySelector('button').click();
        await flushPromises(vm, 2);
        expect(vm.multiSelectMode).toBe(true);
        expect(Array.from(vm.selectedTaskUuids).sort()).toEqual(['late-1', 'late-2']);
        expect(vm.reschedule.fields).toEqual(['due']);
        const popover = document.querySelector('.reschedule-pop');
        expect(popover).toBeTruthy();

        popover.querySelector('[aria-label="Tomorrow"]').click();
        await flushPromises(vm, 10);
        expect(backend.state.tasks.find((t) => t.uuid === 'late-1').due).toBe('tomorrow');
        expect(backend.state.tasks.find((t) => t.uuid === 'late-1').scheduled).toBeUndefined();
        expect(vm.multiSelectMode).toBe(false);
        expect(document.querySelector('.overdue-banner')).toBeNull();
    });

    test('completed view groups by completion day and shows counts', async () => {
        const backend = createMockBackend();
        const stamp = (daysAgo, hour = 10) => {
            const date = new Date();
            date.setDate(date.getDate() - daysAgo);
            date.setHours(hour, 0, 0, 0);
            return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        };
        backend.state.tasks.push(
            { uuid: 'c1', description: 'Done today', status: 'completed', end: stamp(0) },
            { uuid: 'c2', description: 'Done today too', status: 'completed', end: stamp(0, 8) },
            { uuid: 'c3', description: 'Done yesterday', status: 'completed', end: stamp(1) },
            { uuid: 'c4', description: 'Done long ago', status: 'completed', end: stamp(20) },
            { uuid: 'p1', description: 'Still open', status: 'pending', urgency: 1 },
        );
        const seen = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(taskArgsText(JSON.parse(String(init.body))));
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        vm.selectCompleted();
        await flushPromises(vm, 8);
        expect(seen).toContain('status:completed end.after:today-30d export');
        expect(vm.currentTitle).toBe('Completed');
        expect(window.location.search).toContain('viewType=completed');
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['c1', 'c2', 'c3', 'c4']);
        expect(vm.taskGroups.map((group) => group.name).slice(0, 2)).toEqual(['Today', 'Yesterday']);
        expect(vm.completedStats.today).toBe(2);
        expect(vm.completedStats.total).toBe(4);
        expect(vm.completedStats.days).toHaveLength(14);
        expect(vm.completedStats.days.at(-1)).toMatchObject({ count: 2, isToday: true });

        const tiles = Array.from(document.querySelectorAll('.stat-tile')).map((tile) => Array.from(tile.children).map((child) => child.textContent).join(' '));
        expect(tiles[0]).toBe('2 Today');
        expect(tiles[2]).toBe('4 Last 30 days');
        expect(document.querySelectorAll('.completed-bar-col')).toHaveLength(14);
        expect(document.querySelectorAll('.task-group-header')[0].textContent).toBe('Today');
        expect(document.querySelector('.tasks-controls [aria-haspopup="listbox"]')).toBeNull();

        // Marking pending again works from the Completed view.
        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: false } });
        await flushPromises(vm, 6);
        expect(backend.state.tasks.find((t) => t.uuid === 'c1').status).toBe('pending');
        expect(vm.tasks.map((task) => task.uuid)).not.toContain('c1');
    });

    test('add/edit modal sets, validates, and changes recurrence', async () => {
        const backend = createMockBackend();
        const seen = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.openAddTask();
        await flushPromises(vm, 2);

        const repeatChip = () => Array.from(document.querySelectorAll('.modal-form .attribute-btn')).find((btn) => btn.textContent.includes('Repeat'));
        repeatChip().click();
        await flushPromises(vm, 4);
        expect(vm.completion.suggestions).toEqual(['daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']);
        vm.selectAttributeSuggestion('weekly');
        await flushPromises(vm, 2);
        expect(repeatChip().textContent.trim()).toBe('Repeat weekly');

        vm.modal.description = 'Water plants';
        await vm.submitModal();
        expect(vm.toast.text).toBe('A repeating task needs a due date');
        expect(backend.state.tasks).toHaveLength(0);

        vm.modal.due = 'tomorrow';
        await vm.submitModal();
        await flushPromises(vm, 4);
        expect(backend.state.tasks[0]).toMatchObject({ description: 'Water plants', due: 'tomorrow', recur: 'weekly' });

        // Changing the recurrence of an instance applies to the whole series.
        backend.state.tasks.push({ uuid: 'inst', description: 'Instance', status: 'pending', due: '20991231T000000Z', recur: 'weekly', parent: 'tmpl' });
        await vm.editTask('inst');
        await flushPromises(vm, 4);
        expect(vm.modal.recur).toBe('weekly');
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.modal.recur = 'monthly';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        seen.length = 0;
        await vm.submitModal();
        await flushPromises(vm, 4);
        expect(seen[0]).toEqual(['rc.recurrence.confirmation=yes', 'inst', 'mod', 'recur:monthly']);
    });

    test('swiping a task card right completes it and left opens reschedule', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'Swipe me', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Other', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        const card = (uuid) => document.querySelector(`.task-card[data-task-uuid="${uuid}"]`);
        const touch = (target, x, y) => ({ target, touches: [{ clientX: x, clientY: y }], preventDefault: jest.fn() });
        const swipe = async (target, toX, toY = 200) => {
            vm.onTouchStart(touch(target, 150, 200));
            vm.onTouchMove(touch(target, 150 + (toX - 150) / 2, toY));
            const move = touch(target, toX, toY);
            vm.onTouchMove(move);
            await vm.onTouchEnd();
            await flushPromises(vm, 6);
            return move;
        };

        // A vertical drag is a scroll, not a swipe.
        await swipe(card('uuid-1').querySelector('.task-desc-text'), 160, 320);
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('pending');

        const left = await swipe(card('uuid-2').querySelector('.task-desc-text'), 40);
        expect(left.preventDefault).toHaveBeenCalled();
        expect(vm.reschedule).toMatchObject({ open: true, taskUuid: 'uuid-2' });
        expect(card('uuid-2').style.transform).toBe('');
        vm.closeReschedule();

        await swipe(card('uuid-1').querySelector('.task-desc-text'), 260);
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('completed');
        expect(vm.toast.text).toContain('Marked done');
    });

    test('settings page hides navigation entries and saves everything with one button', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.selectCompleted();
        await flushPromises(vm, 6);

        const navLabels = () => Array.from(document.querySelectorAll('.sidebar-nav > .nav-item .nav-label')).map((el) => el.textContent.trim());
        expect(navLabels()).toEqual(expect.arrayContaining(['Planner', 'Completed']));

        vm.openSettings();
        await flushPromises(vm, 6);
        const save = () => Array.from(document.querySelectorAll('.settings-save-bar button')).find((btn) => btn.textContent.includes('Save'));
        expect(vm.settingsDirty).toBe(false);
        expect(save().disabled).toBe(true);

        const toggle = (label) => document.querySelector(`.settings-view button[aria-label="${label}"]`);
        toggle('Hide Completed').click();
        toggle('Hide Today filter').click();
        await flushPromises(vm, 1);
        expect(vm.settingsDirty).toBe(true);
        expect(document.querySelector('.settings-dirty').textContent).toBe('Unsaved changes');
        expect(document.querySelector('[aria-label="Completed range"]')).toBeTruthy();

        save().click();
        await flushPromises(vm, 10);
        expect(backend.state.settings.nav_completed).toBe(false);
        expect(backend.state.builtinFilters.today.visible).toBe(false);
        expect(vm.toast.text).toBe('Saved settings');
        expect(vm.settingsDirty).toBe(false);
        expect(navLabels()).not.toContain('Completed');
        expect(navLabels()).not.toContain('Today');
        // The hidden view is left for the default one.
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });
    });

    test('project tree shows counts, expands, opens a project view and follows changes', async () => {
        window.localStorage.clear();
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'g1', description: 'Mow', status: 'pending', urgency: 2, project: 'Home.Garden' },
            { uuid: 'g2', description: 'Water', status: 'pending', urgency: 1, project: 'Home.Garden' },
            { uuid: 'h1', description: 'Clean', status: 'pending', urgency: 3, project: 'Home' },
            { uuid: 'w1', description: 'Report', status: 'pending', urgency: 1, project: 'Work' },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);

        const rows = () => Array.from(document.querySelectorAll('#project-tree .project-item'))
            .map((btn) => `${btn.querySelector('.nav-label').textContent}:${btn.querySelector('.nav-count').textContent}`);
        expect(rows()).toEqual(['Home:3', 'Work:1']);

        document.querySelector('#project-tree button[aria-label="Expand Home"]').click();
        await flushPromises(vm, 1);
        expect(rows()).toEqual(['Home:3', 'Garden:2', 'Work:1']);
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.projects')).expanded).toEqual(['Home']);

        Array.from(document.querySelectorAll('#project-tree .project-item')).find((btn) => btn.title === 'Home.Garden').click();
        await flushPromises(vm, 6);
        expect(vm.selectedView).toEqual({ type: 'project', project: 'Home.Garden' });
        expect(vm.currentTitle).toBe('Home.Garden');
        expect(window.location.search).toContain('viewType=project');
        expect(window.location.search).toContain('project=Home.Garden');
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['g1', 'g2']);
        expect(document.querySelector('#project-tree .project-item.active').title).toBe('Home.Garden');

        // New tasks from a project view default to that project.
        vm.openAddTask();
        expect(vm.modal.project).toBe('Home.Garden');
        vm.closeModal();

        // Completing updates the counts after the debounced refresh.
        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        jest.advanceTimersByTime(500);
        await flushPromises(vm, 6);
        expect(rows()).toEqual(['Home:2', 'Garden:1', 'Work:1']);

        // Collapsing the section is remembered; hiding it in settings removes it.
        document.querySelector('.nav-section-toggle').click();
        await flushPromises(vm, 1);
        expect(document.querySelector('#project-tree')).toBeNull();
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.projects')).open).toBe(false);
        vm.applyAppSettings({ ...backend.state.settings, nav_projects: false });
        await flushPromises(vm, 4);
        expect(document.querySelector('.nav-section-toggle')).toBeNull();
        expect(vm.selectedView.type).toBe('builtin');
    });

    test('restores a project view from the URL', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'w1', description: 'Report', status: 'pending', urgency: 1, project: 'Work' },
            { uuid: 'h1', description: 'Clean', status: 'pending', urgency: 1, project: 'Home' },
        );
        window.history.replaceState({}, '', 'http://localhost/?viewType=project&project=Work');
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);
        expect(vm.selectedView).toEqual({ type: 'project', project: 'Work' });
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['w1']);
    });

    test('task cards show relative dates and the modal edits stored dates in readable form', async () => {
        const backend = createMockBackend();
        const stamp = (daysFromNow, hour = null) => {
            const date = new Date();
            date.setDate(date.getDate() + daysFromNow);
            if (hour === null) return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}T000000Z`;
            date.setHours(hour, 58, 0, 0);
            return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        };
        backend.state.tasks.push(
            { uuid: 'late', description: 'Late', status: 'pending', urgency: 3, due: stamp(-2) },
            { uuid: 'today', description: 'Today', status: 'pending', urgency: 2, due: stamp(0, 23) },
            { uuid: 'soon', description: 'Soon', status: 'pending', urgency: 1, due: stamp(1) },
            { uuid: 'done', description: 'Done', status: 'completed', end: stamp(0, 8), urgency: 0 },
        );
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 8);
        vm.selectBuiltin('all');
        await flushPromises(vm, 6);

        const card = (uuid) => document.querySelector(`.task-card[data-task-uuid="${uuid}"]`);
        expect(card('late').querySelector('.meta-due').classList.contains('overdue')).toBe(true);
        expect(card('today').querySelector('.meta-due .meta-text').textContent).toBe('Today 23:58');
        expect(card('today').querySelector('.meta-due').classList.contains('today')).toBe(true);
        expect(card('soon').querySelector('.meta-due .meta-text').textContent).toBe('Tomorrow');
        expect(card('soon').querySelector('.meta-due').getAttribute('title')).toMatch(/^Due \d{2}\.\d{2}\.\d{4}$/);
        expect(card('done').querySelector('.meta-end .meta-text').textContent).toBe('Today 08:58');
        expect(card('done').querySelector('.urgency')).toBeNull();

        await vm.editTask('today');
        await flushPromises(vm, 4);
        vm.toggleAttributeDropdown('due');
        await flushPromises(vm, 2);
        expect(vm.modal.attributeInputValue).toMatch(/^\d{4}-\d{2}-\d{2}T23:58$/);
        vm.commitAttributeInput();
        expect(vm.modal.due).toBe(backend.state.tasks.find((t) => t.uuid === 'today').due);
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
    });

    test('task description textarea flattens pasted newlines and keeps completion and Enter submit', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-99', description: 'Existing task', status: 'pending', project: 'Home' });
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        vm.openAddTask();
        await flushPromises(vm, 2);

        const input = vm.$refs.modalInput;
        expect(input.tagName).toBe('TEXTAREA');
        expect(input.rows).toBe(1);
        input.value = 'Long\ndescription project:Ho';
        input.dispatchEvent(new Event('input'));
        await flushPromises(vm, 3);
        expect(input.value).toBe('Long description project:Ho');
        expect(vm.completion.suggestions).toEqual(['project:Home']);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flushPromises(vm, 3);
        expect(input.value).toBe('Long description project:Home');
        expect(vm.modal.open).toBe(true);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await flushPromises(vm, 5);
        expect(backend.state.tasks).toContainEqual(expect.objectContaining({ description: 'Long description', project: 'Home' }));
    });

    test('marks a task done from the edit modal', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Finish me', status: 'pending', urgency: 1 });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);
        await vm.editTask('uuid-1');
        await flushPromises(vm, 4);

        const doneButton = Array.from(document.querySelectorAll('.modal-task-actions button'))
            .find((button) => button.textContent.trim() === 'Done');
        expect(doneButton).toBeTruthy();

        doneButton.click();
        await flushPromises(vm, 5);

        expect(backend.state.tasks[0].status).toBe('completed');
        expect(vm.modal.open).toBe(false);
    });

    test('edit modal shows configured field from export', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'scheduled';

        // Simulate a task list export that doesn't include `scheduled`.
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Scheduled', status: 'pending', urgency: 1 });

        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;

            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.trim() !== 'uuid-1 export') return null;

            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        success: true,
                        output: JSON.stringify([{ uuid: 'uuid-1', scheduled: 'tomorrow' }]),
                        error: '',
                    };
                },
                async text() {
                    return JSON.stringify({ success: true });
                },
            };
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.editTask('uuid-1');
        await flushPromises(vm, 4);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.scheduled).toBe('tomorrow');
    });

    test('edit modal resolves abbreviated schedule field (schedule -> scheduled)', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'schedule';

        // List view task does not include the scheduling field.
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Scheduled', status: 'pending', urgency: 1 });

        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;

            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.trim() !== 'uuid-1 export') return null;

            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        success: true,
                        output: JSON.stringify([{ uuid: 'uuid-1', scheduled: 'tomorrow' }]),
                        error: '',
                    };
                },
            };
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.editTask('uuid-1');
        await flushPromises(vm, 4);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.scheduled).toBe('tomorrow');
    });

    test('completion panel keyboard flow applies suggestion', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home' });

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openAddTask();
        await flushPromises(vm, 2);

        // Open the project attribute dropdown; it will trigger initial completion.
        vm.toggleAttributeDropdown('project');
        await flushPromises(vm, 4);

        const input = vm.$refs.attributeInput;
        expect(input).toBeTruthy();

        // Type a prefix and position cursor.
        vm.modal.attributeInputValue = 'Ho';
        input.value = 'Ho';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        await vm.handleAttributeInput({ target: input });
        await flushPromises(vm, 3);

        expect(vm.completion.suggestions).toEqual(['Home']);

        // Tab with one suggestion should apply and close dropdown.
        const event = dispatchKey(input, 'Tab');
        await vm.handleAttributeKeydown(event);
        await flushPromises(vm, 2);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(vm.modal.project).toBe('Home');
        expect(vm.modal.activeAttributeDropdown).toBe(null);
    });

    test('modal completion keyboard flow applies selected suggestion', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openCommandModal('exec');
        await flushPromises(vm, 2);

        const input = vm.$refs.modalInput;
        expect(input).toBeTruthy();

        vm.modal.value = 'st';
        input.value = 'st';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        const tabEvent = dispatchKey(input, 'Tab');
        await vm.handleCompletionKeydown(tabEvent, 'modal.value', 'submitModal');
        await flushPromises(vm, 3);

        expect(tabEvent.preventDefault).toHaveBeenCalled();
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['status:', 'status:pending', 'status:completed']);

        const enterEvent = dispatchKey(input, 'Enter');
        await vm.handleCompletionKeydown(enterEvent, 'modal.value', 'submitModal');
        await flushPromises(vm, 4);

        expect(vm.modal.value).toBe('status:');
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['pending', 'completed', 'deleted', 'waiting']);

        const arrowEvent = dispatchKey(input, 'ArrowDown');
        await vm.handleCompletionKeydown(arrowEvent, 'modal.value', 'submitModal');
        await flushPromises(vm, 1);

        expect(vm.completion.selectedIndex).toBe(1);

        const enterEvent2 = dispatchKey(input, 'Enter');
        await vm.handleCompletionKeydown(enterEvent2, 'modal.value', 'submitModal');
        await flushPromises(vm, 3);

        expect(vm.modal.value).toBe('status:completed');
        expect(vm.completion.visible).toBe(false);
        expect(vm.completion.suggestions).toEqual([]);
    });

    test('modal completion click selection retriggers nested suggestions', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 5);

        vm.openCommandModal('exec');
        await flushPromises(vm, 2);

        const input = vm.$refs.modalInput;
        expect(input).toBeTruthy();

        vm.modal.value = 'st';
        input.value = 'st';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        const tabEvent = dispatchKey(input, 'Tab');
        await vm.handleCompletionKeydown(tabEvent, 'modal.value', 'submitModal');
        await flushPromises(vm, 3);

        expect(vm.completion.suggestions[0]).toBe('status:');

        await vm.applyModalCompletion('modal.value', 'status:');
        await flushPromises(vm, 5);

        expect(vm.modal.value).toBe('status:');
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['pending', 'completed', 'deleted', 'waiting']);
    });

    test('error paths: checkbox rollback + filter reorder refresh', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        backend.state.filters.push({ id: 10, name: 'A', filter: 'status:pending', order: 0 });
        backend.state.filters.push({ id: 11, name: 'B', filter: 'status:pending', order: 1 });

        // Fail "uuid-1 done" requests.
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') {
                const body = init.body ? JSON.parse(String(init.body)) : {};
                if (taskArgsText(body).includes('uuid-1 done')) {
                    return {
                        ok: true,
                        status: 200,
                        async json() {
                            return { success: false, output: '', error: 'nope' };
                        },
                    };
                }

                if (taskArgsText(body).startsWith('export')) {
                    // Ensure refreshFilters reload still works.
                    return null;
                }
            }

            if (pathname === '/api/filters/reorder' && method === 'PUT') {
                return {
                    ok: true,
                    status: 200,
                    async json() {
                        return { success: false, error: 'reorder failed' };
                    },
                };
            }

            return null;
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 7);

        const checkbox = document.querySelector('input[type="checkbox"]');
        expect(checkbox).toBeTruthy();
        checkbox.checked = true;
        await vm.toggleTaskDone(vm.tasks[0], { target: checkbox });
        await flushPromises(vm, 3);

        expect(vm.toast.type).toBe('error');
        expect(checkbox.checked).toBe(false);

        // Reorder filters in-memory then attempt to persist -> should refresh from backend order.
        vm.draggedFilterId = 11;
        await vm.onFilterDrop({ id: 10 });
        await flushPromises(vm, 5);

        // Backend order is unchanged (A then B).
        expect(vm.filters.map((f) => f.id)).toEqual([10, 11]);
        expect(vm.toast.type).toBe('error');
    });

    test('settings: load/save error paths show toast and keep loaded copy stable', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        backend.state.beforeFetch = ({ pathname, method }) => {
            if (pathname === '/api/taskrc' && method === 'GET') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'backend down';
                    },
                };
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await flushPromises(vm, 6);

        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Error loading taskrc');

        // Now allow loading, but fail saving.
        backend.state.beforeFetch = ({ pathname, method }) => {
            if (pathname === '/api/taskrc' && method === 'PUT') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'no write';
                    },
                };
            }
            return null;
        };

        // Force-load the taskrc.
        await vm.loadTaskrc();
        await flushPromises(vm, 3);

        expect(vm.taskrcText).toContain('data.location=/tmp');
        expect(vm.loadedTaskrcText).toContain('data.location=/tmp');

        vm.taskrcText += '# changed\n';
        await flushPromises(vm, 1);

        await vm.saveTaskrc();
        await flushPromises(vm, 2);

        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Error saving taskrc');
        expect(vm.loadedTaskrcText).toContain('data.location=/tmp');
    });

    test('toast auto-dismisses and a new toast replaces the timer', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 3);

        vm.showToast('First', 'success', 1000);
        expect(vm.toast).toEqual({ text: 'First', type: 'success', undo: false });

        jest.advanceTimersByTime(500);
        await flushPromises(vm, 1);

        vm.showToast('Second', 'error', 1000);
        expect(vm.toast).toEqual({ text: 'Second', type: 'error', undo: false });

        // Original timer would have expired at t=1000, but should be canceled.
        jest.advanceTimersByTime(600);
        await flushPromises(vm, 1);
        expect(vm.toast).toEqual({ text: 'Second', type: 'error', undo: false });

        // Second toast expires at t=1500.
        jest.advanceTimersByTime(500);
        await flushPromises(vm, 1);
        expect(vm.toast).toEqual({ text: '', type: 'success', undo: false });
    });

    test('delete task failure shows error toast and task remains', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Delete me', status: 'pending', urgency: 1.5 });

        jest.spyOn(global, 'confirm').mockImplementation(() => true);

        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') {
                const body = init.body ? JSON.parse(String(init.body)) : {};
                if (taskArgsText(body).includes('uuid-1 delete')) {
                    return {
                        ok: true,
                        status: 200,
                        async json() {
                            return { success: false, output: '', error: 'no delete' };
                        },
                    };
                }
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await flushPromises(vm, 6);

        await vm.deleteTask('uuid-1');
        await flushPromises(vm, 4);

        expect(vm.toast.type).toBe('error');
        expect(backend.state.tasks).toHaveLength(1);
        expect(document.body.textContent).toContain('Delete me');
    });
    describe('TaskWarrior color support', () => {
        test('parses color rules from taskrc and applies them to tasks', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `
# TaskWarrior color configuration
color.pending=blue
color.priority.H=bold red
color.project.Work=yellow on gray5
color.tag.urgent=underline red
            `.trim();

            backend.state.tasks.push(
                { uuid: 'uuid-1', description: 'Pending task', status: 'pending', urgency: 1.0 },
                { uuid: 'uuid-2', description: 'High priority', status: 'pending', priority: 'H', urgency: 2.0 },
                { uuid: 'uuid-3', description: 'Work project', status: 'pending', project: 'Work', urgency: 1.5 },
                { uuid: 'uuid-4', description: 'Urgent task', status: 'pending', tags: ['urgent'], urgency: 3.0 }
            );

            const { vm } = mountWithBackend(backend);
            await flushPromises(vm, 6);

            // Load taskrc to parse colors
            await vm.loadTaskrc();
            await flushPromises(vm, 2);

            // Check that color rules are parsed
            expect(vm.taskrcColorRules).toBeDefined();
            expect(vm.taskrcColorRules.pending).toBeDefined();
            expect(vm.taskrcColorRules.pending.color).toBe('#0000ff');

            // Check that color styles are applied correctly
            const pendingTask = { status: 'pending' };
            const style1 = vm.getTaskColorStyle(pendingTask);
            expect(style1.color).toBe('#0000ff');

            const highPriorityTask = { status: 'pending', priority: 'H' };
            const style2 = vm.getTaskColorStyle(highPriorityTask);
            expect(style2.color).toBe('#ff0000');
            expect(style2.fontWeight).toBe('bold');

            const workTask = { status: 'pending', project: 'Work' };
            const style3 = vm.getTaskColorStyle(workTask);
            expect(style3.color).toBe('#ffff00');
            expect(style3.backgroundColor).toMatch(/^#/);

            const urgentTask = { status: 'pending', tags: ['urgent'] };
            const style4 = vm.getTaskColorStyle(urgentTask);
            expect(style4.color).toBe('#ff0000');
            expect(style4.textDecoration).toBe('underline');
        });

        test('handles taskrc without color config gracefully', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `
# TaskWarrior configuration
data.location=/home/user/.task
            `.trim();

            backend.state.tasks.push(
                { uuid: 'uuid-1', description: 'Task without colors', status: 'pending', urgency: 1.0 }
            );

            const { vm } = mountWithBackend(backend);
            await flushPromises(vm, 6);

            // Load taskrc
            await vm.loadTaskrc();
            await flushPromises(vm, 2);

            // Check that no color rules are parsed
            expect(vm.taskrcColorRules).toEqual({});

            // Check that getTaskColorStyle returns empty object
            const task = { status: 'pending' };
            const style = vm.getTaskColorStyle(task);
            expect(style).toEqual({});
        });

        test('re-parses colors after saving taskrc', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `# No colors`;

            const { vm } = mountWithBackend(backend);
            await flushPromises(vm, 6);

            // Load taskrc
            await vm.loadTaskrc();
            await flushPromises(vm, 2);
            expect(vm.taskrcColorRules).toEqual({});

            // Update taskrc with colors
            vm.taskrcText = `color.pending=red`;
            await vm.saveTaskrc();
            await flushPromises(vm, 2);

            // Check that colors are now parsed
            expect(vm.taskrcColorRules.pending).toBeDefined();
            expect(vm.taskrcColorRules.pending.color).toBe('#ff0000');
        });
    });
});
