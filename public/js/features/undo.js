// "Undo" action on success toasts of single-command changes (`task undo`).
// Only offered when the change was exactly one Taskwarrior command: `task undo` reverts
// the last command. Multi-command actions (bulk done/delete/reschedule, add with
// annotation, annotation edit) get a plain toast. The backend delays auto sync past
// this window because synced operations cannot be undone.

const UNDO_TOAST_MS = 8000;

export function createUndoFeature({ commandService }) {
    return {
        methods: {
            showUndoToast(text, { taskUuid = '' } = {}) {
                this.showToast(text, 'success', UNDO_TOAST_MS, { undo: true, taskUuid });
            },

            async undoLastChange() {
                if (!this.toast.undo) return;
                this.toast = { ...this.toast, undo: false };

                const result = await commandService.undo();
                // Taskwarrior exits 0 even when there is nothing to undo (e.g. already synced).
                const nothingUndone = /No operations to undo|Could not undo/.test(String(result?.output || ''));
                if (!result?.success || nothingUndone) {
                    const message = result?.success ? 'Nothing to undo (already synced?)' : (result?.error || 'Undo failed');
                    this.showToast(message, 'error', 5000);
                    return;
                }

                await this.refreshCurrentPanel();
                if (this.modal.open && this.modal.type === 'edit' && this.modal.taskId) {
                    await this.refreshTaskAnnotations(this.modal.taskId);
                }
                this.showToast('Undone', 'success');
            },
        },
    };
}
