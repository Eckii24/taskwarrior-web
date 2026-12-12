// View types shown in the main area. Each definition answers, for one kind of
// `selectedView` ({ type, ... }):
//   title(app, view)        heading / topbar title
//   query(app, view)        Taskwarrior filter the list shows (also used for add-task
//                           defaults and to tell whether the view shows only pending tasks)
//   load(app, view, svc)    optional custom loader -> { tasks, groups, groupBy?, emptyMessage? }
//                           (or a promise of it; a plain object applies synchronously)
//   groupBy(app, view)      grouping when the generic loader is used (default: current choice)
//   isAvailable(app, view)  whether the view can be shown (exists / enabled in settings);
//                           unavailableMessage is shown when it cannot
//   toUrl(app, view)        URL search params that restore the view
//   fromUrl(params)         view object from URL search params
//   restore(app, view)      optional: apply extra state carried in the URL
// Flags: mode ('tasks' | 'planner'), persistGroupBy (grouping saved with the filter),
// fixedGrouping (no group-by control), inlineErrors (show load errors in the list).
// To add a view type, add a definition here and a nav entry; nothing else needs to branch on it.

import { completedQuery, groupByCompletionDay } from '../lib/completed-stats.js';

export const URL_KEYS = ['viewType', 'viewKey', 'filterId', 'q', 'all', 'project'];

const builtinFor = (app, view) => app.builtinFilters[String(view.key || '').trim()];
const filterFor = (app, view) => app.filters.find((entry) => Number(entry.id) === Number(view.id));

export const VIEW_TYPES = {
    builtin: {
        persistGroupBy: true,
        title: (app, view) => builtinFor(app, view)?.name || String(view.key || 'next'),
        // An unknown key is passed through as a report name.
        query: (app, view) => {
            const builtin = builtinFor(app, view);
            return builtin ? String(builtin.filter || '') : String(view.key || '');
        },
        groupBy: (app, view) => builtinFor(app, view)?.group_by || null,
        isAvailable: (app, view) => {
            const builtin = builtinFor(app, view);
            return Boolean(builtin) && builtin.visible !== false;
        },
        toUrl: (app, view) => ({ viewType: 'builtin', viewKey: String(view.key || 'next') }),
        fromUrl: (params) => ({ type: 'builtin', key: String(params.get('viewKey') || 'next') }),
    },

    filter: {
        persistGroupBy: true,
        title: (app, view) => filterFor(app, view)?.name || 'Filter',
        query: (app, view) => String(filterFor(app, view)?.filter || ''),
        groupBy: (app, view) => filterFor(app, view)?.group_by || null,
        isAvailable: (app, view) => Boolean(filterFor(app, view)),
        unavailableMessage: 'Filter not found.',
        toUrl: (app, view) => ({ viewType: 'filter', filterId: String(view.id) }),
        fromUrl: (params) => {
            const id = Number(params.get('filterId'));
            return Number.isFinite(id) ? { type: 'filter', id } : null;
        },
    },

    search: {
        inlineErrors: true,
        title: () => 'Search',
        query: (app) => `${app.lastSearch.pendingOnly ? 'status:pending ' : ''}${app.lastSearch.term || ''}`.trim(),
        isAvailable: () => true,
        load(app, view, { queryService }) {
            if (!String(app.lastSearch.term || '').trim()) return { tasks: [], groups: [], emptyMessage: 'Type to search tasks.' };
            return queryService.getTasks(VIEW_TYPES.search.query(app), app.currentGroupBy);
        },
        toUrl: (app) => {
            const params = { viewType: 'search' };
            const term = String(app.lastSearch?.term || '').trim();
            if (term) params.q = term;
            if (app.lastSearch && !app.lastSearch.pendingOnly) params.all = '1';
            return params;
        },
        fromUrl: (params) => ({
            type: 'search',
            term: String(params.get('q') || '').trim(),
            pendingOnly: params.get('all') !== '1',
        }),
        restore(app, view) {
            const term = String(view.term || '').trim();
            const pendingOnly = view.pendingOnly !== false;
            app.lastSearch = { term, pendingOnly };
            app.searchPendingOnly = pendingOnly;
            app.searchQuery = term;
        },
    },

    planner: {
        mode: 'planner',
        title: () => 'Planner',
        query: () => 'status:pending',
        isAvailable: (app) => app.settingsAppLoaded?.nav_planner !== false,
        toUrl: () => ({ viewType: 'planner' }),
        fromUrl: () => ({ type: 'planner' }),
    },

    completed: {
        fixedGrouping: true,
        title: () => 'Completed',
        query: (app) => completedQuery(app.settingsAppLoaded?.completed_days),
        isAvailable: (app) => app.settingsAppLoaded?.nav_completed !== false,
        async load(app, view, { queryService }) {
            const result = await queryService.getTasks(VIEW_TYPES.completed.query(app));
            const days = Number(app.settingsAppLoaded?.completed_days) || 30;
            return {
                ...groupByCompletionDay(result.tasks),
                groupBy: 'completed-day',
                emptyMessage: `Nothing completed in the last ${days} days.`,
            };
        },
        toUrl: () => ({ viewType: 'completed' }),
        fromUrl: () => ({ type: 'completed' }),
    },

    // A project and its subprojects (Taskwarrior's project: filter matches the prefix).
    project: {
        title: (app, view) => String(view.project || 'Project'),
        query: (app, view) => `status:pending project:${String(view.project || '')}`,
        isAvailable: (app, view) => app.settingsAppLoaded?.nav_projects !== false && Boolean(String(view.project || '').trim()),
        toUrl: (app, view) => ({ viewType: 'project', project: String(view.project || '') }),
        fromUrl: (params) => {
            const project = String(params.get('project') || '').trim();
            return project ? { type: 'project', project } : null;
        },
    },
};

export function viewTypeOf(view) {
    return VIEW_TYPES[String(view?.type || '')] || null;
}

export function sameView(a, b) {
    if (!a || !b || a.type !== b.type) return false;
    if (a.type === 'builtin') return a.key === b.key;
    if (a.type === 'filter') return Number(a.id) === Number(b.id);
    if (a.type === 'project') return a.project === b.project;
    return true;
}

// First visible built-in (next, today, all, inbox), else the planner.
export function defaultView(app) {
    const key = ['next', 'today', 'all', 'inbox'].find((candidate) => VIEW_TYPES.builtin.isAvailable(app, { key: candidate }));
    return key ? { type: 'builtin', key } : { type: 'planner' };
}
