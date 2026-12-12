// Compact draggable task card used in the planner columns.
export const plannerTaskCard = {
    props: {
        task: { type: Object, required: true },
        showUrgency: { type: Boolean, default: false },
        // Earlier/Later buckets show the planned day on the card.
        showDate: { type: Boolean, default: false },
    },
    computed: {
        root() {
            return this.$root;
        },
        deadline() {
            return this.root.plannerDeadline(this.task);
        },
        estimate() {
            return String(this.task.estimate || '').trim();
        },
    },
    methods: {
        activate() {
            if (this.root.multiSelectMode) return this.root.toggleTaskSelection(this.task.uuid);
            return this.root.editTask(this.task.uuid);
        },
    },
    template: `
        <article
            class="planner-card task-card"
            :data-task-uuid="task.uuid"
            :style="root.getTaskCardStyle(task)"
            :class="{ 'task-selected': root.multiSelectMode && root.isTaskSelected(task.uuid), 'reschedule-open': root.reschedule.open && !root.reschedule.multiSelect && root.reschedule.taskUuid === task.uuid }"
            draggable="true"
            @dragstart="root.onPlannerDragStart(task.uuid, $event, showUrgency)"
            @dragend="root.onPlannerDragEnd"
            @click="activate"
            @keydown.enter.self.prevent="activate"
            @keydown.space.self.prevent="activate"
            role="button"
            tabindex="0"
            :aria-label="root.taskCardLabel(task)"
            :aria-pressed="root.multiSelectMode ? root.isTaskSelected(task.uuid) : undefined"
            :aria-busy="Boolean(root.busyTaskUuids[task.uuid])"
        >
            <div v-if="!root.multiSelectMode" class="task-check">
                <input
                    type="checkbox"
                    :checked="task.status === 'completed'"
                    :disabled="root.busyTaskUuids[task.uuid]"
                    :aria-label="'Mark done: ' + task.description"
                    draggable="false"
                    @click.stop
                    @change="root.toggleTaskDone(task, $event)"
                >
            </div>
            <div class="task-main">
                <div class="task-desc">
                    <span class="task-desc-text planner-card-description" :style="root.getTaskTextStyle(task)">{{ root.plannerTaskDescription(task.description) }}</span>
                    <task-relation-badges :task="task"></task-relation-badges>
                    <span v-if="task.project" class="meta meta-project"><span class="meta-text">{{ task.project }}</span></span>
                    <span v-if="Array.isArray(task.tags) && task.tags.length" class="meta meta-tags"><span class="tag-pill" v-for="tag in task.tags" :key="tag">{{ tag }}</span></span>
                    <span v-if="task.priority" class="meta meta-priority" :class="'priority-' + String(task.priority).toLowerCase()" role="img" :aria-label="'Priority ' + task.priority" :title="'Priority ' + task.priority"><span class="priority-icon" aria-hidden="true">{{ task.priority === 'H' ? '!!!' : task.priority === 'M' ? '!!' : '!' }}</span></span>
                    <span v-if="showDate && root.plannerDateOf(task)" class="meta meta-planned"><span class="meta-text">{{ root.relativeDate(root.plannerDateOf(task)).text }}</span></span>
                    <span v-if="deadline" class="meta meta-deadline" :class="{ late: deadline.late }" :title="deadline.late ? 'Deadline before the planned day' : 'Deadline'">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 3h2v18H5zm4 1h10l-2.5 4L19 12H9z"/></svg>
                        <span class="meta-text">{{ deadline.text }}</span>
                    </span>
                    <span v-if="estimate" class="meta meta-estimate" title="Estimate"><span class="meta-text">{{ estimate.replace(/^PT?/i, '').toLowerCase() }}</span></span>
                    <span v-if="Array.isArray(task.annotations) && task.annotations.length" class="meta meta-annotations" title="Has annotations">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M21 6c0-1.1-.9-2-2-2H5a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h10l6-6V6zm-8 13H5V6h14v9h-5v4zm4-7H7v-2h10v2zm0-4H7V6h10v2z"/>
                        </svg>
                    </span>
                </div>
            </div>
            <div class="task-actions">
                <div class="task-action-buttons">
                    <div
                        v-if="showUrgency && (task.status === 'completed' || task.status === 'deleted' || (task.urgency !== undefined && task.urgency !== null))"
                        class="urgency"
                    >
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M12 2 4.5 9.5 12 22l7.5-12.5L12 2zm0 4.2 4.18 6.98H7.82L12 6.2z"/>
                        </svg>
                        <span class="urgency-value">{{ root.formatUrgency(root.getTaskUrgency(task)) }}</span>
                    </div>
                    <task-reschedule-control
                        v-if="!root.multiSelectMode"
                        :task-uuid="task.uuid"
                        :task-description="task.description"
                        :disabled="root.busyTaskUuids[task.uuid]"
                    ></task-reschedule-control>
                </div>
            </div>
        </article>
    `,
};
