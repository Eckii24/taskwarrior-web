const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest } = require('./helpers.js');

describe('Task colors from the taskrc', () => {
    setupUiTest();

    test('applies taskrc colors to due/scheduled tasks', async () => {
        // This test relies on Taskwarrior-style color rules like `color.due.today`.
        // With Jest fake timers, we must set the system time so "today" is stable.
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = [
            '# taskrc',
            'color.pending=white',
            'color.due.today=bold red',
            'color.scheduled.today=yellow on blue',
            '',
        ].join('\n');

        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Due task',
            status: 'pending',
            urgency: 1.5,
            due: '20250103T000000Z',
        });

        backend.state.tasks.push({
            uuid: 'uuid-2',
            description: 'Scheduled task',
            status: 'pending',
            urgency: 1.5,
            scheduled: '20250103T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const cards = Array.from(document.querySelectorAll('.task-card'));
        expect(cards).toHaveLength(2);

        const dueText = cards.find((card) => card.textContent.includes('Due task'));
        expect(dueText).toBeTruthy();

        const dueDesc = dueText.querySelector('.task-desc-text');
        expect(dueDesc).toBeTruthy();
        expect(dueDesc.style.color).toBe('rgb(255, 0, 0)');
        expect(dueDesc.style.fontWeight).toBe('bold');

        const scheduledCard = cards.find((card) => card.textContent.includes('Scheduled task'));
        expect(scheduledCard).toBeTruthy();
        expect(scheduledCard.style.backgroundColor).toBe('rgb(0, 0, 255)');

        const scheduledDesc = scheduledCard.querySelector('.task-desc-text');
        expect(scheduledDesc.style.color).toBe('rgb(255, 255, 0)');
    });

    test('applies rule.precedence.color from the Taskwarrior config', async () => {
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = 'color.due.today=bold red\ncolor.scheduled=yellow on blue\n';
        backend.state.taskConfig['rule.precedence.color'] = 'due.today,scheduled';
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Due and scheduled',
            status: 'pending',
            urgency: 1.5,
            due: '20250103T000000Z',
            scheduled: '20250102T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.taskrcColorPrecedence).toBe('due.today,scheduled');
        const card = document.querySelector('.task-card');
        expect(card.querySelector('.task-desc-text').style.color).toBe('rgb(255, 0, 0)');
        expect(card.style.backgroundColor).toBe('');

        // Without a configured value Taskwarrior's default applies: scheduled before due.today.
        backend.state.taskConfig['rule.precedence.color'] = '';
        await vm.loadColorPrecedence();
        await settle(vm);
        expect(card.querySelector('.task-desc-text').style.color).toBe('rgb(255, 255, 0)');
        expect(card.style.backgroundColor).toBe('rgb(0, 0, 255)');
    });

    test('keeps taskrc-based colors after refresh with updated task data', async () => {
        jest.setSystemTime(new Date('2025-01-03T12:00:00Z'));

        const backend = createMockBackend();
        backend.state.taskrc = [
            '# taskrc',
            'color.pending=white',
            'color.due.today=bold red',
            'color.scheduled.today=yellow on blue',
            '',
        ].join('\n');

        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Becomes due today',
            status: 'pending',
            urgency: 1.5,
        });

        backend.state.tasks.push({
            uuid: 'uuid-2',
            description: 'Scheduled today stays colored',
            status: 'pending',
            urgency: 1.5,
            scheduled: '20250103T000000Z',
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const scheduledCardBefore = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Scheduled today stays colored'));
        expect(scheduledCardBefore).toBeTruthy();
        expect(scheduledCardBefore.style.backgroundColor).toBe('rgb(0, 0, 255)');

        // Simulate that the backend now exports the task with a due date set to today.
        const updated = backend.state.tasks.find((task) => task.uuid === 'uuid-1');
        updated.due = '20250103T000000Z';

        await vm.refreshCurrentPanel();
        await settle(vm);

        const becomesDueCard = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Becomes due today'));
        expect(becomesDueCard).toBeTruthy();
        const becomesDueDesc = becomesDueCard.querySelector('.task-desc-text');
        expect(becomesDueDesc.style.color).toBe('rgb(255, 0, 0)');
        expect(becomesDueDesc.style.fontWeight).toBe('bold');

        const scheduledCardAfter = Array.from(document.querySelectorAll('.task-card'))
            .find((card) => card.textContent.includes('Scheduled today stays colored'));
        expect(scheduledCardAfter).toBeTruthy();
        expect(scheduledCardAfter.style.backgroundColor).toBe('rgb(0, 0, 255)');
    });

    test('keeps taskrc colors when reloading the taskrc fails', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'color.pending=red\n';

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.loadTaskrc();
        await settle(vm);
        expect(vm.taskrcColorRules.pending).toBeDefined();

        backend.state.beforeFetch = async ({ pathname }) => {
            if (pathname === '/api/taskrc') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'disk error';
                    },
                };
            }
            return null;
        };

        await vm.loadTaskrc();
        await settle(vm);
        expect(vm.taskrcColorRules.pending).toBeDefined();
        expect(vm.taskrcColorRules.pending.color).toBe('#ff0000');
        expect(vm.toast.text).toContain('disk error');
    });

    describe('TaskWarrior color support', () => {
        test('parses color rules from taskrc and applies them to tasks', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `
# TaskWarrior color configuration
color.pending=blue
color.priority.H=bold red
color.project.Work=yellow on gray5
color.tag.urgent=underline red
            `.trim();

            backend.state.tasks.push(
                { uuid: 'uuid-1', description: 'Pending task', status: 'pending', urgency: 1.0 },
                { uuid: 'uuid-2', description: 'High priority', status: 'pending', priority: 'H', urgency: 2.0 },
                { uuid: 'uuid-3', description: 'Work project', status: 'pending', project: 'Work', urgency: 1.5 },
                { uuid: 'uuid-4', description: 'Urgent task', status: 'pending', tags: ['urgent'], urgency: 3.0 }
            );

            const { vm } = mountWithBackend(backend);
            await settle(vm);

            // Load taskrc to parse colors
            await vm.loadTaskrc();
            await settle(vm);

            // Check that color rules are parsed
            expect(vm.taskrcColorRules).toBeDefined();
            expect(vm.taskrcColorRules.pending).toBeDefined();
            expect(vm.taskrcColorRules.pending.color).toBe('#0000ff');

            // Check that color styles are applied correctly
            const pendingTask = { status: 'pending' };
            const style1 = vm.getTaskColorStyle(pendingTask);
            expect(style1.color).toBe('#0000ff');

            const highPriorityTask = { status: 'pending', priority: 'H' };
            const style2 = vm.getTaskColorStyle(highPriorityTask);
            expect(style2.color).toBe('#ff0000');
            expect(style2.fontWeight).toBe('bold');

            const workTask = { status: 'pending', project: 'Work' };
            const style3 = vm.getTaskColorStyle(workTask);
            expect(style3.color).toBe('#ffff00');
            expect(style3.backgroundColor).toMatch(/^#/);

            const urgentTask = { status: 'pending', tags: ['urgent'] };
            const style4 = vm.getTaskColorStyle(urgentTask);
            expect(style4.color).toBe('#ff0000');
            expect(style4.textDecoration).toBe('underline');
        });

        test('handles taskrc without color config gracefully', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `
# TaskWarrior configuration
data.location=/home/user/.task
            `.trim();

            backend.state.tasks.push(
                { uuid: 'uuid-1', description: 'Task without colors', status: 'pending', urgency: 1.0 }
            );

            const { vm } = mountWithBackend(backend);
            await settle(vm);

            // Load taskrc
            await vm.loadTaskrc();
            await settle(vm);

            // Check that no color rules are parsed
            expect(vm.taskrcColorRules).toEqual({});

            // Check that getTaskColorStyle returns empty object
            const task = { status: 'pending' };
            const style = vm.getTaskColorStyle(task);
            expect(style).toEqual({});
        });

        test('re-parses colors after saving taskrc', async () => {
            const backend = createMockBackend();
            backend.state.taskrc = `# No colors`;

            const { vm } = mountWithBackend(backend);
            await settle(vm);

            // Load taskrc
            await vm.loadTaskrc();
            await settle(vm);
            expect(vm.taskrcColorRules).toEqual({});

            // Update taskrc with colors
            vm.taskrcText = `color.pending=red`;
            await vm.saveTaskrc();
            await settle(vm);

            // Check that colors are now parsed
            expect(vm.taskrcColorRules.pending).toBeDefined();
            expect(vm.taskrcColorRules.pending.color).toBe('#ff0000');
        });
    });
});
