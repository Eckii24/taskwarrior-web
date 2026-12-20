// One project in the planner backlog's project tree (recursive): clicking it
// narrows the backlog filter to the project.
export const backlogProjectNode = {
    props: {
        node: { type: Object, required: true },
        depth: { type: Number, default: 0 },
    },
    data() {
        return { expanded: false };
    },
    computed: {
        root() {
            return this.$root;
        },
        active() {
            return this.root.backlogProjectFilter() === this.node.path;
        },
    },
    template: `
        <li class="project-node">
            <div class="project-row" :style="{ '--depth': depth }">
                <button
                    v-if="node.children.length"
                    type="button"
                    class="project-toggle"
                    :aria-label="(expanded ? 'Collapse ' : 'Expand ') + node.path"
                    :aria-expanded="expanded"
                    @click.stop="expanded = !expanded"
                >
                    <svg class="project-chevron" :class="{ open: expanded }" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 6l6 6-6 6-1.4-1.4 4.6-4.6-4.6-4.6z"/></svg>
                </button>
                <span v-else class="project-toggle" aria-hidden="true"></span>
                <button type="button" class="nav-item project-item" :class="{ active }" :aria-pressed="active" :title="node.path" @click="root.setBacklogProject(node.path)">
                    <span class="nav-label">{{ node.name }}</span>
                    <span class="nav-count" :aria-label="node.total + ' unplanned tasks'">{{ node.total }}</span>
                </button>
            </div>
            <ul v-if="expanded" class="project-children">
                <backlog-project-node v-for="child in node.children" :key="child.path" :node="child" :depth="depth + 1"></backlog-project-node>
            </ul>
        </li>
    `,
};
