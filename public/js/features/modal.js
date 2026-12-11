// Command modal: add/edit/show/exec/search/filter dialogs and their submit logic.

import { getAddTaskDefaultsFromQuery } from '../lib/add-task-defaults.js';
import { resolveTaskFieldName } from '../lib/attributes.js';
import { splitTaskArgs } from '../lib/task-args.js';

export function createModalFeature({ apiClient, commandService }) {
    return {
        data() {
            return {
                modal: {
                    open: false,
                    type: null, // add/edit/show/exec/search/filter
                    value: '',
                    output: '',
                    taskId: null,
                    filterId: null,
                    filterName: '',
                    filterValue: '',
                    // New structured fields for add/edit
                    description: '',
                    project: '',
                    tags: '',
                    priority: '',
                    due: '',
                    initialAnnotation: '', // For adding tasks with an initial annotation
                    showTaskDetails: false,
                    taskDetailsOutput: '',
                    // Annotations (Taskwarrior 'annotations' field)
                    showAnnotations: false,
                    annotationDraft: '',
                    annotations: [],
                    annotationEditKey: null,
                    annotationEditDraft: '',
                    // Original values for edit comparison
                    originalDescription: '',
                    originalProject: '',
                    originalTags: '',
                    originalPriority: '',
                    originalDue: '',
                    // Original values for filter editing
                    originalFilterName: '',
                    originalFilterValue: '',
                    // Attribute dropdown state
                    activeAttributeDropdown: null,
                    attributeInputValue: '',
                },
                modalEscHintVisible: false,
                modalEscForceCloseUntil: 0,
                modalEscHintTimeoutId: null,
                editTaskRequestId: 0,
            };
        },
        computed: {
            modalTitle() {
                const map = {
                    add: 'Add Task',
                    edit: 'Edit Task',
                    'edit-multi': `Edit ${this.modal?.taskIds?.length || 0} Tasks`,
                    show: 'Task',

                    exec: 'Execute',
                    search: 'Search',
                    filter: this.modal.filterId ? 'Edit Filter' : 'Add Filter',
                };
                return map[this.modal.type] || 'Command';
            },
        },
        watch: {
            // Return focus to the opener on close; focus the dialog itself when it has no autofocused input.
            'modal.open'(open) {
                if (open) {
                    const active = document.activeElement;
                    this._modalReturnFocus = active && active !== document.body ? active : null;
                    this.$nextTick(() => {
                        const dialog = this.$refs.modalDialog;
                        if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
                    });
                    return;
                }
                const target = this._modalReturnFocus;
                this._modalReturnFocus = null;
                this.$nextTick(() => {
                    if (target?.isConnected && typeof target.focus === 'function') target.focus();
                });
            },
        },
        methods: {
            isModalUnchangedOrEmpty() {
                if (!this.modal?.open) return true;

                const type = String(this.modal.type || '').trim();

                if (type === 'show') return true;

                if (type === 'add') {
                    const descriptionEmpty = !String(this.modal.description || '').trim();
                    const initialAnnotationEmpty = !String(this.modal.initialAnnotation || '').trim();
                    const attributesUnchanged = this.modal.project === this.modal.originalProject
                        && this.modal.tags === this.modal.originalTags
                        && this.modal.priority === this.modal.originalPriority
                        && this.modal.due === this.modal.originalDue;
                    const noAttributeDropdown = !this.modal.activeAttributeDropdown;
                    const attributeValueEmpty = !String(this.modal.attributeInputValue || '').trim();

                    return descriptionEmpty
                        && initialAnnotationEmpty
                        && attributesUnchanged
                        && noAttributeDropdown
                        && attributeValueEmpty;
                }

                if (type === 'edit-multi') {
                    const fields = ['value', 'project', 'tags', 'priority', 'due', 'attributeInputValue'];
                    return fields.every((field) => !String(this.modal[field] || '').trim())
                        && !this.modal.activeAttributeDropdown;
                }

                if (type === 'edit') {
                    const noAttributeDropdown = !this.modal.activeAttributeDropdown;
                    const attributeValueEmpty = !String(this.modal.attributeInputValue || '').trim();

                    const baseFieldsUnchanged =
                        String(this.modal.description || '') === String(this.modal.originalDescription || '') &&
                        String(this.modal.project || '') === String(this.modal.originalProject || '') &&
                        String(this.modal.tags || '') === String(this.modal.originalTags || '') &&
                        String(this.modal.priority || '') === String(this.modal.originalPriority || '') &&
                        String(this.modal.due || '') === String(this.modal.originalDue || '');

                    const annotationsClean =
                        !String(this.modal.annotationDraft || '').trim() &&
                        !this.modal.annotationEditKey &&
                        !String(this.modal.annotationEditDraft || '').trim();

                    return baseFieldsUnchanged && annotationsClean && noAttributeDropdown && attributeValueEmpty;
                }

                if (type === 'filter') {
                    const name = String(this.modal.filterName || '');
                    const filter = String(this.modal.filterValue || '');

                    const icon = String(this.modal.filterIcon || '');

                    const nameUnchanged = name === String(this.modal.originalFilterName || '');
                    const filterUnchanged = filter === String(this.modal.originalFilterValue || '');
                    const iconUnchanged = icon === String(this.modal.originalFilterIcon || '');

                    const emptyNew = !String(this.modal.filterId || '').trim() && !name.trim() && !filter.trim() && !icon.trim();

                    return emptyNew || (nameUnchanged && filterUnchanged && iconUnchanged);
                }

                // search/exec/other single input modals
                const value = String(this.modal.value || '').trim();
                return !value;
            },

            showModalEscHint(durationMs = 3000) {
                const ms = Math.max(250, Number(durationMs) || 2000);
                const until = Date.now() + ms;

                this.modalEscHintVisible = true;
                this.modalEscForceCloseUntil = until;

                if (this.modalEscHintTimeoutId) clearTimeout(this.modalEscHintTimeoutId);
                this.modalEscHintTimeoutId = setTimeout(() => {
                    this.modalEscHintVisible = false;
                    this.modalEscForceCloseUntil = 0;
                    this.modalEscHintTimeoutId = null;
                }, ms);
            },

            clearModalEscHint() {
                if (this.modalEscHintTimeoutId) clearTimeout(this.modalEscHintTimeoutId);
                this.modalEscHintVisible = false;
                this.modalEscForceCloseUntil = 0;
                this.modalEscHintTimeoutId = null;
            },

            tryCloseModal() {
                if (!this.modal?.open) return true;

                const canClose = this.isModalUnchangedOrEmpty();
                const now = Date.now();

                if (canClose || (this.modalEscHintVisible && now <= this.modalEscForceCloseUntil)) {
                    this.closeModal();
                    return true;
                }

                this.showModalEscHint(3000);
                return false;
            },

            getAddTaskDefaults() {
                if (this.selectedView.type === 'search') {
                    const pendingPrefix = this.lastSearch.pendingOnly ? 'status:pending ' : '';
                    return getAddTaskDefaultsFromQuery(`${pendingPrefix}${this.lastSearch.term || ''}`, this.rescheduleFieldName());
                }

                if (this.selectedView.type === 'builtin') {
                    const builtin = this.builtinFilters[String(this.selectedView.key || '').trim()];
                    return getAddTaskDefaultsFromQuery(builtin?.filter, this.rescheduleFieldName());
                }

                if (this.selectedView.type === 'filter') {
                    const selectedId = Number(this.selectedView.id);
                    const filter = this.filters.find((entry) => Number(entry.id) === selectedId);
                    return getAddTaskDefaultsFromQuery(filter?.filter, this.rescheduleFieldName());
                }

                return getAddTaskDefaultsFromQuery('', this.rescheduleFieldName());
            },

            openAddTask() {
                this.openCommandModal('add');
                this.toggleDrawer(false);
            },

            openCommandModal(type) {
                const baseModal = { open: true, type, value: '', output: '', taskId: null, filterId: null, filterName: '', filterValue: '', filterIcon: '' };

                if (type === 'add') {
                    const defaults = this.getAddTaskDefaults();
                    baseModal.description = '';
                    baseModal.project = defaults.project;
                    baseModal.tags = defaults.tags;
                    baseModal.priority = defaults.priority;
                    baseModal.due = defaults.due;
                    baseModal.initialAnnotation = '';
                    baseModal.originalDescription = '';
                    baseModal.originalProject = defaults.project;
                    baseModal.originalTags = defaults.tags;
                    baseModal.originalPriority = defaults.priority;
                    baseModal.originalDue = defaults.due;
                    baseModal.activeAttributeDropdown = null;
                    baseModal.attributeInputValue = '';
                }

                this.modal = baseModal;
                if (type === 'exec') this.showTaskrc = false;
                this.resetCompletion();
                this.$nextTick(() => {
                    const input = this.$refs.modalInput;
                    if (input) input.focus();
                });
            },

            closeModal() {
                this.clearModalEscHint();
                this.modal.open = false;
                this.modal.type = null;
                this.modal.value = '';
                this.modal.output = '';
                this.modal.taskId = null;
                this.modal.filterId = null;
                this.modal.filterName = '';
                this.modal.filterValue = '';
                this.modal.filterIcon = '';
                this.modal.description = '';
                this.modal.project = '';
                this.modal.tags = '';
                this.modal.priority = '';
                this.modal.due = '';
                this.modal.initialAnnotation = '';
                this.modal.showTaskDetails = false;
                this.modal.taskDetailsOutput = '';
                this.modal.showAnnotations = false;
                this.modal.annotationDraft = '';
                this.modal.annotations = [];
                this.modal.annotationEditKey = null;
                this.modal.annotationEditDraft = '';
                this.modal.originalDescription = '';
                this.modal.originalProject = '';
                this.modal.originalTags = '';
                this.modal.originalPriority = '';
                this.modal.originalDue = '';
                this.modal.originalFilterName = '';
                this.modal.originalFilterValue = '';
                this.modal.originalFilterIcon = '';
                this.modal.activeAttributeDropdown = null;
                this.modal.attributeInputValue = '';
                this.resetCompletion();
            },

            async submitModal() {
                const type = this.modal.type;

                // An attribute dropdown commits on a delayed blur; apply typed values now.
                this.commitAttributeInput();

                if (type === 'add') {
                    const description = String(this.modal.description || '').trim();
                    if (!description) return;

                    // Keep CLI syntax in the task-name field (split client-side), and send
                    // structured values as separate raw arguments so nothing gets re-tokenized.
                    const taskParts = splitTaskArgs(description);
                    const project = String(this.modal.project || '').trim();
                    const tags = String(this.modal.tags || '').split(',').map((tag) => tag.trim()).filter(Boolean);
                    const priority = String(this.modal.priority || '').trim();
                    const due = String(this.modal.due || '').trim();

                    if (project) taskParts.push(`project:${project}`);
                    tags.forEach((tag) => taskParts.push(`+${tag}`));
                    if (priority) taskParts.push(`priority:${priority}`);
                    if (due) taskParts.push(`${this.rescheduleFieldName()}:${due}`);

                    const annotation = String(this.modal.initialAnnotation || '').trim() || undefined;
                    const result = await commandService.addTask(taskParts, annotation);
                    if (result.success) {
                        if (result.error) {
                            this.showToast(`Added task. ${String(result.error).trim()}`, 'error', 5000);
                        } else if (annotation) {
                            // add + annotate are two commands; one `task undo` would only revert the annotation.
                            this.showToast('Added task', 'success');
                        } else {
                            this.showUndoToast('Added task');
                        }
                        this.closeModal();
                        await this.refreshCurrentPanel();
                    } else {
                        this.showToast(result.error || 'Failed to add', 'error');
                    }
                    return;
                }

                if (type === 'edit-multi') {
                    await this.submitMultiEdit();
                    return;
                }

                if (type === 'edit') {
                    const taskId = this.modal.taskId;
                    if (!taskId) return;

                    if (!String(this.modal.description || '').trim()) {
                        this.showToast('Description cannot be empty', 'error');
                        return;
                    }

                    // Build modification command from structured fields
                    const parts = [];

                    // Only update description if it changed
                    if (this.modal.description !== this.modal.originalDescription) {
                        if (this.modal.description) {
                            parts.push(this.modal.description);
                        }
                    }

                    if (this.modal.project !== this.modal.originalProject) {
                        if (this.modal.project) {
                            parts.push(`project:${this.modal.project}`);
                        } else {
                            parts.push('project:');
                        }
                    }

                    if (this.modal.priority !== this.modal.originalPriority) {
                        if (this.modal.priority) {
                            parts.push(`priority:${this.modal.priority}`);
                        } else {
                            parts.push('priority:');
                        }
                    }

                    if (this.modal.due !== this.modal.originalDue) {
                        const scheduleField = this.rescheduleFieldName();
                        if (this.modal.due) {
                            parts.push(`${scheduleField}:${this.modal.due}`);
                        } else {
                            parts.push(`${scheduleField}:`);
                        }
                    }

                    if (this.modal.tags !== this.modal.originalTags) {
                        // Remove old tags and add new ones
                        const oldTags = (this.modal.originalTags || '').split(',').map(t => t.trim()).filter(t => t);
                        const newTags = (this.modal.tags || '').split(',').map(t => t.trim()).filter(t => t);

                        oldTags.forEach(tag => {
                            if (!newTags.includes(tag)) {
                                parts.push(`-${tag}`);
                            }
                        });

                        newTags.forEach(tag => {
                            if (!oldTags.includes(tag)) {
                                parts.push(`+${tag}`);
                            }
                        });
                    }

                    if (parts.length === 0) {
                        this.closeModal();
                        return;
                    }

                    const result = await commandService.modifyTask(taskId, ...parts);
                    if (result.success) {
                        this.showUndoToast('Updated task');
                        this.closeModal();
                        await this.refreshCurrentPanel();
                    } else {
                        this.showToast(result.error || 'Failed to update task', 'error');
                    }
                    return;
                }

                if (type === 'exec') {
                    const command = String(this.modal.value || '').trim();
                    if (!command) return;

                    const result = await commandService.executeCustom(command);
                    if (result.success) {
                        const output = (result.output || '').trim();
                        const err = (result.error || '').trim();
                        const parts = [];
                        if (output) parts.push(output);
                        if (err) parts.push(err);
                        this.mainOutput = parts.length ? parts.join('\n') : 'OK';
                        this.mainMode = 'output';
                        this.closeModal();
                    } else {
                        this.showToast(result.error || 'Failed to execute', 'error');
                    }
                    return;
                }

                if (type === 'search') {
                    const term = String(this.modal.value || '').trim();
                    if (!term) return;

                    this.lastSearch = {
                        term,
                        pendingOnly: Boolean(this.searchPendingOnly),
                    };

                    this.mainMode = 'tasks';
                    this.closeModal();
                    await this.refreshCurrentPanel();
                    return;
                }

                if (type === 'filter') {
                    const name = String(this.modal.filterName || '').trim();
                    const filter = String(this.modal.filterValue || '').trim();
                    const icon = String(this.modal.filterIcon || '').trim();
                    if (!name || !filter) return;

                    const payload = { name, filter };
                    payload.icon = icon || null;

                    try {
                        if (this.modal.filterId) {
                            const updatedId = this.modal.filterId;
                            const wasActive = this.selectedView.type === 'filter' && this.selectedView.id === updatedId;

                            const result = await apiClient.updateFilter(updatedId, payload);
                            if (!result.success) {
                                this.showToast(result.error || 'Failed to update filter', 'error');
                                return;
                            }

                            if (wasActive) {
                                // Requirement: when an active filter is adjusted, reload and reapply it.
                                this.closeModal();
                                this.reloadAndReapplyCurrentView();
                                return;
                            }

                            await this.refreshFilters();
                            this.closeModal();
                            return;
                        }

                        const result = await apiClient.createFilter(payload);
                        if (result.success) {
                            await this.refreshFilters();
                            this.closeModal();
                        } else {
                            this.showToast(result.error || 'Failed to create filter', 'error');
                        }
                    } catch (error) {
                        this.showToast(String(error?.message || error), 'error');
                    }
                }
            },

            async editTask(taskUuid) {
                const uuid = String(taskUuid || '').trim();
                if (!uuid) return;

                // Only the most recent edit request may open the modal.
                const requestId = ++this.editTaskRequestId;

                const task = this.tasks.find((t) => String(t.uuid) === uuid);
                const currentDescription = task?.description ? String(task.description) : '';
                const currentProject = task?.project ? String(task.project) : '';
                const currentTags = Array.isArray(task?.tags) ? task.tags.join(', ') : '';
                const currentPriority = task?.priority ? String(task.priority) : '';

                const scheduleFieldRaw = this.rescheduleFieldName();

                let currentDue = '';
                const resolvedFromList = resolveTaskFieldName(task, scheduleFieldRaw);
                if (resolvedFromList) {
                    currentDue = task[resolvedFromList] ? String(task[resolvedFromList]) : '';
                } else {
                    try {
                        const exportResult = await commandService.exportTask(uuid);
                        if (exportResult.success) {
                            const payload = String(exportResult.output || '').trim();
                            const parsed = payload ? JSON.parse(payload) : [];
                            const exportedTask = Array.isArray(parsed) ? parsed[0] : parsed;

                            const resolvedFromExport = resolveTaskFieldName(exportedTask, scheduleFieldRaw);
                            if (resolvedFromExport) {
                                currentDue = exportedTask[resolvedFromExport] ? String(exportedTask[resolvedFromExport]) : '';
                            }
                        }
                    } catch {
                        // ignore
                    }
                }

                // Fetch full task details for the collapsible section
                let taskDetailsOutput = '';
                try {
                    const result = await commandService.showTask(uuid);
                    if (result.success) {
                        const output = (result.output || '').trim();
                        const err = (result.error || '').trim();
                        taskDetailsOutput = [output, err].filter(Boolean).join('\n') || 'No details available';
                    }
                } catch {
                    taskDetailsOutput = 'Failed to load task details';
                }

                if (requestId !== this.editTaskRequestId) return;

                const annotations = Array.isArray(task?.annotations) ? task.annotations.slice() : [];

                this.modal = {
                    open: true,
                    type: 'edit',
                    value: currentDescription,
                    output: '',
                    taskId: uuid,
                    filterId: null,
                    filterName: '',
                    filterValue: '',
                    filterIcon: '',
                    description: currentDescription,
                    project: currentProject,
                    tags: currentTags,
                    priority: currentPriority,
                    due: currentDue,
                    showAnnotations: false,
                    annotationDraft: '',
                    annotations,
                    annotationEditKey: null,
                    annotationEditDraft: '',
                    showTaskDetails: false,
                    taskDetailsOutput: taskDetailsOutput,
                    // Store original values for comparison
                    originalDescription: currentDescription,
                    originalProject: currentProject,
                    originalTags: currentTags,
                    originalPriority: currentPriority,
                    originalDue: currentDue,
                };

                this.resetCompletion();
                this.$nextTick(() => {
                    const input = this.$refs.modalInput;
                    if (input) {
                        input.focus();
                        try {
                            const len = String(this.modal.description || '').length;
                            input.setSelectionRange(len, len);
                        } catch {
                            // ignore
                        }
                    }
                });
            },
        },
    };
}
