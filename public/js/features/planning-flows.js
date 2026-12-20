// Planning flows (close the day, plan today, plan the week) as a step panel in
// the planner, plus the planning hint banner and the Top 3 star on planner cards.
// Rules: docs/planning-flows.md, pure logic: lib/planning-flows.js.

import { addDays } from '../lib/planner.js';
import { isPendingTask } from '../lib/task-status.js';
import {
    FLOWS, TOP_LIMIT, flowSteps, hasTopTag, isOpen, isSomeday, isoWeekKey, planDay, planningHint,
    stepTasks, targetWeekStart, topIsFull, topTasks, weekDays,
} from '../lib/planning-flows.js';

const DISMISSED_KEY = 'planningHintDismissed';

const STEP_TITLES = {
    done: 'Done today',
    open: 'Still open',
    'top-tomorrow': "Tomorrow's Top 3",
    overdue: 'Overdue',
    'top-cleanup': 'Clean up +next',
    'top-today': "Today's Top 3",
    someday: 'Someday and resurfaced',
    distribute: 'Distribute the backlog',
    postponers: 'Postponed 5 times or more',
};

const STEP_HINTS = {
    done: 'What you finished today.',
    open: 'Decide for each task that is left.',
    'top-tomorrow': `Pick up to ${TOP_LIMIT} tasks for tomorrow (+next). Plan more from Unplanned below.`,
    overdue: 'Planned before today and not done.',
    'top-cleanup': `+next without a day, on a past day, or more than ${TOP_LIMIT} on one day.`,
    'top-today': `Pick up to ${TOP_LIMIT} tasks for today (+next). Plan more from Unplanned below.`,
    someday: 'Parked with wait:someday, and tasks whose wait ran out in the last days.',
    distribute: 'Give the unplanned tasks below a day (buttons or drag and drop), park them, or keep them unplanned.',
    postponers: 'Split them, park them, delete them, or keep them on purpose.',
};

// Card steps show one task at a time with these actions.
const CARD_ACTIONS = {
    overdue: ['today', 'tomorrow', 'date', 'someday', 'done', 'delete', 'skip'],
    open: ['tomorrow', 'date', 'someday', 'done', 'delete', 'skip'],
    'top-cleanup': ['top-today', 'top-tomorrow', 'date', 'untop', 'done', 'skip'],
    someday: ['today', 'tomorrow', 'date', 'someday', 'delete', 'keep'],
    postponers: ['date', 'someday', 'split', 'delete', 'keep'],
};

const ACTION_LABELS = {
    today: 'Today',
    tomorrow: 'Tomorrow',
    date: 'Date…',
    someday: 'Someday',
    done: 'Done',
    delete: 'Delete',
    skip: 'Skip',
    keep: 'Keep',
    untop: 'Remove +next',
    'top-today': 'Top 3 today',
    'top-tomorrow': 'Top 3 tomorrow',
    split: 'Split',
};

const HINT_TEXTS = {
    week: 'The coming week is not planned yet.',
    evening: "Close the day and pick tomorrow's Top 3.",
    day: 'Today is not planned yet.',
};

