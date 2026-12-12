// Task list loading for the selected view (see views/view-types.js), grouping
// controls, and optimistic status overrides.

import { completionStats } from '../lib/completed-stats.js';
import { viewTypeOf } from '../views/view-types.js';

export function createTaskListFeature({ apiClient, queryService }) {
    return {
        data() {
            return {
                tasks: [],
                taskGroups: [],
                emptyMessage: 'Loading…',
                currentGroupBy: null,
                taskLoadRequestId: 0,
                // uuid -> status set locally while its command and the follow-up refresh run.
                optimisticTasks: {},
                groupDropdownOpen: false,
                groupOptions: [
                    { value: null, label: 'None' },
                    { value: 'project', label: 'Project' },
                    { value: 'priority', label: 'Priority' },
                    { value: 'tags', label: 'Tags' },
                    { value: 'status', label: 'Status' },
                ],
            };
        },
        computed: {
            completedStats() {
                return completionStats(this.selectedView.type === 'completed' ? this.tasks : []);
            },
        },
        methods: {
            beginTaskLoad() {
                this.taskLoadRequestId += 1;
                return this.taskLoadRequestId;
            },

            isCurrentTaskLoad(requestId) {
                return requestId === this.taskLoadRequestId;
            },

            // Taskwarrior filter of the current view.
            currentViewQuery() {
                return viewTypeOf(this.selectedView)?.query(this, this.selectedView) || '';
            },

            currentViewShowsOnlyPending() {
                return /(^|\s)status:pending(\s|$)/.test(this.currentViewQuery());
            },

            // Apply locally changed statuses: hide tasks the view no longer shows, patch the rest.
            withOptimisticStatus(tasks) {
                const overrides = this.optimisticTasks || {};
                if (!Array.isArray(tasks) || Object.keys(overrides).length === 0) return tasks;
                const onlyPending = this.currentViewShowsOnlyPending();
                const result = [];
                for (const task of tasks) {
                    const status = overrides[String(task?.uuid || '')];
                    if (!status) result.push(task);
                    else if (onlyPending && status !== 'pending') continue;
                    else result.push(task.status === status ? task : { ...task, status });
                }
                return result;
            },

            setLoadedTasks(tasks, groups) {
                this.tasks = this.withOptimisticStatus(Array.isArray(tasks) ? tasks : []);
                this.taskGroups = (Array.isArray(groups) ? groups : [])
                    .map((group) => ({ ...group, tasks: this.withOptimisticStatus(group.tasks) }))
                    .filter((group) => group.tasks.length > 0 || !group.key);
                if (this.planner?.tasks?.length) this.planner.tasks = this.withOptimisticStatus(this.planner.tasks);
            },

            // Show a status change right away; call the returned function once the
            // command and its refresh are done (or failed).
            beginOptimisticStatus(uuids, status) {
                const list = (Array.isArray(uuids) ? uuids : [uuids]).map((uuid) => String(uuid || '').trim()).filter(Boolean);
                this.optimisticTasks = { ...this.optimisticTasks, ...Object.fromEntries(list.map((uuid) => [uuid, status])) };
                this.setLoadedTasks(this.tasks, this.taskGroups);
                return () => {
                    const next = { ...this.optimisticTasks };
                    for (const uuid of list) if (next[uuid] === status) delete next[uuid];
                    this.optimisticTasks = next;
                };
            },

            // Keep bulk actions limited to tasks that are currently loaded/visible.
            pruneSelectedTasks() {
                if (this.selectedTaskUuids.size === 0) return;
                const loaded = new Set(this.tasks.map((task) => String(task?.uuid || '')));
                const next = new Set(Array.from(this.selectedTaskUuids).filter((uuid) => loaded.has(uuid)));
                if (next.size !== this.selectedTaskUuids.size) this.selectedTaskUuids = next;
            },

            // keepList: refresh in place (after an action) so the list keeps its scroll position.
            async loadTasksForSelection({ keepList = false } = {}) {
                const view = { ...this.selectedView };
                const viewType = viewTypeOf(view);
                this.mainOutput = '';
                this.ensureTaskrcLoaded();

                if (viewType?.mode === 'planner') {
                    this.mainMode = 'planner';
                    await this.loadPlanner();
                    return;
                }

                const requestId = this.beginTaskLoad();
                if (!keepList || this.mainMode !== 'tasks') {
                    this.emptyMessage = 'Loading…';
                    this.tasks = [];
                    this.taskGroups = [];
                }
                this.mainMode = 'tasks';

                try {
                    if (!viewType) throw new Error(`Unknown view: ${view.type}`);
                    let result;
                    if (viewType.unavailableMessage && !viewType.isAvailable(this, view)) {
                        result = { tasks: [], groups: [], emptyMessage: viewType.unavailableMessage };
                    } else if (viewType.load) {
                        result = viewType.load(this, view, { queryService });
                        if (typeof result?.then === 'function') result = await result;
                    } else {
                        const groupBy = viewType.groupBy ? viewType.groupBy(this, view) : this.currentGroupBy;
                        result = { ...(await queryService.getTasks(viewType.query(this, view), groupBy)), groupBy };
                    }
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    if (result.groupBy !== undefined) this.currentGroupBy = result.groupBy;
                    this.setLoadedTasks(result.tasks, result.groups);
                    this.emptyMessage = this.tasks.length === 0 ? (result.emptyMessage || 'No tasks found.') : '';
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.tasks = [];
                    this.taskGroups = [];
                    const message = String(error?.message || error).trim();
                    // Half-typed searches fail often: report inline instead of a toast.
                    if (viewType?.inlineErrors) {
                        this.emptyMessage = `No results: ${message}`;
                    } else {
                        this.emptyMessage = 'Error loading tasks.';
                        this.showToast(message, 'error');
                    }
                } finally {
                    if (this.isCurrentTaskLoad(requestId)) this.pruneSelectedTasks();
                }
            },

            // Reload the current view after a change, keeping the list (and scroll position).
            async refreshCurrentPanel() {
                if (this.showTaskrc) return;
                // Task changes can change project counts.
                this.scheduleProjectsRefresh();
                await this.loadTasksForSelection({ keepList: true });
            },

            toggleGroupDropdown() {
                this.groupDropdownOpen = !this.groupDropdownOpen;
            },

            selectGroupOption(value) {
                this.groupDropdownOpen = false;
                this.updateGroupBy(value);
            },

            getGroupByLabel(value) {
                const option = this.groupOptions.find(opt => opt.value === value);
                return option ? option.label : 'Group by';
            },

            async updateGroupBy(groupBy) {
                this.currentGroupBy = groupBy || null;
                await this.saveGroupSettings();
                await this.refreshCurrentPanel();
            },

            async resetGroupSettings() {
                this.currentGroupBy = null;
                this.groupDropdownOpen = false;
                await this.saveGroupSettings();
                await this.refreshCurrentPanel();
            },

            async saveGroupSettings() {
                try {
                    if (this.selectedView.type === 'builtin') {
                        const key = String(this.selectedView.key || '').trim();
                        const result = await apiClient.updateBuiltinFilter(key, {
                            group_by: this.currentGroupBy || '',
                        });
                        if (!result?.success) throw new Error(result?.error || 'Failed to save grouping');
                        await this.refreshBuiltinFilters();
                    } else if (this.selectedView.type === 'filter') {
                        const selectedId = Number(this.selectedView.id);
                        const filter = this.filters.find((f) => Number(f.id) === selectedId);
                        if (filter) {
                            const result = await apiClient.updateFilter(filter.id, {
                                group_by: this.currentGroupBy || '',
                            });
                            if (!result?.success) throw new Error(result?.error || 'Failed to save grouping');
                            await this.refreshFilters();
                        }
                    }
                } catch (error) {
                    this.showToast(String(error?.message || error), 'error');
                    // Resync with the persisted state; the following reload restores currentGroupBy.
                    if (this.selectedView.type === 'builtin') await this.refreshBuiltinFilters();
                    if (this.selectedView.type === 'filter') await this.refreshFilters();
                }
            },
        },
    };
}
