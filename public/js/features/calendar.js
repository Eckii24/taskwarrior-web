// Month calendar view: tasks per day for the chosen date types (scheduled, due,
// wait, completed, recurring previews), a day panel, drag and drop that sets the
// dates chosen under "Move sets", and the planner's Unplanned backlog below.
// Pure logic: lib/calendar.js and lib/recurrence.js.

import { CALENDAR_TYPES, MOVE_FIELDS, calendarEntries, entryCounts, monthGrid, monthOf, shiftMonth } from '../lib/calendar.js';
import { addDays, dateKey } from '../lib/planner.js';

const listOf = (value) => String(value ?? '').split(',').map((entry) => entry.trim()).filter(Boolean);

export function createCalendarFeature({ apiClient, queryService, commandService }) {
    return {
        data() {
            return {
                calendar: {
                    month: '',
                    tasks: [],
                    selectedDay: '',
                    loading: false,
                },
            };
        },
        computed: {
            calendarWeeks() {
                return monthGrid(this.calendar.month || monthOf(dateKey(new Date())));
            },

            // { day: entries } for the visible weeks.
            calendarEntryMap() {
                const weeks = this.calendarWeeks;
                return calendarEntries(this.calendar.tasks, {
                    show: this.calendarShownTypes(),
                    from: weeks[0][0],
                    to: weeks.at(-1)[6],
                    today: dateKey(new Date()),
                });
            },
        },
        methods: {
            selectCalendar() {
                this.selectView({ type: 'calendar', month: this.calendar.month });
            },

            calendarTypes() {
                return CALENDAR_TYPES;
            },

            calendarMoveFields() {
                return CALENDAR_TYPES.filter((type) => MOVE_FIELDS.includes(type.key));
            },

            calendarShownTypes() {
                return listOf(this.settingsAppLoaded?.calendar_show);
            },

            calendarMoveSet() {
                return listOf(this.settingsAppLoaded?.calendar_move);
            },

            calendarShows(type) {
                return this.calendarShownTypes().includes(type);
            },

            calendarMoves(field) {
                return this.calendarMoveSet().includes(field);
            },

            // Both choices are app settings, so phone and desktop share them.
            async saveCalendarSetting(key, values) {
                const value = CALENDAR_TYPES.map((type) => type.key).filter((type) => values.includes(type)).join(',');
                const previous = this.settingsAppLoaded[key];
                this.settingsAppLoaded = { ...this.settingsAppLoaded, [key]: value };
                const result = await apiClient.updateSettings({ [key]: value });
                if (!result?.success) {
                    this.settingsAppLoaded = { ...this.settingsAppLoaded, [key]: previous };
                    this.showToast(result?.error || 'Failed to save the calendar setting', 'error');
                    return false;
                }
                this.settingsAppDraft = { ...this.settingsAppDraft, [key]: value };
                return true;
            },

            async toggleCalendarShow(type) {
                const shown = this.calendarShownTypes();
                const next = shown.includes(type) ? shown.filter((entry) => entry !== type) : [...shown, type];
                const saved = await this.saveCalendarSetting('calendar_show', next);
                // Completed tasks and templates are only loaded when shown.
                if (saved && ['completed', 'recurring'].includes(type) && next.includes(type)) await this.loadCalendar();
            },

            async toggleCalendarMove(field) {
                const fields = this.calendarMoveSet();
                await this.saveCalendarSetting('calendar_move', fields.includes(field) ? fields.filter((entry) => entry !== field) : [...fields, field]);
            },

            calendarMonthLabel() {
                const month = this.calendar.month || monthOf(dateKey(new Date()));
                return new Date(`${month}-01T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
            },

            calendarIsCurrentMonth() {
                return !this.calendar.month || this.calendar.month === monthOf(dateKey(new Date()));
            },

            async shiftCalendarMonth(delta) {
                const current = this.calendar.month || monthOf(dateKey(new Date()));
                this.calendar.month = delta === 0 ? monthOf(dateKey(new Date())) : shiftMonth(current, delta);
                this.calendar.selectedDay = '';
                this.selectedView = { type: 'calendar', month: this.calendar.month };
                this.persistSelectedView(this.selectedView);
                await this.loadCalendar();
            },

            calendarDayEntries(day) {
                return this.calendarEntryMap[day] || [];
            },

            calendarEntryCounts(day) {
                return entryCounts(this.calendarDayEntries(day));
            },

            calendarDayInfo(day) {
                const today = dateKey(new Date());
                return {
                    number: Number(day.slice(8)),
                    outside: monthOf(day) !== (this.calendar.month || monthOf(today)),
                    today: day === today,
                    past: day < today,
                };
            },

            calendarDayLabel(day) {
                const counts = this.calendarEntryCounts(day).map(({ type, count }) => `${count} ${CALENDAR_TYPES.find((entry) => entry.key === type).label.toLowerCase()}`);
                return [new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }), ...counts].join(', ');
            },

            calendarTypeLabel(type) {
                return CALENDAR_TYPES.find((entry) => entry.key === type)?.label || type;
            },

            // Previews (computed recurrences) and completed tasks stay where they are.
            calendarEntryMovable(entry) {
                return !entry.preview && entry.type !== 'completed';
            },

            selectCalendarDay(day) {
                this.calendar.selectedDay = this.calendar.selectedDay === day ? '' : day;
            },

            // A preview opens its template (recur) or the iterative task.
            openCalendarEntry(entry) {
                this.editTask(entry.task.uuid);
            },

            // Pending, waiting, the recurring templates and the visible range's completed tasks.
            async loadCalendar() {
                const requestId = this.beginTaskLoad();
                this.mainMode = 'calendar';
                this.calendar.loading = true;
                if (!this.calendar.month) this.calendar.month = monthOf(dateKey(new Date()));
                const weeks = monthGrid(this.calendar.month);
                const shown = this.calendarShownTypes();
                const queries = [
                    this.plannerBaseQuery(),
                    '+WAITING',
                    shown.includes('recurring') ? 'status:recurring' : null,
                    shown.includes('completed') ? `status:completed end.after:${addDays(weeks[0][0], -1)} end.before:${addDays(weeks.at(-1)[6], 1)}` : null,
                ];
                try {
                    const [results] = await Promise.all([
                        Promise.all(queries.map((query) => (query ? queryService.getTasks(query) : { tasks: [] }))),
                        String(this.planner.backlogQuery || '').trim() ? this.runBacklogFilter() : null,
                    ]);
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    const byUuid = new Map();
                    for (const result of results) for (const task of result?.tasks || []) if (task?.uuid) byUuid.set(task.uuid, task);
                    this.calendar.tasks = this.withOptimisticStatus(Array.from(byUuid.values()));
                    // The backlog below reads the planner's tasks.
                    this.planner.tasks = this.withOptimisticStatus(results[0]?.tasks || []);
                    this.tasks = this.calendar.tasks;
                    this.pruneSelectedTasks();
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.calendar.tasks = [];
                    this.planner.tasks = [];
                    this.tasks = [];
                    this.showToast(String(error?.message || error), 'error');
                } finally {
                    if (this.isCurrentTaskLoad(requestId)) this.calendar.loading = false;
                }
            },

            // Dropping a task on a day sets every date chosen under "Move sets".
            async onCalendarDrop(day, event) {
                const uuid = String(event?.dataTransfer?.getData('text/plain') || this.planner.draggedUuid || '').trim();
                this.onPlannerDragEnd();
                if (!uuid || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
                const fields = this.calendarMoveSet();
                if (!fields.length) {
                    this.showToast('Choose under "Move sets" which dates a drop sets', 'error');
                    return;
                }
                await this.runTaskCommand(uuid, {
                    run: () => commandService.modifyTasks([uuid], fields.map((field) => `${field}:${day}`), ['rc.recurrence.confirmation=no']),
                    success: `Moved to ${this.relativeDate(day).text} (${fields.join(', ')})`,
                    failure: 'Failed to move task',
                });
            },
        },
    };
}
