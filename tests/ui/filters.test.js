const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Custom and built-in filters', () => {
    setupUiTest();

    test('filter drag handle reorders with Alt+ArrowUp/ArrowDown', async () => {
        const backend = createMockBackend();
        backend.state.filters.push(
            { id: 1, name: 'Home', filter: 'project:Home', order: 0 },
            { id: 2, name: 'Work', filter: 'project:Work', order: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const handleFor = (name) => document.querySelector(`.filter-row .drag-handle[aria-label="Drag ${name} to reorder"]`);
        const press = (el, key, altKey) => el.dispatchEvent(new KeyboardEvent('keydown', { key, altKey, bubbles: true }));

        press(handleFor('Work'), 'ArrowUp', false);
        await settle(vm);
        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);

        handleFor('Work').focus();
        press(handleFor('Work'), 'ArrowUp', true);
        await settle(vm);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(backend.state.filters.slice().sort((a, b) => a.order - b.order).map((f) => f.name)).toEqual(['Work', 'Home']);
        expect(document.activeElement).toBe(handleFor('Work'));

        press(handleFor('Work'), 'ArrowUp', true);
        await settle(vm);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);

        press(handleFor('Work'), 'ArrowDown', true);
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
        vm.modal.filterIcon = '🏠';
        await vm.submitModal();
        await settle(vm);

        vm.openAddFilter();
        vm.modal.filterName = 'Work';
        vm.modal.filterValue = 'project:Work status:pending';
        vm.modal.filterIcon = '💼';
        await vm.submitModal();
        await settle(vm);

        expect(vm.filters.map((f) => f.name)).toEqual(['Home', 'Work']);
        expect(vm.filters.map((f) => f.icon)).toEqual(['🏠', '💼']);
        expect(document.body.textContent).toContain('🏠');

        const homeFilterId = vm.filters[0].id;
        const workFilterId = vm.filters[1].id;
        expect(Number.isFinite(homeFilterId)).toBe(true);
        expect(Number.isFinite(workFilterId)).toBe(true);
        expect(homeFilterId).not.toBe(workFilterId);

        const dataTransfer = {
            _data: {},
            setData: jest.fn(function (type, value) {
                this._data[type] = value;
            }),
            getData: jest.fn(function (type) {
                return this._data[type] || '';
            }),
        };

        // Reorder: drag Work above Home
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: homeFilterId }, { dataTransfer });
        await settle(vm);

        // Ensure reorder endpoint was called
        expect(fetchSpy).toHaveBeenCalledWith(
            '/api/filters/reorder',
            expect.objectContaining({ method: 'PUT' }),
        );

        // Ensure drag handles exist in DOM
        const dragHandles = Array.from(document.querySelectorAll('.filter-row .drag-handle'));
        expect(dragHandles).toHaveLength(2);
        expect(dragHandles[0].getAttribute('draggable')).toBe('true');
        expect(dragHandles[0].tagName).toBe('SPAN');

        const startDropZone = document.querySelector('.filters .filter-drop-zone.start');
        expect(startDropZone).toBeTruthy();
        expect(document.querySelectorAll('.filter-entry .filter-drop-zone')).toHaveLength(0);

        // Ensure order persists after refresh
        await vm.refreshFilters();
        await settle(vm);

        expect(vm.filters.map((f) => f.id)).toEqual([workFilterId, homeFilterId]);
        expect(vm.filters.map((f) => f.name)).toEqual(['Work', 'Home']);

        // A no-op drop must clear the drag state instead of leaving its handle highlighted.
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: workFilterId }, { dataTransfer });
        expect(vm.draggedFilterId).toBe(null);
        expect(vm.insertionTarget).toBe(null);

        // Dropping on lower half of a row inserts after it, not at list end.
        vm.onFilterDragStart({ id: workFilterId }, { dataTransfer });
        await vm.onFilterDrop({ id: homeFilterId }, {
            dataTransfer,
            clientY: 75,
            currentTarget: {
                getBoundingClientRect: () => ({ top: 0, height: 100 }),
            },
        });
        await settle(vm);
        expect(vm.filters.map((f) => f.id)).toEqual([homeFilterId, workFilterId]);

        // Edit a non-active filter
        const workFilter = vm.filters.find((filter) => filter.id === workFilterId);
        vm.openEditFilter(workFilter);
        vm.modal.filterName = 'Work2';
        vm.modal.filterIcon = '🧠';
        await vm.submitModal();
        await settle(vm);
        expect(vm.filters.find((filter) => filter.id === workFilterId).name).toBe('Work2');
        expect(vm.filters.find((filter) => filter.id === workFilterId).icon).toBe('🧠');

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

        vm.settingsBuiltinVisibilityDraft.inbox.visible = false;
        await vm.saveBuiltinFilters();
        await settle(vm);

        expect(backend.state.builtinFilters.inbox.visible).toBe(false);
        expect(vm.builtinFilters.inbox.visible).toBe(false);
    });

    test('filter modal treats an icon change as unsaved', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openEditFilter({ id: 1, name: 'F', filter: 'project:x', icon: '' });
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.modal.filterIcon = '🏠';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);

        vm.openAddFilter();
        vm.modal.filterIcon = '🏠';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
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

        vm.settingsBuiltinVisibilityDraft.today.visible = false;
        vm.settingsBuiltinVisibilityDraft.next.visible = false;
        await vm.saveBuiltinFilters();
        expect(vm.toast.type).toBe('error');
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);
        expect(vm.settingsBuiltinVisibilityDraft.next.visible).toBe(true);
    });

    test('built-in filters: Today view, rename, and hide', async () => {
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
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);

        await vm.saveBuiltinFilters();
        await settle(vm);

        expect(vm.builtinFilters.today.name).toBe('Today');
        expect(vm.builtinFilters.today.visible).toBe(false);
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(false);

        vm.selectBuiltin('today');
        await settle(vm);
        expect(vm.selectedView).not.toEqual({ type: 'builtin', key: 'today' });

        vm.toggleBuiltinVisibility('today');
        expect(vm.settingsBuiltinVisibilityDraft.today.visible).toBe(true);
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

        // Reorder filters in-memory then attempt to persist -> should refresh from backend order.
        vm.draggedFilterId = 11;
        await vm.onFilterDrop({ id: 10 });
        await settle(vm);

        // Backend order is unchanged (A then B).
        expect(vm.filters.map((f) => f.id)).toEqual([10, 11]);
        expect(vm.toast.type).toBe('error');
    });
});
