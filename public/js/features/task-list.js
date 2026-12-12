// Task list loading and grouping for the selected view.

import { COMPLETED_QUERY, completionStats, groupByCompletionDay } from '../lib/completed-stats.js';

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

            // Query of the current list view, used to tell whether it only shows pending tasks.
            currentViewQuery() {
                const view = this.selectedView || {};
                if (view.type === 'planner') return 'status:pending';
                if (view.type === 'completed') return COMPLETED_QUERY;
                if (view.type === 'search') return `${this.lastSearch.pendingOnly ? 'status:pending ' : ''}${this.lastSearch.term || ''}`;
                if (view.type === 'builtin') return String(this.builtinFilters[String(view.key || '').trim()]?.filter || '');
                if (view.type === 'filter') {
                    const filter = this.filters.find((entry) => Number(entry.id) === Number(view.id));
                    return String(filter?.filter || '');
                }
                return '';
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
                const requestId = this.beginTaskLoad();
                const selectedView = { ...this.selectedView };
                if (!keepList || this.mainMode !== 'tasks') {
                    this.emptyMessage = 'Loading…';
                    this.tasks = [];
                    this.taskGroups = [];
                }
                this.mainMode = 'tasks';
                this.mainOutput = '';
                this.ensureTaskrcLoaded();

                try {
                    if (selectedView.type === 'planner') {
                        await this.loadPlanner();
                        return;
                    }

                    if (selectedView.type === 'search') {
                        if (!this.isCurrentTaskLoad(requestId)) return;
                        await this.refreshCurrentPanel();
                        return;
                    }

                    if (selectedView.type === 'completed') {
                        const result = await queryService.getTasks(COMPLETED_QUERY);
                        if (!this.isCurrentTaskLoad(requestId)) return;
                        const { tasks, groups } = groupByCompletionDay(result.tasks);
                        this.currentGroupBy = 'completed-day';
                        this.setLoadedTasks(tasks, groups);
                        this.emptyMessage = this.tasks.length === 0 ? 'Nothing completed in the last 30 days.' : '';
                        return;
                    }

                    if (selectedView.type === 'builtin') {
                        const key = String(selectedView.key || '').trim();
                        const builtin = this.builtinFilters[key];
                        const query = builtin ? builtin.filter : key;
                        const groupBy = builtin?.group_by || null;
                        const result = await queryService.getTasks(query, groupBy);
                        if (!this.isCurrentTaskLoad(requestId)) return;
                        this.currentGroupBy = groupBy;
                        this.setLoadedTasks(result.tasks, result.groups);
                        this.emptyMessage = this.tasks.length === 0 ? 'No tasks found.' : '';
                        return;
                    }

                    if (selectedView.type === 'filter') {
                        const selectedId = Number(selectedView.id);
                        const filter = this.filters.find((entry) => Number(entry.id) === selectedId);
                        if (!filter) {
                            if (!this.isCurrentTaskLoad(requestId)) return;
                            this.tasks = [];
                            this.taskGroups = [];
                            this.emptyMessage = 'Filter not found.';
                            return;
                        }

                        const groupBy = filter?.group_by || null;
                        const result = await queryService.getTasks(filter.filter, groupBy);
                        if (!this.isCurrentTaskLoad(requestId)) return;
                        this.currentGroupBy = groupBy;
                        this.setLoadedTasks(result.tasks, result.groups);
                        this.emptyMessage = this.tasks.length === 0 ? 'No tasks found.' : '';
                    }
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.tasks = [];
                    this.taskGroups = [];
                    this.emptyMessage = 'Error loading tasks.';
                    this.showToast(String(error?.message || error), 'error');
                } finally {
                    // Planner loads prune themselves (and take a newer request id).
                    if (this.isCurrentTaskLoad(requestId)) this.pruneSelectedTasks();
                }
            },

            async refreshCurrentPanel() {
                if (this.showTaskrc) return;
                this.ensureTaskrcLoaded();

                if (this.selectedView.type === 'planner') {
                    await this.loadPlanner();
                    return;
                }

                if (this.selectedView.type !== 'search') {
                    await this.loadTasksForSelection({ keepList: true });
                    return;
                }

                const term = String(this.lastSearch.term || '').trim();
                const requestId = this.beginTaskLoad();
                if (!term) {
                    this.tasks = [];
                    this.taskGroups = [];
                    this.emptyMessage = 'Type to search tasks.';
                    this.pruneSelectedTasks();
                    return;
                }

                const prefix = this.lastSearch.pendingOnly ? 'status:pending ' : '';
                // Keep the current results visible so the list does not jump back to the top.
                if (this.mainMode !== 'tasks') {
                    this.tasks = [];
                    this.taskGroups = [];
                    this.emptyMessage = 'Loading…';
                }
                this.mainMode = 'tasks';
                try {
                    const result = await queryService.getTasks(`${prefix}${term}`, this.currentGroupBy);
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.setLoadedTasks(result.tasks, result.groups);
                    this.emptyMessage = this.tasks.length === 0 ? 'No tasks found.' : '';
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    // Live search: half-typed filters fail often, so report inline instead of a toast.
                    this.tasks = [];
                    this.taskGroups = [];
                    this.emptyMessage = `No results: ${String(error?.message || error).trim()}`;
                } finally {
                    if (this.isCurrentTaskLoad(requestId)) this.pruneSelectedTasks();
                }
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
