// One project in the sidebar tree (recursive). Shares state with the root app via `$root`.
export const projectTreeNode = {
    props: {
        node: { type: Object, required: true },
        depth: { type: Number, default: 0 },
    },
    computed: {
        root() {
            return this.$root;
        },
        hasChildren() {
            return this.node.children.length > 0;
        },
        expanded() {
            return this.hasChildren && this.root.isProjectExpanded(this.node.path);
        },
        active() {
            return this.root.isViewActive({ type: 'project', project: this.node.path });
        },
    },
    template: `
        <li class="project-node" role="none">
            <div class="project-row" :style="{ '--depth': depth }">
                <button
                    v-if="hasChildren"
                    type="button"
                    class="project-toggle"
                    :aria-label="(expanded ? 'Collapse ' : 'Expand ') + node.path"
                    :aria-expanded="expanded"
                    @click.stop="root.toggleProjectExpanded(node.path)"
                >
                    <svg class="project-chevron" :class="{ open: expanded }" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 6l6 6-6 6-1.4-1.4 4.6-4.6-4.6-4.6z"/></svg>
                </button>
                <span v-else class="project-toggle" aria-hidden="true"></span>
                <button
                    type="button"
                    class="nav-item project-item"
                    :class="{ active, 'project-drop-target': root.projectDragTarget === node.path }"
                    @dragover="root.overProject(node.path, $event)"
                    @dragleave="root.leaveProject(node.path, $event)"
                    @drop.prevent="root.dropOnProject(node.path)"
                    :aria-current="active ? 'page' : undefined"
                    :title="node.path"
                    @click="root.selectProject(node.path)"
                >
                    <span class="nav-label">{{ node.name }}</span>
                    <span class="nav-count" :aria-label="node.total + ' open tasks'">{{ node.total }}</span>
                </button>
            </div>
            <ul v-if="expanded" class="project-children" role="group">
                <project-tree-node v-for="child in node.children" :key="child.path" :node="child" :depth="depth + 1"></project-tree-node>
            </ul>
        </li>
    `,
};
