// Pure helpers for the planning flows (close the day, plan today, plan the week)
// and the planning hint banner. See docs/planning-flows.md.
// Days are local calendar days as 'YYYY-MM-DD' keys; `ctx` is
// { today, now (ms), field (plan date field, usually 'scheduled') }.

import { localDateKey, normalizeTaskDate } from './dates.js';
import { addDays } from './planner.js';
import { isPendingTask } from './task-status.js';

export const TOP_TAG = 'next';
export const TOP_LIMIT = 3;
export const POSTPONED_LIMIT = 5;
export const RESURFACED_DAYS = 7;
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export const FLOWS = {
    evening: { title: 'Close the day', steps: ['done', 'open', 'top-tomorrow'] },
    day: { title: 'Plan today', steps: ['overdue', 'top-cleanup', 'top-today'] },
    week: { title: 'Plan the week', steps: ['overdue', 'someday', 'distribute', 'postponers'] },
};

// Steps shown even when they have no tasks (choosing or adding is the point).
const ALWAYS_SHOWN = new Set(['top-today', 'top-tomorrow', 'distribute']);

function taskTime(value) {
    const normalized = normalizeTaskDate(value);
    if (!normalized) return null;
    const time = new Date(normalized).getTime();
    return Number.isFinite(time) ? time : null;
}

export function hasTopTag(task) {
    return Array.isArray(task?.tags) && task.tags.includes(TOP_TAG);
}

// `wait:someday` is stored as 9999-12-30.
export function isSomeday(task) {
    return String(task?.wait || '').startsWith('9999');
}

// Pending (or iterative, Taskwarrior 3.6 iter:) and not waiting: Taskwarrior 3 keeps
// waiting tasks as pending with a future wait.
export function isOpen(task, now) {
    if (!isPendingTask(task)) return false;
    const wait = taskTime(task.wait);
    return wait === null || wait <= now;
}

export function planDay(task, ctx) {
    return localDateKey(task?.[ctx.field]) || '';
}

export function isCompletedOn(task, day) {
    return String(task?.status || '') === 'completed' && localDateKey(task.end) === day;
}

export function isPostponer(task) {
    return Number(task?.postponed) >= POSTPONED_LIMIT;
}

export function overdueTasks(tasks, ctx) {
    return tasks.filter((task) => {
        const day = planDay(task, ctx);
        return isOpen(task, ctx.now) && day && day < ctx.today;
    });
}

// Top 3 of a day: +next and planned that day, open or completed (a done one keeps its slot).
export function topTasks(tasks, day, ctx) {
    return tasks.filter((task) => hasTopTag(task) && planDay(task, ctx) === day
        && (isOpen(task, ctx.now) || String(task?.status || '') === 'completed'));
}

export function topIsFull(tasks, day, ctx, exceptUuid = '') {
    return topTasks(tasks, day, ctx).filter((task) => task.uuid !== exceptUuid).length >= TOP_LIMIT;
}

// Open +next tasks that break the rules: no plan day, a past one, or more than 3 on a day.
export function topViolations(tasks, ctx) {
    return tasks.filter((task) => {
        if (!isOpen(task, ctx.now) || !hasTopTag(task)) return false;
        const day = planDay(task, ctx);
        return !day || day < ctx.today || topTasks(tasks, day, ctx).length > TOP_LIMIT;
    });
}

export function isDayPlanned(tasks, ctx) {
    return overdueTasks(tasks, ctx).length === 0 && topTasks(tasks, ctx.today, ctx).length > 0;
}

function byUrgency(tasks) {
    return tasks.slice().sort((a, b) => (Number(b?.urgency) || 0) - (Number(a?.urgency) || 0));
}

// Planned today or before and still open: what is left at the end of the day.
export function openTodayTasks(tasks, ctx) {
    return byUrgency(tasks.filter((task) => {
        const day = planDay(task, ctx);
        return isOpen(task, ctx.now) && day && day <= ctx.today;
    }));
}

// Parked with wait:someday, then tasks whose wait ran out in the last days.
export function somedayReviewTasks(tasks, ctx) {
    const since = addDays(ctx.today, -RESURFACED_DAYS);
    // Taskwarrior 3 exports waiting tasks as pending; older versions as waiting.
    const someday = tasks.filter((task) => (isPendingTask(task) || task?.status === 'waiting') && isSomeday(task));
    const resurfaced = tasks.filter((task) => isOpen(task, ctx.now) && task.wait && localDateKey(task.wait) >= since);
    return [...byUrgency(someday), ...byUrgency(resurfaced)];
}

