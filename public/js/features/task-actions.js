// Single-task actions from task cards (complete, show, delete) and card a11y helpers.

export function createTaskActionsFeature({ commandService }) {
    return {
        data() {
            return {
                busyTaskUuids: {},
            };
        },
        methods: {
            // Task cards act as buttons: toggle selection in multi-select mode, else open the editor.
            isTaskCardInteractive(task) {
                return this.multiSelectMode || task?.status === 'pending';
            },

            activateTaskCard(task) {
                if (this.multiSelectMode) return this.toggleTaskSelection(task?.uuid);
                if (task?.status === 'pending') return this.editTask(task.uuid);
                return null;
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

            async toggleTaskDone(task, event) {
                const uuid = String(task?.uuid || '').trim();
                if (!uuid) return;

                const checkbox = event?.target;
                const desiredChecked = Boolean(checkbox?.checked);
                const wasCompleted = String(task?.status || '') === 'completed';

                if (desiredChecked === wasCompleted) return;

                const previousChecked = wasCompleted;

                await this.withBusyTask(uuid, async () => {
                    // Update the list right away; the refresh afterwards reconciles with Taskwarrior.
                    const settle = this.beginOptimisticStatus(uuid, desiredChecked ? 'completed' : 'pending');
                    try {
                        const result = desiredChecked
                            ? await commandService.completeTask(uuid)
                            : await commandService.markPending(uuid);

                        if (result.success) {
                            this.showUndoToast(desiredChecked ? 'Marked done' : 'Marked pending');
                        } else {
                            if (checkbox) checkbox.checked = previousChecked;
                            this.showToast(result.error || 'Failed to update task', 'error');
                            settle();
                        }
                        await this.refreshCurrentPanel();
                    } finally {
                        settle();
                    }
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
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                await this.withBusyTask(uuid, async () => {
                    const settle = this.beginOptimisticStatus(uuid, 'completed');
                    try {
                        const result = await commandService.completeTask(uuid);
                        if (result.success) {
                            if (this.modal?.open && this.modal.type === 'edit' && String(this.modal.taskId) === uuid) {
                                this.closeModal();
                            }
                            this.showUndoToast('Marked done');
                        } else {
                            settle();
                            this.showToast(result.error || 'Failed to update task', 'error');
                        }
                        await this.refreshCurrentPanel();
                    } finally {
                        settle();
                    }
                });
            },

            async deleteTask(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                if (!confirm(`Delete task ${uuid}?`)) return;

                await this.withBusyTask(uuid, async () => {
                    const settle = this.beginOptimisticStatus(uuid, 'deleted');
                    try {
                        const result = await commandService.deleteTask(uuid);
                        if (result.success) {
                            if (this.modal?.open && this.modal.type === 'edit' && String(this.modal.taskId) === uuid) {
                                this.closeModal();
                            }
                            this.showUndoToast('Deleted task');
                        } else {
                            settle();
                            this.showToast(result.error || 'Failed to delete task', 'error');
                        }
                        await this.refreshCurrentPanel();
                    } finally {
                        settle();
                    }
                });
            },
        },
    };
}
