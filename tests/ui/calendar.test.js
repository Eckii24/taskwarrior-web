const fs = require('fs');
const path = require('path');
const { describe, expect, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest } = require('./helpers.js');
const { addDays, dateKey } = require('../../public/js/lib/planner.js');
const { calendarEntries, entryCounts } = require('../../public/js/lib/calendar.js');

const today = () => dateKey(new Date());
// A day of the current month other than today, for stable placement.
const otherDay = () => (Number(today().slice(8)) > 15 ? `${today().slice(0, 8)}05` : `${today().slice(0, 8)}20`);
const task = (uuid, extra = {}) => ({ uuid, description: uuid, status: 'pending', urgency: 1, ...extra });
const byUuid = (backend, uuid) => backend.state.tasks.find((t) => t.uuid === uuid);
const cell = (day) => document.querySelector(`.calendar-day[data-day="${day}"]`);
const counts = (day) => Array.from(cell(day).querySelectorAll('.calendar-count')).map((el) => `${el.className.replace('calendar-count type-', '')}:${el.textContent}`);
const chip = (group, text) => Array.from(document.querySelectorAll(`.calendar-chips[aria-label="${group}"] .calendar-chip`)).find((el) => el.textContent.trim() === text);

describe('Calendar view', () => {
    setupUiTest();

    test('shows tasks per day by type, toggles types and saves the choice', async () => {
        const backend = createMockBackend();
        const day = otherDay();
        backend.state.tasks.push(
            task('both', { scheduled: day, due: day }),
            task('waiting', { status: 'waiting', wait: day }),
            task('done', { status: 'completed', end: day }),
            task('loose'),
            { uuid: 'tpl', description: 'Weekly review', status: 'recurring', recur: 'weekly', due: today() },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCalendar();
        await settle(vm);

        expect(vm.mainMode).toBe('calendar');
        expect(document.querySelectorAll('.calendar-week .calendar-day').length % 7).toBe(0);
        // A task due and scheduled on the same day shows once, as due.
        expect(counts(day)).toEqual(['due:1', 'wait:1']);
        expect(Array.from(cell(day).querySelectorAll('.calendar-line')).map((el) => el.textContent)).toEqual(['both', 'waiting']);
        // The backlog below lists unplanned tasks.
        expect(document.querySelector('.calendar-view .planner-unplanned [data-task-uuid="loose"]')).toBeTruthy();

        chip('Show', 'Due').click();
        await settle(vm);
        expect(backend.state.settings.calendar_show).toBe('scheduled,wait');
        expect(counts(day)).toEqual(['scheduled:1', 'wait:1']);

        chip('Show', 'Completed').click();
        await settle(vm);
        chip('Show', 'Recurring').click();
        await settle(vm);
        expect(backend.state.settings.calendar_show).toBe('scheduled,wait,recurring,completed');
        expect(counts(day)).toEqual(['scheduled:1', 'wait:1', 'completed:1']);
        // The template's next weekly date is a preview, never before today.
        const nextWeek = addDays(today(), 7);
        if (nextWeek.slice(0, 7) === today().slice(0, 7) || cell(nextWeek)) {
            expect(cell(nextWeek).querySelector('.calendar-line.preview').textContent).toBe('Weekly review');
        }

        // The day panel lists every entry of the day.
        cell(day).querySelector('.calendar-day-number').click();
        await settle(vm);
        const panel = document.querySelector('.calendar-day-panel');
        expect(Array.from(panel.querySelectorAll('.calendar-type-badge')).map((el) => el.textContent)).toEqual(['Scheduled', 'Wait', 'Completed']);
    });

    test('a task with several dates on one day is one entry: due before scheduled before wait', () => {
        const day = '2026-12-22';
        const entries = calendarEntries([
            task('all', { due: day, scheduled: day, wait: day }),
            task('sw', { status: 'waiting', scheduled: day, wait: day }),
            task('split', { due: day, scheduled: addDays(day, 1) }),
        ], { show: ['scheduled', 'due', 'wait'], from: day, to: addDays(day, 1), today: day });
        expect(entries[day].map((entry) => `${entry.task.uuid}:${entry.types.join('+')}`)).toEqual(['sw:scheduled+wait', 'all:due+scheduled+wait', 'split:due']);
        expect(entryCounts(entries[day])).toEqual([{ type: 'scheduled', count: 1 }, { type: 'due', count: 2 }]);
        expect(entries[addDays(day, 1)].map((entry) => entry.id)).toEqual([`scheduled:split:${addDays(day, 1)}`]);
    });

    test('the selected day accepts drops and only fades for drags out of its list', async () => {
        const backend = createMockBackend();
        const day = otherDay();
        backend.state.tasks.push(task('move', { scheduled: today() }));
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCalendar();
        await settle(vm);
        cell(day).querySelector('.calendar-day-number').click();
        await settle(vm);
        const styles = document.createElement('style');
        styles.textContent = fs.readFileSync(path.join(__dirname, '../../public/styles.css'), 'utf8');
        document.body.appendChild(styles);
        const panel = document.querySelector('.calendar-day-panel');
        const drag = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }));
        drag(cell(today()).querySelector('.calendar-line'), 'dragstart');
        await settle(vm);
        expect(panel.classList.contains('calendar-dragging')).toBe(false);
        drag(panel, 'drop');
        await settle(vm);
        expect(byUuid(backend, 'move').scheduled).toBe(day);
        const card = panel.querySelector('.planner-card');
        expect(card.draggable).toBe(true);
        drag(card, 'dragstart');
        await settle(vm);
        // WebKit cancels dragstart if its source stops receiving pointer events
        // before the first dragover.
        expect(panel.classList.contains('calendar-dragging')).toBe(false);
        drag(card, 'dragover');
        await settle(vm);
        expect(panel.classList.contains('calendar-dragging')).toBe(true);
        // Crossing from the day header to a task line just before release must
        // not switch the native drop target to a child of the day.
        const hitTest = (selector) => window.getComputedStyle(cell(today()).querySelector(selector)).pointerEvents;
        expect(hitTest('.calendar-day-head')).toBe('none');
        expect(hitTest('.calendar-lines')).toBe('none');
        expect(window.getComputedStyle(cell(today())).pointerEvents).not.toBe('none');
        drag(cell(today()), 'drop');
        await settle(vm);
        expect(byUuid(backend, 'move').scheduled).toBe(today());
        expect(hitTest('.calendar-lines')).not.toBe('none');
        styles.remove();
        expect(panel.classList.contains('calendar-dragging')).toBe(false);
    });

    test('dropping a task on a day sets the dates chosen under "Move sets"', async () => {
        const backend = createMockBackend();
        const day = otherDay();
        backend.state.tasks.push(task('mover', { scheduled: today(), due: today() }), task('loose'));
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCalendar();
        await settle(vm);

        const drop = async (uuid, target) => {
            await vm.onCalendarDrop(target, { dataTransfer: { getData: () => uuid } });
            await settle(vm);
        };
        await drop('mover', day);
        expect(byUuid(backend, 'mover')).toMatchObject({ scheduled: day, due: today() });

        chip('Move sets', 'Due').click();
        await settle(vm);
        expect(backend.state.settings.calendar_move).toBe('scheduled,due');
        await drop('mover', addDays(day, 1));
        expect(byUuid(backend, 'mover')).toMatchObject({ scheduled: addDays(day, 1), due: addDays(day, 1) });

        // From the backlog onto a day.
        await drop('loose', day);
        expect(byUuid(backend, 'loose')).toMatchObject({ scheduled: day, due: day });

        chip('Move sets', 'Scheduled').click();
        await settle(vm);
        chip('Move sets', 'Due').click();
        await settle(vm);
        await drop('mover', day);
        expect(vm.toast.text).toBe('Choose under "Move sets" which dates a drop sets');
    });

    test('months page; Month is a mode of the planner and hides with it', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCalendar();
        await settle(vm);
        const month = vm.calendar.month;
        document.querySelector('[aria-label="Next month"]').click();
        await settle(vm);
        expect(vm.calendar.month).not.toBe(month);
        expect(new URL(window.location.href).searchParams.get('month')).toBe(vm.calendar.month);
        document.querySelector('.calendar-view .planner-range .btn').click();
        await settle(vm);
        expect(vm.calendar.month).toBe(month);

        // No Calendar entry of its own: the Planner entry stays active, Week | Month switches.
        const navItem = (label) => Array.from(document.querySelectorAll('.sidebar .nav-item')).find((el) => el.textContent.trim() === label);
        expect(navItem('Calendar')).toBeUndefined();
        expect(navItem('Planner').classList.contains('active')).toBe(true);
        const mode = (text) => Array.from(document.querySelectorAll('.planner-mode-switch button')).find((el) => el.textContent === text);
        expect(mode('Month').getAttribute('aria-pressed')).toBe('true');
        mode('Week').click();
        await settle(vm);
        expect(vm.mainMode).toBe('planner');
        expect(mode('Week').getAttribute('aria-pressed')).toBe('true');
        expect(window.localStorage.getItem('taskwarrior-web.planner-mode')).toBe('week');
        mode('Month').click();
        await settle(vm);
        expect(vm.mainMode).toBe('calendar');
        // The sidebar entry reopens the mode used last.
        vm.selectBuiltin('next');
        await settle(vm);
        navItem('Planner').click();
        await settle(vm);
        expect(vm.mainMode).toBe('calendar');

        vm.applyAppSettings({ ...backend.state.settings, nav_planner: false });
        await settle(vm);
        expect(navItem('Planner')).toBeUndefined();
        expect(vm.selectedView.type).not.toBe('calendar');
    });

    test('the day panel closes with Escape; the Planning menu opens a flow in the planner', async () => {
        const backend = createMockBackend();
        const day = otherDay();
        backend.state.tasks.push(task('twice', { due: day, wait: day }));
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCalendar();
        await settle(vm);

        cell(day).querySelector('.calendar-day-number').click();
        await settle(vm);
        // One card with both dates as badges.
        expect(Array.from(document.querySelectorAll('.calendar-day-panel .calendar-type-badge')).map((el) => el.textContent)).toEqual(['Due', 'Wait']);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await settle(vm);
        expect(document.querySelector('.calendar-day-panel')).toBeNull();

        document.querySelector('.calendar-view .planning-menu .menu-trigger').click();
        await settle(vm);
        Array.from(document.querySelectorAll('.calendar-view .planning-menu [role="menuitem"]')).find((el) => el.textContent.includes('Plan today')).click();
        await settle(vm);
        expect(vm.mainMode).toBe('planner');
        expect(vm.flow.open).toBe(true);
        expect(vm.flow.kind).toBe('day');
    });
});
