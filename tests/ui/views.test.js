const { describe, expect, jest, test } = require('bun:test');
const fs = require('fs');
const path = require('path');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Task list: loading, sorting, rendering, search, grouping and view selection', () => {
    setupUiTest();

    test('mounts and loads initial tasks', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.tasks).toHaveLength(1);
        expect(Array.isArray(vm.taskGroups)).toBe(true);
        expect(document.body.textContent).toContain('Hello');
    });

    test('shows iterative tasks (Taskwarrior 3.6 iter:) in pending views and lets them be edited', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'Change sheets', status: 'iterative', iter: 'FREQ=MONTHLY', urgency: 15 },
            { uuid: 'uuid-2', description: 'Old', status: 'completed' },
        );

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectBuiltin('inbox');
        await settle(vm);

        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
        expect(vm.isTaskCardInteractive(vm.tasks[0])).toBe(true);
        expect(vm.taskRelationBadges(vm.tasks[0])).toContainEqual({ kind: 'recurring', label: 'Iterates FREQ=MONTHLY' });
        expect(document.querySelector('.task-card[data-task-uuid="uuid-1"]')).not.toBe(null);
    });

    test('search results of any status open the edit modal (no Delete for deleted tasks)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'Laundry done', status: 'completed' },
            { uuid: 'uuid-2', description: 'Laundry dropped', status: 'deleted' },
        );

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'Laundry';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await settle(vm);

        document.querySelector('.task-card[data-task-uuid="uuid-1"][role="button"]').click();
        await settle(vm);
        expect(vm.modal.open && vm.modal.type === 'edit' && vm.modal.taskId).toBe('uuid-1');
        expect(document.querySelector('.modal-task-actions .btn.danger')).not.toBe(null);

        vm.closeModal();
        await settle(vm);
        document.querySelector('.task-card[data-task-uuid="uuid-2"]').click();
        await settle(vm);
        expect(vm.modal.taskId).toBe('uuid-2');
        expect(document.querySelector('.modal-task-actions .btn.danger')).toBe(null);
    });

    test('treats last token as report and appends to export', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Urgent report', status: 'pending', urgency: 2, tags: ['urgent'] });

        backend.state.reports = ['newest'];

        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const body = init.body ? JSON.parse(String(init.body)) : {};
            if (Array.isArray(body.args)) {
                seen.push(body.args.join(' '));
            } else if (body.args) {
                seen.push(String(body.args));
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        // Simulate search selection (doesn't auto-load tasks).
        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending newest';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await settle(vm);

        expect(seen.some((args) => args.trim() === 'status:pending export newest')).toBe(true);
    });

    test('applies report.sort when export order is unstable', async () => {
        const backend = createMockBackend();
        backend.state.reports = ['prio'];

        // Return tasks in non-sorted order; UI should apply report.prio.sort
        // (Taskwarrior format, priority ordered by uda.priority.values H,M,L).
        backend.state.tasks = [
            { uuid: 'u1', description: 'Low', status: 'pending', urgency: 1, priority: 'L' },
            { uuid: 'u2', description: 'None', status: 'pending', urgency: 1 },
            { uuid: 'u3', description: 'High', status: 'pending', urgency: 1, priority: 'H' },
            { uuid: 'u4', description: 'Medium', status: 'pending', urgency: 1, priority: 'M' },
        ];

        backend.state.taskConfig['report.prio.sort'] = 'priority-,description+/';

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending prio';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await settle(vm);

        expect(vm.tasks.map((t) => t.description)).toEqual(['High', 'Medium', 'Low', 'None']);
    });

    test('defaults to urgency sorting when not using report', async () => {
        const backend = createMockBackend();
        backend.state.tasks = [
            { uuid: 'u1', description: 'Low', status: 'pending', urgency: 1 },
            { uuid: 'u2', description: 'High', status: 'pending', urgency: 3 },
        ];

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectedView = { type: 'search' };
        vm.lastSearch.term = 'status:pending';
        vm.lastSearch.pendingOnly = false;
        await vm.refreshCurrentPanel();
        await settle(vm);

        expect(vm.tasks.map((t) => t.description)).toEqual(['High', 'Low']);
    });

    test('ignores stale task responses after a newer search', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const taskResponse = (description) => ({
            ok: true,
            status: 200,
            async json() {
                return {
                    success: true,
                    output: JSON.stringify([{ uuid: description, description, status: 'pending', urgency: 1 }]),
                    error: '',
                };
            },
        });

        let resolveSlow;
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.includes('slow')) {
                return await new Promise((resolve) => {
                    resolveSlow = () => resolve(taskResponse('Slow result'));
                });
            }
            if (args.includes('fast')) return taskResponse('Fast result');
            return null;
        };

        vm.selectedView = { type: 'search' };
        vm.lastSearch = { term: 'slow', pendingOnly: false };
        const slowRequest = vm.refreshCurrentPanel();
        await settle(vm);

        vm.lastSearch = { term: 'fast', pendingOnly: false };
        await vm.refreshCurrentPanel();
        expect(vm.tasks.map((task) => task.description)).toEqual(['Fast result']);

        resolveSlow();
        await slowRequest;
        await settle(vm);
        expect(vm.tasks.map((task) => task.description)).toEqual(['Fast result']);
    });

    test('renders due, scheduled, and waiting dates in task list', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Dates',
            status: 'pending',
            urgency: 1.5,
            due: '2025-01-03',
            scheduled: '2025-01-04',
            wait: '2099-01-05',
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const card = document.querySelector('.task-card');
        expect(card).toBeTruthy();

        const dueEl = card.querySelector('.meta.meta-due');
        expect(dueEl).toBeTruthy();
        expect(dueEl.textContent).toContain('03.01.2025');

        const scheduledEl = card.querySelector('.meta.meta-scheduled');
        expect(scheduledEl).toBeTruthy();
        expect(scheduledEl.textContent).toContain('04.01.2025');

        const waitEl = card.querySelector('.meta.meta-wait');
        expect(waitEl).toBeTruthy();
        expect(waitEl.textContent).toContain('05.01.2099');
    });

    test('hides urgency chip on mobile widths', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const urgencyEl = document.querySelector('.task-card .urgency');
        expect(urgencyEl).toBeTruthy();

        const stylesPath = path.join(__dirname, '..', '..', 'public', 'styles.css');
        const styles = fs.readFileSync(stylesPath, 'utf8');

        expect(styles).toMatch(/@media \(max-width: 768px\)[\s\S]*?\.urgency\s*\{[\s\S]*?display:\s*none;/);
    });

    test('task card date chips and priority expose their type', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1', description: 'Dated', status: 'pending', urgency: 1, priority: 'H',
            due: '20261211T100000Z', scheduled: '20261210T100000Z', wait: '20991209T100000Z',
        });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const card = document.querySelector('.task-card');
        expect(card.querySelector('.meta-due').textContent).toMatch(/due\s+\S/);
        expect(card.querySelector('.meta-due').getAttribute('title')).toMatch(/^Due \S/);
        expect(card.querySelector('.meta-scheduled').textContent).toContain('sched');
        expect(card.querySelector('.meta-scheduled').getAttribute('title')).toMatch(/^Scheduled \S/);
        expect(card.querySelector('.meta-wait').textContent).toContain('wait');
        expect(card.querySelector('.meta-wait').getAttribute('title')).toMatch(/^Wait \S/);
        expect(card.querySelector('.meta-priority').getAttribute('aria-label')).toBe('Priority H');
    });

    test('recurrence and loaded dependency badges appear on regular, grouped and planner cards', async () => {
        const backend = createMockBackend();
        const blocker = '00000000-0000-0000-0000-000000000001';
        const completed = '00000000-0000-0000-0000-000000000002';
        const missing = '00000000-0000-0000-0000-000000000003';
        backend.state.tasks.push(
            { uuid: blocker, description: 'Blocker', status: 'pending', urgency: 1 },
            { uuid: completed, description: 'Finished', status: 'completed', urgency: 1 },
            { uuid: 'uuid-9', description: 'Weekly', status: 'pending', urgency: 2, recur: 'weekly', parent: missing, depends: [blocker, completed, missing] },
            { uuid: 'uuid-8', description: 'Recurring instance', status: 'pending', parent: missing },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const checkBadges = (selector) => {
            const badges = [...document.querySelectorAll(`${selector} .task-relation-badge`)];
            const names = new Set(badges.map((el) => el.getAttribute('aria-label')));
            expect(names).toEqual(new Set(['Recurs weekly', 'Blocked by 1 task', 'Blocks 1 task', 'Recurring task instance']));
            for (const badge of badges) expect(badge.title).toBe(badge.getAttribute('aria-label'));
        };

        checkBadges('.task-list');
        await vm.updateGroupBy('project');
        await settle(vm);
        checkBadges('.task-list-grouped');
        vm.selectPlanner();
        await settle(vm);
        checkBadges('.planner-card');
    });

    test('searches pending-only and includes completed', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'findme', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'findme done', status: 'completed', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectSearch();
        await settle(vm);
        expect(vm.modal.open).toBe(false);
        expect(vm.tasks).toEqual([]);
        expect(vm.emptyMessage).toBe('Type to search tasks.');
        expect(document.activeElement === vm.$refs.searchInput).toBe(true);

        // Typing filters the list after a short debounce.
        vm.searchQuery = 'findme';
        await settle(vm);
        expect(vm.tasks).toEqual([]);
        jest.advanceTimersByTime(300);
        await settle(vm);
        expect(vm.selectedView.type).toBe('search');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
        expect(window.location.search).toContain('q=findme');

        // The toggle sits with the other buttons above the list.
        const pendingToggle = document.querySelector('.tasks-controls .search-pending-toggle');
        expect(pendingToggle.textContent.trim()).toBe('Pending only');
        pendingToggle.click();
        await settle(vm);
        expect(vm.searchPendingOnly).toBe(false);
        expect(pendingToggle.textContent.trim()).toBe('All tasks');
        expect(pendingToggle.getAttribute('aria-pressed')).toBe('false');
        jest.advanceTimersByTime(1);
        await settle(vm);
        expect(vm.tasks.map((t) => t.uuid).sort()).toEqual(['uuid-1', 'uuid-2']);
        expect(window.location.search).toContain('all=1');
    });

    test('live search reports a failing filter inline instead of a toast', async () => {
        const backend = createMockBackend();
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = taskArgsText(init.body ? JSON.parse(String(init.body)) : {});
            if (!args.includes('broken')) return null;
            return { ok: false, status: 500, async json() { return { success: false, error: 'Mismatched parentheses' }; } };
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectSearch();
        await settle(vm);
        vm.searchQuery = '( broken';
        await vm.runLiveSearch();
        await settle(vm);
        expect(vm.emptyMessage).toContain('Mismatched parentheses');
        expect(vm.toast.text || '').not.toContain('Mismatched');
    });

    test('shows grouping and multi-select controls for search results', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'findme', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectSearch();
        await settle(vm);
        vm.searchQuery = 'findme';
        await vm.runLiveSearch();
        await settle(vm);

        const multiSelect = document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]');
        expect(multiSelect).toBeTruthy();
        expect(document.querySelector('.tasks-controls .control-btn[aria-haspopup="listbox"]')).toBeTruthy();

        multiSelect.click();
        await settle(vm);
        expect(vm.multiSelectMode).toBe(true);
    });

    test('view selection ignores unknown builtins and falls back to a visible one', async () => {
        const backend = createMockBackend();
        backend.state.builtinFilters.next.visible = false;
        backend.state.filters.push({ id: 1, name: 'Mine', filter: 'project:A', order: 0 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectBuiltin('nope');
        vm.applyRestoredSelectedView({ type: 'builtin', key: 'nope' });
        expect(vm.selectedView.key).not.toBe('nope');

        global.confirm = jest.fn(() => true);
        vm.selectCustomFilter({ id: 1 });
        await vm.deleteFilterById(1);
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'today' });
    });

    test('groups tasks by project and persists per view', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 10, project: 'Home' });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 9, project: 'Work' });
        backend.state.tasks.push({ uuid: 'uuid-3', description: 'No project', status: 'pending', urgency: 8 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        // Default view: Next
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });
        expect(vm.currentGroupBy).toBe(null);

        // Set Group by Project for Next
        await vm.updateGroupBy('project');
        await settle(vm);

        expect(vm.currentGroupBy).toBe('project');
        expect(backend.state.builtinFilters.next.group_by).toBe('project');
        expect(vm.taskGroups.map((g) => g.name)).toEqual(['(No Project)', 'Home', 'Work']);
        expect(document.body.textContent).toContain('Home');
        expect(document.body.textContent).toContain('Work');

        // Switch view, then back: grouping should restore from backend
        vm.selectBuiltin('all');
        await settle(vm);
        expect(vm.currentGroupBy).toBe(null);

        vm.selectBuiltin('next');
        await settle(vm);
        expect(vm.currentGroupBy).toBe('project');

        await vm.resetGroupSettings();
        await settle(vm);
        expect(vm.currentGroupBy).toBe(null);
        expect(backend.state.builtinFilters.next.group_by).toBe(null);
    });

    test('persists selected view to URL (builtin/filter/search)', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({ id: 10, name: 'Home', filter: 'project:Home status:pending', order: 0 });

        const replaceSpy = jest.spyOn(window.history, 'replaceState');

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectBuiltin('all');
        await settle(vm);
        expect(replaceSpy).toHaveBeenCalled();
        expect(window.location.search).toContain('viewType=builtin');
        expect(window.location.search).toContain('viewKey=all');

        vm.selectCustomFilter(vm.filters[0]);
        await settle(vm);
        expect(window.location.search).toContain('viewType=filter');
        expect(window.location.search).toContain('filterId=10');

        vm.selectSearch();
        await settle(vm);
        expect(window.location.search).toContain('viewType=search');
    });

    test('restores selected view from URL on mount', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Pending', status: 'pending', urgency: 10 });
        backend.state.filters.push({ id: 10, name: 'Home', filter: 'status:pending', order: 0 });

        window.history.replaceState({}, '', 'http://localhost/?viewType=filter&filterId=10');

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.selectedView).toEqual({ type: 'filter', id: 10 });
        expect(vm.currentTitle).toBe('Home');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
    });

    test('refreshing after an action keeps the list rendered so it does not scroll to the top', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        expect(vm.tasks).toHaveLength(2);

        const seen = [];
        const refresh = vm.refreshCurrentPanel();
        seen.push(vm.tasks.length, vm.emptyMessage);
        await refresh;
        expect(seen).toEqual([2, '']);
        expect(vm.tasks).toHaveLength(2);
    });

    test('completed view groups by completion day and shows counts', async () => {
        const backend = createMockBackend();
        const stamp = (daysAgo, hour = 10) => {
            const date = new Date();
            date.setDate(date.getDate() - daysAgo);
            date.setHours(hour, 0, 0, 0);
            return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        };
        backend.state.tasks.push(
            { uuid: 'c1', description: 'Done today', status: 'completed', end: stamp(0) },
            { uuid: 'c2', description: 'Done today too', status: 'completed', end: stamp(0, 8) },
            { uuid: 'c3', description: 'Done yesterday', status: 'completed', end: stamp(1) },
            { uuid: 'c4', description: 'Done long ago', status: 'completed', end: stamp(20) },
            { uuid: 'p1', description: 'Still open', status: 'pending', urgency: 1 },
        );
        const seen = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(taskArgsText(JSON.parse(String(init.body))));
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectCompleted();
        await settle(vm);
        expect(seen).toContain('status:completed end.after:today-30d export');
        expect(vm.currentTitle).toBe('Completed');
        expect(window.location.search).toContain('viewType=completed');
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['c1', 'c2', 'c3', 'c4']);
        expect(vm.taskGroups.map((group) => group.name).slice(0, 2)).toEqual(['Today', 'Yesterday']);
        expect(vm.completedStats.today).toBe(2);
        expect(vm.completedStats.total).toBe(4);
        expect(vm.completedStats.days).toHaveLength(14);
        expect(vm.completedStats.days.at(-1)).toMatchObject({ count: 2, isToday: true });

        const tiles = Array.from(document.querySelectorAll('.stat-tile')).map((tile) => Array.from(tile.children).map((child) => child.textContent).join(' '));
        expect(tiles[0]).toBe('2 Today');
        expect(tiles[2]).toBe('4 Last 30 days');
        expect(document.querySelectorAll('.completed-bar-col')).toHaveLength(14);
        expect(document.querySelectorAll('.task-group-header')[0].textContent).toBe('Today');
        expect(document.querySelector('.tasks-controls [aria-haspopup="listbox"]')).toBeNull();

        // Marking pending again works from the Completed view.
        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: false } });
        await settle(vm);
        expect(backend.state.tasks.find((t) => t.uuid === 'c1').status).toBe('pending');
        expect(vm.tasks.map((task) => task.uuid)).not.toContain('c1');
    });

    test('dragging a list task to a nested sidebar project changes only its project', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'move', description: 'Mow', status: 'pending', project: 'Work' },
            { uuid: 'stay', description: 'Water', status: 'pending', project: 'Home.Garden' },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectProject('Work');
        await settle(vm);
        document.querySelector('[aria-label="Expand Home"]')?.click();
        await settle(vm);
        const card = document.querySelector('.task-card[data-task-uuid="move"]');
        const target = document.querySelector('.project-item[title="Home.Garden"]');
        expect(card.draggable).toBe(true);
        const drag = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }));
        drag(target, 'drop');
        await settle(vm);
        expect(backend.state.tasks[0].project).toBe('Work');
        drag(card, 'dragstart');
        expect(drag(target, 'dragover')).toBe(false);
        drag(target, 'drop');
        await settle(vm);
        expect(backend.state.tasks[0]).toMatchObject({ description: 'Mow', project: 'Home.Garden' });
        expect(vm.tasks).toHaveLength(0);
        jest.advanceTimersByTime(500);
        await settle(vm);
        expect(target.querySelector('.nav-count').textContent).toBe('2');
    });

    test('project tree shows counts, expands, opens a project view and follows changes', async () => {
        window.localStorage.clear();
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'g1', description: 'Mow', status: 'pending', urgency: 2, project: 'Home.Garden' },
            { uuid: 'g2', description: 'Water', status: 'pending', urgency: 1, project: 'Home.Garden' },
            { uuid: 'h1', description: 'Clean', status: 'pending', urgency: 3, project: 'Home' },
            { uuid: 'w1', description: 'Report', status: 'pending', urgency: 1, project: 'Work' },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const rows = () => Array.from(document.querySelectorAll('#project-tree .project-item'))
            .map((btn) => `${btn.querySelector('.nav-label').textContent}:${btn.querySelector('.nav-count').textContent}`);
        expect(rows()).toEqual(['Home:3', 'Work:1']);

        document.querySelector('#project-tree button[aria-label="Expand Home"]').click();
        await settle(vm);
        expect(rows()).toEqual(['Home:3', 'Garden:2', 'Work:1']);
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.projects')).expanded).toEqual(['Home']);

        Array.from(document.querySelectorAll('#project-tree .project-item')).find((btn) => btn.title === 'Home.Garden').click();
        await settle(vm);
        expect(vm.selectedView).toEqual({ type: 'project', project: 'Home.Garden' });
        expect(vm.currentTitle).toBe('Home.Garden');
        expect(vm.currentGroupBy).toBe('project');
        expect(vm.taskGroups.map((group) => group.name)).toEqual(['Home.Garden']);

        await vm.resetGroupSettings();
        await settle(vm);
        expect(vm.currentGroupBy).toBeNull();
        document.querySelector('#project-tree .project-item.active').click();
        await settle(vm);
        expect(vm.currentGroupBy).toBe('project');
        expect(window.location.search).toContain('viewType=project');
        expect(window.location.search).toContain('project=Home.Garden');
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['g1', 'g2']);
        expect(document.querySelector('#project-tree .project-item.active').title).toBe('Home.Garden');

        // New tasks from a project view default to that project.
        vm.openAddTask();
        expect(vm.modal.project).toBe('Home.Garden');
        vm.closeModal();

        // Completing updates the counts after the debounced refresh.
        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        jest.advanceTimersByTime(500);
        await settle(vm);
        expect(rows()).toEqual(['Home:2', 'Garden:1', 'Work:1']);

        // Collapsing the section is remembered; hiding it in settings removes it.
        document.querySelector('.nav-section-toggle[aria-controls="project-tree"]').click();
        await settle(vm);
        expect(document.querySelector('#project-tree')).toBeNull();
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.projects')).open).toBe(false);
        vm.applyAppSettings({ ...backend.state.settings, nav_projects: false });
        await settle(vm);
        expect(document.querySelector('.nav-section-toggle[aria-controls="project-tree"]')).toBeNull();
        expect(vm.selectedView.type).toBe('builtin');
    });

    test('restores a project view from the URL', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'w1', description: 'Report', status: 'pending', urgency: 1, project: 'Work' },
            { uuid: 'h1', description: 'Clean', status: 'pending', urgency: 1, project: 'Home' },
        );
        window.history.replaceState({}, '', 'http://localhost/?viewType=project&project=Work');
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        expect(vm.selectedView).toEqual({ type: 'project', project: 'Work' });
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['w1']);
    });
});
