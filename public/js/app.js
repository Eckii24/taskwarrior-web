// Root Vue app: composes the feature option fragments into one root component.
// Vue is the global build loaded by index.html (`globalThis.Vue`).

import { TaskApiClient } from './api/task-api-client.js';
import { plannerTaskCard } from './components/planner-task-card.js';
import { dropdownMenu } from './components/dropdown-menu.js';
import { backlogProjectNode } from './components/backlog-project-node.js';
import { plannerBacklog } from './components/planner-backlog.js';
import { planningFlowCard } from './components/planning-flow-card.js';
import { projectTreeNode } from './components/project-tree-node.js';
import { taskCard } from './components/task-card.js';
import { taskRelationBadges } from './components/task-relation-badges.js';
import { rescheduleToolbar } from './components/reschedule-toolbar.js';
import { taskRescheduleControl } from './components/task-reschedule-control.js';
import { createAnnotationsFeature } from './features/annotations.js';
import { createCompletionFeature } from './features/completion.js';
import { createFiltersFeature } from './features/filters.js';
import { createFormattingFeature } from './features/formatting.js';
import { createGesturesFeature } from './features/gestures.js';
import { createModalAttributesFeature } from './features/modal-attributes.js';
import { createModalFeature } from './features/modal.js';
import { createMultiSelectFeature } from './features/multi-select.js';
import { createPlannerFeature } from './features/planner.js';
import { createPlanningFlowsFeature } from './features/planning-flows.js';
import { createCalendarFeature } from './features/calendar.js';
import { createProjectsFeature } from './features/projects.js';
import { createRescheduleFeature } from './features/reschedule.js';
import { createSettingsFeature } from './features/settings.js';
import { createSyncFeature } from './features/sync.js';
import { createTaskActionsFeature } from './features/task-actions.js';
import { createTaskListFeature } from './features/task-list.js';
import { createTaskRelationsFeature } from './features/task-relations.js';
import { createUiShellFeature } from './features/ui-shell.js';
import { createUndoFeature } from './features/undo.js';
import { createViewsFeature } from './features/views.js';
import { composeFeatures } from './lib/compose-features.js';
import { TaskCommandService } from './services/task-command-service.js';
import { TaskQueryService } from './services/task-query-service.js';

// Each factory receives { apiClient, queryService, commandService }
// and returns a { data, computed, watch, methods } fragment.
const FEATURES = [
    createUiShellFeature,
    createGesturesFeature,
    createFormattingFeature,
    createSyncFeature,
    createUndoFeature,
    createViewsFeature,
    createTaskListFeature,
    createTaskActionsFeature,
    createTaskRelationsFeature,
    createModalFeature,
    createModalAttributesFeature,
    createAnnotationsFeature,
    createCompletionFeature,
    createRescheduleFeature,
    createMultiSelectFeature,
    createPlannerFeature,
    createPlanningFlowsFeature,
    createCalendarFeature,
    createProjectsFeature,
    createFiltersFeature,
    createSettingsFeature,
];

export function createTaskwarriorApp({
    baseUrl = '/api',
    fetchImpl,
} = {}) {
    const apiClient = new TaskApiClient(baseUrl, fetchImpl);
    const queryService = new TaskQueryService(apiClient);
    const commandService = new TaskCommandService(apiClient);

    // Prime report cache early so initial loads/restores can use it.
    queryService.getReportNamesCached().catch(() => {});

    const { createApp } = globalThis.Vue;
    const services = { apiClient, queryService, commandService };

    const composed = composeFeatures(FEATURES.map((createFeature) => createFeature(services)));

    const app = createApp({
        ...composed,

        async mounted() {
            // Feature hooks (listeners, polling) run first; see lib/compose-features.js.
            composed.mounted?.call(this);

            const restoredView = this.readPersistedSelectedView();

            await this.refreshBuiltinFilters();
            await this.refreshFilters();
            await this.refreshAppSettings();
            this.applyRestoredSelectedView(restoredView);
            this.openTaskFromUrl();

            // Load taskrc early so task color rules can be applied.
            // Do not block initial task load; when the rules arrive, Vue will re-render.
            this.ensureTaskrcLoaded();

            // Note: do not override any pre-set URL view params here.

            this.refreshProjects();
            // Planning hint banner; does not block the first list.
            this.loadPlanningData();
            await this.loadTasksForSelection();
        },
    });

    app.component('dropdown-menu', dropdownMenu);
    app.component('reschedule-toolbar', rescheduleToolbar);
    app.component('task-reschedule-control', taskRescheduleControl);
    app.component('planner-task-card', plannerTaskCard);
    app.component('backlog-project-node', backlogProjectNode);
    app.component('planner-backlog', plannerBacklog);
    app.component('planning-flow-card', planningFlowCard);
    app.component('project-tree-node', projectTreeNode);
    app.component('task-card', taskCard);
    app.component('task-relation-badges', taskRelationBadges);

    return {
        app,
        apiClient,
        queryService,
        commandService,
    };
}

export function mountTaskwarriorApp({
    element = '#app',
    baseUrl = '/api',
    fetchImpl,
} = {}) {
    const { app, apiClient, queryService, commandService } = createTaskwarriorApp({ baseUrl, fetchImpl });
    const vm = app.mount(element);

    return {
        app,
        vm,
        apiClient,
        queryService,
        commandService,
    };
}
