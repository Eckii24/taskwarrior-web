// Multi-select mode and bulk actions (reschedule, edit, complete, delete).

import { localDateKey, pad2 } from '../lib/dates.js';
import { sanitizeTaskCommandArg } from '../lib/task-args.js';
import { presetModifications } from '../lib/reschedule-presets.js';
import { isPendingTask } from '../lib/task-status.js';

function todayKey() {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function createMultiSelectFeature({ commandService }) {
    return {
        data() {
            return {
                multiSelectMode: false,
                selectedTaskUuids: new Set(),
            };
        },
        computed: {
            // Pending tasks in the current list whose due date lies before today.
            overdueTasks() {
                if (this.mainMode !== 'tasks') return [];
                const today = todayKey();
                return this.tasks.filter((task) => {
                    if (!isPendingTask(task) || !task.due) return false;
                    const key = localDateKey(task.due);
                    return Boolean(key) && key < today;
                });
            },
        },
        methods: {
            // Select all overdue tasks and open the bulk reschedule popover on their due date.
            rescheduleOverdueTasks() {
                const uuids = this.overdueTasks.map((task) => String(task.uuid));
                if (uuids.length === 0) return;
                this.multiSelectMode = true;
                this.selectedTaskUuids = new Set(uuids);
                this.reschedule = {
                    open: true,
                    taskUuid: null,
                    custom: '',
                    fields: ['due'],
                    showFieldPicker: false,
                    multiSelect: true,
                    fromOverdue: true,
                };
            },

            toggleMultiSelectMode() {
                this.multiSelectMode = !this.multiSelectMode;
                if (!this.multiSelectMode) {
                    this.selectedTaskUuids = new Set();
                }
                this.closeReschedule();
            },

            toggleTaskSelection(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                // Directly modify the Set for better performance
                if (this.selectedTaskUuids.has(uuid)) {
                    this.selectedTaskUuids.delete(uuid);
                } else {
                    this.selectedTaskUuids.add(uuid);
                }
                // Force reactivity update
                this.selectedTaskUuids = new Set(this.selectedTaskUuids);
            },

            isTaskSelected(taskUuid) {
                return this.selectedTaskUuids.has(String(taskUuid || '').trim());
            },

            selectAllTasks() {
                const newSet = new Set();
                // Only select pending tasks (non-completed, non-deleted)
                for (const task of this.tasks) {
                    if (task?.uuid && isPendingTask(task)) {
                        newSet.add(String(task.uuid));
                    }
                }
                this.selectedTaskUuids = newSet;
            },

            deselectAllTasks() {
                this.selectedTaskUuids = new Set();
            },

            cancelMultiSelect() {
                this.multiSelectMode = false;
                this.selectedTaskUuids = new Set();
            },

            async rescheduleManyTasks() {
                if (this.selectedTaskUuids.size === 0) {
                    this.showToast('No tasks selected', 'error');
                    return;
                }

                // Open the bulk reschedule UI. Important: do NOT set taskUuid,
                // otherwise a single-task popover might also open.
                this.reschedule = {
                    open: true,
                    taskUuid: null,
                    custom: '',
                    fields: this.rescheduleFieldNames(),
                    showFieldPicker: false,
                    multiSelect: true,
                };
            },

            async applyMultiReschedulePreset(preset) {
                const uuids = Array.from(this.selectedTaskUuids);
                if (uuids.length === 0) return;

                await this.rescheduleMultipleTasks(uuids, preset);
            },

            async applyMultiRescheduleCustom() {
                const uuids = Array.from(this.selectedTaskUuids);
                const value = String(this.reschedule.custom || '').trim();
                if (!value || uuids.length === 0) return;

                await this.rescheduleMultipleTasks(uuids, value);
            },

            async clearMultiRescheduleField() {
                const uuids = Array.from(this.selectedTaskUuids);
                if (uuids.length === 0) return;

                const fieldsRaw = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [];
                const fields = fieldsRaw.map((f) => String(f).trim()).filter(Boolean);
                const modifications = fields.length > 0
                    ? fields.map((f) => `${f}:`)
                    : ['due:'];

                const { successCount, firstError } = await this.modifyTasksIndividually(uuids, modifications);

                const label = fields.length > 0
                    ? fields.map((field) => `${field[0].toUpperCase()}${field.slice(1)}`).join('/')
                    : 'Due';
                this.showBulkResultToast(`Cleared ${label} for ${successCount}/${uuids.length} tasks`, successCount, uuids.length, firstError);
                this.closeReschedule();
                await this.refreshCurrentPanel();
            },

            async rescheduleMultipleTasks(uuids, dateValue) {
                const value = String(dateValue || '').trim();
                if (!value) return;

                const fieldsRaw = Array.isArray(this.reschedule?.fields) ? this.reschedule.fields : [];
                const fields = fieldsRaw.map((f) => String(f).trim()).filter(Boolean);
                const targetFields = fields.length > 0 ? fields : ['due'];
                const tasks = Array.isArray(this.tasks) ? this.tasks : [];
                // Tasks are modified one by one, so `{field}` can follow each task's own dates.
                const modificationsFor = (uuid) => presetModifications(value, targetFields, tasks.find((task) => task?.uuid === uuid));

                const { successCount, firstError } = await this.modifyTasksIndividually(uuids, modificationsFor);

                this.showBulkResultToast(`Rescheduled ${successCount}/${uuids.length} tasks`, successCount, uuids.length, firstError);
                // The overdue shortcut entered multi-select for this one action; leave it again.
                if (this.reschedule?.fromOverdue) this.cancelMultiSelect();
                this.closeReschedule();
                await this.refreshCurrentPanel();
            },

            // `modifications`: one list for all tasks, or a function uuid -> list.
            async modifyTasksIndividually(uuids, modifications) {
                let successCount = 0;
                let firstError = '';
                for (const uuid of uuids) {
                    const args = typeof modifications === 'function' ? modifications(uuid) : modifications;
                    const result = await commandService.modifyTask(uuid, ...args);
                    if (result?.success) successCount++;
                    else if (!firstError) firstError = String(result?.error || 'Unknown error').trim();
                }
                return { successCount, firstError };
            },

            showBulkResultToast(message, successCount, total, firstError) {
                if (successCount === total) {
                    this.showToast(message, 'success');
                    return;
                }
                this.showToast(firstError ? `${message}: ${firstError}` : message, 'error', 5000);
            },

            editManyTasks() {
                if (this.selectedTaskUuids.size === 0) {
                    this.showToast('No tasks selected', 'error');
                    return;
                }

                this.modal = {
                    open: true,
                    type: 'edit-multi',
                    taskIds: Array.from(this.selectedTaskUuids),
                    value: '',
                    project: '',
                    tags: '',
                    priority: '',
                    due: '',
                    activeAttributeDropdown: null,
                    attributeInputValue: '',
                };
                this.resetCompletion();

                this.$nextTick(() => {
                    const input = this.$refs.modalInput;
                    if (input && typeof input.focus === 'function') input.focus();
                });
            },

            async submitMultiEdit() {
                const uuids = Array.isArray(this.modal.taskIds) ? this.modal.taskIds : [];
                if (uuids.length === 0) return;

                const input = String(this.modal.value || '').trim();
                const structured = [];
                const project = String(this.modal.project || '').trim();
                const tags = String(this.modal.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean);
                const priority = String(this.modal.priority || '').trim();
                const due = String(this.modal.due || '').trim();

                if (project) structured.push(`project:${project}`);
                tags.forEach((tag) => structured.push(`+${tag}`));
                if (priority) structured.push(`priority:${priority}`);
                if (due) structured.push(`${this.rescheduleFieldName()}:${due}`);

                if (!input && structured.length === 0) {
                    this.showToast('No modifications specified', 'error');
                    return;
                }

                const modifications = input
                    ? [input, ...structured.map((value) => sanitizeTaskCommandArg(value))].filter(Boolean).join(' ')
                    : structured;

                const result = await commandService.modifyTasks(uuids, modifications);
                if (result.success) {
                    // One `task <uuids> mod` command: a single `task undo` reverts all tasks.
                    this.showUndoToast(`Modified ${uuids.length} tasks`);
                    this.closeModal();
                    await this.refreshCurrentPanel();
                } else {
                    this.showToast(result.error || 'Failed to modify tasks', 'error');
                }
            },

            isAnySelectedTaskBusy() {
                const uuids = Array.from(this.selectedTaskUuids || []);
                return uuids.some((uuid) => Boolean(this.busyTaskUuids?.[uuid]));
            },

            async completeSelectedTasks() {
                const uuids = Array.from(this.selectedTaskUuids || []);
                if (uuids.length === 0) {
                    this.showToast('No tasks selected', 'error');
                    return;
                }

                const settle = this.beginOptimisticStatus(uuids, 'completed');
                let successCount = 0;
                try {
                    for (const uuid of uuids) {
                        await this.withBusyTask(uuid, async () => {
                            const result = await commandService.completeTask(uuid);
                            if (result.success) successCount++;
                        });
                    }
                } finally {
                    // Failed tasks come back with the refresh below.
                    if (successCount < uuids.length) settle();
                }

                this.showToast(`Completed ${successCount}/${uuids.length} tasks`, successCount ? 'success' : 'error');
                this.selectedTaskUuids = new Set();
                await this.refreshCurrentPanel();
                settle();
            },

            async deleteSelectedTasks() {
                const uuids = Array.from(this.selectedTaskUuids || []);
                if (uuids.length === 0) {
                    this.showToast('No tasks selected', 'error');
                    return;
                }

                if (!confirm(`Delete ${uuids.length} tasks?`)) return;

                const settle = this.beginOptimisticStatus(uuids, 'deleted');
                let successCount = 0;
                try {
                    for (const uuid of uuids) {
                        await this.withBusyTask(uuid, async () => {
                            const result = await commandService.deleteTask(uuid);
                            if (result.success) successCount++;
                        });
                    }
                } finally {
                    // Failed tasks come back with the refresh below.
                    if (successCount < uuids.length) settle();
                }

                this.showToast(`Deleted ${successCount}/${uuids.length} tasks`, successCount ? 'success' : 'error');
                this.selectedTaskUuids = new Set();
                await this.refreshCurrentPanel();
                settle();
            },
        },
    };
}
