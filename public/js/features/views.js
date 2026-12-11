// Sidebar view selection (built-in, custom filter, search) and its persistence.

export function createViewsFeature() {
    return {
        data() {
            return {
                selectedView: { type: 'builtin', key: 'next' },
                mainMode: 'tasks',
                mainOutput: '',
                searchPendingOnly: true,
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
                if (this.selectedView.type === 'planner') return 'Planner';
                if (this.selectedView.type === 'search') return 'Search';

                if (this.selectedView.type === 'builtin') {
                    const key = String(this.selectedView.key || 'next');
                    const builtin = this.builtinFilters[key];
                    if (builtin && builtin.name) return builtin.name;
                    return key;
                }
                if (this.selectedView.type === 'filter') {
                    const filterId = Number(this.selectedView.id);
                    const filter = this.filters.find((f) => Number(f.id) === filterId);

                    return filter ? filter.name : 'Filter';
                }
                return 'Taskwarrior';
            },
        },
        methods: {
            persistSelectedView(view) {
                try {
                    const safeView = view && typeof view === 'object' ? view : { type: 'builtin', key: 'next' };
                    const url = new URL(window.location.href);

                    url.searchParams.delete('viewType');
                    url.searchParams.delete('viewKey');
                    url.searchParams.delete('filterId');

                    if (safeView.type === 'builtin') {
                        url.searchParams.set('viewType', 'builtin');
                        url.searchParams.set('viewKey', String(safeView.key || 'next'));
                    } else if (safeView.type === 'filter') {
                        url.searchParams.set('viewType', 'filter');
                        url.searchParams.set('filterId', String(safeView.id));
                    } else if (safeView.type === 'search' || safeView.type === 'planner') {
                        url.searchParams.set('viewType', safeView.type);
                    }

                    window.history.replaceState({}, '', url.toString());
                } catch {
                    // ignore
                }
            },

            readPersistedSelectedView() {
                try {
                    const url = new URL(window.location.href);
                    const viewType = String(url.searchParams.get('viewType') || '').trim();

                    if (viewType === 'builtin') {
                        const key = String(url.searchParams.get('viewKey') || 'next');
                        return { type: 'builtin', key };
                    }

                    if (viewType === 'filter') {
                        const filterId = Number(url.searchParams.get('filterId'));
                        if (Number.isFinite(filterId)) return { type: 'filter', id: filterId };
                    }

                    if (viewType === 'search' || viewType === 'planner') {
                        return { type: viewType };
                    }

                    return null;
                } catch {
                    return null;
                }
            },

            applyRestoredSelectedView(candidateView) {
                if (!candidateView) return;

                if (candidateView.type === 'builtin') {
                    const key = String(candidateView.key || 'next');
                    const builtin = this.builtinFilters[key];
                    if (builtin && builtin.visible !== false) {
                        this.selectedView = { type: 'builtin', key };
                        this.showTaskrc = false;
                    }
                    return;
                }

                if (candidateView.type === 'filter') {
                    const wantedId = Number(candidateView.id);
                    const exists = this.filters.some((filter) => Number(filter.id) === wantedId);
                    if (exists) {
                        this.selectedView = { type: 'filter', id: wantedId };
                        this.showTaskrc = false;
                    }
                    return;
                }

                if (candidateView.type === 'search' || candidateView.type === 'planner') {
                    this.selectedView = { type: candidateView.type };
                    this.showTaskrc = false;
                }
            },

            reloadAndReapplyCurrentView() {
                // Persist before reload to make restoration deterministic.
                this.persistSelectedView(this.selectedView);
                window.location.reload();
            },

            selectBuiltin(key) {
                const normalizedKey = String(key || '').trim();
                const builtin = this.builtinFilters[normalizedKey];
                if (!builtin || builtin.visible === false) return;

                this.showTaskrc = false;
                this.selectedView = { type: 'builtin', key: normalizedKey };
                this.persistSelectedView(this.selectedView);
                this.mainMode = 'tasks';
                this.toggleDrawer(false);
                this.loadTasksForSelection();
            },

            selectSearch() {
                this.beginTaskLoad();
                this.tasks = [];
                this.taskGroups = [];
                this.emptyMessage = 'Use Search to load tasks.';
                this.pruneSelectedTasks();
                this.showTaskrc = false;
                this.selectedView = { type: 'search' };
                this.persistSelectedView(this.selectedView);
                this.mainMode = 'tasks';
                this.toggleDrawer(false);
                this.openCommandModal('search');
            },

            selectCustomFilter(filter) {
                this.showTaskrc = false;
                this.selectedView = { type: 'filter', id: filter.id };
                this.persistSelectedView(this.selectedView);
                this.mainMode = 'tasks';
                this.toggleDrawer(false);
                this.loadTasksForSelection();
            },
        },
    };
}
