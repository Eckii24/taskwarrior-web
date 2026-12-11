// App shell: drawer, toasts, global keyboard and click handling.

export function createUiShellFeature() {
    return {
        data() {
            return {
                drawerOpen: false,
                toast: {
                    text: '',
                    type: 'success',
                },
                toastTimeoutId: null,
            };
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

            showToast(text, type = 'success', durationMs = 2500) {
                if (this.toastTimeoutId) clearTimeout(this.toastTimeoutId);
                this.toast = { text, type };
                this.toastTimeoutId = setTimeout(() => {
                    this.toast = { text: '', type: 'success' };
                    this.toastTimeoutId = null;
                }, durationMs);
            },
        },
    };
}
