// Sidebar project tree: pending task counts per project, expand/collapse state
// (kept in localStorage), refreshed after changes. Selecting a node opens the
// `project` view (see views/view-types.js).

import { buildProjectTree } from '../lib/project-tree.js';

const STORAGE_KEY = 'taskwarrior-web.projects';
const REFRESH_DEBOUNCE_MS = 400;

function readStoredState() {
    try {
        const parsed = JSON.parse(window.localStorage?.getItem(STORAGE_KEY) || '{}');
        return {
            open: parsed.open !== false,
            expanded: Array.isArray(parsed.expanded) ? parsed.expanded.map(String) : [],
        };
    } catch {
        return { open: true, expanded: [] };
    }
}

export function createProjectsFeature({ apiClient }) {
    return {
        data() {
            const stored = readStoredState();
            return {
                projectTree: [],
                projectsSectionOpen: stored.open,
                expandedProjects: stored.expanded,
                projectsRequestId: 0,
                projectsRefreshTimer: null,
            };
        },
        beforeUnmount() {
            if (this.projectsRefreshTimer) clearTimeout(this.projectsRefreshTimer);
        },
        methods: {
            async refreshProjects() {
                if (this.settingsAppLoaded?.nav_projects === false) return;
                const requestId = ++this.projectsRequestId;
                const result = await apiClient.getProjects();
                if (requestId !== this.projectsRequestId || !result?.success) return;
                this.projectTree = buildProjectTree(result.projects);
            },

            // Debounced: bursts of changes (bulk actions, sync) cause one request.
            scheduleProjectsRefresh() {
                if (this.projectsRefreshTimer) clearTimeout(this.projectsRefreshTimer);
                this.projectsRefreshTimer = setTimeout(() => {
                    this.projectsRefreshTimer = null;
                    this.refreshProjects();
                }, REFRESH_DEBOUNCE_MS);
            },

            persistProjectsState() {
                try {
                    window.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ open: this.projectsSectionOpen, expanded: this.expandedProjects }));
                } catch {
                    // ignore (private mode, quota)
                }
            },

            toggleProjectsSection() {
                this.projectsSectionOpen = !this.projectsSectionOpen;
                this.persistProjectsState();
            },

            isProjectExpanded(path) {
                return this.expandedProjects.includes(path);
            },

            toggleProjectExpanded(path) {
                this.expandedProjects = this.isProjectExpanded(path)
                    ? this.expandedProjects.filter((entry) => entry !== path)
                    : [...this.expandedProjects, path];
                this.persistProjectsState();
            },
        },
    };
}
