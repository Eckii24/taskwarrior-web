// Future dates of repeating tasks for the calendar's previews: legacy recurrence
// (`recur` on a status:recurring template) and Taskwarrior 3.6 iterative tasks
// (`iter`, see task-iterative(5)). Interval text is parsed into a small rule
// { freq: 'day'|'week'|'month'|'year', interval, byDay?, byMonthDay?, byNthDay?, count?, until? };
// forms we do not understand give null (no preview). Days are 'YYYY-MM-DD' keys,
// weekdays 0 = Monday … 6 = Sunday.

import { localDateKey } from './dates.js';
import { addDays } from './planner.js';
import { isPendingTask } from './task-status.js';

const WEEKDAY_NAMES = [
    ['monday', 'mon', 'mo'],
    ['tuesday', 'tues', 'tue', 'tu'],
    ['wednesday', 'wed', 'we'],
    ['thursday', 'thurs', 'thur', 'thu', 'th'],
    ['friday', 'fri', 'fr'],
    ['saturday', 'sat', 'sa'],
    ['sunday', 'sun', 'su'],
];
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, other: 2 };
const ORDINAL_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, last: -1 };
const UNIT_FREQ = [
    [/^(d|days?)$/, 'day', 1],
    [/^(w|wks?|weeks?)$/, 'week', 1],
    [/^(mo|mos|mths?|months?)$/, 'month', 1],
    [/^(q|qtrs?|quarters?)$/, 'month', 3],
    [/^(y|yrs?|years?)$/, 'year', 1],
];
const SIMPLE = {
    daily: ['day', 1], day: ['day', 1], weekly: ['week', 1], week: ['week', 1],
    biweekly: ['week', 2], fortnight: ['week', 2], fortnightly: ['week', 2],
    monthly: ['month', 1], month: ['month', 1], bimonthly: ['month', 2],
    quarterly: ['month', 3], quarter: ['month', 3],
    semiannual: ['month', 6], semiannually: ['month', 6], biannual: ['month', 6], biannually: ['month', 6],
    yearly: ['year', 1], year: ['year', 1], annual: ['year', 1], annually: ['year', 1],
};

const number = (word) => (/^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word]);

function weekday(word) {
    const index = WEEKDAY_NAMES.findIndex((names) => names.includes(word));
    return index >= 0 ? index : null;
}

// "monday and wednesday", "mon, wed", "weekday", "weekends" -> [0, 2]
function weekdayList(text) {
    const words = String(text).split(/\s*(?:,|\band\b|\s)\s*/).filter(Boolean);
    if (words.length === 1 && /^(weekdays?|wkdys?)$/.test(words[0])) return [0, 1, 2, 3, 4];
    if (words.length === 1 && /^(weekends?|wknds?)$/.test(words[0])) return [5, 6];
    const days = words.map((word) => weekday(word.replace(/s$/, '')) ?? weekday(word));
    return days.length && days.every((day) => day !== null) ? Array.from(new Set(days)).sort() : null;
}

// "15th", "the 1st and 15th" -> [15] / [1, 15]
function monthDayList(text) {
    const words = String(text).replace(/\bthe\b/g, ' ').split(/\s*(?:,|\band\b|\s)\s*/).filter(Boolean);
    const days = words.map((word) => {
        const match = word.match(/^(\d{1,2})(st|nd|rd|th)?$/);
        return match && Number(match[1]) >= 1 && Number(match[1]) <= 31 ? Number(match[1]) : null;
    });
    return days.length && days.every(Boolean) ? days : null;
}

