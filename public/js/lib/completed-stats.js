// Pure helpers for the Completed view: per-day grouping and simple counts.

import { localDateKey, pad2 } from './dates.js';

export function completedQuery(days = 30) {
    const range = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
    return `status:completed end.after:today-${range}d`;
}

export const COMPLETED_CHART_DAYS = 14;

function dateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function shiftDays(date, days) {
    const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
    copy.setDate(copy.getDate() + days);
    return copy;
}

function dayLabel(key, now) {
    if (key === dateKey(now)) return 'Today';
    if (key === dateKey(shiftDays(now, -1))) return 'Yesterday';
    return new Date(`${key}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

// Newest first, grouped by the local day the task was completed.
export function groupByCompletionDay(tasks, now = new Date()) {
    const sorted = (Array.isArray(tasks) ? tasks : [])
        .slice()
        .sort((a, b) => String(b?.end || '').localeCompare(String(a?.end || '')));

    const groups = new Map();
    for (const task of sorted) {
        const key = localDateKey(task?.end) || 'unknown';
        if (!groups.has(key)) groups.set(key, { key, name: key === 'unknown' ? 'Unknown date' : dayLabel(key, now), tasks: [] });
        groups.get(key).tasks.push(task);
    }
    return { tasks: sorted, groups: Array.from(groups.values()) };
}

export function completionStats(tasks, now = new Date(), chartDays = COMPLETED_CHART_DAYS) {
    const counts = new Map();
    for (const task of Array.isArray(tasks) ? tasks : []) {
        if (task?.status !== 'completed') continue;
        const key = localDateKey(task?.end);
        if (key) counts.set(key, (counts.get(key) || 0) + 1);
    }

    const todayKey = dateKey(now);
    // Weeks start on Monday.
    const weekStartKey = dateKey(shiftDays(now, -((now.getDay() + 6) % 7)));
    let week = 0;
    let total = 0;
    for (const [key, count] of counts) {
        total += count;
        if (key >= weekStartKey && key <= todayKey) week += count;
    }

    const days = [];
    for (let offset = chartDays - 1; offset >= 0; offset--) {
        const date = shiftDays(now, -offset);
        const key = dateKey(date);
        days.push({ key, day: date.getDate(), label: dayLabel(key, now), count: counts.get(key) || 0, isToday: offset === 0 });
    }
    const max = Math.max(1, ...days.map((entry) => entry.count));

    return { today: counts.get(todayKey) || 0, week, total, days, max };
}
