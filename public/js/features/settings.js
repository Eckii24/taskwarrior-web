// Settings page: app settings, raw taskrc editor and taskrc color rules.

import * as TaskColors from '../lib/task-colors.js';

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
                settingsAppDraft: {
                    reschedule_field: ['due'],
                    planner_date_field: 'due',
                    planner_days: 5,
                },
                settingsAppLoaded: {
                    reschedule_field: ['due'],
                    planner_date_field: 'due',
                    planner_days: 5,
                },
            };
        },
        computed: {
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

                    const rescheduleFieldRaw = String(result?.settings?.reschedule_field || 'due').trim() || 'due';
                    const rescheduleFields = rescheduleFieldRaw
                        .split(',')
                        .map((value) => String(value).trim() === 'schedule' ? 'scheduled' : String(value).trim())
                        .filter(Boolean);
                    const plannerDateFieldRaw = String(result?.settings?.planner_date_field || rescheduleFields[0] || 'due').trim();
                    const plannerDateField = plannerDateFieldRaw === 'schedule' ? 'scheduled' : plannerDateFieldRaw;
                    const plannerDays = Number(result?.settings?.planner_days) === 7 ? 7 : 5;

                    this.settingsAppLoaded = {
                        reschedule_field: rescheduleFields.length > 0 ? rescheduleFields : ['due'],
                        planner_date_field: plannerDateField,
                        planner_days: plannerDays,
                    };
                    this.settingsAppDraft = { ...this.settingsAppLoaded };
                } catch {
                    // ignore
                }
            },

            resetAppSettingsDraft() {
                this.settingsAppDraft = { ...this.settingsAppLoaded };
            },

            async saveAppSettings() {
                try {
                    const raw = this.settingsAppDraft?.reschedule_field;
                    const list = Array.isArray(raw) ? raw : [raw];
                    const cleaned = list
                        .map((value) => String(value).trim())
                        .filter(Boolean);

                    const plannerField = String(this.settingsAppDraft?.planner_date_field || '').trim();
                    const plannerDays = Number(this.settingsAppDraft?.planner_days);
                    const payload = {
                        reschedule_field: cleaned.join(','),
                        planner_date_field: plannerField,
                        planner_days: plannerDays,
                    };

                    const result = await apiClient.updateSettings(payload);
                    if (!result?.success) {
                        throw new Error(result?.error || 'Failed to save settings');
                    }

                    await this.refreshAppSettings();
                    this.showToast('Saved app settings', 'success');
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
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
