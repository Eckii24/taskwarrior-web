const { describe, expect, test } = require('bun:test');
const { occurrencesAfter, parseInterval, recurrencePreviews } = require('../../public/js/lib/recurrence.js');

describe('recurrence previews', () => {
    test('parses recur and iter interval forms', () => {
        expect(parseInterval('weekly')).toEqual({ freq: 'week', interval: 1 });
        expect(parseInterval('3wk')).toEqual({ freq: 'week', interval: 3 });
        expect(parseInterval('2mo')).toEqual({ freq: 'month', interval: 2 });
        expect(parseInterval('P2W')).toEqual({ freq: 'week', interval: 2 });
        expect(parseInterval('P1M')).toEqual({ freq: 'month', interval: 1 });
        expect(parseInterval('quarterly')).toEqual({ freq: 'month', interval: 3 });
        expect(parseInterval('weekdays')).toEqual({ freq: 'week', interval: 1, byDay: [0, 1, 2, 3, 4] });
        expect(parseInterval('every monday and wednesday')).toEqual({ freq: 'week', interval: 1, byDay: [0, 2] });
        expect(parseInterval('every other day')).toEqual({ freq: 'day', interval: 2 });
        expect(parseInterval('every two weeks on friday')).toEqual({ freq: 'week', interval: 2, byDay: [4] });
        expect(parseInterval('weekly on thursday three times')).toEqual({ freq: 'week', interval: 1, byDay: [3], count: 3 });
        expect(parseInterval('monthly on the 15th')).toEqual({ freq: 'month', interval: 1, byMonthDay: [15] });
        expect(parseInterval('the 1st and 15th of every month')).toEqual({ freq: 'month', interval: 1, byMonthDay: [1, 15] });
        expect(parseInterval('monthly on the third friday')).toEqual({ freq: 'month', interval: 1, byNthDay: [{ n: 3, day: 4 }] });
        expect(parseInterval('every last friday of the month')).toEqual({ freq: 'month', interval: 1, byNthDay: [{ n: -1, day: 4 }] });
        expect(parseInterval('FREQ=WEEKLY;BYDAY=MO,TH;COUNT=4')).toEqual({ freq: 'week', interval: 1, byDay: [0, 3], count: 4 });
        expect(parseInterval('FREQ=MONTHLY;INTERVAL=2;UNTIL=20270601T000000Z')).toEqual({ freq: 'month', interval: 2, until: '2027-06-01' });
        expect(parseInterval('every year on the last monday of may')).toBeNull();
        expect(parseInterval('')).toBeNull();
    });

    test('occurrences follow the rule', () => {
        // 2026-12-21 is a Monday.
        expect(occurrencesAfter({ freq: 'week', interval: 1, byDay: [0, 2] }, '2026-12-21', '2027-01-04'))
            .toEqual(['2026-12-23', '2026-12-28', '2026-12-30', '2027-01-04']);
        expect(occurrencesAfter({ freq: 'month', interval: 1 }, '2027-01-31', '2027-04-30')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30']);
        expect(occurrencesAfter({ freq: 'month', interval: 1, byNthDay: [{ n: -1, day: 4 }] }, '2026-12-01', '2027-02-28'))
            .toEqual(['2026-12-25', '2027-01-29', '2027-02-26']);
        expect(occurrencesAfter({ freq: 'day', interval: 3 }, '2026-12-20', '2026-12-30', 2)).toEqual(['2026-12-23', '2026-12-26']);
        expect(occurrencesAfter({ freq: 'week', interval: 2 }, '2026-12-21', '2027-01-31')).toEqual(['2027-01-04', '2027-01-18']);
        expect(occurrencesAfter({ freq: 'year', interval: 1 }, '2024-02-29', '2026-03-01')).toEqual(['2025-02-28', '2026-02-28']);
    });

    test('previews of recurring templates and iterative tasks, never before today', () => {
        const range = { from: '2026-12-01', to: '2027-01-10', today: '2026-12-20' };
        const tasks = [
            // Legacy recurrence: template + its generated instance on the 22nd.
            { uuid: 'tpl', status: 'recurring', recur: 'weekly', due: '20261208T120000Z' },
            { uuid: 'inst', status: 'pending', parent: 'tpl', due: '20261222T120000Z' },
            // Iterative: the series moves due forward; two of three times are left.
            { uuid: 'it', status: 'iterative', iter: 'weekly on thursday three times', iter_count: '1', due: '20261224T120000Z' },
            { uuid: 'odd', status: 'iterative', iter: 'every year on the last monday of may', due: '20261224T120000Z' },
        ];
        const previews = recurrencePreviews(tasks, range).map((entry) => `${entry.task.uuid} ${entry.date}`);
        expect(previews).toEqual(['tpl 2026-12-29', 'tpl 2027-01-05', 'it 2026-12-31', 'it 2027-01-07']);
    });
});