function parseRrule(text) {
    const parts = Object.fromEntries(text.split(';').map((part) => part.split('=')).map(([key, value]) => [String(key).toUpperCase(), String(value || '').toUpperCase()]));
    const freq = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[parts.FREQ];
    if (!freq) return null;
    const rule = { freq, interval: Math.max(1, Number(parts.INTERVAL) || 1) };
    if (parts.BYDAY) {
        const days = parts.BYDAY.split(',').map((entry) => entry.match(/^([+-]?\d)?(MO|TU|WE|TH|FR|SA|SU)$/));
        if (days.some((match) => !match)) return null;
        const nth = days.filter((match) => match[1]);
        if (nth.length) rule.byNthDay = nth.map((match) => ({ n: Number(match[1]), day: weekday(match[2].toLowerCase()) }));
        else rule.byDay = days.map((match) => weekday(match[2].toLowerCase()));
    }
    if (parts.BYMONTHDAY) {
        const days = parts.BYMONTHDAY.split(',').map(Number);
        if (days.some((day) => !Number.isInteger(day) || day === 0 || Math.abs(day) > 31)) return null;
        rule.byMonthDay = days;
    }
    if (parts.COUNT) rule.count = Number(parts.COUNT) || undefined;
    const until = parts.UNTIL?.match(/^(\d{4})(\d{2})(\d{2})/);
    if (until) rule.until = `${until[1]}-${until[2]}-${until[3]}`;
    return rule;
}

