const { describe, expect, jest, test } = require('bun:test');
const fs = require('fs');
const path = require('path');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Task actions: complete, delete, undo, reschedule, multi-select and bulk', () => {
    setupUiTest();

    test('opens the edit modal when a pending task card is clicked', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Edit me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(document.querySelector('button[aria-label="Edit task"]')).toBeFalsy();
        document.querySelector('.task-card').click();
        await settle(vm);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
    });

    test('task cards are keyboard buttons without hijacking keys of inner controls', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Edit me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const card = document.querySelector('.task-card');
        expect(card.getAttribute('role')).toBe('button');
        expect(card.getAttribute('tabindex')).toBe('0');
        expect(card.getAttribute('aria-label')).toBe('Edit task: Edit me');
        const checkbox = card.querySelector('.task-check input');
        expect(checkbox.getAttribute('aria-label')).toBe('Mark done: Edit me');
        const trigger = card.querySelector('.reschedule button');
        expect(trigger.getAttribute('aria-label')).toBe('Reschedule task: Edit me');

        const key = (target, keyName) => {
            const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
            target.dispatchEvent(event);
            return event;
        };

        expect(key(trigger, 'Enter').defaultPrevented).toBe(false);
        expect(key(checkbox, ' ').defaultPrevented).toBe(false);
        await settle(vm);
        expect(vm.modal.open).toBe(false);

        expect(key(card, 'Enter').defaultPrevented).toBe(true);
        await settle(vm);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
    });

    test('multi-select: toggle shows X, uses icon buttons, and no selection circles', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.multiSelectMode).toBe(false);

        const toggleBtn = document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]');
        expect(toggleBtn).toBeTruthy();

        toggleBtn.click();
        await settle(vm);

        expect(vm.multiSelectMode).toBe(true);

        const toggleBtnCancel = document.querySelector('.tasks-controls .control-btn[aria-label="Cancel multi-select mode"]');
        expect(toggleBtnCancel).toBeTruthy();

        const toolbar = document.querySelector('.multi-select-toolbar');
        expect(toolbar).toBeTruthy();

        const selectAllBtn = document.querySelector('.multi-select-actions button[aria-label="Select all pending tasks"]');
        expect(selectAllBtn).toBeTruthy();
        expect(selectAllBtn.classList.contains('icon-btn')).toBe(true);

        const deselectAllBtn = document.querySelector('.multi-select-actions button[aria-label="Deselect all"]');
        expect(deselectAllBtn).toBeFalsy();

        const completeSelectedBtn = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeSelectedBtn).toBeFalsy();

        const deleteSelectedBtn = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteSelectedBtn).toBeFalsy();

        const rescheduleBtn = document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]');
        expect(rescheduleBtn).toBeFalsy();

        const editBtn = document.querySelector('.multi-select-actions button[aria-label="Edit selected"]');
        expect(editBtn).toBeFalsy();

        expect(document.querySelector('.multi-select-actions button[aria-label="Cancel"]')).toBeFalsy();
        expect(document.querySelector('.task-select-indicator')).toBeFalsy();

        // Task completion checkbox is hidden while multi-select is enabled.
        expect(document.querySelector('.task-check input[type="checkbox"]')).toBeFalsy();

        // Clicking a task selects it via task card styling.
        document.querySelectorAll('.task-card')[0].click();
        await settle(vm);

        const deselectAllBtnAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Deselect all"]');
        expect(deselectAllBtnAfterSelect).toBeTruthy();
        expect(deselectAllBtnAfterSelect.classList.contains('icon-btn')).toBe(true);

        const completeSelectedAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeSelectedAfterSelect).toBeTruthy();
        expect(completeSelectedAfterSelect.classList.contains('icon-btn')).toBe(true);

        const deleteSelectedAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteSelectedAfterSelect).toBeTruthy();
        expect(deleteSelectedAfterSelect.classList.contains('icon-btn')).toBe(true);

        const rescheduleAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]');
        expect(rescheduleAfterSelect).toBeTruthy();
        expect(rescheduleAfterSelect.classList.contains('icon-btn')).toBe(true);

        const editAfterSelect = document.querySelector('.multi-select-actions button[aria-label="Edit selected"]');
        expect(editAfterSelect).toBeTruthy();
        expect(editAfterSelect.classList.contains('icon-btn')).toBe(true);

        expect(vm.selectedTaskUuids.has('uuid-1')).toBe(true);
        const selectedCard = document.querySelectorAll('.task-card')[0];
        expect(selectedCard.classList.contains('task-selected')).toBe(true);

        // Toggle off multi-select clears selections.
        toggleBtnCancel.click();
        await settle(vm);

        expect(vm.multiSelectMode).toBe(false);
        expect(vm.selectedTaskUuids.size).toBe(0);
    });

    test.each([false, true])('calendar changes stay a draft until Set (bulk: %s)', async (bulk) => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        if (bulk) {
            vm.toggleMultiSelectMode();
            vm.selectAllTasks();
            await vm.rescheduleManyTasks();
        } else {
            document.querySelector('.task-card .reschedule button').click();
        }
        await settle(vm);

        const popover = document.querySelector('.reschedule-pop');
        const calendar = popover.querySelector('input[type="date"]');
        const set = popover.querySelector('[aria-label="Set"]');
        expect(set.disabled).toBe(true);
        calendar.click();
        calendar.value = '2030-01-03';
        calendar.dispatchEvent(new Event('change', { bubbles: true }));
        await settle(vm);
        expect(backend.state.tasks.map((task) => task.due)).toEqual([undefined, undefined]);
        expect(popover.querySelector('.reschedule-custom input').value).toBe('2030-01-03');
        expect(set.disabled).toBe(false);

        set.click();
        await settle(vm);
        expect(backend.state.tasks.map((task) => task.due)).toEqual(['2030-01-03', bulk ? '2030-01-03' : undefined]);
    });

     test('multi-reschedule can override default fields per action', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
         backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await settle(vm);

         document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
         await settle(vm);

         const cards = document.querySelectorAll('.task-card');
         cards[0].click();
         cards[1].click();
         await settle(vm);

         document.querySelector('.multi-select-actions button[aria-label="Reschedule selected"]').click();
         await settle(vm);

         expect(vm.reschedule.open).toBe(true);
         expect(vm.reschedule.multiSelect).toBe(true);
         expect(vm.reschedule.fields).toEqual(['due', 'wait']);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         // Override for this bulk reschedule: only schedule.
         vm.reschedule.fields = ['schedule'];

         await vm.applyMultiReschedulePreset('today');
         await settle(vm);

         expect(backend.state.tasks[0].schedule).toBe('today');
         expect(backend.state.tasks[1].schedule).toBe('today');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

     test('multi-edit applies free-form and structured fields', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
        await settle(vm);

        // Select both tasks.
        const cards = document.querySelectorAll('.task-card');
        cards[0].click();
        cards[1].click();
        await settle(vm);

        expect(vm.selectedTaskUuids.size).toBe(2);

        // Open bulk edit modal.
        document.querySelector('.multi-select-actions button[aria-label="Edit selected"]').click();
        await settle(vm);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit-multi');

        const modalInput = document.querySelector('.modal-form input.text-input');
        expect(modalInput).toBeTruthy();

        vm.modal.value = '+bulk';
        vm.modal.project = 'Bulk Project';
        vm.modal.priority = 'H';
        vm.modal.due = 'tomorrow';
        await vm.submitModal();
        await settle(vm);

        const t1 = vm.tasks.find((t) => t.uuid === 'uuid-1');
        const t2 = vm.tasks.find((t) => t.uuid === 'uuid-2');
        expect(t1.project).toBe('Bulk Project');
        expect(t2.project).toBe('Bulk Project');
        expect(t1.priority).toBe('H');
        expect(t2.priority).toBe('H');
        expect(t1.due).toBe('tomorrow');
        expect(t2.due).toBe('tomorrow');
        expect(t1.tags).toContain('bulk');
        expect(t2.tags).toContain('bulk');
    });

    test('multi-select toolbar applies complete and delete to all selected tasks', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        // Enable multi select and select both tasks.
        document.querySelector('.tasks-controls .control-btn[aria-label="Enable multi-select mode"]').click();
        await settle(vm);

        const cards = document.querySelectorAll('.task-card');
        cards[0].click();
        cards[1].click();
        await settle(vm);

        const completeBtn = document.querySelector('.multi-select-actions button[aria-label="Complete selected tasks"]');
        expect(completeBtn).toBeTruthy();

        completeBtn.click();
        await settle(vm);

        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('completed');
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-2').status).toBe('completed');

        // Delete the same tasks (even though they might not be visible in the default view).
        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        await settle(vm);

        global.confirm = jest.fn(() => true);

        const deleteBtn = document.querySelector('.multi-select-actions button[aria-label="Delete selected tasks"]');
        expect(deleteBtn).toBeTruthy();

        deleteBtn.click();
        await settle(vm);

        expect(backend.state.tasks).toHaveLength(0);
        expect(global.confirm).toHaveBeenCalled();
    });

    test('completes and marks pending again', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const task = vm.tasks[0];
        await vm.toggleTaskDone(task, { target: { checked: true } });
        await settle(vm);
        expect(vm.toast.text).toContain('Marked done');

        vm.selectBuiltin('all');
        await settle(vm);
        const completed = vm.tasks.find((t) => t.uuid === 'uuid-1');
        expect(completed.status).toBe('completed');

        await vm.toggleTaskDone(completed, { target: { checked: false } });
        await settle(vm);
        expect(vm.toast.text).toContain('Marked pending');
    });

    test('deletes a task (confirm)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Delete me', status: 'pending', urgency: 1.5 });

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.deleteTask('uuid-1');
        await settle(vm);

        expect(confirmSpy).toHaveBeenCalled();
        expect(backend.state.tasks).toHaveLength(0);
        expect(vm.toast.text).toContain('Deleted task');

        confirmSpy.mockRestore();
    });

    test('success toast offers Undo for ~8s and Undo runs task undo and refreshes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') commands.push(taskArgsText(JSON.parse(String(init.body))));
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await settle(vm);
        expect(vm.tasks[0].status).toBe('completed');

        const undoButton = document.querySelector('.toast button.toast-action');
        expect(undoButton.textContent.trim()).toBe('Undo');
        expect(undoButton.getAttribute('type')).toBe('button');

        jest.advanceTimersByTime(7000);
        await settle(vm);
        expect(document.querySelector('.toast button.toast-action')).toBeTruthy();

        undoButton.click();
        await settle(vm);

        expect(commands.filter((args) => args === 'undo')).toHaveLength(1);
        expect(backend.state.tasks[0].status).toBe('pending');
        expect(vm.tasks[0].status).toBe('pending');
        expect(vm.toast).toMatchObject({ text: 'Undone', type: 'success', undo: false });
        expect(document.querySelector('.toast button.toast-action')).toBeNull();

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await settle(vm);
        jest.advanceTimersByTime(8100);
        await settle(vm);
        expect(document.querySelector('.toast')).toBeNull();
    });

    test('Undo reports when Taskwarrior has nothing to undo', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await settle(vm);
        backend.state.undoStack = []; // e.g. already synced

        await vm.undoLastChange();
        await settle(vm);
        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Nothing to undo');
        expect(backend.state.tasks[0].status).toBe('completed');
    });

    test('add and edit toasts link to the task; ?task=<uuid> opens it', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        vm.modal.description = 'Linked';
        await vm.submitModal();
        await settle(vm);
        const created = backend.state.tasks.find((task) => task.description === 'Linked');
        expect(vm.toast.taskUuid).toBe(created.uuid);
        const link = document.querySelector('.toast a.toast-action');
        expect(link.textContent).toBe('Open');
        expect(new URL(link.href).searchParams.get('task')).toBe(created.uuid);
        link.click();
        await settle(vm);
        expect(vm.modal).toMatchObject({ open: true, type: 'edit', taskId: created.uuid });
        expect(new URL(window.location.href).searchParams.get('task')).toBe(created.uuid);

        vm.modal.description = 'Linked again';
        await vm.submitModal();
        await settle(vm);
        expect(vm.toast).toMatchObject({ text: 'Updated task', taskUuid: created.uuid });
        expect(new URL(window.location.href).searchParams.get('task')).toBeNull();
    });

    test('a task link opens the task when the app starts', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-7', description: 'Shared', status: 'pending', urgency: 1 });
        window.history.replaceState({}, '', '/?task=uuid-7');
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        expect(vm.modal).toMatchObject({ open: true, type: 'edit', taskId: 'uuid-7' });
    });

    test('Undo is offered only for single-command changes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1.5 });
        backend.state.tasks.push({ uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1.2 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        vm.modal.description = 'Plain';
        await vm.submitModal();
        await settle(vm);
        expect(vm.toast).toMatchObject({ text: 'Added task', undo: true });

        vm.openAddTask();
        vm.modal.description = 'With note';
        vm.modal.initialAnnotation = 'note';
        await vm.submitModal();
        await settle(vm);
        expect(vm.toast).toMatchObject({ text: 'Added task', undo: false });

        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        await vm.completeSelectedTasks();
        await settle(vm);
        expect(vm.toast).toMatchObject({ text: 'Completed 2/2 tasks', undo: false });
    });

    test('Undo after an annotation keeps the edit modal below the toast and refreshes its annotations', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        await settle(vm);
        vm.modal.annotationDraft = 'note 1';
        await vm.addAnnotation();
        await settle(vm);
        expect(vm.modal.annotations).toHaveLength(1);
        expect(document.querySelector('section.modal').classList.contains('modal-below-toast')).toBe(true);
        expect(document.querySelector('.toast').classList.contains('toast-over-modal')).toBe(true);

        document.querySelector('.toast button.toast-action').click();
        await settle(vm);
        expect(vm.modal.open).toBe(true);
        expect(vm.modal.annotations).toHaveLength(0);
        expect(vm.toast.text).toBe('Undone');
        expect(document.querySelector('section.modal').classList.contains('modal-below-toast')).toBe(false);

        const styles = fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'styles.css'), 'utf8');
        expect(styles).toMatch(/\.toast-action\s*\{[^}]*pointer-events:\s*auto;/);
        expect(styles).toMatch(/@media \(max-width: 640px\)[\s\S]*?\.modal\.modal-below-toast\s*\{\s*max-height:/);
    });

     test('closes reschedule popover when clicking outside', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Reschedule me', status: 'pending', urgency: 1.5 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.toggleReschedule('uuid-1');
        await settle(vm);

        vm.onGlobalClick({ target: document.querySelector('.reschedule-pop') });
        expect(vm.reschedule.open).toBe(true);

        vm.onGlobalClick({ target: document.body });
        expect(vm.reschedule.open).toBe(false);
    });

    test('reschedules a task and clears reschedule field', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due', status: 'pending', urgency: 1.5, due: 'today', wait: 'today' });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await settle(vm);

         vm.toggleReschedule('uuid-1');
         expect(vm.reschedule.open).toBe(true);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         await vm.applyReschedulePreset('uuid-1', 'tomorrow');
         await settle(vm);
         expect(vm.toast.text).toContain('Rescheduled task');
         expect(backend.state.tasks[0].due).toBe('tomorrow');
         expect(backend.state.tasks[0].wait).toBe('tomorrow');

         vm.toggleReschedule('uuid-1');
         await vm.clearRescheduleField('uuid-1');
         await settle(vm);
         expect(vm.toast.text).toContain('Cleared Due/Wait');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

     test('reschedule can override default fields per action', async () => {
         const backend = createMockBackend();
         backend.state.tasks.push({ uuid: 'uuid-1', description: 'Override', status: 'pending', urgency: 1.5 });

         backend.state.settings.reschedule_field = 'due,wait';

         const { vm } = mountWithBackend(backend);
         await settle(vm);

         vm.toggleReschedule('uuid-1');
         expect(vm.reschedule.fields).toEqual(['due', 'wait']);
         expect(vm.reschedule.showFieldPicker).toBe(false);

         // Override for this reschedule: only schedule.
         vm.reschedule.fields = ['schedule'];

         await vm.applyReschedulePreset('uuid-1', 'tomorrow');
         await settle(vm);

         expect(backend.state.tasks[0].schedule).toBe('tomorrow');
         expect(backend.state.tasks[0].due).toBeUndefined();
         expect(backend.state.tasks[0].wait).toBeUndefined();
     });

    test('prunes multi-selection to loaded tasks on view changes', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 1, project: 'A' },
            { uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 1, project: 'B' },
        );
        backend.state.filters.push({ id: 1, name: 'A', filter: 'project:A', order: 0 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.multiSelectMode = true;
        vm.selectedTaskUuids = new Set(['uuid-1', 'uuid-2']);
        vm.selectCustomFilter({ id: 1 });
        await settle(vm);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1']);
        expect(Array.from(vm.selectedTaskUuids)).toEqual(['uuid-1']);

        vm.selectSearch();
        expect(vm.selectedTaskUuids.size).toBe(0);
        expect(vm.emptyMessage).toBe('Type to search tasks.');
    });

    test('bulk reschedule reports failures with an error toast', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'One', status: 'pending', urgency: 1 },
            { uuid: 'uuid-2', description: 'Two', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            if (Array.isArray(args) && args[0] === 'uuid-2' && args[1] === 'modify') {
                return { ok: true, status: 200, async json() { return { success: false, error: 'boom' }; } };
            }
            return null;
        };

        vm.reschedule.fields = ['due'];
        await vm.rescheduleMultipleTasks(['uuid-1', 'uuid-2'], 'tomorrow');
        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toBe('Rescheduled 1/2 tasks: boom');

        await vm.rescheduleMultipleTasks(['uuid-1'], 'today');
        expect(vm.toast.type).toBe('success');
    });

    test('configured quick date buttons move dates relative to each task', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_presets = [
            { label: 'Today', value: 'today' },
            { label: '+1 day', value: '{field}+1d' },
            { label: '+1 week', value: '{field}+1w' },
        ];
        backend.state.tasks.push(
            { uuid: 'dated', description: 'Dated', status: 'pending', urgency: 2, due: '20261224T230000Z' },
            { uuid: 'undated', description: 'Undated', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.toggleReschedule('dated');
        await settle(vm);
        const popover = document.querySelector('.reschedule-pop');
        expect(Array.from(popover.querySelectorAll('.reschedule-toolbar [aria-label]')).map((control) => control.getAttribute('aria-label')))
            .toEqual(['Today', '+1 day ({field}+1d)', '+1 week ({field}+1w)', 'Calendar', 'Clear']);
        expect(popover.querySelector('[aria-label="+1 day ({field}+1d)"]').textContent.trim()).toBe('+1 day');
        popover.querySelector('[aria-label="+1 day ({field}+1d)"]').click();
        await settle(vm);
        expect(backend.state.tasks.find((t) => t.uuid === 'dated').due).toBe('due+1d');

        await vm.applyReschedulePreset('undated', '{field}+1d');
        await settle(vm);
        expect(backend.state.tasks.find((t) => t.uuid === 'undated').due).toBe('today+1d');

        // Bulk: each task follows its own date.
        backend.state.tasks.find((t) => t.uuid === 'dated').due = '20261224T230000Z';
        delete backend.state.tasks.find((t) => t.uuid === 'undated').due;
        await vm.refreshCurrentPanel();
        await settle(vm);
        vm.selectedTaskUuids = new Set(['dated', 'undated']);
        vm.rescheduleManyTasks();
        await vm.applyMultiReschedulePreset('{field}+1w');
        await settle(vm);
        expect(backend.state.tasks.find((t) => t.uuid === 'dated').due).toBe('due+1w');
        expect(backend.state.tasks.find((t) => t.uuid === 'undated').due).toBe('today+1w');
    });

    test('reschedule custom date and other presets', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Due', status: 'pending', urgency: 1.5, due: 'today' });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.applyReschedulePreset('uuid-1', 'today');
        await settle(vm);
        expect(backend.state.tasks[0].due).toBe('today');

        await vm.applyReschedulePreset('uuid-1', 'sonw');
        await settle(vm);
        expect(backend.state.tasks[0].due).toBe('sonw');

        vm.toggleReschedule('uuid-1');
        vm.reschedule.custom = 'eom';
        await vm.applyRescheduleCustom('uuid-1');
        await settle(vm);
        expect(backend.state.tasks[0].due).toBe('eom');
    });

    test('reschedule uses configured settings field', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'wait';
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Wait', status: 'pending', urgency: 1.5, due: 'today' });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.toggleReschedule('uuid-1');
        await settle(vm);

        await vm.applyReschedulePreset('uuid-1', 'tomorrow');
        await settle(vm);

        expect(backend.state.tasks[0].wait).toBe('tomorrow');
        expect(backend.state.tasks[0].due).toBe('today');

        vm.toggleReschedule('uuid-1');
        await settle(vm);

        await vm.clearRescheduleField('uuid-1');
        await settle(vm);

        expect(backend.state.tasks[0].wait).toBeUndefined();
    });

    test('completing hides the task immediately and restores it when the command fails', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        backend.state.filters.push({ id: 1, name: 'Pending', filter: 'status:pending', order: 0 });
        let release = null;
        let fail = false;
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = taskArgsText(init.body ? JSON.parse(String(init.body)) : {});
            if (!args.includes('done')) return null;
            await new Promise((resolve) => { release = resolve; });
            if (!fail) return null;
            return { ok: false, status: 500, async json() { return { success: false, error: 'boom' }; } };
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCustomFilter(vm.filters[0]);
        await settle(vm);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-1', 'uuid-2']);

        const done = vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await settle(vm);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(document.body.textContent).not.toContain('First');
        release();
        await done;
        await settle(vm);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(vm.optimisticTasks).toEqual({});

        fail = true;
        const failing = vm.toggleTaskDone(vm.tasks[0], { target: { checked: true } });
        await settle(vm);
        expect(vm.tasks).toEqual([]);
        release();
        await failing;
        await settle(vm);
        expect(vm.tasks.map((task) => task.uuid)).toEqual(['uuid-2']);
        expect(vm.toast.text).toContain('boom');
    });

    test('offers to reschedule overdue tasks through the bulk popover on their due date', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'late-1', description: 'Late one', status: 'pending', urgency: 3, due: '20200101T000000Z' },
            { uuid: 'late-2', description: 'Late two', status: 'pending', urgency: 2, due: '20200102T120000Z' },
            { uuid: 'future', description: 'Future', status: 'pending', urgency: 1, due: '20991231T000000Z' },
        );
        backend.state.settings.reschedule_field = 'scheduled';
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const banner = document.querySelector('.overdue-banner');
        expect(banner.textContent).toContain('2 overdue tasks');
        banner.querySelector('button').click();
        await settle(vm);
        expect(vm.multiSelectMode).toBe(true);
        expect(Array.from(vm.selectedTaskUuids).sort()).toEqual(['late-1', 'late-2']);
        expect(vm.reschedule.fields).toEqual(['due']);
        const popover = document.querySelector('.reschedule-pop');
        expect(popover).toBeTruthy();

        popover.querySelector('[aria-label="Tomorrow"]').click();
        await settle(vm);
        expect(backend.state.tasks.find((t) => t.uuid === 'late-1').due).toBe('tomorrow');
        expect(backend.state.tasks.find((t) => t.uuid === 'late-1').scheduled).toBeUndefined();
        expect(vm.multiSelectMode).toBe(false);
        expect(document.querySelector('.overdue-banner')).toBeNull();
    });

    test('swiping a task card right completes it and left opens reschedule', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'Swipe me', status: 'pending', urgency: 2 },
            { uuid: 'uuid-2', description: 'Other', status: 'pending', urgency: 1 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const card = (uuid) => document.querySelector(`.task-card[data-task-uuid="${uuid}"]`);
        const touch = (target, x, y) => ({ target, touches: [{ clientX: x, clientY: y }], preventDefault: jest.fn() });
        const swipe = async (target, toX, toY = 200) => {
            vm.onTouchStart(touch(target, 150, 200));
            vm.onTouchMove(touch(target, 150 + (toX - 150) / 2, toY));
            const move = touch(target, toX, toY);
            vm.onTouchMove(move);
            await vm.onTouchEnd();
            await settle(vm);
            return move;
        };

        // A vertical drag is a scroll, not a swipe.
        await swipe(card('uuid-1').querySelector('.task-desc-text'), 160, 320);
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('pending');

        const left = await swipe(card('uuid-2').querySelector('.task-desc-text'), 40);
        expect(left.preventDefault).toHaveBeenCalled();
        expect(vm.reschedule).toMatchObject({ open: true, taskUuid: 'uuid-2' });
        expect(card('uuid-2').style.transform).toBe('');
        vm.closeReschedule();

        await swipe(card('uuid-1').querySelector('.task-desc-text'), 260);
        expect(backend.state.tasks.find((t) => t.uuid === 'uuid-1').status).toBe('completed');
        expect(vm.toast.text).toContain('Marked done');
    });

    test('marks a task done from the edit modal', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Finish me', status: 'pending', urgency: 1 });

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        await vm.editTask('uuid-1');
        await settle(vm);

        const doneButton = Array.from(document.querySelectorAll('.modal-task-actions button'))
            .find((button) => button.textContent.trim() === 'Done');
        expect(doneButton).toBeTruthy();

        doneButton.click();
        await settle(vm);

        expect(backend.state.tasks[0].status).toBe('completed');
        expect(vm.modal.open).toBe(false);
    });

    test('delete task failure shows error toast and task remains', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Delete me', status: 'pending', urgency: 1.5 });

        jest.spyOn(global, 'confirm').mockImplementation(() => true);

        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') {
                const body = init.body ? JSON.parse(String(init.body)) : {};
                if (taskArgsText(body).includes('uuid-1 delete')) {
                    return {
                        ok: true,
                        status: 200,
                        async json() {
                            return { success: false, output: '', error: 'no delete' };
                        },
                    };
                }
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.deleteTask('uuid-1');
        await settle(vm);

        expect(vm.toast.type).toBe('error');
        expect(backend.state.tasks).toHaveLength(1);
        expect(document.body.textContent).toContain('Delete me');
    });
});
