// One task of a planning flow card step with its decisions (state lives in `$root.flow`).
export const planningFlowCard = {
    props: {
        task: { type: Object, required: true },
    },
    computed: {
        root() {
            return this.$root;
        },
        meta() {
            return this.root.flowTaskMeta(this.task);
        },
        busy() {
            return Boolean(this.root.busyTaskUuids[this.task.uuid]);
        },
        pendingMove() {
            const pending = this.root.flow.pendingMove;
            return pending && pending.uuid === this.task.uuid ? pending : null;
        },
    },
    template: `
        <article class="flow-card" :data-task-uuid="task.uuid" :aria-busy="busy">
            <div class="flow-card-title">{{ task.description }}</div>
            <div class="flow-card-meta">
                <span v-if="meta.top" class="flow-badge flow-badge-top">Top 3</span>
                <span v-if="meta.postponed >= 5" class="flow-badge flow-badge-postponed">Postponed {{ meta.postponed }}×</span>
                <span v-if="meta.someday" class="flow-badge">Someday</span>
                <span v-if="task.project" class="meta meta-project"><span class="meta-text">{{ task.project }}</span></span>
                <span v-if="meta.planned" class="meta"><span class="meta-text">Planned {{ meta.planned }}</span></span>
                <span v-if="meta.due" class="meta meta-deadline"><span class="meta-text">Due {{ meta.due }}</span></span>
            </div>
            <div v-if="pendingMove" class="flow-question" role="group" aria-label="Keep in Top 3">
                <span class="flow-question-text">Keep it in the Top 3 on {{ root.relativeDate(pendingMove.day).text }}?</span>
                <div class="flow-actions">
                    <button class="flow-action primary" type="button" :disabled="busy" @click="root.flowAnswerTop(true)">Keep +next</button>
                    <button class="flow-action" type="button" :disabled="busy" @click="root.flowAnswerTop(false)">Remove +next</button>
                </div>
            </div>
            <div v-else class="flow-actions">
                <button
                    v-for="action in root.flowCardActions(task)"
                    :key="action.key"
                    class="flow-action"
                    :class="{ danger: action.danger, active: action.key === 'date' && root.flow.datePickFor === task.uuid }"
                    type="button"
                    :disabled="busy || action.disabled"
                    @click="root.flowAct(action.key, task)"
                >{{ action.label }}</button>
            </div>
            <label v-if="root.flow.datePickFor === task.uuid" class="flow-date">
                <span>Plan on</span>
                <input type="date" class="text-input compact" aria-label="Plan on date" @change="root.flowPickDate(task, $event.target.value)">
            </label>
        </article>
    `,
};
