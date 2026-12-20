// The Unplanned backlog of the planner and the calendar: tasks without a plan
// date, filtered by Taskwarrior (with completion), narrowed by a project tree or
// grouped by project, a drop target to unplan. During a planning flow its cards
// carry the step's actions. State lives in `$root.planner`.
export const plannerBacklog = {
    computed: {
        root() {
            return this.$root;
        },
        completionShown() {
            const completion = this.root.completion;
            return completion.visible && completion.field === 'planner.backlogQuery' && completion.suggestions.length > 0;
        },
    },
    methods: {
        async applyCompletion(suggestion) {
            const input = this.$refs.input;
            if (!input) return;
            await this.root.applyCompletionSuggestionAndMaybeRetrigger(input, 'planner.backlogQuery', suggestion);
            this.$nextTick(() => input.focus());
        },
        busy(task) {
            return Boolean(this.root.busyTaskUuids[task.uuid]);
        },
    },
    template: `
        <section
            class="planner-unplanned"
            :class="{ 'planner-drop-target': root.planner.dragTarget === '' }"
            @dragover.prevent="root.onPlannerDragOver('')"
            @dragleave="root.onPlannerDragLeave('', $event)"
            @drop.prevent="root.onPlannerDrop('', $event)"
        >
            <div class="planner-backlog-header">
                <h2>Unplanned <span class="planner-day-meta">{{ root.unplannedPlannerCount() }}</span></h2>
                <div class="search-input-wrap planner-backlog-filter">
                    <input
                        ref="input"
                        type="search"
                        class="text-input compact"
                        v-model="root.planner.backlogQuery"
                        placeholder="Filter: words, +tag, project:Home, due.before:eow …"
                        aria-label="Filter unplanned tasks"
                        autocomplete="off"
                        @keydown="root.handleCompletionKeydown($event, 'planner.backlogQuery', 'runBacklogFilter')"
                        @input="root.handleCompletionInput($event, 'planner.backlogQuery')"
                        @blur="root.handleCompletionBlur('planner.backlogQuery')"
                    >
                    <div v-if="completionShown" class="completion-panel" role="listbox" aria-label="Completions">
                        <div
                            v-for="(suggestion, idx) in root.completion.suggestions"
                            :key="idx"
                            class="completion-item"
                            :class="{ active: idx === root.completion.selectedIndex }"
                            role="option"
                            :aria-selected="idx === root.completion.selectedIndex"
                            @mousedown.prevent="applyCompletion(suggestion)"
                        >{{ suggestion }}</div>
                    </div>
                </div>
                <button
                    v-if="root.plannerBacklogProjectTree().length"
                    type="button"
                    class="control-btn planner-backlog-projects"
                    :class="{ active: root.planner.backlogTreeOpen || root.backlogProjectFilter() }"
                    :aria-expanded="root.planner.backlogTreeOpen"
                    @click="root.planner.backlogTreeOpen = !root.planner.backlogTreeOpen"
                >{{ root.backlogProjectFilter() || 'Projects' }}</button>
                <dropdown-menu
                    class="planner-backlog-sort"
                    v-model="root.planner.backlogSort"
                    :label="'Sort: ' + root.backlogSortLabel()"
                    :options="root.backlogSortOptions()"
                    aria-label="Sort unplanned tasks"
                    align="right"
                    icon="M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z"
                ></dropdown-menu>
            </div>
            <div v-if="root.planner.backlogFilterError" class="planner-backlog-error" role="alert">{{ root.planner.backlogFilterError }}</div>
            <ul v-if="root.planner.backlogTreeOpen" class="backlog-project-tree" aria-label="Filter by project">
                <backlog-project-node v-for="node in root.plannerBacklogProjectTree()" :key="node.path" :node="node"></backlog-project-node>
            </ul>
            <div class="planner-task-list">
                <div v-if="!root.unplannedPlannerTasks().length" class="empty-state">{{ root.planner.backlogQuery ? 'No unplanned tasks match the filter.' : 'No unplanned tasks.' }}</div>
                <section v-for="group in root.plannerBacklogGroups()" :key="group.key" class="planner-backlog-group">
                    <button
                        v-if="group.label"
                        type="button"
                        class="planner-backlog-group-header"
                        :aria-expanded="!root.isBacklogGroupCollapsed(group.key)"
                        @click="root.toggleBacklogGroup(group.key)"
                    ><span>{{ group.label }}</span><span class="planner-day-meta">{{ group.tasks.length }}</span></button>
                    <template v-if="!root.isBacklogGroupCollapsed(group.key)">
                        <planner-task-card v-for="task in group.tasks" :key="task.uuid" :task="task" :show-urgency="true">
                            <div v-if="root.flowBacklogMode() === 'distribute'" class="flow-day-chips" role="group" :aria-label="'Plan ' + task.description">
                                <button v-if="root.flowShowTodayChip()" class="flow-day-chip" type="button" :disabled="busy(task)" @click.stop="root.flowDistribute(task, root.planningCtx().today)">Today</button>
                                <button
                                    v-for="day in root.flowWeekDays"
                                    :key="day.day"
                                    class="flow-day-chip"
                                    :class="{ full: day.full }"
                                    type="button"
                                    :title="day.count + ' planned' + (day.full ? ' (limit reached)' : '')"
                                    :disabled="busy(task)"
                                    @click.stop="root.flowDistribute(task, day.day)"
                                >{{ day.label }} <span class="flow-day-count">{{ day.count }}</span></button>
                                <button class="flow-day-chip" type="button" :disabled="busy(task)" @click.stop="root.flowAct('someday', task)">Someday</button>
                                <button class="flow-day-chip" type="button" title="Looked at it: leave it unplanned" :disabled="busy(task)" @click.stop="root.flowKeep(task)">Keep</button>
                            </div>
                            <div v-else-if="root.flowBacklogMode() === 'top'" class="flow-day-chips">
                                <button class="flow-day-chip" type="button" :aria-label="'Plan ' + task.description" :disabled="busy(task)" @click.stop="root.flowPlanOnTopDay(task)">Plan {{ root.relativeDate(root.flowTopDay()).text.toLowerCase() }}</button>
                            </div>
                        </planner-task-card>
                    </template>
                </section>
            </div>
        </section>
    `,
};
