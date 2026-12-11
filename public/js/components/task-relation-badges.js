const ICONS = {
    recurring: 'M20 7v5h-5m5 0a8 8 0 0 0-14-5M4 17v-5h5m-5 0a8 8 0 0 0 14 5',
    blocked: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3',
    blocking: 'M4 12h16m-6-6 6 6-6 6M4 6v12',
};

export const taskRelationBadges = {
    props: { task: { type: Object, required: true } },
    data: () => ({ icons: ICONS }),
    template: `
        <span v-for="{ kind, label } in $root.taskRelationBadges(task)" :key="kind"
            class="meta task-relation-badge" :class="'meta-' + kind" role="img" :title="label" :aria-label="label">
            <svg class="meta-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path :d="icons[kind]" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
        </span>
    `,
};
