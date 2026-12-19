// Per-task reschedule popover (presets, custom date, field picker).

import { presetModifications } from '../lib/reschedule-presets.js';

export function createRescheduleFeature({ commandService }) {
    return {
        data() {
            return {
                reschedule: {
                    open: false,
                    taskUuid: null,
                    custom: '',
                    fields: [],
                    showFieldPicker: false,
                },
            };
        },
        methods: {
            closeReschedule() {
                if (!this.reschedule.open) return;
                this.reschedule = { open: false, taskUuid: null, custom: '', fields: [], showFieldPicker: false };
            },

            toggleReschedule(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                if (this.reschedule.open && this.reschedule.taskUuid === uuid) {
                    this.closeReschedule();
                    return;
                }

                // In the planner, dates go to the planner field and the popover offers its days.
                const inPlanner = this.mainMode === 'planner';
                this.reschedule = {
                    open: true,
                    taskUuid: uuid,
                    custom: '',
                    fields: inPlanner ? [this.plannerFieldName()] : this.rescheduleFieldNames(),
                    showFieldPicker: false,
                    planner: inPlanner,
                };
            },

            isRescheduleFieldSelected(field, opts = {}) {
                const value = String(field || '').trim();
                if (!value) return false;

                const preferReschedule = Boolean(opts?.preferReschedule);

                const selected = preferReschedule && this.reschedule?.open
                    ? (Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [])
                    : (Array.isArray(this.settingsAppDraft?.reschedule_field) ? this.settingsAppDraft.reschedule_field : []);

                return selected.includes(value);
            },

            toggleRescheduleField(field, opts = {}) {
                const value = String(field || '').trim();
                if (!value) return;

                const allowEmpty = Boolean(opts?.allowEmpty);
                const preferReschedule = Boolean(opts?.preferReschedule);

                const currentSelected = preferReschedule && this.reschedule?.open
                    ? (Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [])
                    : (Array.isArray(this.settingsAppDraft?.reschedule_field) ? this.settingsAppDraft.reschedule_field : []);

                const selected = currentSelected.slice();

                const idx = selected.indexOf(value);
                if (idx >= 0) {
                    if (!allowEmpty && selected.length <= 1) {
                        this.showToast('Select at least one attribute', 'error');
                        return;
                    }
                    selected.splice(idx, 1);
                } else {
                    selected.push(value);
                }

                if (preferReschedule && this.reschedule?.open) {
                    this.reschedule.fields = selected;
                    return;
                }

                this.settingsAppDraft.reschedule_field = selected;
            },

            rescheduleFieldNames() {
                const raw = this.settingsAppLoaded?.reschedule_field;
                const list = Array.isArray(raw) ? raw : String(raw || 'due').split(',');
                return list
                    .map((value) => String(value).trim())
                    .filter(Boolean);
            },

            rescheduleFieldName() {
                const active = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : null;
                const list = Array.isArray(active) && active.length > 0 ? active : this.rescheduleFieldNames();
                return list[0] || 'due';
            },

            rescheduleFieldLabel() {
                const active = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : null;
                const fields = Array.isArray(active) && active.length > 0 ? active : this.rescheduleFieldNames();
                if (fields.length === 0) return 'Due';
                if (fields.length === 1) {
                    const field = fields[0];
                    return field ? `${field[0].toUpperCase()}${field.slice(1)}` : 'Due';
                }

                return 'Dates';
            },

            rescheduleFieldLabelForClear() {
                const active = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : null;
                const fields = Array.isArray(active) && active.length > 0 ? active : this.rescheduleFieldNames();
                if (fields.length === 0) return 'Due';
                if (fields.length === 1) {
                    const field = fields[0];
                    return field ? `${field[0].toUpperCase()}${field.slice(1)}` : 'Due';
                }

                return fields.map((field) => `${field[0].toUpperCase()}${field.slice(1)}`).join('/');
            },

            formatTaskDateInput(value) {
                const raw = String(value || '').trim();
                if (!raw) return '';

                const formatted = this.formatDate(raw);
                return formatted || raw;
            },

            async rescheduleTask(taskUuid, dateValue) {
                const uuid = String(taskUuid || '').trim();
                const value = String(dateValue || '').trim();
                if (!uuid || !value) return;

                const fieldsRaw = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [];
                const fields = fieldsRaw.map((f) => String(f).trim()).filter(Boolean);
                // `{field}` in a preset refers to each field's current value of this task.
                const task = (Array.isArray(this.tasks) ? this.tasks : []).find((candidate) => candidate?.uuid === uuid);
                const modifications = presetModifications(value, fields.length > 0 ? fields : ['due'], task);

                // Close right away; the list shows the new date after the refresh.
                this.closeReschedule();
                await this.runTaskCommand(uuid, {
                    run: () => commandService.modifyTask(uuid, ...modifications),
                    success: 'Rescheduled task',
                    failure: 'Failed to reschedule',
                });
            },

            async clearRescheduleField(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                const fieldsRaw = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [];
                const fields = fieldsRaw.map((f) => String(f).trim()).filter(Boolean);

                const modifications = fields.length > 0 ? fields.map((f) => `${f}:`) : ['due:'];
                const label = fields.length > 0
                    ? fields.map((field) => `${field[0].toUpperCase()}${field.slice(1)}`).join('/')
                    : 'Due';
                this.closeReschedule();
                await this.runTaskCommand(uuid, {
                    run: () => commandService.modifyTask(uuid, ...modifications),
                    success: `Cleared ${label}`,
                    failure: 'Failed to clear',
                });
            },

            async applyReschedulePreset(taskUuid, preset) {
                if (this.reschedule.multiSelect) {
                    return await this.applyMultiReschedulePreset(preset);
                }

                // The preset's value from the settings (a date expression, maybe with `{field}`).
                return await this.rescheduleTask(taskUuid, preset);
            },

            async applyRescheduleCustom(taskUuid) {
                if (this.reschedule.multiSelect) {
                    return await this.applyMultiRescheduleCustom();
                }

                const value = String(this.reschedule.custom || '').trim();
                if (!value) return;
                await this.rescheduleTask(taskUuid, value);
            },
        },
    };
}
