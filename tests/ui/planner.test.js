const { describe, expect, jest, test } = require('bun:test');
const fs = require('fs');
const path = require('path');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Planner view', () => {
    setupUiTest();

    test('Planner shows urgency only in fixed Unplanned and writes noninteractive date mutations', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 7 };
        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        const dates = vm.plannerDates();
        backend.state.tasks.push(
            { uuid: 'planned', description: 'Planned', status: 'pending', urgency: 10, scheduled: `${dates[0].replaceAll('-', '')}T120000Z` },
            { uuid: 'unplanned', description: 'Unplanned', status: 'pending', urgency: 2 },
        );

        await vm.selectPlanner();
        await settle(vm);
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
        await settle(vm);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push(
            { uuid: 'planned-list', description: 'Planned list', status: 'pending', urgency: 1, scheduled: today },
            { uuid: 'unplanned-list', description: 'Unplanned list', status: 'pending', urgency: 1 },
        );

        await vm.selectPlanner();
        await settle(vm);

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
        // Phones: the planner is one scrolling page, not a viewport-high grid of scroll areas.
        const phoneBlock = styles.match(/@media \(max-width: 640px\) \{\s*\.planner-view \{[^}]*\}[\s\S]*?\n\}/)?.[0] || '';
        expect(phoneBlock).toMatch(/\.planner-view \{[^}]*height:\s*auto/);
        expect(phoneBlock).toMatch(/\.planner-task-list \{\s*overflow:\s*visible/);
        expect(phoneBlock).not.toMatch(/max-height:\s*\d+vh/);
    });

    test('Planner highlights active drop targets and uses a compact ghost for Unplanned tasks', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due', planner_date_field: 'scheduled', planner_days: 5 };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        const [today, tomorrow] = vm.plannerDates();
        backend.state.tasks.push(
            { uuid: 'day-task', description: 'Day task', status: 'pending', scheduled: today },
            { uuid: 'unplanned-task', description: 'Unplanned task', status: 'pending', urgency: 3 },
        );
        await vm.selectPlanner();
        await settle(vm);

        vm.onPlannerDragStart('day-task', { dataTransfer: { effectAllowed: '', setData: jest.fn() } });
        vm.onPlannerDragOver(tomorrow);
        await settle(vm);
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
        await settle(vm);
        expect(dayColumns.find((column) => column.textContent.includes(vm.formatPlannerDate(today))).classList.contains('planner-drop-target')).toBe(true);
        vm.onPlannerDragOver('');
        await settle(vm);
        expect(document.querySelector('.planner-unplanned').classList.contains('planner-drop-target')).toBe(true);

        vm.onPlannerDragEnd();
        await settle(vm);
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
        await settle(vm);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push(
            { uuid: 'same-day', description: 'Same day', status: 'pending', due: today },
            { uuid: 'same-unplanned', description: 'Same Unplanned', status: 'pending' },
        );
        await vm.selectPlanner();
        await settle(vm);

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
        await settle(vm);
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
        await settle(vm);
        expect(vm.beforeTodayPlannerTasks().map((task) => task.uuid)).toEqual(['prior-high', 'prior-low']);
        expect(vm.plannerTasksForDate(dates[0]).map((task) => task.uuid)).toEqual(['today-high', 'today-low']);
        expect(document.querySelectorAll('.planner-columns .planner-day-column')).toHaveLength(6);
        expect(Array.from(document.querySelectorAll('.planner-columns .planner-before-today .task-desc-text')).map((el) => el.textContent)).toEqual(['Prior high', 'Prior low']);

        const mobileSection = document.querySelector('.planner-mobile-before-today');
        expect(mobileSection).toBeTruthy();
        expect(mobileSection.textContent).toContain('Before today (2)');
        expect(mobileSection.querySelectorAll('.planner-card')).toHaveLength(0);
        mobileSection.querySelector('button').click();
        await settle(vm);
        expect(Array.from(mobileSection.querySelectorAll('.planner-card .task-desc-text')).map((el) => el.textContent)).toEqual(['Prior high', 'Prior low']);

        vm.planner.tasks = [];
        await settle(vm);
        expect(document.querySelector('.planner-columns .planner-before-today')).toBeFalsy();
        expect(document.querySelector('.planner-mobile-before-today')).toBeFalsy();
    });

    test('Planner shows a week from Monday with Later, carry-over, day load and deadlines', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, planner_date_field: 'scheduled', planner_days: 7, planner_start: 'monday', planner_capacity: 3 };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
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
        await settle(vm);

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
        await settle(vm);
        expect(vm.plannerDates()[0]).toBe(addDays(week[0], 7));
        expect(vm.earlierPlannerLabel()).toBe('Earlier');
        Array.from(document.querySelectorAll('.planner-range button')).find((btn) => btn.textContent.trim() === 'Today').click();
        await settle(vm);
        expect(vm.plannerDates()).toEqual(week);

        // Carry over everything planned before today.
        const carry = document.querySelector('.planner-carry-over');
        expect(carry.textContent.trim()).toBe(`Move ${vm.overduePlannerTasks().length} overdue to today`);
        carry.click();
        await settle(vm);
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
        await settle(vm);
        await vm.selectPlanner();
        await settle(vm);

        const backlog = () => Array.from(document.querySelectorAll('.planner-unplanned .task-desc-text')).map((el) => el.textContent);
        expect(backlog()).toEqual(['Write report', 'Call bank', 'Water plants']);
        expect(document.querySelector('.planner-backlog-header .planner-day-meta').textContent).toBe('3');
        // The filter is a Taskwarrior filter, run (debounced) like the search.
        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push([].concat(JSON.parse(String(init.body)).args).join(' '));
            return null;
        };
        const filterBy = async (query) => {
            vm.planner.backlogQuery = query;
            await settle(vm);
            jest.advanceTimersByTime(300);
            await settle(vm);
        };
        await filterBy('+phone');
        expect(seen.some((args) => args.includes('+PENDING +phone'))).toBe(true);
        expect(backlog()).toEqual(['Call bank']);
        await filterBy('nothing-like-this');
        expect(document.querySelector('.planner-unplanned .empty-state').textContent).toBe('No unplanned tasks match the filter.');
        await filterBy('');
        expect(backlog()).toEqual(['Write report', 'Call bank', 'Water plants']);

        // Project tree: clicking a project filters by it and closes the tree; clicking it again clears it.
        document.querySelector('.planner-backlog-projects').click();
        await settle(vm);
        const projectButton = (name) => Array.from(document.querySelectorAll('.backlog-project-tree .project-item')).find((btn) => btn.title === name);
        expect(Array.from(document.querySelectorAll('.backlog-project-tree > .project-node > .project-row .nav-label')).map((el) => el.textContent)).toEqual(['Home', 'Work']);
        projectButton('Work').click();
        await settle(vm);
        jest.advanceTimersByTime(0);
        await settle(vm);
        expect(vm.planner.backlogQuery).toBe('project:Work');
        expect(backlog()).toEqual(['Write report']);
        expect(document.querySelector('.backlog-project-tree')).toBeNull();
        expect(document.querySelector('.planner-backlog-projects').textContent).toBe('Work');
        document.querySelector('.planner-backlog-projects').click();
        await settle(vm);
        projectButton('Work').click();
        await settle(vm);
        jest.advanceTimersByTime(300);
        await settle(vm);
        expect(vm.planner.backlogQuery).toBe('');
        expect(backlog()).toEqual(['Write report', 'Call bank', 'Water plants']);

        // By project (sort menu): collapsible groups, tasks without a project last.
        const sortMenu = document.querySelector('.planner-backlog-sort .menu-trigger');
        expect(sortMenu.textContent.trim()).toBe('Sort: Urgency');
        sortMenu.click();
        await settle(vm);
        Array.from(document.querySelectorAll('.planner-backlog-sort [role="menuitemradio"]')).find((el) => el.textContent.includes('Project')).click();
        await settle(vm);
        expect(vm.planner.backlogSort).toBe('project');
        expect(document.querySelector('.planner-backlog-sort [role="menu"]')).toBeNull();
        expect(sortMenu.textContent.trim()).toBe('Sort: Project');
        expect(backlog()).toEqual(['Water plants', 'Write report', 'Call bank']);
        const groupHeaders = () => Array.from(document.querySelectorAll('.planner-backlog-group-header'));
        expect(groupHeaders().map((el) => el.firstChild.textContent)).toEqual(['Home.Garden', 'Work', 'No project']);
        groupHeaders()[1].click();
        await settle(vm);
        expect(backlog()).toEqual(['Water plants', 'Call bank']);
        groupHeaders()[1].click();
        await settle(vm);

        // The calendar button plans by the planner field (scheduled), not the reschedule attribute (due).
        document.querySelector('.planner-unplanned [data-task-uuid="b1"] .reschedule button').click();
        await settle(vm);
        const choices = Array.from(document.querySelectorAll('.reschedule-pop-teleported .plan-choice'));
        expect(choices.map((btn) => btn.textContent.trim()).slice(0, 2)).toEqual(['Today', 'Tomorrow']);
        expect(choices).toHaveLength(7);
        choices[1].click();
        await settle(vm);
        const { addDays } = require('../../public/js/lib/planner.js');
        expect(backend.state.tasks.find((task) => task.uuid === 'b1')).toMatchObject({ scheduled: addDays(vm.plannerTodayKey(), 1) });
        expect(backend.state.tasks.find((task) => task.uuid === 'b1').due).toBeUndefined();
        expect(vm.reschedule.open).toBe(false);

        // Cards in the planner can be completed directly.
        const checkbox = document.querySelector('.planner-card[data-task-uuid="b3"] .task-check input');
        checkbox.checked = true;
        checkbox.dispatchEvent(new Event('change'));
        await settle(vm);
        expect(backend.state.tasks.find((task) => task.uuid === 'b3').status).toBe('completed');
        expect(document.querySelector('.planner-card[data-task-uuid="b3"]')).toBeNull();
    });

    test('Planner cards reuse task cards and use the global reschedule UI', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, reschedule_field: 'due,scheduled,wait', planner_date_field: 'due', planner_days: 5 };
        const description = 'A deliberately long Planner task description that exceeds fifty characters for display';
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        const today = vm.plannerDates()[0];
        backend.state.tasks.push({ uuid: 'planner-card', description, status: 'pending', urgency: 4, due: today, tags: ['work'], annotations: [{ description: 'note' }] });

        await vm.selectPlanner();
        await settle(vm);

        const card = document.querySelector('.planner-day-column .planner-card');
        expect(card.classList.contains('task-card')).toBe(true);
        expect(card.querySelector('.task-desc-text').textContent).toBe(`${description.slice(0, 50).trimEnd()}…`);
        // The Top 3 star and the reschedule button.
        expect(card.querySelectorAll('button')).toHaveLength(2);
        expect(card.querySelector('.planner-top-toggle').getAttribute('aria-label')).toBe(`Add to Top 3: ${description}`);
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
        await settle(vm);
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
        await settle(vm);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.description).toBe(description);

        vm.closeModal();
        vm.toggleMultiSelectMode();
        await settle(vm);
        card.click();
        expect(vm.selectedTaskUuids.has('planner-card')).toBe(true);
    });

    test('planner and list agree on the calendar day of date placeholders', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.localDateKey('20251229T235959Z')).toBe('2025-12-29');
        expect(vm.formatDate('20251229T235959Z')).toBe('29.12.2025');
        expect(vm.localDateKey('20251229T000000Z')).toBe('2025-12-29');
        expect(vm.localDateKey('2025-12-29')).toBe('2025-12-29');

        const real = new Date('2025-12-29T23:30:00Z');
        const pad = (value) => String(value).padStart(2, '0');
        expect(vm.localDateKey('20251229T233000Z')).toBe(`${real.getFullYear()}-${pad(real.getMonth() + 1)}-${pad(real.getDate())}`);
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
            if (args.startsWith('+PENDING export') && releasePlanner === null) {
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
        await settle(vm);

        const plannerLoad = vm.loadPlanner();
        await settle(vm);
        vm.selectedView = { type: 'builtin', key: 'next' };
        await vm.loadTasksForSelection();
        releasePlanner();
        await plannerLoad;
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
        expect(vm.planner.tasks).toEqual([]);

        vm.settingsAppLoaded = { ...vm.settingsAppLoaded, planner_date_field: 'wait' };
        await vm.loadPlanner();
        expect(seen).toContain('( +PENDING or +WAITING ) export');
    });

    test('toolbar switches between 5 and 7 days and the date it plans by', async () => {
        const backend = createMockBackend();
        backend.state.settings = { ...backend.state.settings, planner_date_field: 'scheduled', planner_days: 5 };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectPlanner();
        await settle(vm);
        const dates = vm.plannerDates();
        backend.state.tasks.push(
            { uuid: 'sched', description: 'By schedule', status: 'pending', urgency: 1, scheduled: dates[1] },
            { uuid: 'due', description: 'By deadline', status: 'pending', urgency: 1, due: dates[2] },
        );
        await vm.refreshCurrentPanel();
        await settle(vm);
        const columnOf = (uuid) => document.querySelector(`.planner-columns [data-task-uuid="${uuid}"]`)?.closest('.planner-day-column');
        const segment = (text) => Array.from(document.querySelectorAll('.planner-days-switch button')).find((el) => el.textContent.trim() === text);
        const chip = (text) => Array.from(document.querySelectorAll('.view-options [aria-label="Plan by"] .calendar-chip')).find((el) => el.textContent.trim() === text);

        expect(document.querySelectorAll('.planner-columns .planner-day-column:not(.planner-before-today):not(.planner-later)')).toHaveLength(5);
        expect(segment('5 days').getAttribute('aria-pressed')).toBe('true');
        segment('7 days').click();
        await settle(vm);
        expect(backend.state.settings.planner_days).toBe(7);
        expect(document.querySelectorAll('.planner-columns .planner-day-column:not(.planner-before-today):not(.planner-later)')).toHaveLength(7);
        expect(segment('7 days').getAttribute('aria-pressed')).toBe('true');

        expect(columnOf('sched')).toBeTruthy();
        expect(columnOf('due')).toBeFalsy();
        expect(chip('Scheduled').getAttribute('aria-pressed')).toBe('true');
        chip('Due').click();
        await settle(vm);
        expect(backend.state.settings.planner_date_field).toBe('due');
        expect(columnOf('due')).toBeTruthy();
        expect(columnOf('sched')).toBeFalsy();
        // The settings page draft follows, so it shows no unsaved change.
        expect(vm.settingsDirty).toBe(false);
    });
});
