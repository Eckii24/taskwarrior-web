// Single-task actions from task cards (complete, show, delete) and card a11y helpers.

import { isPendingTask } from '../lib/task-status.js';

export function createTaskActionsFeature({ commandService }) {
    return {
        data() {
            return {
                busyTaskUuids: {},
                projectDragUuid: null,
                projectDragTarget: null,
            };
        },
        methods: {
            isPendingTask,

            // Task cards act as buttons: toggle selection in multi-select mode, else open the editor
            // (any status, so completed or deleted search results can be viewed and changed too).
            isTaskCardInteractive(task) {
                return Boolean(task?.uuid);
            },

            activateTaskCard(task) {
                if (!task?.uuid) return null;
                if (this.multiSelectMode) return this.toggleTaskSelection(task.uuid);
                return this.editTask(task.uuid);
            },

            startProjectDrag(task, event) {
                this.projectDragUuid = task.uuid;
                if (event.dataTransfer) {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', task.uuid);
                }
            },

            endProjectDrag() {
                this.projectDragUuid = null;
                this.projectDragTarget = null;
            },

            overProject(path, event) {
                if (!this.projectDragUuid) return;
                event.preventDefault();
                this.projectDragTarget = path;
            },

            leaveProject(path, event) {
                if (this.projectDragTarget === path && !event.currentTarget.contains(event.relatedTarget)) {
                    this.projectDragTarget = null;
                }
            },

            async dropOnProject(path) {
                const uuid = this.projectDragUuid;
                this.endProjectDrag();
                if (!uuid || !path) return;
                const task = this.tasks.find((item) => item.uuid === uuid);
                if (!task || task.project === path) return;
                await this.runTaskCommand(uuid, {
                    run: () => commandService.modifyTasks([uuid], [`project:${path}`], ['rc.recurrence.confirmation=no']),
                    success: `Moved to ${path}`,
                    failure: 'Failed to change project',
                });
            },

            taskCardLabel(task) {
                const description = String(task?.description || '').trim();
                return [`${this.multiSelectMode ? 'Select' : 'Edit'} task: ${description}`, ...this.taskRelationBadges(task).map((badge) => badge.label)].join('. ');
            },

            async withBusyTask(taskUuid, fn) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                if (this.busyTaskUuids[uuid]) return;
                this.busyTaskUuids = { ...this.busyTaskUuids, [uuid]: true };

                try {
                    await fn();
                } finally {
                    const next = { ...this.busyTaskUuids };
                    delete next[uuid];
                    this.busyTaskUuids = next;
                }
            },

            // Run one Taskwarrior command for a task: busy state, optional optimistic status,
            // success toast (with Undo for single commands), error toast, and a list refresh.
            // Returns true on success.
            async runTaskCommand(taskUuid, { run, status = null, success, failure, undo = true, onSuccess, onFailure }) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return false;
                let ok = false;
                await this.withBusyTask(uuid, async () => {
                    const settle = status ? this.beginOptimisticStatus(uuid, status) : () => {};
                    try {
                        const result = await run(uuid);
                        ok = Boolean(result?.success);
                        if (ok) {
                            onSuccess?.(result);
                            if (success) undo ? this.showUndoToast(success) : this.showToast(success, 'success');
                        } else {
                            settle();
                            onFailure?.(result);
                            this.showToast(result?.error || failure, 'error');
                        }
                        await this.refreshCurrentPanel();
                    } finally {
                        settle();
                    }
                });
                return ok;
            },

            closeEditModalFor(uuid) {
                if (this.modal?.open && this.modal.type === 'edit' && String(this.modal.taskId) === uuid) this.closeModal();
            },

            async toggleTaskDone(task, event) {
                const checkbox = event?.target;
                const done = Boolean(checkbox?.checked);
                if (done === (String(task?.status || '') === 'completed')) return;

                await this.runTaskCommand(task?.uuid, {
                    status: done ? 'completed' : 'pending',
                    run: (uuid) => (done ? commandService.completeTask(uuid) : commandService.markPending(uuid)),
                    success: done ? 'Marked done' : 'Marked pending',
                    failure: 'Failed to update task',
                    onFailure: () => { if (checkbox) checkbox.checked = !done; },
                });
            },

            async showTask(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                await this.withBusyTask(uuid, async () => {
                    const result = await commandService.showTask(uuid);
                    if (result.success) {
                        const output = (result.output || '').trim();
                        const err = (result.error || '').trim();
                        const text = [output, err].filter(Boolean).join('\n') || 'OK';

                        this.modal = {
                            open: true,
                            type: 'show',
                            value: '',
                            output: text,
                            taskId: uuid,
                            filterId: null,
                            filterName: '',
                            filterValue: '',
                        };
                    } else {
                        this.showToast(result.error || 'Failed to load task', 'error');
                    }
                });
            },

            async completeTaskFromEdit(taskUuid) {
                await this.runTaskCommand(taskUuid, {
                    status: 'completed',
                    run: (uuid) => commandService.completeTask(uuid),
                    success: 'Marked done',
                    failure: 'Failed to update task',
                    onSuccess: () => this.closeEditModalFor(String(taskUuid).trim()),
                });
            },

            async deleteTask(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid || !confirm(`Delete task ${uuid}?`)) return;

                await this.runTaskCommand(uuid, {
                    status: 'deleted',
                    run: () => commandService.deleteTask(uuid),
                    success: 'Deleted task',
                    failure: 'Failed to delete task',
                    onSuccess: () => this.closeEditModalFor(uuid),
                });
            },
        },
    };
}
