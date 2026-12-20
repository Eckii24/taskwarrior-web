const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Custom and built-in filters', () => {
    setupUiTest();

    test('settings page reorders saved filters with up/down buttons, the sidebar has no handles', async () => {
        const backend = createMockBackend();
        backend.state.filters.push(
            { id: 1, name: 'Home', filter: 'project:Home', order: 0, icon: '🏠' },
            { id: 2, name: 'Work', filter: 'project:Work', order: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        // Sidebar: plain rows with the same icon, no emoji and no drag handle.
        expect(document.querySelectorAll('.filter-row .drag-handle, .filter-row [draggable="true"]')).toHaveLength(0);
        expect(document.querySelector('.sidebar').textContent).not.toContain('🏠');
        expect(document.querySelectorAll('#filter-list .filter-item .nav-icon')).toHaveLength(0);
        expect(Array.from(document.querySelectorAll('#filter-list .filter-item')).map((el) => el.textContent.trim())).toEqual(['Home', 'Work']);

        vm.openSettings();
        await settle(vm);
        const button = (label) => document.querySelector(`.settings-view button[aria-label="${label}"]`);
        expect(button('Move Home up').disabled).toBe(true);
        expect(button('Move Work down').disabled).toBe(true);

        button('Move Work up').focus();
        button('Move Work up').click();
        await settle(vm);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(backend.state.filters.slice().sort((a, b) => a.order - b.order).map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(Array.from(document.querySelectorAll('#filter-list .filter-item')).map((el) => el.textContent.trim())).toEqual(['Work', 'Home']);
        // "Up" is now disabled for Work: focus moves to its other button.
        expect(document.activeElement).toBe(button('Move Work down'));

        button('Move Work down').click();
        await settle(vm);
        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);
    });

    test('creates, edits, reorders, and deletes filters', async () => {
        const backend = createMockBackend();
        const fetchSpy = jest.fn(backend.fetchImpl);
        backend.fetchImpl = fetchSpy;

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddFilter();
        vm.modal.filterName = 'Home';
        vm.modal.filterValue = 'project:Home status:pending';
        await vm.submitModal();
        await settle(vm);

        vm.openAddFilter();
        vm.modal.filterName = 'Work';
        vm.modal.filterValue = 'project:Work status:pending';
        await vm.submitModal();
        await settle(vm);

        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);

        const homeFilterId = vm.filters[0].id;
        const workFilterId = vm.filters[1].id;
        expect(Number.isFinite(homeFilterId)).toBe(true);
        expect(Number.isFinite(workFilterId)).toBe(true);
        expect(homeFilterId).not.toBe(workFilterId);

        // Reorder: Work above Home
        await vm.moveFilter(vm.filters[1], -1);
        await settle(vm);
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/filters/reorder',
            expect.objectContaining({ method: 'PUT' }),
        );

        // The order persists after a refresh.
        await vm.refreshFilters();
        await settle(vm);
        expect(vm.filters.map((f) => f.id)).toEqual([workFilterId, homeFilterId]);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);

        // Edit a non-active filter
        const workFilter = vm.filters.find((filter) => filter.id === workFilterId);
        vm.openEditFilter(workFilter);
        vm.modal.filterName = 'Work2';
        await vm.submitModal();
        await settle(vm);
        expect(vm.filters.find((filter) => filter.id === workFilterId).name).toBe('Work2');

        // Edit active filter triggers reload
        vm.selectCustomFilter(vm.filters[0]);
        await settle(vm);
        vm.openEditFilter(vm.filters[0]);
        vm.modal.filterValue = 'project:Work status:pending';
        await vm.submitModal();
        expect(vm.modal.open).toBe(false);

        // Delete active filter returns to Next
        await vm.deleteFilter(vm.filters[0]);
        await settle(vm);
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });

        confirmSpy.mockRestore();
    });

    test('saves Inbox visibility with other built-in filters', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.settingsBuiltinDraft.inbox.visible = false;
        await vm.saveBuiltinFilters();
        await settle(vm);

        expect(backend.state.builtinFilters.inbox.visible).toBe(false);
        expect(vm.builtinFilters.inbox.visible).toBe(false);
    });

    test('settings page edits built-in filter queries; their names are fixed', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'Iterating', status: 'iterative', urgency: 2 },
            { uuid: 'uuid-2', description: 'Done', status: 'completed' },
        );
        backend.state.builtinFilters.next.filter = 'status:pending';
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openSettings();
        await settle(vm);

        const query = document.querySelector('input[aria-label="Next filter query"]');
        expect(query.value).toBe('status:pending');
        expect(vm.isBuiltinDraftDirty()).toBe(false);
        query.value = '+PENDING';
        query.dispatchEvent(new Event('input'));
        expect(document.querySelector('input[aria-label="Next filter name"]')).toBeNull();
        expect(vm.isBuiltinDraftDirty()).toBe(true);

        await vm.saveBuiltinFilters();
        await settle(vm);
        expect(backend.state.builtinFilters.next).toMatchObject({ filter: '+PENDING' });
        expect(vm.isBuiltinDraftDirty()).toBe(false);

        // A name stored by an older version is not shown.
        backend.state.builtinFilters.next.name = 'Up next';
        await vm.refreshBuiltinFilters();
        vm.selectBuiltin('next');
        await settle(vm);
        expect(vm.currentTitle).toBe('Next');
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
    });

    test('filter modal has no icon field and keeps a stored icon', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({ id: 5, name: 'F', filter: 'project:x', order: 0, icon: '🏠' });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openEditFilter(vm.filters[0]);
        await settle(vm);
        expect(document.querySelector('.emoji-picker, [aria-label="Custom emoji icon"]')).toBeNull();
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.modal.filterName = 'G';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        await vm.submitModal();
        await settle(vm);
        expect(backend.state.filters[0]).toMatchObject({ name: 'G', icon: '🏠' });
    });

    test('failed built-in visibility save resyncs settings from the server', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        backend.state.beforeFetch = ({ pathname, method }) => (
            method === 'PUT' && pathname === '/api/builtin-filters/next'
                ? { ok: false, status: 500, async json() { return { success: false, error: 'nope' }; } }
                : null
        );

        vm.settingsBuiltinDraft.today.visible = false;
        vm.settingsBuiltinDraft.next.visible = false;
        await vm.saveBuiltinFilters();
        expect(vm.toast.type).toBe('error');
        expect(vm.settingsBuiltinDraft.today.visible).toBe(false);
        expect(vm.settingsBuiltinDraft.next.visible).toBe(true);
    });

    test('built-in filters: Today view and hide', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due today', status: 'pending', due: 'today', urgency: 10 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Due tomorrow', status: 'pending', due: 'tomorrow', urgency: 9 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectBuiltin('today');
        await settle(vm);
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
        expect(vm.currentTitle).toBe('Today');

        vm.openSettings();
        await settle(vm);

        vm.toggleBuiltinVisibility('today');
        expect(vm.settingsBuiltinDraft.today.visible).toBe(false);

        await vm.saveBuiltinFilters();
        await settle(vm);

        expect(vm.builtinFilters.today.name).toBe('Today');
        expect(vm.builtinFilters.today.visible).toBe(false);
        expect(vm.settingsBuiltinDraft.today.visible).toBe(false);

        vm.selectBuiltin('today');
        await settle(vm);
        expect(vm.selectedView).not.toEqual({ type: 'builtin', key: 'today' });

        vm.toggleBuiltinVisibility('today');
        expect(vm.settingsBuiltinDraft.today.visible).toBe(true);
        await vm.saveBuiltinFilters();
        await settle(vm);

        vm.selectBuiltin('today');
        await settle(vm);
        expect(vm.currentTitle).toBe('Today');
        expect(vm.tasks.map((t) => t.uuid)).toEqual(['uuid-1']);
    });

    test('filters section collapses like projects and remembers it', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({ id: 10, name: 'Home', filter: 'project:Home', order: 0 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        const toggle = () => document.querySelector('.nav-section-toggle[aria-controls="filter-list"]');
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(document.querySelector('#filter-list .filter-item').textContent).toContain('Home');

        toggle().click();
        await settle(vm);
        expect(document.querySelector('#filter-list')).toBeNull();
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.filters')).open).toBe(false);
    });

    test('error paths: checkbox rollback + filter reorder refresh', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        backend.state.filters.push({ id: 10, name: 'A', filter: 'status:pending', order: 0 });
        backend.state.filters.push({ id: 11, name: 'B', filter: 'status:pending', order: 1 });

        // Fail "uuid-1 done" requests.
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') {
                const body = init.body ? JSON.parse(String(init.body)) : {};
                if (taskArgsText(body).includes('uuid-1 done')) {
                    return {
                        ok: true,
                        status: 200,
                        async json() {
                            return { success: false, output: '', error: 'nope' };
                        },
                    };
                }

                if (taskArgsText(body).startsWith('export')) {
                    // Ensure refreshFilters reload still works.
                    return null;
                }
            }

            if (pathname === '/api/filters/reorder' && method === 'PUT') {
                return {
                    ok: true,
                    status: 200,
                    async json() {
                        return { success: false, error: 'reorder failed' };
                    },
                };
            }

            return null;
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const checkbox = document.querySelector('input[type="checkbox"]');
        expect(checkbox).toBeTruthy();
        checkbox.checked = true;
        await vm.toggleTaskDone(vm.tasks[0], { target: checkbox });
        await settle(vm);

        expect(vm.toast.type).toBe('error');
        expect(checkbox.checked).toBe(false);

        // A refused reorder reloads the backend order.
        await vm.moveFilter(vm.filters[1], -1);
        await settle(vm);

        // Backend order is unchanged (A then B).
        expect(vm.filters.map((f) => f.id)).toEqual([10, 11]);
        expect(vm.toast.type).toBe('error');
    });
});
