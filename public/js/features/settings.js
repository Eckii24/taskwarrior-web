// Settings page: app settings, raw taskrc editor and taskrc color rules.

import * as TaskColors from '../lib/task-colors.js';
import { copyPresets } from '../lib/reschedule-presets.js';
import { moveNavEntry, NAV_ICONS, orderedNavEntries } from '../lib/sidebar.js';

// Defaults until the first GET /api/settings answers. The backend (app-settings.js)
// validates, normalizes and always sends every key; only the defaults live here.
const DEFAULT_APP_SETTINGS = {
    reschedule_field: ['due'],
    reschedule_presets: copyPresets(),
    planner_date_field: 'scheduled',
    planner_days: 5,
    planner_start: 'monday',
    planner_capacity: 0,
    completed_days: 30,
    plan_evening_time: '17:00',
    plan_week_day: 'sunday',
    plan_week_done: '',
    calendar_show: 'scheduled,due,wait',
    calendar_move: 'scheduled',
    nav_planner: true,
    nav_search: true,
    nav_completed: true,
    nav_filters: true,
    nav_projects: true,
    nav_order: 'search,planner,inbox,today,next,all,completed,filters,projects',
};

// reschedule_field arrives as a comma separated string and is edited as a list.
function normalizeAppSettings(raw = {}) {
    const fields = String(raw.reschedule_field || '').split(',').map((value) => value.trim()).filter(Boolean);
    return {
        ...DEFAULT_APP_SETTINGS,
        ...raw,
        reschedule_field: fields.length > 0 ? fields : DEFAULT_APP_SETTINGS.reschedule_field,
        reschedule_presets: copyPresets(raw.reschedule_presets),
    };
}

// Draft and loaded settings must not share the nested preset objects.
function copyAppSettings(settings) {
    return { ...settings, reschedule_presets: copyPresets(settings?.reschedule_presets) };
}

