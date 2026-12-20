const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { dispatchKey, mountWithBackend, settle, setupUiTest } = require('./helpers.js');

describe('App shell: drawer, keyboard, toasts, command input and completion', () => {
    setupUiTest();

    test('opens drawer on left edge swipe', async () => {
        const backend = createMockBackend();

        // Force touch device detection.
        window.ontouchstart = () => {};

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.drawerOpen).toBe(false);

        const main = document.querySelector('main.main');
        expect(main).toBeTruthy();

        const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
        touchStart.touches = [{ clientX: 5, clientY: 40, identifier: 1 }];
        main.dispatchEvent(touchStart);

        const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
        touchMove.touches = [{ clientX: 90, clientY: 45, identifier: 1 }];
        touchMove.preventDefault = jest.fn();
        main.dispatchEvent(touchMove);

        await settle(vm);
        expect(vm.drawerOpen).toBe(true);
    });

    test('executes command and switches to output view', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openCommandModal('exec');
        vm.modal.value = 'rc.color=off diagnostics';
        await vm.submitModal();
        await settle(vm);

        expect(vm.mainMode).toBe('output');
        expect(vm.currentTitle).toBe('Command output');
        expect(vm.mainOutput).toContain('Executed:');
        expect(vm.modal.open).toBe(false);
    });

    test('completions return suggestions (project/due/tags)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home', tags: ['groceries'] });

        const { vm, TaskwarriorWeb } = mountWithBackend(backend);
        await settle(vm);

        const tokenInfo = TaskwarriorWeb.getTokenAtCursor('Ho', 2);
        const projectSuggestions = await vm.updateCompletion('modal.project', tokenInfo);
        expect(projectSuggestions).toEqual(['Home']);

        const dueSuggestions = await vm.updateCompletion('modal.due', TaskwarriorWeb.getTokenAtCursor('to', 2));
        expect(dueSuggestions).toContain('tomorrow');

        const tagSuggestions = await vm.updateCompletion('modal.tags', TaskwarriorWeb.getTokenAtCursor('gr', 2));
        expect(tagSuggestions).toEqual(['groceries']);
    });

    test('Escape closes drawer/reschedule/completion and respects modal safety', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.toggleDrawer(true);
        vm.toggleReschedule('uuid-1');
        vm.completion.visible = true;
        vm.groupDropdownOpen = true;

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.drawerOpen).toBe(false);
        expect(vm.reschedule.open).toBe(false);
        expect(vm.completion.visible).toBe(false);
        expect(vm.groupDropdownOpen).toBe(false);

        // Modal safety: first Esc shows hint, second closes.
        vm.openAddTask();
        await settle(vm);
        vm.modal.description = 'Dirty';

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.modal.open).toBe(true);
        expect(vm.modalEscHintVisible).toBe(true);

        vm.onGlobalKeydown({ key: 'Escape' });
        expect(vm.modal.open).toBe(false);
    });

    test('completion panel keyboard flow applies suggestion', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home' });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        await settle(vm);

        // Open the project attribute dropdown; it will trigger initial completion.
        vm.toggleAttributeDropdown('project');
        await settle(vm);

        const input = vm.$refs.attributeInput;
        expect(input).toBeTruthy();

        // Type a prefix and position cursor.
        vm.modal.attributeInputValue = 'Ho';
        input.value = 'Ho';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        await vm.handleAttributeInput({ target: input });
        await settle(vm);

        expect(vm.completion.suggestions).toEqual(['Home']);

        // Tab with one suggestion should apply and close dropdown.
        const event = dispatchKey(input, 'Tab');
        await vm.handleAttributeKeydown(event);
        await settle(vm);

        expect(event.preventDefault).toHaveBeenCalled();
        expect(vm.modal.project).toBe('Home');
        expect(vm.modal.activeAttributeDropdown).toBe(null);
    });

    test('toast auto-dismisses and a new toast replaces the timer', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.showToast('First', 'success', 1000);
        expect(vm.toast).toEqual({ text: 'First', type: 'success', undo: false, taskUuid: '' });

        jest.advanceTimersByTime(500);
        await settle(vm);

        vm.showToast('Second', 'error', 1000);
        expect(vm.toast).toEqual({ text: 'Second', type: 'error', undo: false, taskUuid: '' });

        // Original timer would have expired at t=1000, but should be canceled.
        jest.advanceTimersByTime(600);
        await settle(vm);
        expect(vm.toast).toEqual({ text: 'Second', type: 'error', undo: false, taskUuid: '' });

        // Second toast expires at t=1500.
        jest.advanceTimersByTime(500);
        await settle(vm);
        expect(vm.toast).toEqual({ text: '', type: 'success', undo: false, taskUuid: '' });
    });

    test('the desktop sidebar collapses and the choice is remembered', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        expect(document.querySelector('.sidebar-expand')).toBeNull();

        document.querySelector('.sidebar-collapse').click();
        await settle(vm);
        expect(document.querySelector('.sidebar').classList.contains('collapsed')).toBe(true);
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.sidebar'))).toEqual({ collapsed: true });

        document.querySelector('.sidebar-expand').click();
        await settle(vm);
        expect(document.querySelector('.sidebar').classList.contains('collapsed')).toBe(false);
        expect(document.querySelector('.sidebar-expand')).toBeNull();
        expect(JSON.parse(window.localStorage.getItem('taskwarrior-web.sidebar'))).toEqual({ collapsed: false });
    });

    test('dropdown menus close on Escape and on a click elsewhere', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectPlanner();
        await settle(vm);
        const trigger = () => document.querySelector('.planner-backlog-sort .menu-trigger');
        const menu = () => document.querySelector('.planner-backlog-sort [role="menu"]');

        trigger().click();
        await settle(vm);
        expect(trigger().getAttribute('aria-expanded')).toBe('true');
        // Focus starts on the current choice; arrows move it.
        expect(document.activeElement.textContent).toContain('Urgency');
        menu().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        expect(document.activeElement.textContent).toContain('Deadline');
        menu().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle(vm);
        expect(menu()).toBeNull();
        expect(document.activeElement).toBe(trigger());
        expect(vm.planner.backlogSort).toBe('urgency');

        trigger().click();
        await settle(vm);
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        await settle(vm);
        expect(menu()).toBeNull();
    });
});
