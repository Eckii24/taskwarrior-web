// Taskwarrior sync via the backend sync service (`/api/sync`), refresh afterwards,
// and the last-sync status shown on the sidebar sync button.

import { pad2 } from '../lib/dates.js';

const SYNC_STATUS_POLL_MS = 60 * 1000;

function formatSyncTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '?';
    return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function createSyncFeature({ apiClient }) {
    return {
        data() {
            return {
                // configured: null until the first status response.
                syncStatus: { configured: null, lastSync: null },
                syncStatusIntervalId: null,
            };
        },
        computed: {
            syncButtonLabel() {
                const { configured, lastSync } = this.syncStatus;
                if (configured === false) return 'Sync not configured';
                if (configured === null) return 'Sync';
                if (!lastSync) return 'Sync — last: never';

                const result = lastSync.success ? 'ok' : `failed: ${lastSync.error || 'unknown error'}`;
                return `Sync — last: ${formatSyncTime(lastSync.at)} (${result})`;
            },
        },
        mounted() {
            this.startSyncStatusPolling();
        },
        beforeUnmount() {
            this.stopSyncStatusPolling();
        },
        methods: {
            startSyncStatusPolling() {
                this.refreshSyncStatus();
                this.syncStatusIntervalId = setInterval(this.refreshSyncStatus, SYNC_STATUS_POLL_MS);
                window.addEventListener('focus', this.refreshSyncStatus);
            },

            stopSyncStatusPolling() {
                if (this.syncStatusIntervalId) clearInterval(this.syncStatusIntervalId);
                this.syncStatusIntervalId = null;
                window.removeEventListener('focus', this.refreshSyncStatus);
            },

            async refreshSyncStatus() {
                this.applySyncStatus(await apiClient.getSyncStatus());
            },

            applySyncStatus(result) {
                if (typeof result?.configured !== 'boolean') return;
                this.syncStatus = { configured: result.configured, lastSync: result.lastSync || null };
            },

            async syncAndRefresh() {
                await this.runSync();

                // Only reload tasks when the task list is currently visible.
                if (this.showTaskrc) return;
                if (this.mainMode !== 'tasks' && this.mainMode !== 'planner') return;

                await this.refreshCurrentPanel();
            },

            async runSync() {
                const result = await apiClient.runSync();
                this.applySyncStatus(result);

                if (result?.success) {
                    const output = String(result.output || '').trim();
                    const err = String(result.error || '').trim();
                    const text = [output, err].filter(Boolean).join('\n') || 'OK';
                    this.showToast(text, 'success', 4500);
                } else {
                    this.showToast(result?.error || 'Sync failed', 'error', 4500);
                }
            },
        },
    };
}