// Interval text of `recur` or `iter` -> rule, or null when the form is not understood.
export function parseInterval(value) {
    let text = String(value ?? '').trim();
    if (!text) return null;
    if (/FREQ=/i.test(text)) return parseRrule(text.replace(/^RRULE:/i, ''));
    text = text.toLowerCase().replace(/^["']|["']$/g, '').replace(/\s+/g, ' ');

    let count;
    const times = text.match(/^(.*\S) (\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve) times$/);
    if (times) {
        count = number(times[2]);
        text = times[1];
    }
    const withCount = (rule) => (rule && count ? { ...rule, count } : rule);

    if (SIMPLE[text]) return withCount({ freq: SIMPLE[text][0], interval: SIMPLE[text][1] });
    if (/^(every )?(weekdays?|wkdys?)$/.test(text)) return withCount({ freq: 'week', interval: 1, byDay: [0, 1, 2, 3, 4] });
    if (/^(every )?(weekends?|wknds?)$/.test(text)) return withCount({ freq: 'week', interval: 1, byDay: [5, 6] });

    // Taskwarrior durations (3wk, 2mo, 10d) and ISO-8601 (P2W).
    const duration = text.match(/^(\d+) ?([a-z]+)$/) || text.match(/^p(\d+)([dwmy])$/);
    if (duration) {
        const unit = duration[2] === 'm' && text.startsWith('p') ? 'mo' : duration[2];
        const entry = UNIT_FREQ.find(([pattern]) => pattern.test(unit));
        if (entry) return withCount({ freq: entry[1], interval: Number(duration[1]) * entry[2] });
    }

    // every 3 weeks [on friday], every other day, every two weeks on monday and thursday
    const every = text.match(/^every (\d+|other|two|three|four|five|six|seven|eight|nine|ten|twelve) (day|week|month|year)s?(?: on (.+))?$/);
    if (every) {
        const rule = { freq: every[2], interval: number(every[1]) };
        if (every[3]) {
            if (rule.freq === 'week') rule.byDay = weekdayList(every[3]);
            else if (rule.freq === 'month') rule.byMonthDay = monthDayList(every[3]);
            if (!rule.byDay && !rule.byMonthDay) return null;
        }
        return withCount(rule);
    }

    // weekly on thursday, every week on mon and wed
    const weeklyOn = text.match(/^(?:weekly|every week) on (.+)$/);
    if (weeklyOn) {
        const byDay = weekdayList(weeklyOn[1]);
        return byDay ? withCount({ freq: 'week', interval: 1, byDay }) : null;
    }

    // monthly on the third friday, every last friday of the month
    const nth = text.match(/^(?:monthly on the|every) (first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th) ([a-z]+?)(?: of (?:the|every) month)?$/);
    if (nth) {
        const n = ORDINAL_WORDS[nth[1]] || Number.parseInt(nth[1], 10);
        const day = weekday(nth[2]);
        if (day !== null) return withCount({ freq: 'month', interval: 1, byNthDay: [{ n, day }] });
    }

    // monthly on the 15th, the 1st and 15th of every month
    const monthDays = text.match(/^monthly on (.+)$/) || text.match(/^(.+) of every month$/);
    if (monthDays) {
        const byMonthDay = monthDayList(monthDays[1]);
        return byMonthDay ? withCount({ freq: 'month', interval: 1, byMonthDay }) : null;
    }

    // every monday and wednesday
    const everyDays = text.match(/^every (.+)$/);
    if (everyDays) {
        const byDay = weekdayList(everyDays[1]);
        if (byDay) return withCount({ freq: 'week', interval: 1, byDay });
    }
    return null;
}

function parts(key) {
    const [year, month, day] = String(key).split('-').map(Number);
    return { year, month, day };
}

const daysInMonth = (year, month) => new Date(year, month, 0).getDate();
const weekdayOf = (key) => (new Date(`${key}T12:00:00`).getDay() + 6) % 7;
const dayDiff = (from, to) => Math.round((new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400000);

function matchesMonthDay(rule, start, date) {
    const { year, month, day } = parts(date);
    const last = daysInMonth(year, month);
    if (rule.byMonthDay) return rule.byMonthDay.some((wanted) => (wanted > 0 ? Math.min(wanted, last) : last + wanted + 1) === day);
    if (rule.byNthDay) {
        const wd = weekdayOf(date);
        return rule.byNthDay.some(({ n, day: wanted }) => wanted === wd
            && (n > 0 ? Math.ceil(day / 7) === n : day + 7 > last && n === -1));
    }
    return day === Math.min(parts(start).day, last);
}

function matches(rule, start, date) {
    const interval = rule.interval || 1;
    if (rule.freq === 'day') return dayDiff(start, date) % interval === 0;
    if (rule.freq === 'week') {
        const days = rule.byDay?.length ? rule.byDay : [weekdayOf(start)];
        if (!days.includes(weekdayOf(date))) return false;
        const weeks = Math.floor(dayDiff(addDays(start, -weekdayOf(start)), date) / 7);
        return weeks % interval === 0;
    }
    const a = parts(start);
    const b = parts(date);
    if (rule.freq === 'month') {
        const months = (b.year - a.year) * 12 + b.month - a.month;
        return months % interval === 0 && matchesMonthDay(rule, start, date);
    }
    if (rule.freq === 'year') {
        return (b.year - a.year) % interval === 0 && b.month === a.month && b.day === Math.min(a.day, daysInMonth(b.year, b.month));
    }
    return false;
}

// Dates after `start` up to `end` (inclusive) following the rule, at most `limit`.
export function occurrencesAfter(rule, start, end, limit = Infinity) {
    const result = [];
    if (!rule || !start || !end || end <= start || limit <= 0) return result;
    const last = rule.until && rule.until < end ? rule.until : end;
    // Ten years of days at most: an old start date must not stall the page.
    const span = Math.min(dayDiff(start, last), 3660);
    for (let offset = 1; offset <= span && result.length < limit; offset += 1) {
        const date = addDays(start, offset);
        if (matches(rule, start, date)) result.push(date);
    }
    return result;
}

// Preview occurrences of repeating tasks between `from` and `to` (inclusive), never
// before today: [{ task, date }]. `task` is the template (recur) or the iterative task.
export function recurrencePreviews(tasks, { from, to, today }) {
    const start = from > today ? from : today;
    const previews = [];
    const lastInstance = new Map();
    for (const task of tasks) {
        if (!task?.parent) continue;
        const due = localDateKey(task.due);
        if (due && due > (lastInstance.get(task.parent) || '')) lastInstance.set(task.parent, due);
    }
    for (const task of tasks) {
        if (task?.status === 'recurring') {
            const due = localDateKey(task.due);
            const rule = parseInterval(task.recur);
            if (!due || !rule) continue;
            const until = localDateKey(task.until);
            const after = lastInstance.get(task.uuid) || addDays(due, -1);
            const firstDates = due > after ? [due] : [];
            for (const date of [...firstDates, ...occurrencesAfter(rule, due, until && until < to ? until : to)]) {
                if (date > after && date >= start && date <= to) previews.push({ task, date });
            }
        } else if (task?.iter && (isPendingTask(task) || task.status === 'waiting')) {
            // The date that moves forward: due > scheduled > wait.
            const base = localDateKey(task.due || task.scheduled || task.wait);
            const rule = parseInterval(task.iter);
            if (!base || !rule) continue;
            const remaining = rule.count ? rule.count - (Number(task.iter_count) || 1) : Infinity;
            for (const date of occurrencesAfter(rule, base, to, remaining)) {
                if (date >= start) previews.push({ task, date });
            }
        }
    }
    return previews;
}
