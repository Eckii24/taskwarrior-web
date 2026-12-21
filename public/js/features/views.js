// Selecting the main view, persisting it in the URL, and the live search input.
// What each view type means lives in views/view-types.js.

import { URL_KEYS, VIEW_TYPES, defaultView, sameView, viewTypeOf } from '../views/view-types.js';

const VIEW_TYPE_FROM_URL = (params) => VIEW_TYPES[String(params.get('viewType') || '').trim()] || null;

export function createViewsFeature() {
    return {
        data() {
            return {
                selectedView: { type: 'builtin', key: 'next' },
                mainMode: 'tasks',
                mainOutput: '',
                searchPendingOnly: true,
                // Live search input above the list (debounced into lastSearch).
                searchQuery: '',
                searchDebounceId: null,
                lastSearch: {
                    term: '',
                    pendingOnly: true,
                },
            };
        },
        computed: {
            currentTitle() {
                if (this.showTaskrc) return 'Settings';
                if (this.mainMode === 'output') return 'Command output';
                return viewTypeOf(this.selectedView)?.title(this, this.selectedView) || 'Taskwarrior';
            },
        },
        watch: {
            searchQuery() {
                if (this.selectedView.type === 'search') this.scheduleLiveSearch();
            },
            searchPendingOnly() {
                if (this.selectedView.type === 'search') this.scheduleLiveSearch(0);
            },
        },
        beforeUnmount() {
            if (this.searchDebounceId) clearTimeout(this.searchDebounceId);
        },
        methods: {
            scheduleLiveSearch(delayMs = 300) {
                if (this.searchDebounceId) clearTimeout(this.searchDebounceId);
                this.searchDebounceId = setTimeout(() => {
                    this.searchDebounceId = null;
                    this.runLiveSearch();
                }, delayMs);
            },

            async runLiveSearch() {
                if (this.searchDebounceId) {
                    clearTimeout(this.searchDebounceId);
                    this.searchDebounceId = null;
                }
                const term = String(this.searchQuery || '').trim();
                const pendingOnly = Boolean(this.searchPendingOnly);
                this.lastSearch = { term, pendingOnly };
                this.persistSelectedView(this.selectedView);
                await this.refreshCurrentPanel();
            },

            async applySearchCompletion(suggestion) {
                const inputEl = this.$refs.searchInput;
                if (!inputEl) return;
                await this.applyCompletionSuggestionAndMaybeRetrigger(inputEl, 'searchQuery', suggestion);
                this.$nextTick(() => inputEl.focus());
            },

            persistSelectedView(view) {
                try {
                    const safeView = viewTypeOf(view) ? view : { type: 'builtin', key: 'next' };
                    const url = new URL(window.location.href);
                    for (const key of URL_KEYS) url.searchParams.delete(key);
                    for (const [key, value] of Object.entries(viewTypeOf(safeView).toUrl(this, safeView))) {
                        url.searchParams.set(key, value);
                    }
                    window.history.replaceState({}, '', url.toString());
                } catch {
                    // ignore
                }
            },

            readPersistedSelectedView() {
                try {
                    const params = new URL(window.location.href).searchParams;
                    const type = VIEW_TYPE_FROM_URL(params);
                    return type ? type.fromUrl(params) : null;
                } catch {
                    return null;
                }
            },

            // Use a view restored from the URL if it is (still) available.
            applyRestoredSelectedView(candidateView) {
                const viewType = viewTypeOf(candidateView);
                if (!viewType || !viewType.isAvailable(this, candidateView)) return;
                viewType.restore?.(this, candidateView);
                this.selectedView = { ...candidateView };
                this.showTaskrc = false;
            },

            // Leave a view that is no longer available (hidden in settings, deleted filter).
            ensureSelectedViewAvailable() {
                const viewType = viewTypeOf(this.selectedView);
                if (viewType && viewType.isAvailable(this, this.selectedView)) return false;
                this.selectedView = defaultView(this);
                this.persistSelectedView(this.selectedView);
                if (!this.showTaskrc) this.loadTasksForSelection();
                return true;
            },

            isViewActive(view) {
                return !this.showTaskrc && sameView(this.selectedView, view);
            },

            reloadAndReapplyCurrentView() {
                // Persist before reload to make restoration deterministic.
                this.persistSelectedView(this.selectedView);
                window.location.reload();
            },

            selectView(view) {
                const viewType = viewTypeOf(view);
                if (!viewType || !viewType.isAvailable(this, view)) return;
                // Grouping is per view: drop a choice the new view does not own.
                if (!sameView(this.selectedView, view) && (viewType.fixedGrouping || this.currentGroupBy === 'completed-day')) {
                    this.currentGroupBy = null;
                }
                this.showTaskrc = false;
                this.selectedView = { ...view };
                this.persistSelectedView(this.selectedView);
                this.mainMode = viewType.mode || 'tasks';
                this.toggleDrawer(false);
                this.loadTasksForSelection();
            },

            selectBuiltin(key) {
                this.selectView({ type: 'builtin', key: String(key || '').trim() });
            },

            selectCustomFilter(filter) {
                this.selectView({ type: 'filter', id: filter.id });
            },

            selectCompleted() {
                this.selectView({ type: 'completed' });
            },

            selectProject(project) {
                this.currentGroupBy = 'project';
                this.selectView({ type: 'project', project: String(project || '') });
            },

            selectSearch() {
                // Start from the current input; results load as you type.
                this.lastSearch = { term: String(this.searchQuery || '').trim(), pendingOnly: Boolean(this.searchPendingOnly) };
                this.selectView({ type: 'search' });
                this.$nextTick(() => this.$refs.searchInput?.focus());
            },
        },
    };
}