export function createSettingsFeature({ apiClient, queryService }) {
    return {
        data() {
            return {
                showTaskrc: false,
                taskrcText: '',
                loadedTaskrcText: '',
                // TaskWarrior color rules
                taskrcColorRules: {},
                taskrcDueDays: 7,
                // rc.rule.precedence.color ('' = Taskwarrior default).
                taskrcColorPrecedence: '',
                taskrcLoaded: false,
                taskrcLoading: false,
                taskrcLoadPromise: null,
                settingsAppDraft: copyAppSettings(DEFAULT_APP_SETTINGS),
                settingsAppLoaded: { ...DEFAULT_APP_SETTINGS },
            };
        },
        computed: {
            // Visible sidebar entries in their order (saved settings).
            sidebarEntries() {
                return orderedNavEntries(this.settingsAppLoaded.nav_order).filter((entry) => this.navEntryVisible(entry, false));
            },

            // Every sidebar entry in the draft's order, for the settings page.
            settingsNavRows() {
                return orderedNavEntries(this.settingsAppDraft.nav_order);
            },

            dateFieldHints() {
                return {
                    due: 'Deadline',
                    scheduled: 'When to start working on it',
                    wait: 'Hidden until this date',
                    until: 'Deleted after this date',
                };
            },

            settingsDirty() {
                return this.isAppSettingsDirty() || this.isBuiltinDraftDirty();
            },

            taskrcDirty() {
                return this.taskrcText !== this.loadedTaskrcText;
            },
        },
        methods: {
            navIcon(key) {
                return NAV_ICONS[key] || NAV_ICONS.filter;
            },

            // Saves one app setting at once (view toolbars): applied optimistically,
            // rolled back with a toast when the backend refuses it.
            async saveAppSetting(key, value, failure = 'Failed to save the setting') {
                const previous = this.settingsAppLoaded[key];
                this.settingsAppLoaded = { ...this.settingsAppLoaded, [key]: value };
                const result = await apiClient.updateSettings({ [key]: value });
                if (!result?.success) {
                    this.settingsAppLoaded = { ...this.settingsAppLoaded, [key]: previous };
                    this.showToast(result?.error || failure, 'error');
                    return false;
                }
                this.settingsAppDraft = { ...this.settingsAppDraft, [key]: value };
                return true;
            },

            selectNavView(key) {
                if (key === 'search') this.selectSearch();
                else if (key === 'planner') this.openPlanner();
                else if (key === 'completed') this.selectCompleted();
            },

            // The planner entry stays active in its Month mode (the calendar view).
            navEntryActive(entry) {
                if (entry.kind === 'builtin') return this.isViewActive({ type: 'builtin', key: entry.key });
                if (entry.key === 'planner') return this.isViewActive({ type: 'planner' }) || this.isViewActive({ type: 'calendar' });
                return this.isViewActive({ type: entry.key });
            },

            // Built-in filters keep their visibility with the filter, the rest in app settings.
            navEntryVisible(entry, draft = true) {
                if (entry.kind === 'builtin') {
                    const source = draft ? this.settingsBuiltinDraft : this.builtinFilters;
                    return Boolean(source[entry.key]?.visible);
                }
                return Boolean((draft ? this.settingsAppDraft : this.settingsAppLoaded)[`nav_${entry.key}`]);
            },

            toggleNavEntry(entry) {
                if (entry.kind === 'builtin') {
                    this.toggleBuiltinVisibility(entry.key);
                    return;
                }
                const key = `nav_${entry.key}`;
                this.settingsAppDraft[key] = !this.settingsAppDraft[key];
            },

            // Moves a row and keeps keyboard focus on the button that was used.
            moveNavSetting(key, delta, event) {
                const button = event?.currentTarget;
                this.settingsAppDraft.nav_order = moveNavEntry(this.settingsAppDraft.nav_order, key, delta);
                this.$nextTick(() => {
                    const row = document.querySelector(`[data-nav-key="${key}"]`);
                    const same = row?.querySelector(`[data-move="${delta}"]`);
                    const target = same && !same.disabled ? same : row?.querySelector('[data-move]:not(:disabled)');
                    if (button && target && document.activeElement !== target) target.focus();
                });
            },

            openSettings() {
                this.beginTaskLoad();
                this.showTaskrc = true;
                this.persistSelectedView({ type: 'builtin', key: 'next' });
                this.mainMode = 'tasks';
                this.mainOutput = '';
                this.resetCompletion();
                this.toggleDrawer(false);

                this.refreshBuiltinFilters();
                this.refreshAppSettings();

                // Always load taskrc when opening settings to avoid stale color rules.
                this.loadTaskrc();
            },

            async refreshAppSettings() {
                try {
                    const result = await apiClient.getSettings();
                    if (!result?.success) return;
                    this.applyAppSettings(result.settings);
                } catch {
                    // ignore
                }
            },

            applyAppSettings(settings) {
                const previous = this.settingsAppLoaded;
                this.settingsAppLoaded = normalizeAppSettings(settings);
                this.settingsAppDraft = copyAppSettings(this.settingsAppLoaded);
                // A view hidden in settings (or with a changed range) needs the list to follow.
                if (!this.ensureSelectedViewAvailable() && previous.completed_days !== this.settingsAppLoaded.completed_days
                    && this.selectedView.type === 'completed') {
                    this.refreshCurrentPanel();
                }
            },

            resetSettingsDraft() {
                this.resetAppSettingsDraft();
                this.resetBuiltinSettingsDraft();
            },

            // One save for the settings page: built-in visibility and app settings.
            async saveSettings() {
                const builtinOk = this.isBuiltinDraftDirty() ? await this.saveBuiltinFilters({ silent: true }) : true;
                const appOk = this.isAppSettingsDirty() ? await this.saveAppSettings({ silent: true }) : true;
                if (builtinOk && appOk) this.showToast('Saved settings', 'success');
            },

            resetAppSettingsDraft() {
                this.settingsAppDraft = copyAppSettings(this.settingsAppLoaded);
            },

            isAppSettingsDirty() {
                return JSON.stringify(this.settingsAppDraft) !== JSON.stringify(this.settingsAppLoaded);
            },

            async saveAppSettings({ silent = false } = {}) {
                try {
                    const draft = this.settingsAppDraft || {};
                    const fields = (Array.isArray(draft.reschedule_field) ? draft.reschedule_field : [draft.reschedule_field])
                        .map((value) => String(value).trim())
                        .filter(Boolean);
                    const payload = {
                        ...draft,
                        reschedule_field: fields.join(','),
                        planner_date_field: String(draft.planner_date_field || '').trim(),
                        planner_days: Number(draft.planner_days),
                        planner_capacity: Number(draft.planner_capacity),
                        completed_days: Number(draft.completed_days),
                    };

                    const result = await apiClient.updateSettings(payload);
                    if (!result?.success) {
                        throw new Error(result?.error || 'Failed to save settings');
                    }

                    this.applyAppSettings(result.settings);
                    if (!silent) this.showToast('Saved app settings', 'success');
                    return true;
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
                    return false;
                }
            },

            async ensureTaskrcLoaded() {
                if (this.taskrcLoaded) return true;
                if (this.taskrcLoadPromise) return await this.taskrcLoadPromise;

                this.taskrcLoadPromise = (async () => {
                    try {
                        this.taskrcLoading = true;
                        await this.loadTaskrc();
                        return this.taskrcLoaded;
                    } finally {
                        this.taskrcLoading = false;
                        this.taskrcLoadPromise = null;
                    }
                })();

                return await this.taskrcLoadPromise;
            },

            async loadTaskrc() {
                const result = await apiClient.getTaskrc();
                if (!result.success) {
                    // Keep the last known-good rules so colors don't disappear due to
                    // transient issues (e.g., offline or backend hiccups).
                    const hasCached = Boolean(this.loadedTaskrcText || this.taskrcText);
                    if (!hasCached) this.taskrcColorRules = {};
                    this.taskrcLoaded = hasCached;
                    this.showToast(`Error loading taskrc: ${result.error}`, 'error');
                    return;
                }
                this.taskrcText = result.text;
                this.loadedTaskrcText = result.text;
                this.parseTaskrcColors(result.text);
                this.taskrcLoaded = true;
                this.loadColorPrecedence();
            },

            async saveTaskrc() {
                const result = await apiClient.saveTaskrc(this.taskrcText);
                if (!result.success) {
                    this.showToast(`Error saving taskrc: ${result.error}`, 'error');
                    return;
                }
                this.loadedTaskrcText = this.taskrcText;
                this.parseTaskrcColors(this.taskrcText);
                this.taskrcLoaded = true;
                this.loadColorPrecedence();
                this.showToast('Saved taskrc', 'success');
            },

            parseTaskrcColors(taskrcContent) {
                // rc.due: days ahead a due task counts as "due" for color.due (Taskwarrior default 7).
                const dueMatch = String(taskrcContent || '').match(/^\s*due\s*=\s*(\d+)\s*$/m);
                this.taskrcDueDays = dueMatch ? Number(dueMatch[1]) : 7;

                const parsed = TaskColors.parseTaskrcColors(taskrcContent);
                this.taskrcColorRules = parsed && typeof parsed === 'object' ? parsed : {};
            },

            // Taskwarrior resolves the value (including its default and included files).
            async loadColorPrecedence() {
                const value = await queryService.getTaskConfig('rule.precedence.color');
                // undefined = lookup failed: keep the last known value.
                if (value !== undefined) this.taskrcColorPrecedence = value || '';
            },

            getTaskTextStyle(task) {
                const full = this.getTaskColorStyle(task);
                if (!full || typeof full !== 'object') return {};

                const styles = { ...full };
                delete styles.backgroundColor;
                return styles;
            },

            getTaskCardStyle(task) {
                const full = this.getTaskColorStyle(task);
                const bg = full && typeof full === 'object' ? full.backgroundColor : null;
                return bg ? { backgroundColor: bg } : {};
            },

            getTaskColorStyle(task) {
                return TaskColors.getTaskColorStyle(task, this.taskrcColorRules, {
                    dueDays: this.taskrcDueDays,
                    precedence: this.taskrcColorPrecedence,
                });
            },
        },
    };
}
