// Task annotations in the edit modal.

export function createAnnotationsFeature({ commandService }) {
    return {
        computed: {
            modalSortedAnnotations() {
                const annotations = Array.isArray(this.modal?.annotations) ? this.modal.annotations : [];
                const list = annotations.slice();
                list.sort((a, b) => {
                    const aEntry = String(a?.entry || '');
                    const bEntry = String(b?.entry || '');
                    if (aEntry && bEntry) return bEntry.localeCompare(aEntry);
                    if (aEntry) return -1;
                    if (bEntry) return 1;
                    return 0;
                });
                return list;
            },
        },
        methods: {
            async refreshTaskAnnotations(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                try {
                    const exportResult = await commandService.exportTask(uuid);
                    if (!exportResult.success) return;

                    const payload = (exportResult.output || '').trim();
                    const parsed = JSON.parse(payload);
                    const task = Array.isArray(parsed) ? parsed[0] : parsed;
                    const annotations = Array.isArray(task?.annotations) ? task.annotations.slice() : [];

                    if (this.modal.type === 'edit' && String(this.modal.taskId) === uuid) {
                        this.modal.annotations = annotations;
                    }

                    // Patch every list that renders task cards (list, groups, planner).
                    const patch = (list) => (Array.isArray(list) ? list : []).map((t) => (
                        String(t?.uuid) === uuid ? { ...t, annotations } : t
                    ));
                    this.tasks = patch(this.tasks);
                    this.taskGroups = (this.taskGroups || []).map((group) => ({ ...group, tasks: patch(group.tasks) }));
                    this.planner.tasks = patch(this.planner.tasks);
                } catch {
                    // ignore
                }
            },

            async addAnnotation() {
                const uuid = String(this.modal?.taskId || '').trim();
                if (!uuid) return;
                const text = String(this.modal.annotationDraft || '').trim();
                if (!text) return;
                const normalized = text.replace(/\s*\n\s*/g, ' / ');

                await this.withBusyTask(uuid, async () => {
                    const result = await commandService.annotateTask(uuid, normalized);
                    if (result.success) {
                        this.modal.annotationDraft = '';
                        await this.refreshTaskAnnotations(uuid);
                        this.showToast('Added annotation', 'success');
                    } else {
                        this.showToast(result.error || 'Failed to add annotation', 'error');
                    }
                });
            },

            startEditAnnotation(annotation) {
                const entry = String(annotation?.entry || '').trim();
                const description = String(annotation?.description || '');
                const key = `${entry}|${description}`;
                this.modal.annotationEditKey = key;
                this.modal.annotationEditDraft = description;
            },

            cancelEditAnnotation() {
                this.modal.annotationEditKey = null;
                this.modal.annotationEditDraft = '';
            },

            async saveEditAnnotation(annotation) {
                const uuid = String(this.modal?.taskId || '').trim();
                if (!uuid) return;
                const original = String(annotation?.description || '');
                const draftRaw = String(this.modal.annotationEditDraft || '').trim();
                if (!draftRaw) return;

                const draft = draftRaw.replace(/\s*\n\s*/g, ' / ');
                if (draft === original) {
                    this.cancelEditAnnotation();
                    return;
                }

                await this.withBusyTask(uuid, async () => {
                    const deleteResult = await commandService.denotateTask(uuid, original);
                    if (!deleteResult.success) {
                        this.showToast(deleteResult.error || 'Failed to update annotation', 'error');
                        return;
                    }

                    const addResult = await commandService.annotateTask(uuid, draft);
                    if (addResult.success) {
                        this.cancelEditAnnotation();
                        await this.refreshTaskAnnotations(uuid);
                        this.showToast('Updated annotation', 'success');
                        return;
                    }

                    // Editing is delete + add in Taskwarrior. Restore old content on failure.
                    const rollbackResult = await commandService.annotateTask(uuid, original);
                    const rollbackMessage = rollbackResult.success
                        ? ' Original annotation restored.'
                        : ' Original annotation could not be restored.';
                    this.showToast(`${addResult.error || 'Failed to update annotation'}${rollbackMessage}`, 'error');
                    await this.refreshTaskAnnotations(uuid);
                });
            },

            async deleteAnnotation(annotation) {
                const uuid = String(this.modal?.taskId || '').trim();
                if (!uuid) return;
                const description = String(annotation?.description || '').trim();
                if (!description) return;
                if (!confirm('Delete this annotation?')) return;

                await this.withBusyTask(uuid, async () => {
                    const result = await commandService.denotateTask(uuid, description);
                    if (result.success) {
                        await this.refreshTaskAnnotations(uuid);
                        this.showToast('Deleted annotation', 'success');
                    } else {
                        this.showToast(result.error || 'Failed to delete annotation', 'error');
                    }
                });
            },
        },
    };
}
