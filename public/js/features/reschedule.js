// Per-task reschedule popover (presets, custom date, field picker).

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

                this.reschedule = {
                    open: true,
                    taskUuid: uuid,
                    custom: '',
                    fields: this.rescheduleFieldNames(),
                    showFieldPicker: false,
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
                const modifications = fields.length > 0
                    ? fields.map((f) => `${f}:${value}`)
                    : [`due:${value}`];

                await this.withBusyTask(uuid, async () => {
                    const result = await commandService.modifyTask(uuid, ...modifications);
                    if (result.success) {
                        this.showToast('Rescheduled task', 'success');
                        this.closeReschedule();
                        await this.refreshCurrentPanel();
                    } else {
                        this.showToast(result.error || 'Failed to reschedule', 'error');
                    }
                });
            },

            async clearRescheduleField(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                const fieldsRaw = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [];
                const fields = fieldsRaw.map((f) => String(f).trim()).filter(Boolean);

                await this.withBusyTask(uuid, async () => {
                    const modifications = fields.length > 0
                        ? fields.map((f) => `${f}:`)
                        : ['due:'];

                    const result = await commandService.modifyTask(uuid, ...modifications);
                    if (result.success) {
                        const label = fields.length > 0
                            ? fields.map((field) => `${field[0].toUpperCase()}${field.slice(1)}`).join('/')
                            : 'Due';
                        this.showToast(`Cleared ${label}`, 'success');
                        this.closeReschedule();
                        await this.refreshCurrentPanel();
                    } else {
                        this.showToast(result.error || 'Failed to clear', 'error');
                    }
                });
            },

            async applyReschedulePreset(taskUuid, preset) {
                if (this.reschedule.multiSelect) {
                    return await this.applyMultiReschedulePreset(preset);
                }

                const key = String(preset || '').trim();

                if (key === 'today') return await this.rescheduleTask(taskUuid, 'today');
                if (key === 'tomorrow') return await this.rescheduleTask(taskUuid, 'tomorrow');
                if (key === 'sonw') return await this.rescheduleTask(taskUuid, 'sonw');
            },

            async applyRescheduleCustom(taskUuid) {
                if (this.reschedule.multiSelect) {
                    return await this.applyMultiRescheduleCustom();
                }

                const value = String(this.reschedule.custom || '').trim();
                if (!value) return;
                await this.rescheduleTask(taskUuid, value);
            },

            async onRescheduleCalendarChange(taskUuid, event) {
                if (this.reschedule.multiSelect) {
                    return await this.onMultiRescheduleCalendarChange(event);
                }

                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                const value = String(event?.target?.value || '').trim();
                if (!value) return;

                // Clear the date input so choosing the same date again still triggers change.
                try {
                    event.target.value = '';
                } catch {
                    // ignore
                }

                await this.rescheduleTask(uuid, value);
            },
        },
    };
}
