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
//   same(a, b)              optional: whether two views of this type are the same view
//                           (default: any two views of the type are)
//   saveGroupBy(app, view, groupBy, { apiClient })
//                           optional: persist the grouping with the view's definition
//                           -> API result; reloadDefinitions(app) refreshes it afterwards
// Flags: mode ('tasks' | 'planner' | 'calendar'), fixedGrouping (no group-by control),
// inlineErrors (show load errors in the list).
// To add a view type, add a definition here and a nav entry; nothing else needs to branch on it.

import { completedQuery, groupByCompletionDay } from '../lib/completed-stats.js';
import { BUILTIN_LABELS } from '../lib/sidebar.js';

export const URL_KEYS = ['viewType', 'viewKey', 'filterId', 'q', 'all', 'project', 'month'];

const builtinFor = (app, view) => app.builtinFilters[String(view.key || '').trim()];
const filterFor = (app, view) => app.filters.find((entry) => Number(entry.id) === Number(view.id));

export const VIEW_TYPES = {
    builtin: {
        title: (app, view) => BUILTIN_LABELS[String(view.key || '').trim()] || String(view.key || 'next'),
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
        same: (a, b) => a.key === b.key,
        saveGroupBy: (app, view, groupBy, { apiClient }) => apiClient.updateBuiltinFilter(String(view.key || '').trim(), { group_by: groupBy }),
        reloadDefinitions: (app) => app.refreshBuiltinFilters(),
    },

    filter: {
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
        same: (a, b) => Number(a.id) === Number(b.id),
        saveGroupBy: (app, view, groupBy, { apiClient }) => {
            const filter = filterFor(app, view);
            return filter ? apiClient.updateFilter(filter.id, { group_by: groupBy }) : { success: true };
        },
        reloadDefinitions: (app) => app.refreshFilters(),
    },

    search: {
        inlineErrors: true,
        title: () => 'Search',
        query: (app) => `${app.lastSearch.pendingOnly ? '+PENDING ' : ''}${app.lastSearch.term || ''}`.trim(),
        isAvailable: (app) => app.settingsAppLoaded?.nav_search !== false,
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
        query: () => '+PENDING',
        isAvailable: (app) => app.settingsAppLoaded?.nav_planner !== false,
        toUrl: () => ({ viewType: 'planner' }),
        fromUrl: () => ({ type: 'planner' }),
    },

    calendar: {
        mode: 'calendar',
        // The planner's Month mode.
        title: () => 'Planner',
        query: () => '+PENDING',
        isAvailable: (app) => app.settingsAppLoaded?.nav_planner !== false,
        toUrl: (app) => (app.calendar?.month ? { viewType: 'calendar', month: app.calendar.month } : { viewType: 'calendar' }),
        fromUrl: (params) => ({ type: 'calendar', month: String(params.get('month') || '').trim() }),
        restore(app, view) {
            if (/^\d{4}-\d{2}$/.test(String(view.month || ''))) app.calendar.month = view.month;
        },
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
        query: (app, view) => `+PENDING project:${String(view.project || '')}`,
        isAvailable: (app, view) => app.settingsAppLoaded?.nav_projects !== false && Boolean(String(view.project || '').trim()),
        toUrl: (app, view) => ({ viewType: 'project', project: String(view.project || '') }),
        fromUrl: (params) => {
            const project = String(params.get('project') || '').trim();
            return project ? { type: 'project', project } : null;
        },
        same: (a, b) => a.project === b.project,
    },
};

export function viewTypeOf(view) {
    return VIEW_TYPES[String(view?.type || '')] || null;
}

export function sameView(a, b) {
    if (!a || !b || a.type !== b.type) return false;
    const same = viewTypeOf(a)?.same;
    return same ? same(a, b) : true;
}

// First visible built-in (next, today, all, inbox), else the planner.
export function defaultView(app) {
    const key = ['next', 'today', 'all', 'inbox'].find((candidate) => VIEW_TYPES.builtin.isAvailable(app, { key: candidate }));
    return key ? { type: 'builtin', key } : { type: 'planner' };
}