function readDismissed() {
    try {
        const parsed = JSON.parse(globalThis.localStorage?.getItem(DISMISSED_KEY) || '{}');
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function emptyFlow() {
    // restore: the planner range and backlog sort from before the flow.
    return { open: false, kind: '', steps: [], stepIndex: 0, handled: {}, pendingMove: null, datePickFor: '', restore: null };
}

export function createPlanningFlowsFeature({ apiClient, queryService, commandService }) {
    return {
        data() {
            return {
                planning: {
                    tasks: [],
                    loaded: false,
                    loadId: 0,
                    clock: Date.now(),
                    dismissed: readDismissed(),
                },
                flow: emptyFlow(),
            };
        },
        mounted() {
            // The hint depends on the time of day.
            this.planningClockTimer = setInterval(() => { this.planning.clock = Date.now(); }, 60000);
        },
        beforeUnmount() {
            clearInterval(this.planningClockTimer);
        },
        watch: {
            flowStep(step) {
                // Distributing works on the backlog: grouped by project, in view.
                if (step !== 'distribute') return;
                this.planner.backlogSort = 'project';
                this.$nextTick(() => {
                    const backlog = document.querySelector('.planner-unplanned');
                    if (typeof backlog?.scrollIntoView === 'function') backlog.scrollIntoView({ block: 'nearest' });
                });
            },
            // The flow lives in the planner: leaving it ends the flow.
            mainMode(mode) {
                if (mode !== 'planner' && this.flow.open) this.closePlanningFlow();
            },
            showTaskrc(shown) {
                if (shown && this.flow.open) this.closePlanningFlow();
            },
        },
        computed: {
            planningHintKind() {
                if (!this.planning.loaded || this.settingsAppLoaded?.nav_planner === false) return null;
                const ctx = this.planningCtx();
                const now = new Date(this.planning.clock);
                const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
                const dismissed = Object.entries(this.planning.dismissed).filter(([, day]) => day === ctx.today).map(([kind]) => kind);
                return planningHint({ tasks: this.planning.tasks, ctx, time, settings: this.settingsAppLoaded, dismissed });
            },

            flowStep() {
                return this.flow.steps[this.flow.stepIndex] || '';
            },

            // Days of the planned week with their load.
            flowWeekDays() {
                const ctx = this.planningCtx();
                const capacity = Number(this.settingsAppLoaded?.planner_capacity) || 0;
                return weekDays(targetWeekStart(ctx.today, this.settingsAppLoaded?.plan_week_day)).map((day) => {
                    const count = this.planning.tasks.filter((task) => isOpen(task, ctx.now) && planDay(task, ctx) === day).length;
                    return {
                        day,
                        label: new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }),
                        count,
                        full: capacity > 0 && count >= capacity,
                    };
                });
            },

            flowCurrentTask() {
                return CARD_ACTIONS[this.flowStep] ? this.flowStepTasks()[0] || null : null;
            },
        },
        methods: {
            planningCtx() {
                return { today: this.plannerTodayKey(), now: Math.max(this.planning.clock, Date.now()), field: this.plannerFieldName() };
            },

            // The "Planning" menu of the planner and calendar toolbars.
            planningMenuOptions() {
                return [
                    { value: 'day', label: 'Plan today', hint: 'Overdue, +next, Top 3 for today' },
                    { value: 'evening', label: 'Close the day', hint: 'What is left today, Top 3 for tomorrow' },
                    { value: 'week', label: 'Plan the week', hint: 'Overdue, someday, spread the backlog' },
                ];
            },

            planningHintText(kind) {
                return HINT_TEXTS[kind] || '';
            },

            // Pending, iterative (Taskwarrior 3.6 iter:), waiting and today's completed tasks: everything the flows and the hint need.
            async loadPlanningData() {
                const loadId = ++this.planning.loadId;
                try {
                    const queries = ['status:pending', 'status:iterative', '+WAITING', 'status:completed end.after:today'];
                    const results = await Promise.all(queries.map((query) => queryService.getTasks(query)));
                    if (loadId !== this.planning.loadId) return;
                    const byUuid = new Map();
                    for (const result of results) for (const task of result?.tasks || []) if (task?.uuid) byUuid.set(task.uuid, task);
                    this.planning.tasks = Array.from(byUuid.values());
                    this.planning.clock = Date.now();
                    this.planning.loaded = true;
                } catch (error) {
                    if (loadId === this.planning.loadId && this.flow.open) this.showToast(String(error?.message || error), 'error');
                }
            },

            dismissPlanningHint(kind) {
                this.planning.dismissed = { ...this.planning.dismissed, [kind]: this.planningCtx().today };
                try {
                    globalThis.localStorage?.setItem(DISMISSED_KEY, JSON.stringify(this.planning.dismissed));
                } catch { /* private mode: dismiss for this session only */ }
            },

            // Opens the planner (if needed) with the flow's step panel on top.
            async openPlanningFlow(kind) {
                if (!FLOWS[kind] || this.settingsAppLoaded?.nav_planner === false) return;
                this.closeReschedule();
                this.toggleDrawer(false);
                const restore = this.flow.open ? this.flow.restore : { offset: this.planner.offset, sort: this.planner.backlogSort };
                if (this.mainMode !== 'planner' || this.showTaskrc) this.selectPlanner();
                await this.loadPlanningData();
                this.flow = { ...emptyFlow(), open: true, kind, restore, steps: flowSteps(kind, this.planning.tasks, this.planningCtx()) };
                const ctx = this.planningCtx();
                this.showPlannerDay(kind === 'week' ? targetWeekStart(ctx.today, this.settingsAppLoaded?.plan_week_day) : ctx.today);
            },

            // Page the planner to the range that holds `day` and select it.
            showPlannerDay(day) {
                for (let offset = 0; offset <= 2; offset += 1) {
                    this.planner.offset = offset;
                    if (this.plannerDates().includes(day)) {
                        this.planner.selectedDate = day;
                        return;
                    }
                }
                this.planner.offset = 0;
            },

            closePlanningFlow() {
                const restore = this.flow.restore;
                this.flow = emptyFlow();
                if (!restore) return;
                this.planner.offset = restore.offset;
                this.planner.backlogSort = restore.sort;
            },

            // Unplanned tasks kept on purpose leave the backlog for the rest of the weekly.
            flowHidesFromBacklog(uuid) {
                return this.flow.open && this.flowStep === 'distribute' && Boolean(this.flow.handled[uuid]);
            },

            // What backlog cards offer during a flow: 'distribute', 'top' or ''.
            flowBacklogMode() {
                if (!this.flow.open) return '';
                if (this.flowStep === 'distribute') return 'distribute';
                return this.flowIsTopStep() ? 'top' : '';
            },

            // Weekly on the day before the week: today is a choice too.
            flowShowTodayChip() {
                return this.flowWeekDays.length > 0 && this.planningCtx().today < this.flowWeekDays[0].day;
            },

            flowTitle() {
                return FLOWS[this.flow.kind]?.title || '';
            },

            flowStepTitle(step = this.flowStep) {
                return STEP_TITLES[step] || '';
            },

            flowStepHint(step = this.flowStep) {
                return STEP_HINTS[step] || '';
            },

            flowIsCardStep() {
                return Boolean(CARD_ACTIONS[this.flowStep]);
            },

            flowIsTopStep() {
                return this.flowStep === 'top-today' || this.flowStep === 'top-tomorrow';
            },

            flowTopDay() {
                return this.flowStep === 'top-tomorrow' ? addDays(this.planningCtx().today, 1) : this.planningCtx().today;
            },

            // Tasks of the current step; card steps leave out the ones decided in this run.
            flowStepTasks() {
                const tasks = stepTasks(this.flowStep, this.planning.tasks, this.planningCtx());
                return CARD_ACTIONS[this.flowStep] ? tasks.filter((task) => !this.flow.handled[task.uuid]) : tasks;
            },

            flowCardActions(task) {
                const ctx = this.planningCtx();
                return (CARD_ACTIONS[this.flowStep] || [])
                    .filter((key) => !(key === 'someday' && isSomeday(task)))
                    .map((key) => ({
                        key,
                        label: ACTION_LABELS[key],
                        danger: key === 'delete',
                        disabled: (key === 'top-today' && topIsFull(this.planning.tasks, ctx.today, ctx, task.uuid))
                            || (key === 'top-tomorrow' && topIsFull(this.planning.tasks, addDays(ctx.today, 1), ctx, task.uuid)),
                    }));
            },

            flowTaskMeta(task) {
                const ctx = this.planningCtx();
                const day = planDay(task, ctx);
                return {
                    planned: day ? this.relativeDate(task[ctx.field]).text : '',
                    due: task?.due ? this.relativeDate(task.due).text : '',
                    top: hasTopTag(task),
                    postponed: Math.floor(Number(task?.postponed) || 0),
                    someday: isSomeday(task),
                    done: task?.status === 'completed',
                };
            },

            flowNext() {
                this.flow.pendingMove = null;
                this.flow.datePickFor = '';
                if (this.flow.stepIndex < this.flow.steps.length - 1) this.flow.stepIndex += 1;
            },

            flowBack() {
                this.flow.pendingMove = null;
                this.flow.datePickFor = '';
                if (this.flow.stepIndex > 0) this.flow.stepIndex -= 1;
            },

            flowIsLastStep() {
                return this.flow.stepIndex >= this.flow.steps.length - 1;
            },

            async finishPlanningFlow() {
                const kind = this.flow.kind;
                if (kind === 'week') {
                    const ctx = this.planningCtx();
                    const week = isoWeekKey(targetWeekStart(ctx.today, this.settingsAppLoaded?.plan_week_day));
                    const result = await apiClient.updateSettings({ plan_week_done: week });
                    if (!result?.success) {
                        this.showToast(result?.error || 'Failed to save the planned week', 'error');
                        return;
                    }
                    this.settingsAppLoaded = { ...this.settingsAppLoaded, plan_week_done: week };
                    this.settingsAppDraft = { ...this.settingsAppDraft, plan_week_done: week };
                }
                this.closePlanningFlow();
                this.showToast({ week: 'Week planned', evening: 'Day closed', day: 'Day planned' }[kind] || 'Done', 'success');
            },

            async flowAct(key, task) {
                const ctx = this.planningCtx();
                const uuid = task?.uuid;
                if (!uuid) return;
                this.flow.pendingMove = null;
                if (key === 'date') {
                    this.flow.datePickFor = this.flow.datePickFor === uuid ? '' : uuid;
                    return;
                }
                this.flow.datePickFor = '';
                if (key === 'skip' || key === 'keep') {
                    this.flow.handled = { ...this.flow.handled, [uuid]: true };
                    return;
                }
                if (key === 'today') return this.flowMove(task, ctx.today);
                if (key === 'tomorrow') return this.flowMove(task, addDays(ctx.today, 1));
                if (key === 'top-today') return this.flowMove(task, ctx.today, { keepTop: true, addTop: true });
                if (key === 'top-tomorrow') return this.flowMove(task, addDays(ctx.today, 1), { keepTop: true, addTop: true });
                if (key === 'untop') return this.flowModify(task, ['-next'], 'Removed +next');
                if (key === 'someday') {
                    return this.flowModify(task, ['wait:someday', `${ctx.field}:`, ...(hasTopTag(task) ? ['-next'] : [])], 'Moved to someday');
                }
                if (key === 'done') {
                    return this.runTaskCommand(uuid, {
                        run: () => commandService.completeTask(uuid),
                        status: 'completed',
                        success: 'Marked done',
                        failure: 'Failed to mark done',
                        onSuccess: () => this.flowMarkHandled(uuid),
                    });
                }
                if (key === 'delete') {
                    if (!confirm(`Delete "${task.description}"?`)) return;
                    return this.runTaskCommand(uuid, {
                        run: () => commandService.deleteTask(uuid),
                        status: 'deleted',
                        success: 'Deleted task',
                        failure: 'Failed to delete',
                        onSuccess: () => this.flowMarkHandled(uuid),
                    });
                }
                if (key === 'split') return this.flowSplit(task);
            },

            flowMarkHandled(uuid) {
                this.flow.handled = { ...this.flow.handled, [uuid]: true };
            },

            async flowPickDate(task, value) {
                const day = String(value || '').trim();
                this.flow.datePickFor = '';
                if (/^\d{4}-\d{2}-\d{2}$/.test(day)) await this.flowMove(task, day);
            },

            // Plan a task on a day. A +next task asks whether it stays Top 3 there,
            // unless that day's Top 3 is full (then +next goes).
            async flowMove(task, day, { keepTop, addTop = false } = {}) {
                const ctx = this.planningCtx();
                const mods = [`${ctx.field}:${day}`];
                if (task.wait) mods.push('wait:');
                let note = '';
                if (hasTopTag(task) || addTop) {
                    const full = topIsFull(this.planning.tasks, day, ctx, task.uuid);
                    if (full) {
                        if (hasTopTag(task)) mods.push('-next');
                        note = ` (Top 3 of that day is full${hasTopTag(task) ? ', removed +next' : ''})`;
                    } else if (keepTop === undefined && planDay(task, ctx) !== day) {
                        this.flow.pendingMove = { uuid: task.uuid, day };
                        return;
                    } else if (keepTop === false) {
                        mods.push('-next');
                    } else if (addTop && !hasTopTag(task)) {
                        mods.push('+next');
                    }
                }
                await this.flowModify(task, mods, `Planned for ${this.relativeDate(day).text}${note}`);
            },

            async flowAnswerTop(keep) {
                const pending = this.flow.pendingMove;
                this.flow.pendingMove = null;
                const task = this.planning.tasks.find((candidate) => candidate.uuid === pending?.uuid);
                if (task) await this.flowMove(task, pending.day, { keepTop: Boolean(keep) });
            },

            async flowModify(task, mods, success, { handled = true } = {}) {
                const uuid = task.uuid;
                await this.runTaskCommand(uuid, {
                    run: () => commandService.modifyTasks([uuid], mods, ['rc.recurrence.confirmation=no']),
                    success,
                    failure: 'Failed to update task',
                    onSuccess: () => { if (handled) this.flowMarkHandled(uuid); },
                });
            },

            // Split: the add dialog with the task's project and tags; the old task stays
            // until it is deleted.
            flowSplit(task) {
                this.openAddTask();
                const tags = Array.isArray(task.tags) ? task.tags.filter((tag) => tag !== 'next').join(', ') : '';
                Object.assign(this.modal, { project: task.project || '', tags, originalProject: task.project || '', originalTags: tags });
            },

            flowTopCount() {
                return topTasks(this.planning.tasks, this.flowTopDay(), this.planningCtx()).length;
            },

            flowTopLimit() {
                return TOP_LIMIT;
            },

            // Top 3 star (flows and planner cards): +next on the task's plan day, at most 3.
            async toggleTopTask(task) {
                if (hasTopTag(task)) return this.flowModify(task, ['-next'], 'Removed from Top 3', { handled: false });
                if (this.topToggleDisabled(task)) {
                    this.showToast('Top 3 is full: remove one first', 'error');
                    return;
                }
                await this.flowModify(task, ['+next'], 'Added to Top 3', { handled: false });
            },

            flowToggleTop(task) {
                return this.toggleTopTask(task);
            },

            // Planned today or later, or already +next (to take it off).
            canTopTask(task) {
                if (!isPendingTask(task)) return false;
                const day = planDay(task, this.planningCtx());
                return hasTopTag(task) || Boolean(day && day >= this.planningCtx().today);
            },

            topToggleDisabled(task) {
                if (hasTopTag(task)) return false;
                const ctx = this.planningCtx();
                const day = planDay(task, ctx);
                return !day || topIsFull(this.planning.tasks, day, ctx, task.uuid);
            },

            plannerTopCount(date) {
                return topTasks(this.planning.tasks, date, this.planningCtx()).length;
            },

            async flowPlanOnTopDay(task) {
                const day = this.flowTopDay();
                await this.flowModify(task, [`${this.planningCtx().field}:${day}`, ...(task.wait ? ['wait:'] : [])], `Planned for ${this.relativeDate(day).text}`, { handled: false });
            },

            flowKeep(task) {
                this.flowMarkHandled(task.uuid);
            },

            async flowDistribute(task, day) {
                const info = this.flowWeekDays.find((entry) => entry.day === day);
                const note = info?.full ? ' (over the daily limit)' : '';
                await this.flowModify(task, [`${this.planningCtx().field}:${day}`, ...(task.wait ? ['wait:'] : [])], `Planned for ${this.relativeDate(day).text}${note}`);
            },
        },
    };
}
