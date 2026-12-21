const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { dispatchKey, mountWithBackend, settle, setupUiTest, taskArgsText } = require('./helpers.js');

describe('Add/edit modal: attributes, dates, recurrence, relations, annotations, completion', () => {
    setupUiTest();

    test('opens add task modal from topbar plus button', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);

        await settle(vm);

        const addBtn = document.querySelector('header.topbar button[aria-label="Add task"]');
        expect(addBtn).toBeTruthy();

        addBtn.click();
        await settle(vm);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('add');
    });

    test('adds a task with attributes via modal submit', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);

        await settle(vm);

        vm.openAddTask();
        await settle(vm);

        vm.modal.description = "Buy Matthias' milk";
        vm.modal.project = 'Home Office';
        vm.modal.tags = 'groceries, urgent';
        vm.modal.priority = 'H';
        vm.modal.due = 'tomorrow';

        await vm.submitModal();
        await settle(vm);

        const added = vm.tasks.find((t) => t.description === "Buy Matthias' milk");
        expect(added).toBeTruthy();
        expect(added.project).toBe('Home Office');
        expect(Array.isArray(added.tags)).toBe(true);
        expect(added.tags.sort()).toEqual(['groceries', 'urgent']);
        expect(added.priority).toBe('H');
        expect(added.due).toBe('tomorrow');
    });

    test('defaults add-task attributes from active filtered views and allows clearing them', async () => {
        const backend = createMockBackend();
        backend.state.filters.push({
            id: 1,
            name: 'Client work',
            filter: 'project:Client +focus priority:H due:tomorrow status:pending',
            order: 0,
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.selectedView = { type: 'builtin', key: 'today' };
        vm.openAddTask();
        expect(vm.modal.due).toBe('today');
        expect(vm.modal.project).toBe('');
        vm.closeModal();

        vm.selectedView = { type: 'filter', id: 1 };
        vm.openAddTask();
        expect(vm.modal.project).toBe('Client');
        expect(vm.modal.tags).toBe('focus');
        expect(vm.modal.priority).toBe('H');
        expect(vm.modal.due).toBe('tomorrow');
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.clearAttribute('project');
        vm.clearAttribute('tags');
        expect(vm.modal.project).toBe('');
        expect(vm.modal.tags).toBe('');
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        vm.closeModal();

        vm.selectedView = { type: 'search' };
        vm.lastSearch = { term: 'project:Personal +home priority:M due:eom', pendingOnly: true };
        vm.openAddTask();
        expect(vm.modal.project).toBe('Personal');
        expect(vm.modal.tags).toBe('home');
        expect(vm.modal.priority).toBe('M');
        expect(vm.modal.due).toBe('eom');
    });

    test('every form field in the template has an accessible name', () => {
        const unlabelled = Array.from(document.querySelectorAll('input, textarea, select'))
            .filter((el) => el.type !== 'hidden')
            .filter((el) => !el.closest('label'))
            .filter((el) => !['aria-label', ':aria-label', 'aria-labelledby'].some((name) => el.hasAttribute(name)))
            .map((el) => el.outerHTML.slice(0, 120));
        expect(unlabelled).toEqual([]);
    });

    test('edit modal resolves off-view relations and adds/removes dependencies without replacing others', async () => {
        const backend = createMockBackend();
        const [main, blocker, completed, waiting, candidate, reverse, parent] =
            Array.from({ length: 7 }, (_, index) => `00000000-0000-0000-0000-00000000000${index + 1}`);
        backend.state.filters.push({ id: 1, name: 'Visible', filter: 'project:Visible', order: 0 });
        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') commands.push(taskArgsText(JSON.parse(init.body)));
        };
        backend.state.tasks.push(
            { uuid: main, description: 'Weekly review', status: 'pending', project: 'Visible', recur: 'weekly', parent, until: '2099-12-11', depends: [blocker, completed, waiting] },
            { uuid: blocker, description: 'File notes', status: 'pending', project: 'Visible' },
            { uuid: completed, description: 'Old draft', status: 'completed' },
            { uuid: waiting, description: 'Wait for draft', status: 'waiting' },
            { uuid: candidate, description: 'Book venue', status: 'pending' },
            { uuid: reverse, description: 'Send summary', status: 'waiting', depends: [main] },
            { uuid: parent, description: 'Review template', status: 'recurring', recur: 'weekly' },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCustomFilter(vm.filters[0]);
        await settle(vm);
        await vm.editTask(main);
        await settle(vm);

        const recurrence = document.querySelector('.modal-recurrence');
        expect(recurrence.textContent).toContain('Recurs weekly');
        expect(recurrence.textContent).toContain('Until 11.12.2099');
        expect(recurrence.textContent).toContain('Parent template: Review template');

        const toggle = [...document.querySelectorAll('.collapsible-header')].find((item) => item.textContent.trim() === 'Dependencies');
        toggle.click();
        await settle(vm);
        let panel = document.querySelector('#modal-dependencies');
        const rows = [...panel.querySelectorAll('li')].map((row) => [
            row.querySelector('.related-task').textContent.trim(),
            row.querySelector('.dependency-status').textContent,
        ]);
        expect(rows).toEqual([
            ['File notes', 'pending'], ['Old draft', 'completed'], ['Wait for draft', 'waiting'], ['Send summary', 'waiting'],
        ]);
        toggle.click();
        await settle(vm);
        toggle.click();
        await settle(vm);
        expect(commands.filter((command) => command === '+PENDING export')).toHaveLength(1);

        panel = document.querySelector('#modal-dependencies');
        const search = panel.querySelector('input[type="search"]');
        search.value = 'VENUE';
        search.dispatchEvent(new Event('input'));
        await settle(vm);
        expect(panel.querySelector('button[aria-label="Add dependency: Book venue"]')).not.toBeNull();
        search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await settle(vm);
        expect(commands).toContain(`${main} modify depends:${candidate}`);
        expect(backend.state.tasks[0].depends).toEqual([blocker, completed, waiting, candidate]);
        expect(panel.querySelector('button[aria-label="Add dependency: Book venue"]')).toBeNull();

        panel.querySelector('[aria-label="Remove dependency: Old draft"]').click();
        await settle(vm);
        expect(commands).toContain(`${main} modify depends:-${completed}`);
        expect(backend.state.tasks[0].depends).toEqual([blocker, waiting, candidate]);

        [...panel.querySelectorAll('button.related-task')].find((button) => button.textContent.trim() === 'Send summary').click();
        await settle(vm);
        expect(vm.modal.taskId).toBe(reverse);
        expect(vm.modal.description).toBe('Send summary');
    });

    test('modal restores focus to its opener and focuses an input-less dialog', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Focus me', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const card = document.querySelector('.task-card[role="button"]');
        card.focus();
        card.click();
        await settle(vm);
        expect(vm.modal.open).toBe(true);
        expect(document.activeElement).not.toBe(card);

        vm.closeModal();
        await settle(vm);
        expect(document.activeElement).toBe(card);

        await vm.showTask('uuid-1');
        await settle(vm);
        expect(vm.modal.type).toBe('show');
        const dialog = document.querySelector('.modal[role="dialog"]');
        expect(dialog.getAttribute('tabindex')).toBe('-1');
        expect(document.activeElement).toBe(dialog);

        vm.closeModal();
        await settle(vm);
        expect(document.activeElement).toBe(card);
    });

    test('attribute clear controls are standalone labelled buttons', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        vm.modal.priority = 'H';
        await settle(vm);

        const clearBtn = document.querySelector('button.clear-btn[aria-label="Clear priority"]');
        expect(clearBtn).not.toBeNull();
        expect(clearBtn.parentElement.closest('button')).toBeNull();
        expect(document.querySelectorAll('button button')).toHaveLength(0);

        clearBtn.click();
        await settle(vm);
        expect(vm.modal.priority).toBe('');
        expect(vm.modal.activeAttributeDropdown).toBeFalsy();
    });

    test('edits a task (change and clear attributes)', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({
            uuid: 'uuid-1',
            description: 'Original',
            status: 'pending',
            urgency: 1,
            project: 'Home',
            tags: ['a', 'b'],
            priority: 'M',
            due: 'today',
        });

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        await settle(vm);

        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.taskId).toBe('uuid-1');
        expect(vm.modal.description).toBe('Original');

        vm.modal.description = 'Updated';
        vm.modal.project = '';
        vm.modal.priority = '';
        vm.modal.tags = 'b, c';
        vm.modal.due = '';

        await vm.submitModal();
        await settle(vm);

        const updated = vm.tasks.find((t) => t.uuid === 'uuid-1');
        expect(updated.description).toBe('Updated');
        expect(updated.project).toBeUndefined();
        expect(updated.priority).toBeUndefined();
        expect(updated.due).toBeUndefined();
        expect(updated.tags.sort()).toEqual(['b', 'c']);
    });

    test('adds/edits/deletes annotations and shows details output', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1.5, project: 'Home' });

        const confirmSpy = jest.spyOn(global, 'confirm').mockImplementation(() => true);

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        await settle(vm);

        expect(String(vm.modal.taskDetailsOutput)).toContain('UUID: uuid-1');

        vm.modal.annotationDraft = 'note 1';
        expect(vm.renderMarkdown('**hi**')).toContain('<strong>hi</strong>');
        expect(vm.renderMarkdown('See https://example.com now')).toContain('<a href="https://example.com"');

        const markdownHost = document.createElement('div');
        markdownHost.innerHTML = vm.renderMarkdown('[Docs](https://example.com) and `https://code.example`');
        expect(markdownHost.querySelectorAll('a')).toHaveLength(1);
        expect(markdownHost.querySelector('a').textContent).toBe('Docs');
        expect(markdownHost.querySelector('code a')).toBeNull();
        await vm.addAnnotation();
        await settle(vm);
        expect(vm.toast.text).toContain('Added annotation');
        expect(vm.modal.annotations).toHaveLength(1);

        const anno = vm.modal.annotations[0];
        vm.startEditAnnotation(anno);
        vm.modal.annotationEditDraft = 'note 2';
        await vm.saveEditAnnotation(anno);
        await settle(vm);
        expect(vm.toast.text).toContain('Updated annotation');
        expect(vm.modal.annotations.some((a) => a.description === 'note 2')).toBe(true);

        const updatedAnno = vm.modal.annotations.find((a) => a.description === 'note 2');
        await vm.deleteAnnotation(updatedAnno);
        await settle(vm);
        expect(vm.toast.text).toContain('Deleted annotation');
        expect(vm.modal.annotations).toHaveLength(0);

        confirmSpy.mockRestore();
    });

    test('add task sends structured attributes as separate raw arguments', async () => {
        const backend = createMockBackend();
        const seen = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        vm.modal.description = 'Fix share\\docs 12" screen';
        vm.modal.project = 'Home Office';
        vm.modal.tags = 'tech';
        await vm.submitModal();
        await settle(vm);

        expect(seen).toContainEqual(['add', 'Fix', 'share\\docs', '12"', 'screen', 'project:Home Office', '+tech']);
        const added = backend.state.tasks.find((task) => task.project === 'Home Office');
        expect(added.description).toBe('Fix share\\docs 12" screen');
    });

    test('attribute completion replaces only the current tag and Enter keeps typed values', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Hello', status: 'pending', urgency: 1, project: 'foobar', tags: ['home'] });
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openAddTask();
        await settle(vm);

        const typeInto = async (attribute, value) => {
            if (vm.modal.activeAttributeDropdown !== attribute) vm.toggleAttributeDropdown(attribute);
            await settle(vm);
            const input = vm.$refs.attributeInput;
            vm.modal.attributeInputValue = value;
            input.value = value;
            input.selectionStart = value.length;
            input.selectionEnd = value.length;
            await vm.handleAttributeInput({ target: input });
            await settle(vm);
            return input;
        };

        await typeInto('tags', 'work, ho');
        expect(vm.completion.suggestions).toEqual(['home']);
        vm.selectAttributeSuggestion('home');
        expect(vm.modal.tags).toBe('work, home');

        let input = await typeInto('project', 'foo');
        expect(vm.completion.suggestions).toEqual(['foobar']);
        await vm.handleAttributeKeydown(dispatchKey(input, 'Enter'));
        expect(vm.modal.project).toBe('foo');

        input = await typeInto('project', 'fo');
        await vm.handleAttributeKeydown(dispatchKey(input, 'ArrowDown'));
        await vm.handleAttributeKeydown(dispatchKey(input, 'Enter'));
        expect(vm.modal.project).toBe('foobar');

        // A value still pending in an open dropdown is applied on submit.
        vm.modal.description = 'Pending value';
        await typeInto('project', 'Typed');
        await vm.submitModal();
        await settle(vm);
        expect(backend.state.tasks.find((task) => task.description === 'Pending value').project).toBe('Typed');
    });

    test('edit modal rejects an empty description and stays open', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Keep me', status: 'pending', urgency: 1 });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        vm.modal.description = '';
        await vm.submitModal();
        expect(vm.modal.open).toBe(true);
        expect(vm.toast.type).toBe('error');
        expect(backend.state.tasks[0].description).toBe('Keep me');
    });

    test('editTask ignores responses from superseded requests', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push(
            { uuid: 'uuid-1', description: 'First', status: 'pending', urgency: 1 },
            { uuid: 'uuid-2', description: 'Second', status: 'pending', urgency: 1 },
        );
        let releaseFirst = null;
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            if (Array.isArray(args) && args.length === 1 && args[0] === 'uuid-1') {
                await new Promise((resolve) => { releaseFirst = resolve; });
            }
            return null;
        };

        const first = vm.editTask('uuid-1');
        await settle(vm);
        await vm.editTask('uuid-2');
        releaseFirst();
        await first;
        expect(vm.modal.taskId).toBe('uuid-2');
    });

    test('annotation refresh updates planner and grouped task copies', async () => {
        const backend = createMockBackend();
        const task = { uuid: 'uuid-1', description: 'Annotated', status: 'pending', urgency: 1, annotations: [{ entry: '1', description: 'note' }] };
        backend.state.tasks.push(task);
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const stale = { ...task, annotations: [] };
        vm.planner.tasks = [stale];
        vm.taskGroups = [{ key: null, name: null, tasks: [stale] }];
        await vm.refreshTaskAnnotations('uuid-1');
        expect(vm.planner.tasks[0].annotations).toHaveLength(1);
        expect(vm.taskGroups[0].tasks[0].annotations).toHaveLength(1);
    });

    test('Modal X button respects unsaved-changes safety (double-press)', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openAddTask();
        await settle(vm);

        const closeBtn = document.querySelector('section.modal button[aria-label="Close"]');
        expect(closeBtn).toBeTruthy();

        // Clean modal closes immediately.
        closeBtn.click();
        await settle(vm);
        expect(vm.modal.open).toBe(false);

        // Dirty modal requires confirmation: first click shows hint.
        vm.openAddTask();
        await settle(vm);
        vm.modal.description = 'Dirty';
        await settle(vm);

        const closeBtnDirty = document.querySelector('section.modal button[aria-label="Close"]');
        expect(closeBtnDirty).toBeTruthy();

        closeBtnDirty.click();
        await settle(vm);
        expect(vm.modal.open).toBe(true);
        expect(vm.modalEscHintVisible).toBe(true);
        expect(closeBtnDirty.classList.contains('danger')).toBe(true);

        // Second click discards changes and closes.
        closeBtnDirty.click();
        await settle(vm);
        expect(vm.modal.open).toBe(false);
    });

    test('add/edit modal independently adds, changes, and clears dates through chips', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'scheduled';
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openAddTask();
        await settle(vm);

        const chip = (field) => document.querySelector(`[data-date-field="${field}"]`);
        const addDate = () => document.querySelector('.date-picker button');
        expect(chip('scheduled').textContent.trim()).toBe('Scheduled date');
        expect(chip('due')).toBeNull();

        addDate().click();
        await settle(vm);
        expect(document.activeElement.textContent.trim()).toBe('Due');
        expect([...document.querySelectorAll('.date-picker-options button')].map((btn) => btn.textContent.trim()))
            .toEqual(['Due', 'Wait', 'Until']);
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle(vm);
        expect(document.activeElement === addDate()).toBe(true);

        const typeDate = async (label, text) => {
            addDate().click();
            await settle(vm);
            [...document.querySelectorAll('.date-picker-options button')].find((btn) => btn.textContent.trim() === label).click();
            await settle(vm);
            const input = document.activeElement;
            expect(input.getAttribute('aria-label')).toBe(`${label} date`);
            input.value = text;
            input.dispatchEvent(new Event('input'));
            await settle(vm);
            return input;
        };

        vm.modal.description = 'Dated task';
        (await typeDate('Due', '2026-12-11')).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await settle(vm);
        expect(chip('due').textContent.trim()).toBe('Due 11.12.');
        const wait = await typeDate('Wait', 'to');
        expect(vm.completion.suggestions).toEqual(['today', 'tomorrow']);
        wait.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        wait.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await vm.submitModal();

        const created = backend.state.tasks.find((t) => t.description === 'Dated task');
        expect(created).toMatchObject({ due: '2026-12-11', wait: 'today' });
        expect(created.scheduled).toBeUndefined();

        await vm.editTask(created.uuid);
        await settle(vm);
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        const clear = document.querySelector('button.clear-btn[aria-label="Clear Due"]');
        expect(clear.previousElementSibling === chip('due')).toBe(true);
        clear.click();
        await typeDate('Until', 'eom');
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        await vm.submitModal();

        const updated = backend.state.tasks.find((t) => t.uuid === created.uuid);
        expect(updated).toMatchObject({ until: 'eom', wait: 'today' });
        expect(updated.due).toBeUndefined();
    });

    test('relative quick date buttons in the modal count from the current value', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_presets = [
            { label: 'Today', value: 'today' },
            { label: 'Tomorrow', value: 'tomorrow' },
            { label: '+1 day', value: '{field}+1d' },
        ];
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Stored', status: 'pending', urgency: 1, due: '20261224T230000Z' });
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const chip = (field) => document.querySelector(`[data-date-field="${field}"]`);
        const plusDay = () => document.querySelector('.modal-form .attribute-dropdown [aria-label="+1 day ({field}+1d)"]');

        // Add dialog: no date yet counts from today, a picked one from that pick.
        vm.openAddTask();
        await settle(vm);
        chip('due').click();
        await settle(vm);
        plusDay().click();
        await settle(vm);
        expect(vm.modal.due).toBe('today+1d');
        vm.modal.due = 'tomorrow';
        chip('due').click();
        await settle(vm);
        plusDay().click();
        await settle(vm);
        expect(vm.modal.due).toBe('tomorrow+1d');
        vm.closeModal();
        await settle(vm);

        // Edit dialog: an unchanged stored date is referenced by its field.
        await vm.editTask('uuid-1');
        await settle(vm);
        chip('due').click();
        await settle(vm);
        plusDay().click();
        await settle(vm);
        expect(vm.modal.due).toBe('due+1d');
    });

    test('modal date dropdown offers the same quick picks as the list reschedule popover', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openAddTask();
        await settle(vm);

        const chip = (field) => document.querySelector(`[data-date-field="${field}"]`);
        const dropdown = () => document.querySelector('.modal-form .attribute-dropdown');
        chip('due').click();
        await settle(vm);
        expect(Array.from(dropdown().querySelectorAll('.reschedule-toolbar [aria-label]')).map((control) => control.getAttribute('aria-label')))
            .toEqual(['Today', 'Tomorrow', 'Next week', 'Calendar', 'Clear']);
        expect(dropdown().querySelector('[aria-label="Set"]')).toBeTruthy();

        dropdown().querySelector('[aria-label="Tomorrow"]').click();
        await settle(vm);
        expect(vm.modal.due).toBe('tomorrow');
        expect(vm.modal.activeAttributeDropdown).toBeNull();

        // Calendar picks only fill the input until confirmed.
        chip('due').click();
        await settle(vm);
        const calendar = dropdown().querySelector('input[type="date"]');
        calendar.value = '2026-12-24';
        calendar.dispatchEvent(new Event('change'));
        await settle(vm);
        expect(vm.modal.attributeInputValue).toBe('2026-12-24');
        expect(vm.modal.due).toBe('tomorrow');
        jest.advanceTimersByTime(300);
        expect(vm.modal.activeAttributeDropdown).toBe('due');
        dropdown().querySelector('[aria-label="Set"]').click();
        await settle(vm);
        expect(vm.modal.due).toBe('2026-12-24');

        chip('due').click();
        await settle(vm);
        dropdown().querySelector('[aria-label="Clear"]').click();
        await settle(vm);
        expect(vm.modal.due).toBe('');
        expect(vm.modal.activeAttributeDropdown).toBeNull();

        vm.toggleAttributeDropdown('project');
        await settle(vm);
        expect(dropdown().querySelector('.reschedule-toolbar')).toBeNull();
    });

    test('add/edit modal sets, validates, and changes recurrence', async () => {
        const backend = createMockBackend();
        const seen = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/task' && method === 'POST') seen.push(JSON.parse(String(init.body)).args);
            return null;
        };
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openAddTask();
        await settle(vm);

        const repeatChip = () => Array.from(document.querySelectorAll('.modal-form .attribute-btn')).find((btn) => btn.textContent.includes('Repeat'));
        repeatChip().click();
        await settle(vm);
        expect(vm.completion.suggestions).toEqual(['daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly']);
        vm.selectAttributeSuggestion('weekly');
        await settle(vm);
        expect(repeatChip().textContent.trim()).toBe('Repeat weekly');

        vm.modal.description = 'Water plants';
        await vm.submitModal();
        expect(vm.toast.text).toBe('An iterative task needs a due, scheduled or wait date');
        expect(backend.state.tasks).toHaveLength(0);

        vm.modal.scheduled = 'tomorrow';
        await vm.submitModal();
        await settle(vm);
        expect(backend.state.tasks[0]).toMatchObject({ description: 'Water plants', scheduled: 'tomorrow', iter: 'weekly', iter_type: 'fixed' });

        backend.state.tasks.push({ uuid: 'it', description: 'Review', status: 'iterative', wait: '20991231T000000Z', iter: 'weekly', iter_type: 'chained' });
        await vm.editTask('it');
        await settle(vm);
        expect(repeatChip().textContent.trim()).toBe('Repeat weekly');
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        const modes = document.querySelector('[aria-label="Iteration type"]');
        expect(modes.querySelector('[aria-pressed="true"]').textContent.trim()).toBe('Chained');
        modes.querySelectorAll('button')[1].click();
        await settle(vm);
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        seen.length = 0;
        await vm.submitModal();
        await settle(vm);
        expect(seen[0]).toEqual(['it', 'modify', 'iter_type:fixed+']);

        await vm.editTask('it');
        await settle(vm);
        vm.modal.recur = 'monthly';
        seen.length = 0;
        await vm.submitModal();
        await settle(vm);
        expect(seen[0]).toEqual(['it', 'modify', 'iter:monthly']);

        await vm.editTask('it');
        await settle(vm);
        document.querySelector('[aria-label="Clear repeat"]').click();
        await settle(vm);
        seen.length = 0;
        await vm.submitModal();
        await settle(vm);
        expect(seen[0]).toEqual(['it', 'modify', 'iter:', 'iter_type:']);

        // Changing the recurrence of an instance applies to the whole series.
        backend.state.tasks.push({ uuid: 'inst', description: 'Instance', status: 'pending', due: '20991231T000000Z', recur: 'weekly', parent: 'tmpl' });
        await vm.editTask('inst');
        await settle(vm);
        expect(vm.modal.recur).toBe('weekly');
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
        vm.modal.recur = 'monthly';
        expect(vm.isModalUnchangedOrEmpty()).toBe(false);
        seen.length = 0;
        await vm.submitModal();
        await settle(vm);
        expect(seen[0]).toEqual(['rc.recurrence.confirmation=yes', 'inst', 'mod', 'recur:monthly']);
    });

    test('edit modal names the parent template of a recurring instance instead of its UUID', async () => {
        const backend = createMockBackend();
        const template = 'cc81fd76-ee4d-4c29-9a0d-c66fdd99aec3';
        backend.state.tasks.push(
            { uuid: template, description: 'Impregnate boots', status: 'recurring', recur: 'monthly', due: '20991231T000000Z' },
            { uuid: '11111111-2222-4333-8444-555555555555', description: 'Impregnate boots', status: 'pending', recur: 'monthly', parent: template },
        );

        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectBuiltin('inbox');
        await settle(vm);
        expect(vm.tasks.some((task) => task.uuid === template)).toBe(false);
        await vm.editTask('11111111-2222-4333-8444-555555555555');
        await settle(vm);

        const button = document.querySelector('.related-task');
        expect(button.textContent.trim()).toBe('Impregnate boots');
    });

    test('task cards show relative dates and the modal edits stored dates in readable form', async () => {
        const backend = createMockBackend();
        const stamp = (daysFromNow, hour = null) => {
            const date = new Date();
            date.setDate(date.getDate() + daysFromNow);
            if (hour === null) return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}T000000Z`;
            date.setHours(hour, 58, 0, 0);
            return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
        };
        backend.state.tasks.push(
            { uuid: 'late', description: 'Late', status: 'pending', urgency: 3, due: stamp(-2) },
            { uuid: 'today', description: 'Today', status: 'pending', urgency: 2, due: stamp(0, 23) },
            { uuid: 'soon', description: 'Soon', status: 'pending', urgency: 1, due: stamp(1) },
            { uuid: 'done', description: 'Done', status: 'completed', end: stamp(0, 8), urgency: 0 },
        );
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectBuiltin('all');
        await settle(vm);

        const card = (uuid) => document.querySelector(`.task-card[data-task-uuid="${uuid}"]`);
        expect(card('late').querySelector('.meta-due').classList.contains('overdue')).toBe(true);
        expect(card('today').querySelector('.meta-due .meta-text').textContent).toBe('Today 23:58');
        expect(card('today').querySelector('.meta-due').classList.contains('today')).toBe(true);
        expect(card('soon').querySelector('.meta-due .meta-text').textContent).toBe('Tomorrow');
        expect(card('soon').querySelector('.meta-due').getAttribute('title')).toMatch(/^Due \d{2}\.\d{2}\.\d{4}$/);
        expect(card('done').querySelector('.meta-end .meta-text').textContent).toBe('Today 08:58');
        expect(card('done').querySelector('.urgency')).toBeNull();

        await vm.editTask('today');
        await settle(vm);
        vm.toggleAttributeDropdown('due');
        await settle(vm);
        expect(vm.modal.attributeInputValue).toMatch(/^\d{4}-\d{2}-\d{2}T23:58$/);
        vm.commitAttributeInput();
        expect(vm.modal.due).toBe(backend.state.tasks.find((t) => t.uuid === 'today').due);
        expect(vm.isModalUnchangedOrEmpty()).toBe(true);
    });

    test('task description textarea flattens pasted newlines and keeps completion and Enter submit', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-99', description: 'Existing task', status: 'pending', project: 'Home' });
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.openAddTask();
        await settle(vm);

        const input = vm.$refs.modalInput;
        expect(input.tagName).toBe('TEXTAREA');
        expect(input.rows).toBe(1);
        input.value = 'Long\ndescription project:Ho';
        input.dispatchEvent(new Event('input'));
        await settle(vm);
        expect(input.value).toBe('Long description project:Ho');
        expect(vm.completion.suggestions).toEqual(['project:Home']);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await settle(vm);
        expect(input.value).toBe('Long description project:Home');
        expect(vm.modal.open).toBe(true);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        await settle(vm);
        expect(backend.state.tasks).toContainEqual(expect.objectContaining({ description: 'Long description', project: 'Home' }));
    });

    test('edit modal shows configured field from export', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'scheduled';

        // Simulate a task list export that doesn't include `scheduled`.
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Scheduled', status: 'pending', urgency: 1 });

        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;

            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.trim() !== 'uuid-1 export') return null;

            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        success: true,
                        output: JSON.stringify([{ uuid: 'uuid-1', scheduled: 'tomorrow' }]),
                        error: '',
                    };
                },
                async text() {
                    return JSON.stringify({ success: true });
                },
            };
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        await settle(vm);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.scheduled).toBe('tomorrow');
    });

    test('edit modal resolves abbreviated schedule field (schedule -> scheduled)', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'schedule';

        // List view task does not include the scheduling field.
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Scheduled', status: 'pending', urgency: 1 });

        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname !== '/api/task' || method !== 'POST') return null;

            const body = init.body ? JSON.parse(String(init.body)) : {};
            const args = taskArgsText(body);
            if (args.trim() !== 'uuid-1 export') return null;

            return {
                ok: true,
                status: 200,
                async json() {
                    return {
                        success: true,
                        output: JSON.stringify([{ uuid: 'uuid-1', scheduled: 'tomorrow' }]),
                        error: '',
                    };
                },
            };
        };

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.editTask('uuid-1');
        await settle(vm);

        expect(vm.modal.open).toBe(true);
        expect(vm.modal.type).toBe('edit');
        expect(vm.modal.scheduled).toBe('tomorrow');
    });

    test('modal completion keyboard flow applies selected suggestion', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openCommandModal('exec');
        await settle(vm);

        const input = vm.$refs.modalInput;
        expect(input).toBeTruthy();

        vm.modal.value = 'st';
        input.value = 'st';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        const tabEvent = dispatchKey(input, 'Tab');
        await vm.handleCompletionKeydown(tabEvent, 'modal.value', 'submitModal');
        await settle(vm);

        expect(tabEvent.preventDefault).toHaveBeenCalled();
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['status:', 'status:pending', 'status:completed']);

        const enterEvent = dispatchKey(input, 'Enter');
        await vm.handleCompletionKeydown(enterEvent, 'modal.value', 'submitModal');
        await settle(vm);

        expect(vm.modal.value).toBe('status:');
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['pending', 'completed', 'deleted', 'waiting']);

        const arrowEvent = dispatchKey(input, 'ArrowDown');
        await vm.handleCompletionKeydown(arrowEvent, 'modal.value', 'submitModal');
        await settle(vm);

        expect(vm.completion.selectedIndex).toBe(1);

        const enterEvent2 = dispatchKey(input, 'Enter');
        await vm.handleCompletionKeydown(enterEvent2, 'modal.value', 'submitModal');
        await settle(vm);

        expect(vm.modal.value).toBe('status:completed');
        expect(vm.completion.visible).toBe(false);
        expect(vm.completion.suggestions).toEqual([]);
    });

    test('modal completion click selection retriggers nested suggestions', async () => {
        const backend = createMockBackend();

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.openCommandModal('exec');
        await settle(vm);

        const input = vm.$refs.modalInput;
        expect(input).toBeTruthy();

        vm.modal.value = 'st';
        input.value = 'st';
        input.selectionStart = 2;
        input.selectionEnd = 2;

        const tabEvent = dispatchKey(input, 'Tab');
        await vm.handleCompletionKeydown(tabEvent, 'modal.value', 'submitModal');
        await settle(vm);

        expect(vm.completion.suggestions[0]).toBe('status:');

        await vm.applyModalCompletion('modal.value', 'status:');
        await settle(vm);

        expect(vm.modal.value).toBe('status:');
        expect(vm.completion.visible).toBe(true);
        expect(vm.completion.suggestions).toEqual(['pending', 'completed', 'deleted', 'waiting']);
    });
});
