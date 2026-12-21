// Planner view: a week (or rolling range) of day columns planned by one date field
// (default `scheduled`; `due` then shows as a deadline), Earlier/Later buckets,
// a backlog filtered by Taskwarrior (like the search), grouped by project or
// narrowed by a project tree, drag-and-drop and tap-to-plan.

import {
    addDays, backlogGroups, dateKey, formatMinutes, isWeekend, parseDurationMinutes, plannerRange, projectFilterOf, sortBacklog,
    withProjectFilter,
} from '../lib/planner.js';
import { buildProjectTree } from '../lib/project-tree.js';

const BACKLOG_FILTER_DEBOUNCE_MS = 300;
const PLANNER_MODE_KEY = 'taskwarrior-web.planner-mode';

export function createPlannerFeature({ queryService, commandService }) {
    return {
        data() {
            return {
                planner: {
                    tasks: [],
                    selectedDate: '',
                    beforeTodayExpanded: false,
                    laterExpanded: false,
                    // Pages (weeks or ranges) away from the current one.
                    offset: 0,
                    backlogQuery: '',
                    backlogSort: 'urgency',
                    // Taskwarrior's answer for a filter: { query, uuids: Set }.
                    backlogMatch: null,
                    backlogFilterError: '',
                    backlogFilterId: 0,
                    backlogCollapsed: {},
                    backlogTreeOpen: false,
                    draggedUuid: null,
                    dragFromDayPanel: false,
                    dayPanelPassthrough: false,
                    dragSource: null,
                    dragTarget: null,
                    loading: false,
                },
            };
        },
        watch: {
            'planner.selectedDate'() {
                this.scrollPlannerTabIntoView();
            },
            'planner.backlogQuery'() {
                this.scheduleBacklogFilter();
            },
        },
        beforeUnmount() {
            clearTimeout(this.backlogFilterTimer);
        },
        methods: {
            selectPlanner() {
                this.selectView({ type: 'planner' });
            },

            // 'week' (day columns) or 'month' (the calendar view): two modes of one planner.
            plannerMode() {
                return this.mainMode === 'calendar' ? 'month' : 'week';
            },

            // The Week | Month switch; the sidebar entry reopens the mode used last.
            setPlannerMode(mode) {
                try {
                    globalThis.localStorage?.setItem(PLANNER_MODE_KEY, mode === 'month' ? 'month' : 'week');
                } catch {
                    // ignore (private mode, quota)
                }
                if (mode === this.plannerMode() && ['planner', 'calendar'].includes(this.mainMode) && !this.showTaskrc) return;
                if (mode === 'month') this.selectCalendar();
                else this.selectPlanner();
            },

            openPlanner() {
                let mode = 'week';
                try {
                    mode = globalThis.localStorage?.getItem(PLANNER_MODE_KEY) === 'month' ? 'month' : 'week';
                } catch {
                    // ignore
                }
                if (mode === 'month') this.selectCalendar();
                else this.selectPlanner();
            },

            plannerFieldName() {
                const field = String(this.settingsAppLoaded?.planner_date_field || 'due').trim();
                return field === 'schedule' ? 'scheduled' : field;
            },

            plannerTodayKey() {
                return dateKey(new Date());
            },

            plannerDays() {
                return Number(this.settingsAppLoaded?.planner_days) === 7 ? 7 : 5;
            },

            // Toolbar switch (5 or 7 days), saved as the app setting.
            async setPlannerDays(days) {
                if (days === this.plannerDays()) return;
                const selected = this.planner.selectedDate;
                if (!(await this.saveAppSetting('planner_days', days))) return;
                if (!this.plannerDates().includes(selected)) this.planner.selectedDate = this.plannerDates()[0];
            },

            // "Plan by" choices; `until` only when chosen on the settings page.
            plannerFieldChoices() {
                const choices = ['scheduled', 'due', 'wait'];
                return choices.includes(this.plannerFieldName()) ? choices : [...choices, this.plannerFieldName()];
            },

            // Toolbar choice of the date the planner reads and sets ("Plan by").
            async setPlannerField(field) {
                if (field === this.plannerFieldName()) return;
                if (await this.saveAppSetting('planner_date_field', field)) await this.refreshCurrentPanel();
            },

            plannerDates() {
                return plannerRange({
                    start: this.settingsAppLoaded?.planner_start === 'monday' ? 'monday' : 'today',
                    days: this.plannerDays(),
                    offset: this.planner.offset,
                    today: this.plannerTodayKey(),
                });
            },

            shiftPlannerRange(delta) {
                this.planner.offset += delta;
                this.planner.selectedDate = this.plannerDates()[0];
                // On the current page, open today on mobile.
                if (this.planner.offset === 0 && this.plannerDates().includes(this.plannerTodayKey())) this.planner.selectedDate = this.plannerTodayKey();
            },

            resetPlannerRange() {
                this.shiftPlannerRange(-this.planner.offset);
            },

            plannerRangeLabel() {
                const dates = this.plannerDates();
                const format = (key, options) => new Date(`${key}T12:00:00`).toLocaleDateString(undefined, options);
                const range = `${format(dates[0], { day: 'numeric', month: 'short' })} – ${format(dates.at(-1), { day: 'numeric', month: 'short' })}`;
                if (this.planner.offset !== 0 || this.settingsAppLoaded?.planner_start !== 'monday') return range;
                // A Mon..Fri range on a weekend already shows the coming week.
                return dates[0] > this.plannerTodayKey() ? `Next week · ${range}` : `This week · ${range}`;
                return range;
            },

            sortPlannerTasks(tasks) {
                return tasks.sort((left, right) => this.getTaskUrgency(right) - this.getTaskUrgency(left));
            },

            plannerTaskDescription(description) {
                const characters = Array.from(String(description || ''));
                if (characters.length <= 50) return characters.join('');
                return `${characters.slice(0, 50).join('').trimEnd()}…`;
            },

            plannerDateOf(task) {
                return this.localDateKey(task?.[this.plannerFieldName()]);
            },

            // Before the first visible day ("Before today" when the range starts today).
            beforeTodayPlannerTasks() {
                const first = this.plannerDates()[0] || '';
                return this.sortPlannerTasks(this.planner.tasks.filter((task) => {
                    const date = this.plannerDateOf(task);
                    return date && date < first;
                }));
            },

            earlierPlannerLabel() {
                return this.plannerDates()[0] === this.plannerTodayKey() ? 'Before today' : 'Earlier';
            },

            // After the last visible day, soonest first.
            laterPlannerTasks() {
                const last = this.plannerDates().at(-1) || '';
                return this.planner.tasks
                    .filter((task) => this.plannerDateOf(task) > last)
                    .sort((a, b) => this.plannerDateOf(a).localeCompare(this.plannerDateOf(b)) || this.getTaskUrgency(b) - this.getTaskUrgency(a));
            },

            // Planned before today, wherever they are shown: candidates for carrying over.
            overduePlannerTasks() {
                const today = this.plannerTodayKey();
                return this.planner.tasks.filter((task) => {
                    const date = this.plannerDateOf(task);
                    return date && date < today;
                });
            },

            async carryOverOverdueTasks() {
                const uuids = this.overduePlannerTasks().map((task) => task.uuid);
                if (uuids.length) await this.planTasksOnDate(uuids, this.plannerTodayKey());
            },

            plannerTasksForDate(date) {
                return this.sortPlannerTasks(this.planner.tasks.filter((task) => this.plannerDateOf(task) === date));
            },

            // Count, estimate sum (UDA `estimate`) and state of one day.
            plannerDayInfo(date) {
                const tasks = this.plannerTasksForDate(date);
                const minutes = tasks.reduce((sum, task) => sum + parseDurationMinutes(task?.estimate), 0);
                const capacity = Number(this.settingsAppLoaded?.planner_capacity) || 0;
                const today = this.plannerTodayKey();
                return {
                    count: tasks.length,
                    estimate: minutes ? formatMinutes(minutes) : '',
                    overloaded: capacity > 0 && tasks.length > capacity,
                    isToday: date === today,
                    isPast: date < today,
                    isWeekend: isWeekend(date),
                };
            },

            plannerDayLabel(date) {
                const info = this.plannerDayInfo(date);
                const parts = [`${info.count} ${info.count === 1 ? 'task' : 'tasks'}`];
                if (info.estimate) parts.push(info.estimate);
                if (info.overloaded) parts.push('over limit');
                return parts.join(' · ');
            },

            // Deadline shown on a card when planning by another field; late when it lies
            // before the planned day (or is already past).
            plannerDeadline(task) {
                if (this.plannerFieldName() === 'due' || !task?.due) return null;
                const due = this.localDateKey(task.due);
                const planned = this.plannerDateOf(task);
                return {
                    text: this.relativeDate(task.due).text,
                    late: Boolean(due && ((planned && due < planned) || due < this.plannerTodayKey())),
                };
            },

            // Unplanned tasks before filtering (a running weekly hides the ones kept on purpose).
            allUnplannedPlannerTasks() {
                const field = this.plannerFieldName();
                return this.planner.tasks.filter((task) => !String(task?.[field] || '').trim() && !this.flowHidesFromBacklog(task.uuid));
            },

            unplannedPlannerTasks() {
                const term = String(this.planner.backlogQuery || '').trim();
                // While Taskwarrior answers a changed filter, the previous answer stays.
                const match = term ? this.planner.backlogMatch : null;
                const unplanned = this.allUnplannedPlannerTasks().filter((task) => !match || match.uuids.has(task.uuid));
                return sortBacklog(unplanned, this.planner.backlogSort, (task) => this.getTaskUrgency(task));
            },

            unplannedPlannerCount() {
                return this.allUnplannedPlannerTasks().length;
            },

            // Sorted by project: one collapsible group per project; otherwise one group.
            plannerBacklogGroups() {
                const tasks = this.unplannedPlannerTasks();
                if (this.planner.backlogSort !== 'project') return [{ key: '', label: '', tasks }];
                return backlogGroups(tasks);
            },

            isBacklogGroupCollapsed(key) {
                return Boolean(this.planner.backlogCollapsed[key]);
            },

            toggleBacklogGroup(key) {
                this.planner.backlogCollapsed = { ...this.planner.backlogCollapsed, [key]: !this.planner.backlogCollapsed[key] };
            },

            // Project tree of the unplanned tasks (before the filter), for narrowing it.
            plannerBacklogProjectTree() {
                const counts = new Map();
                for (const task of this.allUnplannedPlannerTasks()) {
                    if (task.project) counts.set(task.project, (counts.get(task.project) || 0) + 1);
                }
                return buildProjectTree(Array.from(counts, ([name, count]) => ({ name, count })));
            },

            backlogProjectFilter() {
                return projectFilterOf(this.planner.backlogQuery);
            },

            // Clicking the selected project again removes it from the filter. Either way the
            // tree closes: the button above it shows the chosen project.
            setBacklogProject(path) {
                const next = this.backlogProjectFilter() === path ? '' : path;
                this.planner.backlogQuery = withProjectFilter(this.planner.backlogQuery, next);
                this.planner.backlogTreeOpen = false;
                // A click needs no debounce (after the query watcher scheduled one).
                this.$nextTick(() => this.scheduleBacklogFilter(0));
            },

            backlogSortOptions() {
                return [
                    { value: 'urgency', label: 'Urgency' },
                    { value: 'due', label: 'Deadline' },
                    { value: 'project', label: 'Project', hint: 'Grouped by project' },
                ];
            },

            backlogSortLabel() {
                return this.backlogSortOptions().find((option) => option.value === this.planner.backlogSort)?.label || 'Urgency';
            },

            plannerBaseQuery() {
                // Waiting tasks are excluded by +PENDING but are the point of planning by wait date.
                return this.plannerFieldName() === 'wait' ? '( +PENDING or +WAITING )' : '+PENDING';
            },

            scheduleBacklogFilter(delayMs = BACKLOG_FILTER_DEBOUNCE_MS) {
                clearTimeout(this.backlogFilterTimer);
                this.backlogFilterTimer = setTimeout(() => this.runBacklogFilter(), delayMs);
            },

            // The backlog filter is a Taskwarrior filter, run like the search.
            async runBacklogFilter() {
                clearTimeout(this.backlogFilterTimer);
                const term = String(this.planner.backlogQuery || '').trim();
                const id = ++this.planner.backlogFilterId;
                if (!term) {
                    this.planner.backlogMatch = null;
                    this.planner.backlogFilterError = '';
                    return;
                }
                try {
                    const result = await queryService.getTasks(`${this.plannerBaseQuery()} ${term}`);
                    if (id !== this.planner.backlogFilterId) return;
                    this.planner.backlogMatch = { query: term, uuids: new Set((result?.tasks || []).map((task) => task.uuid)) };
                    this.planner.backlogFilterError = '';
                } catch (error) {
                    if (id !== this.planner.backlogFilterId) return;
                    this.planner.backlogMatch = { query: term, uuids: new Set() };
                    this.planner.backlogFilterError = String(error?.message || error);
                }
            },

            // Quick "plan for" choices in the reschedule popover while in the planner.
            plannerPlanChoices() {
                const today = this.plannerTodayKey();
                return Array.from({ length: 7 }, (_, index) => {
                    const date = addDays(today, index);
                    const label = index === 0 ? 'Today' : index === 1 ? 'Tomorrow'
                        : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
                    return { date, label };
                });
            },

            // Keep the selected day visible in the mobile date strip.
            scrollPlannerTabIntoView() {
                this.$nextTick(() => {
                    const tab = document.querySelector('.planner-date-tab.active');
                    if (typeof tab?.scrollIntoView === 'function') tab.scrollIntoView({ block: 'nearest', inline: 'center' });
                });
            },

            formatPlannerDate(date) {
                const local = new Date(`${date}T12:00:00`);
                return local.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
            },

            // Compact date tab (mobile): 'weekday' ("Sat") or 'day' ("12").
            formatPlannerDatePart(date, part) {
                const local = new Date(`${date}T12:00:00`);
                return part === 'weekday'
                    ? local.toLocaleDateString(undefined, { weekday: 'short' })
                    : String(local.getDate());
            },

            async loadPlanner() {
                const requestId = this.beginTaskLoad();
                this.planner.loading = true;
                this.mainMode = 'planner';
                try {
                    const [result] = await Promise.all([
                        queryService.getTasks(this.plannerBaseQuery()),
                        // New or changed tasks may match the filter now.
                        String(this.planner.backlogQuery || '').trim() ? this.runBacklogFilter() : null,
                    ]);
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.planner.tasks = this.withOptimisticStatus(result.tasks);
                    this.tasks = this.planner.tasks;
                    this.pruneSelectedTasks();
                    const dates = this.plannerDates();
                    if (!dates.includes(this.planner.selectedDate)) {
                        this.planner.selectedDate = dates.includes(this.plannerTodayKey()) ? this.plannerTodayKey() : dates[0] || '';
                    }
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.planner.tasks = [];
                    this.tasks = [];
                    this.pruneSelectedTasks();
                    this.showToast(String(error?.message || error), 'error');
                } finally {
                    if (this.isCurrentTaskLoad(requestId)) this.planner.loading = false;
                }
            },

            onPlannerDragStart(taskUuid, event, fromUnplanned = false) {
                const uuid = String(taskUuid || '').trim();
                const task = this.planner.tasks.find((candidate) => candidate?.uuid === uuid);
                this.planner.draggedUuid = uuid;
                this.planner.dragFromDayPanel = Boolean(event?.currentTarget?.closest('.calendar-day-panel'));
                this.planner.dragSource = this.localDateKey(task?.[this.plannerFieldName()]) || '';
                this.planner.dragTarget = null;
                if (event?.dataTransfer) {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', uuid);
                    if (fromUnplanned) this.setPlannerCompactDragImage(event, event.currentTarget);
                }
            },

            setPlannerCompactDragImage(event, card) {
                if (typeof document === 'undefined' || typeof event?.dataTransfer?.setDragImage !== 'function' || !card?.cloneNode) return;

                const dayList = Array.from(document.querySelectorAll('.planner-day-column:not(.planner-before-today) .planner-task-list, .planner-mobile-day .planner-task-list'))
                    .find((element) => element.getBoundingClientRect().width > 0);
                const width = dayList?.getBoundingClientRect().width || 160;
                const preview = card.cloneNode(true);
                preview.classList.add('planner-drag-preview');
                preview.style.width = `${width}px`;
                document.body.appendChild(preview);
                event.dataTransfer.setDragImage(preview, 16, 16);
                setTimeout(() => preview.remove(), 0);
            },

            onPlannerDragOver(target) {
                if (!this.planner.draggedUuid) return;
                // WebKit cancels the drag if the source loses pointer events during dragstart.
                if (this.planner.dragFromDayPanel) this.planner.dayPanelPassthrough = true;
                this.planner.dragTarget = target;
            },

            onPlannerDragLeave(target, event) {
                if (!event?.currentTarget?.contains(event.relatedTarget) && this.planner.dragTarget === target) {
                    this.planner.dragTarget = null;
                }
            },

            onPlannerDragEnd() {
                this.planner.draggedUuid = null;
                this.planner.dragFromDayPanel = false;
                this.planner.dayPanelPassthrough = false;
                this.planner.dragSource = null;
                this.planner.dragTarget = null;
            },

            async onPlannerDrop(date, event) {
                const uuid = String(event?.dataTransfer?.getData('text/plain') || this.planner.draggedUuid || '').trim();
                const source = this.planner.dragSource;
                const target = String(date || '').trim();
                this.onPlannerDragEnd();
                if (!uuid || source === target) return;
                if (target) await this.planTasksOnDate([uuid], target);
                else await this.unplanTasks([uuid]);
            },

            async planTasksOnDate(uuids, date) {
                const taskIds = Array.isArray(uuids) ? uuids.map((uuid) => String(uuid || '').trim()).filter(Boolean) : [];
                const value = String(date || '').trim();
                if (!taskIds.length || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
                const result = await commandService.modifyTasks(taskIds, [`${this.plannerFieldName()}:${value}`], ['rc.recurrence.confirmation=no']);
                if (!result.success) {
                    this.showToast(result.error || 'Failed to plan tasks', 'error');
                    return;
                }
                this.showUndoToast(`Planned ${taskIds.length} task${taskIds.length === 1 ? '' : 's'}`);
                await this.refreshCurrentPanel();
            },

            async unplanTasks(uuids) {
                const taskIds = Array.isArray(uuids) ? uuids.map((uuid) => String(uuid || '').trim()).filter(Boolean) : [];
                if (!taskIds.length) return;
                const result = await commandService.modifyTasks(taskIds, [`${this.plannerFieldName()}:`], ['rc.recurrence.confirmation=no']);
                if (!result.success) {
                    this.showToast(result.error || 'Failed to unplan tasks', 'error');
                    return;
                }
                this.showUndoToast(`Unplanned ${taskIds.length} task${taskIds.length === 1 ? '' : 's'}`);
                await this.refreshCurrentPanel();
            },

            async planFromPopover(taskUuid, date) {
                this.closeReschedule();
                await this.planTasksOnDate([taskUuid], date);
            },

            async planSelectedOnDate(date) {
                await this.planTasksOnDate(Array.from(this.selectedTaskUuids), date);
            },

            async unplanSelectedTasks() {
                await this.unplanTasks(Array.from(this.selectedTaskUuids));
            },
        },
    };
}
