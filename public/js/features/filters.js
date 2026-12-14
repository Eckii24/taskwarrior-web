// Built-in and custom filters: CRUD, visibility and drag/keyboard reordering.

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
                // Editable copy for the settings page (visibility, name, query).
                settingsBuiltinDraft: Object.fromEntries(BUILTIN_KEYS.map((key) => {
                    const { visible, name, filter } = builtinFilters[key];
                    return [key, { visible, name, filter }];
                })),
                filters: [],
                filtersSectionOpen: readSectionOpen(),
                draggedFilterId: null,
                insertionTarget: null,
                emojiPicker: {
                    filterIcons: ['⭐️', '🏠', '💼', '📌', '🧠', '🛒', '📅', '✅', '🔥', '🧹', '💡', '🧾', '📚', '🔁', '🎯', '🧰', '🔒', '🌱', '💤', '🧪'],
                },
            };
        },
        computed: {
            modalFilterIconLabel() {
                if (this.modal?.type !== 'filter') return '';
                const raw = String(this.modal?.filterIcon || '').trim();
                return raw || 'None';
            },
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
                                name: next[key].name,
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
                    || String(draft.name ?? '').trim() !== current.name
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
                            name: String(draft.name ?? '').trim(),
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
                        name: current.name,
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
                    filterIcon: '',
                    originalFilterName: '',
                    originalFilterValue: '',
                    originalFilterIcon: '',
                };
                this.resetCompletion();
                this.$nextTick(() => {
                    if (this.$refs.modalNameInput) this.$refs.modalNameInput.focus();
                });
            },

            openEditFilter(filter) {
                const name = filter?.name ? String(filter.name) : '';
                const value = filter?.filter ? String(filter.filter) : '';
                const icon = filter?.icon ? String(filter.icon) : '';

                this.modal = {
                    open: true,
                    type: 'filter',
                    value: '',
                    taskId: null,
                    filterId: filter.id,
                    filterName: name,
                    filterValue: value,
                    filterIcon: icon,
                    originalFilterName: name,
                    originalFilterValue: value,
                    originalFilterIcon: icon,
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

            getDraggedFilterId(event) {
                const stateId = Number(this.draggedFilterId);
                if (Number.isFinite(stateId) && stateId > 0) return stateId;

                const dt = event?.dataTransfer;
                if (!dt || typeof dt.getData !== 'function') return null;

                const raw = dt.getData('text/plain');
                const parsed = Number(raw);
                if (!Number.isFinite(parsed) || parsed <= 0) return null;
                return parsed;
            },

            onFilterDragStart(filter, event) {
                const id = Number(filter?.id);
                if (!Number.isFinite(id) || id <= 0) return;

                this.draggedFilterId = id;

                const dt = event?.dataTransfer;
                if (!dt) return;

                try {
                    dt.effectAllowed = 'move';
                    // Firefox needs explicit data to enable drag.
                    if (typeof dt.setData === 'function') {
                        dt.setData('text/plain', String(id));
                    }
                } catch {
                    // ignore
                }
            },

            onFilterDragOver(filter, position, event) {
                if (!this.draggedFilterId) return;

                if (position === 'before') {
                    const id = Number(filter?.id);
                    if (!Number.isFinite(id) || id <= 0) return;

                    const rect = event?.currentTarget?.getBoundingClientRect?.();
                    const isRow = event?.currentTarget?.classList?.contains('filter-row');
                    const dropAfter = isRow && rect && Number.isFinite(event?.clientY)
                        && event.clientY >= rect.top + rect.height / 2;
                    this.insertionTarget = { type: dropAfter ? 'after' : 'before', id };
                    return;
                }

                if (position === 'start') {
                    this.insertionTarget = { type: 'start' };
                    return;
                }

                if (position === 'end') {
                    this.insertionTarget = { type: 'end' };
                }
            },

            onFiltersDragLeave(event) {
                if (event?.relatedTarget && typeof event.relatedTarget.closest === 'function') {
                    const stillInside = event.relatedTarget.closest('.filters');
                    if (stillInside) return;
                }
                this.insertionTarget = null;
            },

            onFilterDragEnd() {
                this.draggedFilterId = null;
                this.insertionTarget = null;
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

            async onFilterDrop(targetFilter, event) {
                const draggedId = this.getDraggedFilterId(event);
                const targetId = Number(targetFilter?.id);
                if (!draggedId || !Number.isFinite(targetId) || draggedId === targetId) {
                    this.onFilterDragEnd();
                    return;
                }

                const current = this.filters.slice();
                const fromIndex = current.findIndex((f) => f.id === draggedId);
                const targetIndex = current.findIndex((f) => f.id === targetId);
                if (fromIndex === -1 || targetIndex === -1) {
                    this.onFilterDragEnd();
                    return;
                }

                const rect = event?.currentTarget?.getBoundingClientRect?.();
                const dropAfter = rect && Number.isFinite(event?.clientY)
                    ? event.clientY >= rect.top + rect.height / 2
                    : false;
                const [moved] = current.splice(fromIndex, 1);
                let insertIndex = targetIndex;
                if (fromIndex < targetIndex) insertIndex -= 1;
                if (dropAfter) insertIndex += 1;
                current.splice(insertIndex, 0, moved);

                if (current.every((filter, index) => filter.id === this.filters[index]?.id)) {
                    this.onFilterDragEnd();
                    return;
                }

                this.filters = current;
                this.onFilterDragEnd();
                await this.persistFilterReorder(current);
            },

            // Keyboard alternative to dragging (Alt+ArrowUp/ArrowDown on the drag handle).
            async moveFilter(filter, delta, event) {
                const handle = event?.currentTarget;
                const current = this.filters.slice();
                const fromIndex = current.findIndex((f) => f.id === filter?.id);
                const toIndex = fromIndex + delta;
                if (fromIndex === -1 || toIndex < 0 || toIndex >= current.length) return;

                const [moved] = current.splice(fromIndex, 1);
                current.splice(toIndex, 0, moved);
                this.filters = current;
                this.$nextTick(() => {
                    if (handle?.isConnected && document.activeElement !== handle) handle.focus();
                });
                await this.persistFilterReorder(current);
            },

            async onFiltersDrop(event, position = 'end') {
                const draggedId = this.getDraggedFilterId(event);
                if (!draggedId) {
                    this.onFilterDragEnd();
                    return;
                }

                const normalized = position === 'start' ? 'start' : 'end';
                const current = this.filters.slice();
                const fromIndex = current.findIndex((f) => f.id === draggedId);
                if (fromIndex === -1) {
                    this.onFilterDragEnd();
                    return;
                }

                const toIndex = normalized === 'start' ? 0 : current.length;
                const [moved] = current.splice(fromIndex, 1);
                const adjustedIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
                current.splice(adjustedIndex, 0, moved);

                if (current.every((filter, index) => filter.id === this.filters[index]?.id)) {
                    this.onFilterDragEnd();
                    return;
                }

                this.filters = current;
                this.onFilterDragEnd();
                await this.persistFilterReorder(current);
            },
        },
    };
}