export function unplannedTasks(tasks, ctx) {
    return byUrgency(tasks.filter((task) => isOpen(task, ctx.now) && !planDay(task, ctx)));
}

export function postponerTasks(tasks, ctx) {
    return tasks.filter((task) => isOpen(task, ctx.now) && isPostponer(task))
        .sort((a, b) => Number(b.postponed) - Number(a.postponed));
}

// Candidates for the Top 3 of a day: everything planned that day (done ones only today).
export function topCandidates(tasks, day, ctx) {
    return byUrgency(tasks.filter((task) => planDay(task, ctx) === day
        && (isOpen(task, ctx.now) || (day === ctx.today && isCompletedOn(task, day)))));
}

export function stepTasks(step, tasks, ctx) {
    switch (step) {
        case 'done': return tasks.filter((task) => isCompletedOn(task, ctx.today));
        case 'open': return openTodayTasks(tasks, ctx);
        case 'overdue': return byUrgency(overdueTasks(tasks, ctx));
        case 'top-cleanup': return topViolations(tasks, ctx);
        case 'someday': return somedayReviewTasks(tasks, ctx);
        case 'distribute': return unplannedTasks(tasks, ctx);
        case 'postponers': return postponerTasks(tasks, ctx);
        case 'top-today': return topCandidates(tasks, ctx.today, ctx);
        case 'top-tomorrow': return topCandidates(tasks, addDays(ctx.today, 1), ctx);
        default: return [];
    }
}

// The steps a flow shows when it starts: empty ones are left out.
export function flowSteps(kind, tasks, ctx) {
    const flow = FLOWS[kind];
    if (!flow) return [];
    return flow.steps.filter((step) => ALWAYS_SHOWN.has(step) || stepTasks(step, tasks, ctx).length > 0);
}

function dayDate(day) {
    const [year, month, date] = String(day).split('-').map(Number);
    return new Date(year, month - 1, date, 12);
}

export function weekdayIndex(day) {
    return (dayDate(day).getDay() + 6) % 7;
}

export function isoWeekKey(day) {
    const date = dayDate(day);
    // ISO week: the week with the year's first Thursday is week 1.
    const thursday = new Date(date);
    thursday.setDate(date.getDate() + 3 - weekdayIndex(day));
    const firstThursday = new Date(thursday.getFullYear(), 0, 4, 12);
    firstThursday.setDate(firstThursday.getDate() + 3 - ((firstThursday.getDay() + 6) % 7));
    const week = 1 + Math.round((thursday - firstThursday) / (7 * 86400000));
    return `${thursday.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

// The week a weekly planning prepares: the current one when planning on Monday,
// otherwise the coming one.
export function targetWeekStart(today, planWeekDay) {
    const monday = addDays(today, -weekdayIndex(today));
    return planWeekDay === 'monday' ? monday : addDays(monday, 7);
}

export function weekDays(start) {
    return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

// Which banner to show: 'week', 'evening', 'day' or null. `time` is local 'HH:MM';
// `dismissed` holds kinds hidden for today.
export function planningHint({ tasks, ctx, time, settings = {}, dismissed = [] }) {
    const hidden = new Set(dismissed);
    const planWeekDay = String(settings.plan_week_day || 'sunday');
    const planIndex = WEEKDAYS.indexOf(planWeekDay);
    if (!hidden.has('week') && planIndex >= 0 && weekdayIndex(ctx.today) >= planIndex
        && settings.plan_week_done !== isoWeekKey(targetWeekStart(ctx.today, planWeekDay))) {
        return 'week';
    }
    const eveningTime = String(settings.plan_evening_time || '17:00');
    if (!hidden.has('evening') && time >= eveningTime && topTasks(tasks, addDays(ctx.today, 1), ctx).length === 0) {
        return 'evening';
    }
    // In the evening the day is over: closing it matters, planning it no longer.
    if (!hidden.has('day') && time < eveningTime && !isDayPlanned(tasks, ctx)) return 'day';
    return null;
}
