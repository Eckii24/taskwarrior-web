// Pure helpers for the planner: date ranges, workload estimates, backlog filter/sort.
// Dates are local calendar days as 'YYYY-MM-DD' keys.

import { pad2 } from './dates.js';

export function dateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function fromKey(key) {
    const [year, month, day] = String(key).split('-').map(Number);
    return new Date(year, month - 1, day, 12);
}

export function addDays(key, days) {
    const date = fromKey(key);
    date.setDate(date.getDate() + days);
    return dateKey(date);
}

export function isWeekend(key) {
    const day = fromKey(key).getDay();
    return day === 0 || day === 6;
}

// Visible planner days. 'monday': the week containing today (Mon..Fri or Mon..Sun;
// on a weekend a Mon..Fri range shows the coming week, since this one is over),
// 'today': `days` days starting today. `offset` moves by whole pages (weeks / ranges).
export function plannerRange({ start = 'today', days = 5, offset = 0, today = dateKey(new Date()) } = {}) {
    const count = days === 7 ? 7 : 5;
    const weekShift = count === 5 && isWeekend(today) ? 1 : 0;
    const first = start === 'monday'
        ? addDays(today, -((fromKey(today).getDay() + 6) % 7) + (offset + weekShift) * 7)
        : addDays(today, offset * count);
    return Array.from({ length: count }, (_, index) => addDays(first, index));
}

// Taskwarrior duration UDA values: ISO 8601 (PT1H30M, P1D) or short forms (90min, 2h, 1d).
export function parseDurationMinutes(value) {
    const text = String(value ?? '').trim();
    if (!text) return 0;
    const iso = text.match(/^P(?:(\d+(?:\.\d+)?)W)?(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i);
    if (iso && text.length > 1) {
        const [, weeks = 0, daysPart = 0, hours = 0, minutes = 0, seconds = 0] = iso;
        // Work-style days: a planned "1d" is a day of work, counted as 8h.
        return Math.round(Number(weeks) * 5 * 480 + Number(daysPart) * 480 + Number(hours) * 60 + Number(minutes) + Number(seconds) / 60);
    }
    const short = text.match(/^(\d+(?:\.\d+)?)\s*(min|m|h|d)$/i);
    if (!short) return 0;
    const amount = Number(short[1]);
    const unit = short[2].toLowerCase();
    if (unit === 'h') return Math.round(amount * 60);
    if (unit === 'd') return Math.round(amount * 480);
    return Math.round(amount);
}

export function formatMinutes(total) {
    const minutes = Math.max(0, Math.round(Number(total) || 0));
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (!hours) return `${rest}m`;
    return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

// Free-text backlog filter: every word must match. "+tag" matches a tag,
// "project:x" / "pro:x" a project prefix, other words description, project or tags.
export function filterBacklog(tasks, query) {
    const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return tasks;
    return tasks.filter((task) => {
        const description = String(task?.description || '').toLowerCase();
        const project = String(task?.project || '').toLowerCase();
        const tags = (Array.isArray(task?.tags) ? task.tags : []).map((tag) => String(tag).toLowerCase());
        return words.every((word) => {
            if (word.startsWith('+')) return tags.includes(word.slice(1));
            const projectMatch = word.match(/^pro(?:j(?:e(?:c(?:t)?)?)?)?:(.*)$/);
            if (projectMatch) return project.startsWith(projectMatch[1]);
            return description.includes(word) || project.includes(word) || tags.some((tag) => tag.includes(word));
        });
    });
}

// mode: 'urgency' (desc), 'due' (soonest first, undated last), 'project' (A-Z, then urgency).
export function sortBacklog(tasks, mode, urgencyOf) {
    const urgency = (task) => Number(urgencyOf(task)) || 0;
    const list = tasks.slice();
    if (mode === 'due') {
        return list.sort((a, b) => {
            const left = String(a?.due || '');
            const right = String(b?.due || '');
            if (left && right && left !== right) return left.localeCompare(right);
            if (left !== right) return left ? -1 : 1;
            return urgency(b) - urgency(a);
        });
    }
    if (mode === 'project') {
        return list.sort((a, b) => {
            const left = String(a?.project || '');
            const right = String(b?.project || '');
            if (left !== right) {
                if (!left || !right) return left ? -1 : 1;
                return left.localeCompare(right);
            }
            return urgency(b) - urgency(a);
        });
    }
    return list.sort((a, b) => urgency(b) - urgency(a));
}
