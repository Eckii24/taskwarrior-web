// Settings page: app settings, raw taskrc editor and taskrc color rules.

import * as TaskColors from '../lib/task-colors.js';

// Mirrors backend/app-settings.js (the backend validates and normalizes).
const DEFAULT_APP_SETTINGS = {
    reschedule_field: ['due'],
    planner_date_field: 'scheduled',
    planner_days: 5,
    planner_start: 'monday',
    planner_capacity: 0,
    completed_days: 30,
    nav_planner: true,
    nav_completed: true,
    nav_projects: true,
};

function normalizeAppSettings(raw = {}) {
    const fields = String(raw.reschedule_field || 'due')
        .split(',')
        .map((value) => String(value).trim() === 'schedule' ? 'scheduled' : String(value).trim())
        .filter(Boolean);
    // Fallbacks for keys an older backend does not send keep its behavior.
    const plannerField = String(raw.planner_date_field || fields[0] || 'due').trim();
    return {
        reschedule_field: fields.length > 0 ? fields : ['due'],
        planner_date_field: plannerField === 'schedule' ? 'scheduled' : plannerField,
        planner_days: Number(raw.planner_days) === 7 ? 7 : 5,
        planner_start: raw.planner_start === 'monday' ? 'monday' : 'today',
        planner_capacity: [3, 4, 5, 6, 8, 10].includes(Number(raw.planner_capacity)) ? Number(raw.planner_capacity) : 0,
        completed_days: [7, 30, 90].includes(Number(raw.completed_days)) ? Number(raw.completed_days) : 30,
        nav_planner: raw.nav_planner !== false,
        nav_completed: raw.nav_completed !== false,
        nav_projects: raw.nav_projects !== false,
    };
}

export function createSettingsFeature({ apiClient, fetchFn, queryService }) {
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
                settingsAppDraft: { ...DEFAULT_APP_SETTINGS },
                settingsAppLoaded: { ...DEFAULT_APP_SETTINGS },
            };
        },
        computed: {
            navSettingEntries() {
                return [
                    { key: 'nav_planner', label: 'Planner', hint: 'Plan tasks on the days ahead' },
                    { key: 'nav_completed', label: 'Completed', hint: 'Recently completed tasks and counts' },
                    { key: 'nav_projects', label: 'Projects', hint: 'Project tree with open task counts' },
                ];
            },

            settingsDirty() {
                return this.isAppSettingsDirty() || this.isBuiltinVisibilityDirty();
            },

            taskrcDirty() {
                return this.taskrcText !== this.loadedTaskrcText;
            },
        },
        methods: {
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
                this.settingsAppDraft = { ...this.settingsAppLoaded };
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
                const builtinOk = this.isBuiltinVisibilityDirty() ? await this.saveBuiltinFilters({ silent: true }) : true;
                const appOk = this.isAppSettingsDirty() ? await this.saveAppSettings({ silent: true }) : true;
                if (builtinOk && appOk) this.showToast('Saved settings', 'success');
            },

            resetAppSettingsDraft() {
                this.settingsAppDraft = { ...this.settingsAppLoaded };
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
                try {
                    const response = await fetchFn('/api/taskrc', {
                        method: 'GET',
                        cache: 'no-store',
                    });

                    // Express may send a 304 when ETags are enabled. In that case we keep
                    // the previously loaded taskrc so colors don't disappear.
                    if (response.status === 304) {
                        const cached = this.loadedTaskrcText || this.taskrcText;
                        if (cached) {
                            this.taskrcText = cached;
                            this.loadedTaskrcText = cached;
                            this.parseTaskrcColors(cached);
                            this.taskrcLoaded = true;
                            return;
                        }

                        throw new Error('taskrc not modified (no cached copy available)');
                    }

                    if (!response.ok) throw new Error(await response.text());
                    const text = await response.text();
                    this.taskrcText = text;
                    this.loadedTaskrcText = text;

                    // Parse color rules from taskrc
                    this.parseTaskrcColors(text);
                    this.taskrcLoaded = true;
                    this.loadColorPrecedence();
                } catch (error) {
                    // Keep the last known-good rules so colors don't disappear due to
                    // transient issues (e.g., offline or backend hiccups).
                    const hasCached = Boolean(this.loadedTaskrcText || this.taskrcText);
                    if (!hasCached) {
                        this.taskrcColorRules = {};
                    }
                    this.taskrcLoaded = hasCached;
                    this.showToast(`Error loading taskrc: ${error.message}`, 'error');
                }
            },

            async saveTaskrc() {
                try {
                    const response = await fetchFn('/api/taskrc', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
                        body: this.taskrcText,
                    });
                    if (!response.ok) throw new Error(await response.text());
                    this.loadedTaskrcText = this.taskrcText;

                    // Re-parse color rules after saving
                    this.parseTaskrcColors(this.taskrcText);
                    this.taskrcLoaded = true;
                    this.loadColorPrecedence();

                    this.showToast('Saved taskrc', 'success');
                } catch (error) {
                    this.showToast(`Error saving taskrc: ${error.message}`, 'error');
                }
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
