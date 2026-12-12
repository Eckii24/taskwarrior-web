// Planner view: day columns, drag-and-drop planning by date field.

export function createPlannerFeature({ queryService, commandService }) {
    return {
        data() {
            return {
                planner: {
                    tasks: [],
                    selectedDate: '',
                    beforeTodayExpanded: false,
                    draggedUuid: null,
                    dragSource: null,
                    dragTarget: null,
                    loading: false,
                },
            };
        },
        methods: {
            selectPlanner() {
                this.showTaskrc = false;
                this.selectedView = { type: 'planner' };
                this.persistSelectedView(this.selectedView);
                this.mainMode = 'planner';
                this.toggleDrawer(false);
                this.loadPlanner();
            },

            plannerFieldName() {
                const field = String(this.settingsAppLoaded?.planner_date_field || 'due').trim();
                return field === 'schedule' ? 'scheduled' : field;
            },

            plannerDates() {
                const count = Number(this.settingsAppLoaded?.planner_days) === 7 ? 7 : 5;
                const dates = [];
                const start = new Date();
                start.setHours(12, 0, 0, 0);
                for (let index = 0; index < count; index++) {
                    const date = new Date(start);
                    date.setDate(start.getDate() + index);
                    dates.push(this.localDateKey(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`));
                }
                return dates;
            },

            sortPlannerTasks(tasks) {
                return tasks.sort((left, right) => this.getTaskUrgency(right) - this.getTaskUrgency(left));
            },

            plannerTaskDescription(description) {
                const characters = Array.from(String(description || ''));
                if (characters.length <= 50) return characters.join('');
                return `${characters.slice(0, 50).join('').trimEnd()}…`;
            },

            beforeTodayPlannerTasks() {
                const field = this.plannerFieldName();
                const today = this.plannerDates()[0] || '';
                return this.sortPlannerTasks(this.planner.tasks.filter((task) => {
                    const date = this.localDateKey(task?.[field]);
                    return date && date < today;
                }));
            },

            plannerTasksForDate(date) {
                const field = this.plannerFieldName();
                return this.sortPlannerTasks(this.planner.tasks.filter((task) => this.localDateKey(task?.[field]) === date));
            },

            unplannedPlannerTasks() {
                const field = this.plannerFieldName();
                return this.sortPlannerTasks(this.planner.tasks.filter((task) => !String(task?.[field] || '').trim()));
            },

            formatPlannerDate(date) {
                const local = new Date(`${date}T12:00:00`);
                return local.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
            },

            async loadPlanner() {
                const requestId = this.beginTaskLoad();
                this.planner.loading = true;
                this.mainMode = 'planner';
                // Waiting tasks are excluded by status:pending but are the point of planning by wait date.
                const query = this.plannerFieldName() === 'wait' ? '( status:pending or status:waiting )' : 'status:pending';
                try {
                    const result = await queryService.getTasks(query);
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.planner.tasks = this.withOptimisticStatus(result.tasks);
                    this.tasks = this.planner.tasks;
                    this.pruneSelectedTasks();
                    const dates = this.plannerDates();
                    if (!dates.includes(this.planner.selectedDate)) this.planner.selectedDate = dates[0] || '';
                } catch (error) {
                    if (!this.isCurrentTaskLoad(requestId)) return;
                    this.planner.tasks = [];
                    this.tasks = [];
                    this.pruneSelectedTasks();
                    this.showToast(String(error?.message || error), 'error');
                } finally {
                    if (this.isCurrentTaskLoad(requestId)) this.planner.loading = false;
                }
            },

            onPlannerDragStart(taskUuid, event, fromUnplanned = false) {
                const uuid = String(taskUuid || '').trim();
                const task = this.planner.tasks.find((candidate) => candidate?.uuid === uuid);
                this.planner.draggedUuid = uuid;
                this.planner.dragSource = this.localDateKey(task?.[this.plannerFieldName()]) || '';
                this.planner.dragTarget = null;
                if (event?.dataTransfer) {
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', uuid);
                    if (fromUnplanned) this.setPlannerCompactDragImage(event, event.currentTarget);
                }
            },

            setPlannerCompactDragImage(event, card) {
                if (typeof document === 'undefined' || typeof event?.dataTransfer?.setDragImage !== 'function' || !card?.cloneNode) return;

                const dayList = Array.from(document.querySelectorAll('.planner-day-column:not(.planner-before-today) .planner-task-list, .planner-mobile-day .planner-task-list'))
                    .find((element) => element.getBoundingClientRect().width > 0);
                const width = dayList?.getBoundingClientRect().width || 160;
                const preview = card.cloneNode(true);
                preview.classList.add('planner-drag-preview');
                preview.style.width = `${width}px`;
                document.body.appendChild(preview);
                event.dataTransfer.setDragImage(preview, 16, 16);
                setTimeout(() => preview.remove(), 0);
            },

            onPlannerDragOver(target) {
                if (this.planner.draggedUuid) this.planner.dragTarget = target;
            },

            onPlannerDragLeave(target, event) {
                if (!event?.currentTarget?.contains(event.relatedTarget) && this.planner.dragTarget === target) {
                    this.planner.dragTarget = null;
                }
            },

            onPlannerDragEnd() {
                this.planner.draggedUuid = null;
                this.planner.dragSource = null;
                this.planner.dragTarget = null;
            },

            async onPlannerDrop(date, event) {
                const uuid = String(event?.dataTransfer?.getData('text/plain') || this.planner.draggedUuid || '').trim();
                const source = this.planner.dragSource;
                const target = String(date || '').trim();
                this.onPlannerDragEnd();
                if (!uuid || source === target) return;
                if (target) await this.planTasksOnDate([uuid], target);
                else await this.unplanTasks([uuid]);
            },

            async planTasksOnDate(uuids, date) {
                const taskIds = Array.isArray(uuids) ? uuids.map((uuid) => String(uuid || '').trim()).filter(Boolean) : [];
                const value = String(date || '').trim();
                if (!taskIds.length || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
                const result = await commandService.modifyTasks(taskIds, [`${this.plannerFieldName()}:${value}`], ['rc.recurrence.confirmation=no']);
                if (!result.success) {
                    this.showToast(result.error || 'Failed to plan tasks', 'error');
                    return;
                }
                this.showUndoToast(`Planned ${taskIds.length} task${taskIds.length === 1 ? '' : 's'}`);
                await this.loadPlanner();
            },

            async unplanTasks(uuids) {
                const taskIds = Array.isArray(uuids) ? uuids.map((uuid) => String(uuid || '').trim()).filter(Boolean) : [];
                if (!taskIds.length) return;
                const result = await commandService.modifyTasks(taskIds, [`${this.plannerFieldName()}:`], ['rc.recurrence.confirmation=no']);
                if (!result.success) {
                    this.showToast(result.error || 'Failed to unplan tasks', 'error');
                    return;
                }
                this.showUndoToast(`Unplanned ${taskIds.length} task${taskIds.length === 1 ? '' : 's'}`);
                await this.loadPlanner();
            },

            async planSelectedOnDate(date) {
                await this.planTasksOnDate(Array.from(this.selectedTaskUuids), date);
            },

            async unplanSelectedTasks() {
                await this.unplanTasks(Array.from(this.selectedTaskUuids));
            },
        },
    };
}
