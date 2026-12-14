// Recurrence and dependencies shown on task cards and in the edit modal.

import { isPendingTask } from '../lib/task-status.js';

const TASK_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isTaskUuid = (uuid) => typeof uuid === 'string' && TASK_UUID.test(uuid);
const dependencyUuids = (task) => Array.isArray(task?.depends) ? [...new Set(task.depends.filter(isTaskUuid))] : [];
const isOpen = (task) => isPendingTask(task) || task?.status === 'waiting';
const taskCount = (count) => `${count} ${count === 1 ? 'task' : 'tasks'}`;

export function createTaskRelationsFeature({ commandService, queryService }) {
    return {
        computed: {
            loadedTaskRelations() {
                const byUuid = new Map(this.tasks.map((task) => [task.uuid, task]));
                const dependents = new Map();
                for (const task of this.tasks) {
                    if (!isOpen(task)) continue;
                    for (const uuid of dependencyUuids(task)) {
                        dependents.set(uuid, (dependents.get(uuid) || 0) + 1);
                    }
                }
                return { byUuid, dependents };
            },

            modalDependencyGroups() {
                const panel = this.modal.dependencies;
                const task = this.modal.editTaskData;
                const known = new Map([...this.loadedTaskRelations.byUuid, ...(panel?.related || []).map((entry) => [entry.uuid, entry])]);
                return [
                    {
                        label: 'Blocked by',
                        tasks: dependencyUuids(task).map((uuid) => known.get(uuid) || { uuid }),
                        removable: true,
                    },
                    {
                        label: 'Blocks',
                        tasks: Array.from(known.values()).filter((entry) => dependencyUuids(entry).includes(task?.uuid)),
                    },
                ];
            },

            modalDependencySuggestions() {
                const panel = this.modal.dependencies;
                const task = this.modal.editTaskData;
                const search = (panel?.search || '').trim().toLowerCase();
                if (!search || !panel?.pending || !task) return [];
                const existing = new Set(dependencyUuids(task));
                return panel.pending.filter((entry) => entry.uuid !== task.uuid && !existing.has(entry.uuid)
                    && String(entry.description || '').toLowerCase().includes(search)).slice(0, 8);
            },
        },
        methods: {
            taskRelationBadges(task) {
                const { byUuid, dependents } = this.loadedTaskRelations;
                const badges = [];
                const recur = task.recur || byUuid.get(task.parent)?.recur;
                if (recur || task.parent) badges.push({ kind: 'recurring', label: recur ? `Recurs ${recur}` : 'Recurring task instance' });
                else if (task.iter) badges.push({ kind: 'recurring', label: `Iterates ${task.iter}` });

                // A filtered view may omit dependencies. Don't claim that an unknown task is blocking.
                const blocked = isOpen(task) ? dependencyUuids(task).filter((uuid) => isOpen(byUuid.get(uuid))).length : 0;
                if (blocked) badges.push({ kind: 'blocked', label: `Blocked by ${taskCount(blocked)}` });

                const blocking = isOpen(task) ? dependents.get(task.uuid) : 0;
                if (blocking) badges.push({ kind: 'blocking', label: `Blocks ${taskCount(blocking)}` });
                return badges;
            },

            dependencyTaskStatus(task) {
                return isPendingTask(task) && this.isFutureDate(task.wait) ? 'waiting' : (task.status || 'unknown');
            },

            openRelatedTask(uuid) {
                if (!isTaskUuid(uuid) || !this.tryCloseModal()) return;
                return this.editTask(uuid);
            },

            // A recurrence template (status `recurring`) is never in a pending list: fetch its description.
            async loadModalParentDescription() {
                const modal = this.modal;
                const parent = modal.editTaskData?.parent;
                if (!isTaskUuid(parent) || this.loadedTaskRelations.byUuid.has(parent)) return;
                const result = await commandService.exportTask(parent);
                if (!result?.success || this.modal !== modal) return;
                try {
                    const parsed = JSON.parse(String(result.output || '').trim() || '[]');
                    const template = (Array.isArray(parsed) ? parsed : [parsed]).find((entry) => entry?.uuid === parent);
                    if (template?.description) modal.parentDescription = String(template.description);
                } catch {
                    // Keep showing the UUID.
                }
            },

            async toggleModalDependencies() {
                const task = this.modal.editTaskData;
                if (!task || !isTaskUuid(task.uuid)) return;
                this.modal.dependencies ||= { open: false, loading: false, pending: null, related: [], search: '', error: '' };
                const panel = this.modal.dependencies;
                panel.open = !panel.open;
                if (!panel.open || panel.loading || panel.pending) return;

                panel.loading = true;
                panel.error = '';
                try {
                    const [pending, reverse] = await Promise.all([
                        queryService.getTasks('+PENDING'),
                        queryService.getTasks(`depends.has:${task.uuid}`),
                    ]);
                    const known = new Set([...this.loadedTaskRelations.byUuid.keys(), ...pending.tasks.map((entry) => entry.uuid), ...reverse.tasks.map((entry) => entry.uuid)]);
                    const missing = dependencyUuids(task).filter((uuid) => !known.has(uuid));
                    const extra = missing.length ? await queryService.getTasks(missing.join(' ')) : { tasks: [] };
                    panel.related = [...pending.tasks, ...extra.tasks, ...reverse.tasks];
                    panel.pending = pending.tasks;
                } catch (error) {
                    panel.error = error.message || 'Failed to load dependencies';
                } finally {
                    panel.loading = false;
                }
            },

            async changeTaskDependency(dependencyUuid, remove = false) {
                const modal = this.modal;
                const task = modal.editTaskData;
                const panel = modal.dependencies;
                if (!panel || !isTaskUuid(task?.uuid) || !isTaskUuid(dependencyUuid) || dependencyUuid === task.uuid) return;
                const before = dependencyUuids(task);
                if (remove ? !before.includes(dependencyUuid) : before.includes(dependencyUuid) || !panel.pending?.some((entry) => entry.uuid === dependencyUuid)) return;

                await this.withBusyTask(task.uuid, async () => {
                    // Taskwarrior 3.6 appends a bare UUID; only removal takes a sign.
                    const result = await commandService.modifyTask(task.uuid, `depends:${remove ? '-' : ''}${dependencyUuid}`);
                    if (!result.success) {
                        this.showToast(result.error || 'Failed to update dependencies', 'error');
                        return;
                    }
                    task.depends = remove ? before.filter((uuid) => uuid !== dependencyUuid) : [...before, dependencyUuid];
                    panel.search = '';
                    this.showToast(remove ? 'Removed dependency' : 'Added dependency');
                    await this.refreshCurrentPanel();
                });
                if (this.modal === modal) this.$refs.dependencySearch?.focus();
            },
        },
    };
}
