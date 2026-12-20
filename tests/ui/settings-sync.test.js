const { describe, expect, jest, test } = require('bun:test');
const { createMockBackend } = require('./mockBackend.js');
const { mountWithBackend, settle, setupUiTest } = require('./helpers.js');

describe('Settings page, taskrc editor and sync', () => {
    setupUiTest();

    test('pulls down at top to sync and refresh', async () => {
        const backend = createMockBackend();
        backend.state.tasks.push({ uuid: 'uuid-1', description: 'Before', status: 'pending', urgency: 1.5 });

        // Force touch device detection.
        window.ontouchstart = () => {};

        const { vm } = mountWithBackend(backend);
        await settle(vm);

        // Delay the actual sync request so we can observe the visual state.
        const commands = [];
        backend.state.beforeFetch = async ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') {
                commands.push('sync');
                await new Promise((resolve) => setTimeout(resolve, 50));
                return null;
            }
            if (pathname !== '/api/task' || method !== 'POST') return null;
            const args = JSON.parse(String(init.body)).args;
            commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            return null;
        };

        const main = document.querySelector('main.main');
        expect(main).toBeTruthy();

        // Ensure scroller is at top.
        main.scrollTop = 0;

        const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
        touchStart.touches = [{ clientX: 100, clientY: 10, identifier: 1 }];
        main.dispatchEvent(touchStart);

        const touchMove = new Event('touchmove', { bubbles: true, cancelable: true });
        touchMove.touches = [{ clientX: 100, clientY: 120, identifier: 1 }];
        touchMove.preventDefault = jest.fn();
        main.dispatchEvent(touchMove);

        const touchEnd = new Event('touchend', { bubbles: true, cancelable: true });
        touchEnd.changedTouches = [{ clientX: 100, clientY: 120, identifier: 1 }];
        main.dispatchEvent(touchEnd);

        await settle(vm);

        const indicator = document.querySelector('.pull-refresh-indicator');
        expect(indicator).toBeTruthy();
        expect(indicator.classList.contains('spinning')).toBe(true);

        jest.advanceTimersByTime(60);
        await settle(vm);

        expect(commands).toContain('sync');
        expect(commands.some((args) => args.includes('export'))).toBe(true);
        expect(indicator.classList.contains('spinning')).toBe(false);
    });

    test('runs sync and displays toast', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        await vm.runSync();
        await settle(vm);

        expect(vm.toast.text).toContain('Sync OK');
        expect(vm.syncStatus.lastSync).toMatchObject({ success: true, trigger: 'manual' });
        expect(document.querySelector('button.sync-btn').getAttribute('title')).toMatch(/^Sync — last: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} \(ok\)$/);
    });

    test('sync button label shows the last sync and refreshes on focus and every minute', async () => {
        const backend = createMockBackend();
        backend.state.lastSync = { at: '2026-12-11T09:03:00.000Z', success: true, error: null, trigger: 'auto' };
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        const button = document.querySelector('button.sync-btn');
        expect(button.getAttribute('title')).toBe('Sync — last: 11.12.2026 10:03 (ok)');
        expect(button.getAttribute('aria-label')).toBe('Sync — last: 11.12.2026 10:03 (ok)');

        backend.state.lastSync = { at: '2026-12-11T09:18:00.000Z', success: false, error: 'Could not connect', trigger: 'periodic' };
        window.dispatchEvent(new Event('focus'));
        await settle(vm);
        expect(button.getAttribute('title')).toBe('Sync — last: 11.12.2026 10:18 (failed: Could not connect)');

        backend.state.syncConfigured = false;
        jest.advanceTimersByTime(60 * 1000);
        await settle(vm);
        expect(button.getAttribute('aria-label')).toBe('Sync not configured');
    });

    test('sidebar sync refreshes tasks when task list visible', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        expect(vm.mainMode).toBe('tasks');
        expect(vm.showTaskrc).toBe(false);

        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') commands.push('sync');
            if (pathname === '/api/task' && method === 'POST') {
                const args = JSON.parse(String(init.body)).args;
                commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            }
            return null;
        };

        const syncButton = document.querySelector('button.sync-btn');
        expect(syncButton).toBeTruthy();

        syncButton.click();
        await settle(vm);

        expect(commands).toContain('sync');
        expect(commands.some((args) => args.includes('export'))).toBe(true);
    });

    test('sidebar sync does not refresh when output visible', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);

        vm.mainMode = 'output';
        vm.mainOutput = 'Hello';
        await settle(vm);

        const commands = [];
        backend.state.beforeFetch = ({ pathname, method, init }) => {
            if (pathname === '/api/sync' && method === 'POST') commands.push('sync');
            if (pathname === '/api/task' && method === 'POST') {
                const args = JSON.parse(String(init.body)).args;
                commands.push(Array.isArray(args) ? args.join(' ') : String(args));
            }
            return null;
        };

        const syncButton = document.querySelector('button.sync-btn');
        expect(syncButton).toBeTruthy();

        syncButton.click();
        await settle(vm);

        expect(commands).toEqual(['sync']);
    });

    test('app settings save + reset work from settings panel', async () => {
        const backend = createMockBackend();
        backend.state.settings.reschedule_field = 'wait';

        const { vm } = mountWithBackend(backend);
        vm.openSettings();
        await settle(vm);

        expect(vm.settingsAppLoaded.reschedule_field).toEqual(['wait']);
        expect(vm.settingsAppDraft.reschedule_field).toEqual(['wait']);

        vm.settingsAppDraft.reschedule_field = ['schedule', 'due'];
        await settle(vm);

        vm.resetAppSettingsDraft();
        expect(vm.settingsAppDraft.reschedule_field).toEqual(['wait']);

        vm.settingsAppDraft.reschedule_field = ['schedule'];
        await vm.saveAppSettings();
        await settle(vm);

        expect(backend.state.settings.reschedule_field).toBe('scheduled');
        expect(vm.settingsAppLoaded.reschedule_field).toEqual(['scheduled']);
        expect(vm.toast.text).toContain('Saved app settings');
    });

    test('loads and saves taskrc in settings', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await settle(vm);

        expect(vm.currentTitle).toBe('Settings');
        expect(vm.taskrcText).toContain('data.location=/tmp');

        vm.taskrcText += '# comment\n';
        await vm.saveTaskrc();
        await settle(vm);

        expect(backend.state.taskrc).toContain('# comment');
        expect(vm.toast.text).toContain('Saved taskrc');
    });

    test('settings reload replaces editor content and dirty state toggles Save', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await settle(vm);

        const saveBtn = Array.from(document.querySelectorAll('button')).find((btn) => btn.textContent === 'Save taskrc');
        const reloadBtn = Array.from(document.querySelectorAll('button')).find((btn) => btn.textContent === 'Reload');
        expect(saveBtn).toBeTruthy();
        expect(reloadBtn).toBeTruthy();

        expect(vm.taskrcDirty).toBe(false);
        expect(saveBtn.disabled).toBe(true);

        vm.taskrcText += '# changed\n';
        await settle(vm);
        expect(vm.taskrcDirty).toBe(true);
        expect(saveBtn.disabled).toBe(false);

        backend.state.taskrc = 'data.location=/var\n';
        reloadBtn.click();
        await settle(vm);
        expect(vm.taskrcText).toContain('data.location=/var');
        expect(vm.taskrcDirty).toBe(false);
        expect(saveBtn.disabled).toBe(true);
    });

    test('quick date buttons are edited on the settings page', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        vm.openSettings();
        await settle(vm);

        const value = document.querySelector('.settings-view input[aria-label="Button 2 value"]');
        expect(value.value).toBe('tomorrow');
        value.value = '{field}+1d';
        value.dispatchEvent(new Event('input'));
        const label = document.querySelector('.settings-view input[aria-label="Button 2 label"]');
        label.value = '+1 day';
        label.dispatchEvent(new Event('input'));
        await settle(vm);
        // The draft has its own copies: the loaded settings stay untouched until saved.
        expect(vm.settingsAppLoaded.reschedule_presets[1]).toEqual({ label: 'Tomorrow', value: 'tomorrow' });
        expect(vm.settingsDirty).toBe(true);

        await vm.saveAppSettings();
        await settle(vm);
        expect(backend.state.settings.reschedule_presets[1]).toEqual({ label: '+1 day', value: '{field}+1d' });
        expect(vm.settingsAppLoaded.reschedule_presets[1]).toEqual({ label: '+1 day', value: '{field}+1d' });
        expect(vm.settingsDirty).toBe(false);
    });

    test('settings page hides navigation entries and saves everything with one button', async () => {
        const backend = createMockBackend();
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        vm.selectCompleted();
        await settle(vm);

        const navLabels = () => Array.from(document.querySelectorAll('.sidebar-nav > .nav-item .nav-label')).map((el) => el.textContent.trim());
        expect(navLabels()).toEqual(expect.arrayContaining(['Planner', 'Completed']));

        vm.openSettings();
        await settle(vm);
        const save = () => Array.from(document.querySelectorAll('.settings-save-bar button')).find((btn) => btn.textContent.includes('Save'));
        expect(vm.settingsDirty).toBe(false);
        // The save bar only appears with unsaved changes.
        expect(document.querySelector('.settings-save-bar')).toBeNull();

        const toggle = (label) => document.querySelector(`.settings-view button[aria-label="${label}"]`);
        toggle('Hide Completed').click();
        toggle('Hide Today').click();
        // Every sidebar entry is one row of one list, reordered with up/down buttons.
        toggle('Move Completed up').click();
        toggle('Move Completed up').click();
        await settle(vm);
        expect(vm.settingsDirty).toBe(true);
        expect(document.querySelector('.settings-dirty').textContent).toBe('Unsaved changes');
        expect(Array.from(document.querySelectorAll('.settings-list[aria-label="Sidebar entries"] .settings-label')).map((el) => el.textContent))
            .toEqual(['Search', 'Planner', 'Inbox', 'Today', 'Completed', 'Next', 'All', 'Filters', 'Projects']);
        expect(toggle('Move Search up').disabled).toBe(true);

        save().click();
        await settle(vm);
        expect(backend.state.settings.nav_completed).toBe(false);
        expect(backend.state.builtinFilters.today.visible).toBe(false);
        expect(backend.state.settings.nav_order).toBe('search,planner,inbox,today,completed,next,all,filters,projects');
        expect(vm.toast.text).toBe('Saved settings');
        expect(vm.settingsDirty).toBe(false);
        expect(document.querySelector('.settings-save-bar')).toBeNull();
        expect(navLabels()).not.toContain('Completed');
        expect(navLabels()).not.toContain('Today');
        expect(navLabels()).toEqual(['Add', 'Search', 'Planner', 'Inbox', 'Next', 'All']);
        // The hidden view is left for the default one.
        expect(vm.selectedView).toEqual({ type: 'builtin', key: 'next' });
    });

    test('Search is a sidebar entry like the others: it can move and hide', async () => {
        const backend = createMockBackend();
        backend.state.settings.nav_order = 'planner,inbox,search,today,next,all,completed,filters,projects';
        const { vm } = mountWithBackend(backend);
        await settle(vm);
        const navLabels = () => Array.from(document.querySelectorAll('.sidebar-nav > .nav-item .nav-label')).map((el) => el.textContent.trim());
        expect(navLabels().slice(0, 5)).toEqual(['Add', 'Planner', 'Inbox', 'Search', 'Today']);

        vm.selectSearch();
        await settle(vm);
        vm.applyAppSettings({ ...backend.state.settings, nav_search: false });
        await settle(vm);
        expect(navLabels()).not.toContain('Search');
        expect(vm.selectedView.type).not.toBe('search');
    });

    test('settings: load/save error paths show toast and keep loaded copy stable', async () => {
        const backend = createMockBackend();
        backend.state.taskrc = 'data.location=/tmp\n';

        backend.state.beforeFetch = ({ pathname, method }) => {
            if (pathname === '/api/taskrc' && method === 'GET') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'backend down';
                    },
                };
            }
            return null;
        };

        const { vm } = mountWithBackend(backend);

        vm.openSettings();
        await settle(vm);

        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Error loading taskrc');

        // Now allow loading, but fail saving.
        backend.state.beforeFetch = ({ pathname, method }) => {
            if (pathname === '/api/taskrc' && method === 'PUT') {
                return {
                    ok: false,
                    status: 500,
                    async text() {
                        return 'no write';
                    },
                };
            }
            return null;
        };

        // Force-load the taskrc.
        await vm.loadTaskrc();
        await settle(vm);

        expect(vm.taskrcText).toContain('data.location=/tmp');
        expect(vm.loadedTaskrcText).toContain('data.location=/tmp');

        vm.taskrcText += '# changed\n';
        await settle(vm);

        await vm.saveTaskrc();
        await settle(vm);

        expect(vm.toast.type).toBe('error');
        expect(vm.toast.text).toContain('Error saving taskrc');
        expect(vm.loadedTaskrcText).toContain('data.location=/tmp');
    });
});
