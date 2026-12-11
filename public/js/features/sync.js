// Taskwarrior sync (`task sync`) and refresh afterwards.

export function createSyncFeature({ commandService }) {
    return {
        methods: {
            async syncAndRefresh() {
                await this.runSync();

                // Only reload tasks when the task list is currently visible.
                if (this.showTaskrc) return;
                if (this.mainMode !== 'tasks' && this.mainMode !== 'planner') return;

                await this.refreshCurrentPanel();
            },

            async runSync() {
                try {
                    const result = await commandService.executeCustom('sync');
                    if (result.success) {
                        const output = (result.output || '').trim();
                        const err = (result.error || '').trim();
                        const text = [output, err].filter(Boolean).join('\n') || 'OK';
                        this.showToast(text, 'success', 4500);
                    } else {
                        this.showToast(result.error || 'Sync failed', 'error', 4500);
                    }
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error', 4500);
                }
            },
        },
    };
}
