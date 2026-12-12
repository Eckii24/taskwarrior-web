const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest } = require('./helpers.js');

describe('TaskQueryService and pure helpers', () => {
    setupUiTest();

    test('formatDate handles date-only, local and zulu timestamps', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        function pad2(value) {
            return String(value).padStart(2, '0');
        }

        function formatExpectedZulu(taskwarriorZulu) {
            const match = String(taskwarriorZulu || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
            if (!match) throw new Error(`Invalid zulu timestamp: ${taskwarriorZulu}`);

            const [, y, mon, d, h, min, s] = match;
            const date = new Date(`${y}-${mon}-${d}T${h}:${min}:${s}Z`);

            const dateText = `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
            const hour = date.getHours();
            const minute = date.getMinutes();

            if ((hour === 0 && minute === 0) || (hour === 23 && minute === 59)) {
                return dateText;
            }

            return `${dateText} ${pad2(hour)}:${pad2(minute)}`;
        }

        // Date-only
        expect(vm.formatDate('20251224')).toBe('24.12.2025');

        // Expired wait dates are hidden in task cards.
        expect(vm.isFutureDate('20200101T000000Z')).toBe(false);
        expect(vm.isFutureDate('29990101T000000Z')).toBe(true);
        expect(vm.isFutureDate('')).toBe(false);

        // Local timestamps keep their wall-clock time.
        expect(vm.formatDate('20251224T235900')).toBe('24.12.2025');
        expect(vm.formatDate('20251224T010500')).toBe('24.12.2025 01:05');

        // Zulu timestamps are converted to the runtime's local timezone.
        // Note: some CI images don't ship full tzdata, so `process.env.TZ`
        // may silently fall back to UTC.
        expect(vm.formatDate('20250102T003000Z')).toBe(formatExpectedZulu('20250102T003000Z'));

        // Midnight Zulu timestamps are often used as date-only placeholders.
        // These should stay date-only regardless of the runtime TZ.
        expect(vm.formatDate('20251231T000000Z')).toBe('31.12.2025');

        // Placeholder times are hidden even after conversion.
        expect(vm.formatDate('20250102T225900Z')).toBe(formatExpectedZulu('20250102T225900Z'));
    });

    test('TaskQueryService groups UDAs using configured order', async () => {
        const backend = createMockBackend();
        backend.state.taskConfig['uda.team.values'] = 'Bravo, Alpha';

        const { TaskwarriorWeb } = mountWithBackend(backend);

        const apiClient = new TaskwarriorWeb.TaskApiClient('/api', backend.fetchImpl);
        const queryService = new TaskwarriorWeb.TaskQueryService(apiClient);

        const tasks = [
            { uuid: '1', status: 'pending', urgency: 3, team: 'Charlie' },
            { uuid: '2', status: 'pending', urgency: 2, team: 'Alpha' },
            { uuid: '3', status: 'pending', urgency: 1, team: 'Bravo' },
        ];

        const groups = await queryService.groupTasks(tasks, 'team');
        expect(groups.map((g) => g.name)).toEqual(['Bravo', 'Alpha', 'Charlie']);

        // Verify caching (second call should not hit backend for _get again).
        const execSpy = jest.spyOn(apiClient, 'execute');
        const groups2 = await queryService.groupTasks(tasks, 'team');
        expect(groups2.map((g) => g.name)).toEqual(['Bravo', 'Alpha', 'Charlie']);
        expect(execSpy).not.toHaveBeenCalled();
        execSpy.mockRestore();
    });

    test('TaskQueryService does not cache failed report/config lookups', async () => {
        const backend = createMockBackend();
        backend.state.taskConfig['uda.team.values'] = 'B,A';
        const TaskwarriorWeb = require('../../public/js/index.js');
        const apiClient = new TaskwarriorWeb.TaskApiClient('/api', backend.fetchImpl);
        const queryService = new TaskwarriorWeb.TaskQueryService(apiClient);

        const reportsSpy = jest.spyOn(apiClient, 'getReports')
            .mockImplementationOnce(async () => ({ success: false, error: 'busy' }))
            .mockImplementationOnce(async () => { throw new Error('offline'); });
        expect((await queryService.getReportNamesCached()).size).toBe(0);
        expect((await queryService.getReportNamesCached()).size).toBe(0);
        expect(Array.from(await queryService.getReportNamesCached())).toEqual(['next', 'today', 'all']);
        reportsSpy.mockRestore();

        const execSpy = jest.spyOn(apiClient, 'execute')
            .mockImplementationOnce(async () => ({ success: false, error: 'busy' }));
        expect(await queryService.getGroupOrderForField('team')).toBe(null);
        execSpy.mockRestore();
        expect(await queryService.getGroupOrderForField('team')).toEqual(['B', 'A']);
    });

    test('sorts by Taskwarrior report.X.sort specs', () => {
        const { sortTasksByReportSort } = require('../../public/js/index.js');
        const tasks = [
            { description: 'a', urgency: 1, due: '20250102T000000Z', project: 'B' },
            { description: 'b', urgency: 5 },
            { description: 'c', urgency: 1, due: '20250101T000000Z', project: 'A' },
            { description: 'd', urgency: 1, due: '20250102T000000Z', project: 'A' },
        ];
        const names = (list) => list.map((task) => task.description);

        expect(names(sortTasksByReportSort(tasks, 'urgency-,due+,project+/'))).toEqual(['b', 'c', 'd', 'a']);
        expect(names(sortTasksByReportSort(tasks, 'urgency descending, project ascending'))).toEqual(['b', 'c', 'd', 'a']);

        const prio = [{ description: 'L', priority: 'L' }, { description: 'none' }, { description: 'H', priority: 'H' }];
        const order = { priority: ['H', 'M', 'L'] };
        expect(names(sortTasksByReportSort(prio, 'priority-', order))).toEqual(['H', 'L', 'none']);
        expect(names(sortTasksByReportSort(prio, 'priority+', order))).toEqual(['none', 'L', 'H']);
    });

    test('derives add-task defaults only from unambiguous filter terms', () => {
        const { getAddTaskDefaultsFromQuery } = require('../../public/js/index.js');
        const empty = { project: '', tags: '', priority: '', due: '', scheduled: '', wait: '', until: '' };

        expect(getAddTaskDefaultsFromQuery("status:pending '(due.before:tomorrow or scheduled.before:tomorrow)'")).toEqual(empty);
        expect(getAddTaskDefaultsFromQuery('status:pending (due:today or due:tomorrow)')).toEqual(empty);
        expect(getAddTaskDefaultsFromQuery('project:Work +OVERDUE +home due.before:eow priority:H'))
            .toEqual({ ...empty, project: 'Work', tags: 'home', priority: 'H' });
        expect(getAddTaskDefaultsFromQuery("not project:Work project:'Home Office' scheduled:today"))
            .toEqual({ ...empty, scheduled: 'today' });
    });

    test('completion token ignores apostrophes inside words', () => {
        const { getTokenAtCursor } = require('../../public/js/index.js');
        expect(getTokenAtCursor("Call Bob's pro", 14)).toEqual({ token: 'pro', start: 11, end: 14 });
        expect(getTokenAtCursor("note 'abc' +wo", 14)).toEqual({ token: '+wo', start: 11, end: 14 });
        expect(getTokenAtCursor('Say "it\'s pro', 13).token).toBe('');
    });

    test('splits CLI task input and escapes command args safely', () => {
        const { splitTaskArgs, sanitizeTaskCommandArg } = require('../../public/js/index.js');
        expect(splitTaskArgs('Buy "milk and eggs" C:\\tmp Bob\'s project:x')).toEqual(['Buy', 'milk and eggs', 'C:\\tmp', "Bob's", 'project:x']);
        expect(splitTaskArgs('Buy 12" monitor +tech')).toEqual(['Buy', '12"', 'monitor', '+tech']);
        expect(sanitizeTaskCommandArg("a\\b'c")).toBe("'a\\\\b\\'c'");
    });
});
