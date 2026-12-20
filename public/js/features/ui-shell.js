// App shell: drawer, collapsible desktop sidebar, toasts, global keyboard and click handling.

const SIDEBAR_STORAGE_KEY = 'taskwarrior-web.sidebar';

function readSidebarCollapsed() {
    try {
        return JSON.parse(globalThis.localStorage?.getItem(SIDEBAR_STORAGE_KEY) || '{}').collapsed === true;
    } catch {
        return false;
    }
}

export function createUiShellFeature() {
    return {
        data() {
            return {
                drawerOpen: false,
                // Desktop only: the sidebar slides away for more room (kept per browser).
                sidebarCollapsed: readSidebarCollapsed(),
                toast: {
                    text: '',
                    type: 'success',
                    undo: false,
                    taskUuid: '',
                },
                toastTimeoutId: null,
            };
        },
        mounted() {
            window.addEventListener('keydown', this.onGlobalKeydown);
            window.addEventListener('click', this.onGlobalClick);
        },
        beforeUnmount() {
            window.removeEventListener('keydown', this.onGlobalKeydown);
            window.removeEventListener('click', this.onGlobalClick);
            if (this.toastTimeoutId) clearTimeout(this.toastTimeoutId);
        },
        methods: {
            onGlobalClick(event) {
                const target = event?.target;

                // Close group dropdown when clicking outside.
                if (this.groupDropdownOpen && !target?.closest('.tasks-controls')) {
                    this.groupDropdownOpen = false;
                }

                // Keep the reschedule popover open only for clicks on its trigger or contents.
                if (this.reschedule.open && !target?.closest('.reschedule, .reschedule-pop')) {
                    this.closeReschedule();
                }
            },

            onGlobalKeydown(event) {
                if (event.key === 'Escape') {
                    if (this.modal.open) {
                        this.tryCloseModal();
                    } else if (this.calendar?.selectedDay) {
                        this.calendar.selectedDay = '';
                    }

                    if (this.drawerOpen) this.toggleDrawer(false);
                    this.closeReschedule();
                    this.resetCompletion();
                    this.groupDropdownOpen = false;
                }
            },

            toggleDrawer(open) {
                this.drawerOpen = Boolean(open);
            },

            toggleSidebarCollapsed() {
                this.sidebarCollapsed = !this.sidebarCollapsed;
                try {
                    globalThis.localStorage?.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify({ collapsed: this.sidebarCollapsed }));
                } catch {
                    // ignore (private mode, quota)
                }
            },

            // `undo: true` adds an Undo button (see features/undo.js), `taskUuid` an
            // "Open" link to the task (?task=<uuid>).
            showToast(text, type = 'success', durationMs = 2500, { undo = false, taskUuid = '' } = {}) {
                if (this.toastTimeoutId) clearTimeout(this.toastTimeoutId);
                this.toast = { text, type, undo, taskUuid };
                this.toastTimeoutId = setTimeout(() => {
                    this.toast = { text: '', type: 'success', undo: false, taskUuid: '' };
                    this.toastTimeoutId = null;
                }, durationMs);
            },
        },
    };
}
