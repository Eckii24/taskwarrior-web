// Task card in the main list (flat and grouped). Shares state with the root app via `$root`.

import { isPendingTask } from '../lib/task-status.js';

export const taskCard = {
    props: {
        task: { type: Object, required: true },
    },
    computed: {
        root() {
            return this.$root;
        },
        // Only pending tasks can be overdue or due today.
        dueState() {
            return isPendingTask(this.task) ? this.root.relativeDate(this.task.due).state : '';
        },
    },
    template: `
        <div class="task-card"
            :data-task-uuid="task.uuid"
            :style="root.getTaskCardStyle(task)"
            :class="{ 'task-selected': root.multiSelectMode && root.isTaskSelected(task.uuid), 'reschedule-open': root.reschedule.open && !root.reschedule.multiSelect && root.reschedule.taskUuid === task.uuid }"
            :draggable="Boolean(task.uuid && !root.busyTaskUuids[task.uuid])"
            @dragstart="root.startProjectDrag(task, $event)"
            @dragend="root.endProjectDrag"
            @click="root.activateTaskCard(task)"
            @keydown.enter.self.prevent="root.activateTaskCard(task)"
            @keydown.space.self.prevent="root.activateTaskCard(task)"
            :role="root.isTaskCardInteractive(task) ? 'button' : undefined"
            :tabindex="root.isTaskCardInteractive(task) ? 0 : undefined"
            :aria-label="root.isTaskCardInteractive(task) ? root.taskCardLabel(task) : undefined"
            :aria-pressed="root.multiSelectMode ? root.isTaskSelected(task.uuid) : undefined"
            :aria-busy="Boolean(root.busyTaskUuids[task.uuid])"
        >
            <div v-if="!root.multiSelectMode" class="task-check">
                <input
                    type="checkbox"
                    :checked="task.status === 'completed'"
                    :disabled="root.busyTaskUuids[task.uuid]"
                    :aria-label="\`\${task.status === 'completed' ? 'Mark pending' : 'Mark done'}: \${task.description}\`"
                    @click.stop
                    @change="root.toggleTaskDone(task, $event)"
                >
            </div>
            <div class="task-main">
                <div class="task-desc">
                    <span class="task-desc-text" :style="root.getTaskTextStyle(task)">{{ task.description }}</span>
                    <task-relation-badges :task="task"></task-relation-badges>

                    <span v-if="task.project" class="meta meta-project">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
                        </svg>
                        <span class="meta-text">{{ task.project }}</span>
                    </span>

                    <span v-if="Array.isArray(task.tags) && task.tags.length" class="meta meta-tags">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M20.59 13.41 11 3.83V2h-2v2.59l9.59 9.58-6.18 6.18L3.83 11H2v2h1.83l8.58 8.59a2 2 0 0 0 2.83 0l5.35-5.35a2 2 0 0 0 0-2.82zM14.41 20.17 6.24 12l4.17-4.17 8.17 8.17-4.17 4.17z"/>
                        </svg>
                        <span class="tag-pill" v-for="tag in task.tags" :key="tag">{{ tag }}</span>
                    </span>

                    <span v-if="task.priority" class="meta meta-priority" :class="\`priority-\${String(task.priority).toLowerCase()}\`" role="img" :aria-label="\`Priority \${task.priority}\`" :title="\`Priority \${task.priority}\`">
                        <span class="priority-icon" aria-hidden="true">{{ task.priority === 'H' ? '!!!' : task.priority === 'M' ? '!!' : '!' }}</span>
                    </span>

                    <span v-if="task.due" class="meta meta-due" :class="dueState" :title="\`Due \${root.formatDateTime(task.due)}\`">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z"/>
                        </svg>
                        <span class="meta-label">due </span>
                        <span class="meta-text">{{ root.relativeDate(task.due).text }}</span>
                    </span>

                    <span v-if="task.scheduled" class="meta meta-scheduled" :title="\`Scheduled \${root.formatDateTime(task.scheduled)}\`">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z"/>
                        </svg>
                        <span class="meta-label">sched </span>
                        <span class="meta-text">{{ root.relativeDate(task.scheduled).text }}</span>
                    </span>

                    <span v-if="task.wait && root.isFutureDate(task.wait)" class="meta meta-wait" :title="\`Wait \${root.formatDateTime(task.wait)}\`">
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z"/>
                        </svg>
                        <span class="meta-label">wait </span>
                        <span class="meta-text">{{ root.relativeDate(task.wait).text }}</span>
                    </span>

                    <span v-if="task.status === 'completed' && task.end" class="meta meta-end" :title="\`Completed \${root.formatDateTime(task.end)}\`">
                        <span class="meta-label">done </span>
                        <span class="meta-text">{{ root.relativeDate(task.end).text }}</span>
                    </span>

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
                        v-if="root.isPendingTask(task) && task.urgency !== undefined && task.urgency !== null"
                        class="urgency"
                    >
                        <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="currentColor" d="M12 2 4.5 9.5 12 22l7.5-12.5L12 2zm0 4.2 4.18 6.98H7.82L12 6.2z"/>
                        </svg>
                        <span class="urgency-value">{{ root.formatUrgency(root.getTaskUrgency(task)) }}</span>
                    </div>

                    <task-reschedule-control
                        v-if="root.isPendingTask(task) && !root.multiSelectMode"
                        :task-uuid="task.uuid"
                        :task-description="task.description"
                        :disabled="root.busyTaskUuids[task.uuid]"
                    ></task-reschedule-control>

                </div>
            </div>
        </div>
    `,
};
