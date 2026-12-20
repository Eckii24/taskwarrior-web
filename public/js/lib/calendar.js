// Month calendar: the grid of a month (weeks from Monday) and the entries per
// day for the date types shown. Days are 'YYYY-MM-DD' keys, months 'YYYY-MM'.

import { localDateKey } from './dates.js';
import { addDays } from './planner.js';
import { recurrencePreviews } from './recurrence.js';
import { isPendingTask } from './task-status.js';

// In display order; `move` marks the dates a drag can set.
export const CALENDAR_TYPES = [
    { key: 'scheduled', label: 'Scheduled', move: true },
    { key: 'due', label: 'Due', move: true },
    { key: 'wait', label: 'Wait', move: true },
    { key: 'recurring', label: 'Recurring' },
    { key: 'completed', label: 'Completed' },
];
export const MOVE_FIELDS = CALENDAR_TYPES.filter((type) => type.move).map((type) => type.key);

export function monthOf(day) {
    return String(day).slice(0, 7);
}

export function shiftMonth(month, delta) {
    const [year, number] = String(month).split('-').map(Number);
    const date = new Date(year, number - 1 + delta, 1, 12);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// Weeks (Monday to Sunday) covering the month: [[day, …7], …].
export function monthGrid(month) {
    const first = `${month}-01`;
    const weekdayOfFirst = (new Date(`${first}T12:00:00`).getDay() + 6) % 7;
    const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
    const weeks = [];
    for (let day = addDays(first, -weekdayOfFirst); day <= last; day = addDays(day, 7)) {
        weeks.push(Array.from({ length: 7 }, (_, index) => addDays(day, index)));
    }
    return weeks;
}

const TYPE_ORDER = Object.fromEntries(CALENDAR_TYPES.map((type, index) => [type.key, index]));

// A task with several dates on one day shows once, as the first of these.
const DATE_PRIORITY = ['due', 'scheduled', 'wait'];

// { day: [{ id, type, types, date, task, preview }] } for the shown types between from
// and to. `types` lists every shown date of the task on that day (`type` is the first).
export function calendarEntries(tasks, { show, from, to, today }) {
    const types = new Set(show);
    const byDay = {};
    const add = (type, date, task, preview = false) => {
        if (!date || date < from || date > to) return null;
        const entry = { id: `${type}:${task.uuid}:${date}`, type, types: [type], date, task, preview };
        (byDay[date] ||= []).push(entry);
        return entry;
    };
    for (const task of tasks) {
        const open = isPendingTask(task) || task?.status === 'waiting';
        if (open) {
            const onDay = {};
            for (const field of DATE_PRIORITY) {
                if (!types.has(field)) continue;
                const date = localDateKey(task[field]);
                if (onDay[date]) onDay[date].types.push(field);
                else onDay[date] = add(field, date, task);
            }
        } else if (task?.status === 'completed' && types.has('completed')) {
            add('completed', localDateKey(task.end), task);
        }
    }
    if (types.has('recurring')) {
        for (const { task, date } of recurrencePreviews(tasks, { from, to, today })) add('recurring', date, task, true);
    }
    for (const entries of Object.values(byDay)) {
        entries.sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type] || (Number(b.task.urgency) || 0) - (Number(a.task.urgency) || 0));
    }
    return byDay;
}

// Count per type of one day's entries, in display order: [{ type, count }].
export function entryCounts(entries) {
    return CALENDAR_TYPES
        .map(({ key }) => ({ type: key, count: (entries || []).filter((entry) => entry.type === key).length }))
        .filter((entry) => entry.count > 0);
}
