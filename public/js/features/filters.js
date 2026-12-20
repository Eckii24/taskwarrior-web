// Built-in and custom filters: CRUD, visibility and reordering (on the settings page).

const BUILTIN_KEYS = ['today', 'inbox', 'next', 'all'];
const SECTION_STORAGE_KEY = 'taskwarrior-web.filters';

// Whether the sidebar Filters section is expanded (kept in localStorage, like Projects).
function readSectionOpen() {
    try {
        return JSON.parse(window.localStorage?.getItem(SECTION_STORAGE_KEY) || '{}').open !== false;
    } catch {
        return true;
    }
}

export function createFiltersFeature({ apiClient }) {
    return {
        data() {
            const builtinFilters = {
                today: { key: 'today', name: 'Today', filter: 'due:today +PENDING', visible: true, group_by: null },
                inbox: { key: 'inbox', name: 'Inbox', filter: '+PENDING project:', visible: true, group_by: null },
                next: { key: 'next', name: 'Next', filter: '+PENDING limit:page', visible: true, group_by: null },
                all: { key: 'all', name: 'All', filter: '', visible: true, group_by: null },
            };
            return {
                builtinFilters,
                // Editable copy for the settings page (visibility, query; names are fixed).
                settingsBuiltinDraft: Object.fromEntries(BUILTIN_KEYS.map((key) => {
                    const { visible, filter } = builtinFilters[key];
                    return [key, { visible, filter }];
                })),
                filters: [],
                filtersSectionOpen: readSectionOpen(),
            };
        },
        methods: {
            async refreshBuiltinFilters() {
                try {
                    const result = await apiClient.getBuiltinFilters();
                    if (result.success && Array.isArray(result.filters)) {
                        const next = { ...this.builtinFilters };
                        const draft = { ...this.settingsBuiltinDraft };

                        for (const entry of result.filters) {
                            const key = String(entry?.key || '').trim();
                            if (!key) continue;

                            next[key] = {
                                key,
                                name: String(entry?.name || key),
                                filter: String(entry?.filter ?? ''),
                                visible: Boolean(entry?.visible),
                                group_by: entry?.group_by || null,
                            };

                            draft[key] = {
                                visible: next[key].visible,
                                filter: next[key].filter,
                            };
                        }

                        this.builtinFilters = next;
                        this.settingsBuiltinDraft = draft;

                        if (this.selectedView.type === 'builtin') this.ensureSelectedViewAvailable();
                    }
                } catch {
                    // ignore
                }
            },

            async refreshFilters() {
                try {
                    const result = await apiClient.getFilters();
                    if (result.success && Array.isArray(result.filters)) {
                        this.filters = result.filters.slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
                    }
                } catch {
                    // ignore
                }
            },

            isBuiltinDraftDirty() {
                return BUILTIN_KEYS.some((key) => this.isBuiltinKeyDirty(key));
            },

            isBuiltinKeyDirty(key) {
                const current = this.builtinFilters[key];
                const draft = this.settingsBuiltinDraft[key];
                if (!current || !draft) return false;
                return Boolean(draft.visible) !== Boolean(current.visible)
                    || String(draft.filter ?? '').trim() !== current.filter;
            },

            async saveBuiltinFilters({ silent = false } = {}) {
                const keys = BUILTIN_KEYS;

                try {
                    for (const key of keys) {
                        const draft = this.settingsBuiltinDraft[key];
                        if (!draft || !this.isBuiltinKeyDirty(key)) continue;

                        const payload = {
                            visible: Boolean(draft.visible),
                            filter: String(draft.filter ?? '').trim(),
                        };

                        const result = await apiClient.updateBuiltinFilter(key, payload);
                        if (!result?.success) {
                            throw new Error(result?.error || `Failed to save built-in filter: ${key}`);
                        }
                    }

                    await this.refreshBuiltinFilters();
                    if (!silent) this.showToast('Saved filter settings', 'success');
                    return true;
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
                    // Earlier keys may have been saved: resync state and draft with the server.
                    await this.refreshBuiltinFilters();
                    return false;
                }
            },

            toggleFiltersSection() {
                this.filtersSectionOpen = !this.filtersSectionOpen;
                try {
                    window.localStorage?.setItem(SECTION_STORAGE_KEY, JSON.stringify({ open: this.filtersSectionOpen }));
                } catch {
                    // ignore (private mode, quota)
                }
            },

            toggleBuiltinVisibility(key) {
                const k = String(key || '').trim();
                if (!k || !this.settingsBuiltinDraft[k]) return;
                this.settingsBuiltinDraft[k].visible = !this.settingsBuiltinDraft[k].visible;
            },

            resetBuiltinSettingsDraft() {
                const keys = BUILTIN_KEYS;
                const next = { ...this.settingsBuiltinDraft };
                for (const key of keys) {
                    const current = this.builtinFilters[key];
                    if (!current) continue;
                    next[key] = {
                        visible: current.visible,
                        filter: current.filter,
                    };
                }
                this.settingsBuiltinDraft = next;
            },

            openAddFilter() {
                this.modal = {
                    open: true,
                    type: 'filter',
                    value: '',
                    taskId: null,
                    filterId: null,
                    filterName: '',
                    filterValue: '',
                    originalFilterName: '',
                    originalFilterValue: '',
                };
                this.resetCompletion();
                this.$nextTick(() => {
                    if (this.$refs.modalNameInput) this.$refs.modalNameInput.focus();
                });
            },

            openEditFilter(filter) {
                const name = filter?.name ? String(filter.name) : '';
                const value = filter?.filter ? String(filter.filter) : '';

                this.modal = {
                    open: true,
                    type: 'filter',
                    value: '',
                    taskId: null,
                    filterId: filter.id,
                    filterName: name,
                    filterValue: value,
                    originalFilterName: name,
                    originalFilterValue: value,
                };
                this.resetCompletion();
                this.$nextTick(() => {
                    if (this.$refs.modalNameInput) this.$refs.modalNameInput.focus();
                });
            },

            async deleteFilter(filter) {
                if (!filter) return;
                return await this.deleteFilterById(filter.id);
            },

            async deleteFilterById(filterId) {
                const id = Number(filterId);
                if (!Number.isFinite(id)) return;

                const filter = this.filters.find((f) => f.id === id);
                const filterName = filter?.name ? String(filter.name) : String(filterId);

                if (!confirm(`Delete filter "${filterName}"?`)) return;

                try {
                    const result = await apiClient.deleteFilter(id);
                    if (result.success) {
                        await this.refreshFilters();
                        if (this.selectedView.type === 'filter' && this.selectedView.id === id) this.ensureSelectedViewAvailable();

                        if (this.modal?.open && this.modal.type === 'filter' && this.modal.filterId === id) {
                            this.closeModal();
                        }
                    } else {
                        this.showToast(result.error || 'Failed to delete filter', 'error');
                    }
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
                }
            },

            async persistFilterReorder(nextFilters) {
                const list = Array.isArray(nextFilters) ? nextFilters : [];
                if (list.length === 0) return;

                try {
                    const ids = list.map((f) => f.id);
                    const result = await apiClient.reorderFilters(ids);
                    if (!result.success) {
                        this.showToast(result.error || 'Failed to reorder', 'error');
                        await this.refreshFilters();
                    }
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
                    await this.refreshFilters();
                }
            },

            // Up/down buttons on the settings page; saved at once. Focus stays on a move
            // button of the moved row.
            async moveFilter(filter, delta, event) {
                const button = event?.currentTarget;
                const current = this.filters.slice();
                const fromIndex = current.findIndex((f) => f.id === filter?.id);
                const toIndex = fromIndex + delta;
                if (fromIndex === -1 || toIndex < 0 || toIndex >= current.length) return;

                const [moved] = current.splice(fromIndex, 1);
                current.splice(toIndex, 0, moved);
                this.filters = current;
                this.$nextTick(() => {
                    const row = document.querySelector(`[data-filter-id="${filter.id}"]`);
                    const same = row?.querySelector(`[data-move="${delta}"]`);
                    const target = same && !same.disabled ? same : row?.querySelector('[data-move]:not(:disabled)');
                    if (button && target && document.activeElement !== target) target.focus();
                });
                await this.persistFilterReorder(current);
            },
        },
    };
}
