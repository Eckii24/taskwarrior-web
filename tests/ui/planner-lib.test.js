const { describe, expect, test } = require('bun:test');
const { addDays, backlogGroups, formatMinutes, isWeekend, parseDurationMinutes, plannerRange, projectFilterOf, sortBacklog, withProjectFilter } = require('../../public/js/lib/planner.js');

describe('planner helpers', () => {
    test('plannerRange covers the week from Monday or a range from today, paged by offset', () => {
        // 2026-12-12 is a Saturday.
        expect(plannerRange({ start: 'monday', days: 7, today: '2026-12-12' })).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']);
        // On a weekend the Mon..Fri week is over: show the coming one.
        expect(plannerRange({ start: 'monday', days: 5, today: '2026-12-12' })).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
        expect(plannerRange({ start: 'monday', days: 5, offset: 1, today: '2026-12-13' })[0]).toBe('2026-12-21');
        expect(plannerRange({ start: 'monday', days: 5, offset: -1, today: '2026-12-12' })[0]).toBe('2026-12-07');
        expect(plannerRange({ start: 'monday', days: 5, today: '2026-12-11' })[0]).toBe('2026-12-07');
        expect(plannerRange({ start: 'monday', days: 5, today: '2026-12-07' })[0]).toBe('2026-12-07');
        expect(plannerRange({ start: 'today', days: 5, today: '2026-12-12' })).toEqual(['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16']);
        expect(plannerRange({ start: 'today', days: 5, offset: -1, today: '2026-12-12' })[0]).toBe('2026-12-07');
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(isWeekend('2026-12-12')).toBe(true);
        expect(isWeekend('2026-12-14')).toBe(false);
    });

    test('parses Taskwarrior durations and formats minute totals', () => {
        expect(parseDurationMinutes('PT1H30M')).toBe(90);
        expect(parseDurationMinutes('PT45M')).toBe(45);
        expect(parseDurationMinutes('P1D')).toBe(480);
        expect(parseDurationMinutes('2h')).toBe(120);
        expect(parseDurationMinutes('90min')).toBe(90);
        expect(parseDurationMinutes('')).toBe(0);
        expect(parseDurationMinutes('soon')).toBe(0);
        expect(parseDurationMinutes('P')).toBe(0);
        expect(formatMinutes(45)).toBe('45m');
        expect(formatMinutes(120)).toBe('2h');
        expect(formatMinutes(210)).toBe('3h 30m');
    });

    test('project filter tokens of the backlog filter', () => {
        expect(projectFilterOf('+phone project:Home.Garden water')).toBe('Home.Garden');
        expect(projectFilterOf('pro:Work')).toBe('Work');
        expect(projectFilterOf('+phone')).toBe('');
        expect(withProjectFilter('+phone pro:Work water', 'Home')).toBe('project:Home +phone water');
        expect(withProjectFilter('project:Home +phone', '')).toBe('+phone');
        expect(withProjectFilter('', 'Home')).toBe('project:Home');
    });

    test('groups the backlog by project, tasks without one last', () => {
        const groups = backlogGroups([
            { uuid: 'a' }, { uuid: 'b', project: 'Work' }, { uuid: 'c', project: 'Home' }, { uuid: 'd', project: 'Work' },
        ]);
        expect(groups.map((group) => [group.label, group.tasks.map((task) => task.uuid)]))
            .toEqual([['Work', ['b', 'd']], ['Home', ['c']], ['No project', ['a']]]);
    });

    test('sorts the backlog', () => {
        const tasks = [
            { uuid: 'a', description: 'Write report', project: 'Work.Reporting', tags: ['office'], urgency: 2, due: '20261220T000000Z' },
            { uuid: 'b', description: 'Water plants', project: 'Home.Garden', urgency: 5 },
            { uuid: 'c', description: 'Call bank', tags: ['phone'], urgency: 1, due: '20261214T000000Z' },
        ];
        const ids = (list) => list.map((task) => task.uuid);
        const urgency = (task) => task.urgency;
        expect(ids(sortBacklog(tasks, 'urgency', urgency))).toEqual(['b', 'a', 'c']);
        expect(ids(sortBacklog(tasks, 'due', urgency))).toEqual(['c', 'a', 'b']);
        expect(ids(sortBacklog(tasks, 'project', urgency))).toEqual(['b', 'a', 'c']);
    });
});
