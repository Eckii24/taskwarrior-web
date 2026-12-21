// Command modal: add/edit/show/exec/filter dialogs and their submit logic.

import { getAddTaskDefaultsFromQuery } from '../lib/add-task-defaults.js';
import { EDIT_DATE_FIELDS } from '../lib/attributes.js';
import { splitTaskArgs } from '../lib/task-args.js';
import { viewTypeOf } from '../views/view-types.js';

export function createModalFeature({ apiClient, commandService }) {
    return {
        data() {
            return {
                modal: {
                    open: false,
                    type: null, // add/edit/show/exec/filter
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
                    recur: '',
                    iterType: 'fixed',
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
                    originalRecur: '',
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
            legacyRecurrence() {
                const task = this.modal.editTaskData;
                return Boolean(task && !task.iter && (task.recur || task.parent || task.status === 'recurring'));
            },

            modalTitle() {
                const map = {
                    add: 'Add Task',
                    edit: 'Edit Task',
                    'edit-multi': `Edit ${this.modal?.taskIds?.length || 0} Tasks`,
                    show: 'Task',

                    exec: 'Execute',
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
        beforeUnmount() {
            if (this.modalEscHintTimeoutId) clearTimeout(this.modalEscHintTimeoutId);
        },
        methods: {
            // Add also accepts dates typed directly in the task name.
            validateIterationDate(taskParts = []) {
                if (['due', 'scheduled', 'wait'].some((field) => String(this.modal[field] || '').trim())) return true;
                if (taskParts.some((part) => /^(due|scheduled|wait):\S/.test(part))) return true;
                this.showToast('An iterative task needs a due, scheduled or wait date', 'error');
                return false;
            },

            isModalUnchangedOrEmpty() {
                if (!this.modal?.open) return true;

                const type = String(this.modal.type || '').trim();
                const datesUnchanged = EDIT_DATE_FIELDS.every((field) => this.modal[field] === this.modal.originalDates?.[field]);

                if (type === 'show') return true;

                if (type === 'add') {
                    const descriptionEmpty = !String(this.modal.description || '').trim();
                    const initialAnnotationEmpty = !String(this.modal.initialAnnotation || '').trim();
                    const attributesUnchanged = this.modal.project === this.modal.originalProject
                        && this.modal.tags === this.modal.originalTags
                        && this.modal.priority === this.modal.originalPriority
                        && !String(this.modal.recur || '').trim()
                        && datesUnchanged;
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
                        String(this.modal.recur || '') === String(this.modal.originalRecur || '') &&
                        (!this.modal.recur || this.modal.iterType === (this.modal.editTaskData?.iter_type || 'fixed')) &&
                        datesUnchanged;

                    const annotationsClean =
                        !String(this.modal.annotationDraft || '').trim() &&
                        !this.modal.annotationEditKey &&
                        !String(this.modal.annotationEditDraft || '').trim();

                    return baseFieldsUnchanged && annotationsClean && noAttributeDropdown && attributeValueEmpty;
                }

                if (type === 'filter') {
                    const name = String(this.modal.filterName || '');
                    const filter = String(this.modal.filterValue || '');

                    const nameUnchanged = name === String(this.modal.originalFilterName || '');
                    const filterUnchanged = filter === String(this.modal.originalFilterValue || '');

                    const emptyNew = !String(this.modal.filterId || '').trim() && !name.trim() && !filter.trim();

                    return emptyNew || (nameUnchanged && filterUnchanged);
                }

                // exec/other single input modals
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

            // Prefill the add form from the current view's filter (project, tags, dates, ...).
            getAddTaskDefaults() {
                const viewType = viewTypeOf(this.selectedView);
                const query = viewType && !viewType.fixedGrouping ? viewType.query(this, this.selectedView) : '';
                return getAddTaskDefaultsFromQuery(query);
            },

            openAddTask() {
                this.openCommandModal('add');
                this.toggleDrawer(false);
            },

            openCommandModal(type) {
                const baseModal = { open: true, type, value: '', output: '', taskId: null, filterId: null, filterName: '', filterValue: '' };

                if (type === 'add') {
                    const defaults = this.getAddTaskDefaults();
                    baseModal.description = '';
                    Object.assign(baseModal, defaults);
                    baseModal.originalDates = Object.fromEntries(EDIT_DATE_FIELDS.map((field) => [field, defaults[field]]));
                    baseModal.initialAnnotation = '';
                    baseModal.originalDescription = '';
                    baseModal.originalProject = defaults.project;
                    baseModal.originalTags = defaults.tags;
                    baseModal.originalPriority = defaults.priority;
                    baseModal.recur = '';
                    baseModal.iterType = 'fixed';
                    baseModal.originalRecur = '';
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

            // The open task is in the URL (?task=<uuid>), so it can be linked to.
            taskUrl(uuid) {
                const url = new URL(window.location.href);
                if (uuid) url.searchParams.set('task', uuid);
                else url.searchParams.delete('task');
                return url.toString();
            },

            setTaskUrl(uuid) {
                try {
                    window.history.replaceState({}, '', this.taskUrl(uuid));
                } catch {
                    // ignore
                }
            },

            // A link to a task (?task=<uuid>) opens it after the app loaded.
            openTaskFromUrl() {
                try {
                    const uuid = String(new URL(window.location.href).searchParams.get('task') || '').trim();
                    if (/^[0-9a-z-]{1,64}$/i.test(uuid)) this.editTask(uuid);
                } catch {
                    // ignore
                }
            },

            openTaskFromToast() {
                const uuid = this.toast.taskUuid;
                if (uuid) this.editTask(uuid);
            },

            closeModal() {
                this.clearModalEscHint();
                if (this.modal.type === 'edit') this.setTaskUrl('');
                this.modal.open = false;
                this.modal.type = null;
                this.modal.value = '';
                this.modal.output = '';
                this.modal.taskId = null;
                this.modal.editTaskData = null;
                this.modal.dependencies = null;
                this.modal.filterId = null;
                this.modal.filterName = '';
                this.modal.filterValue = '';
                this.modal.description = '';
                this.modal.project = '';
                this.modal.tags = '';
                this.modal.priority = '';
                for (const field of EDIT_DATE_FIELDS) this.modal[field] = '';
                this.modal.datePickerOpen = false;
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
                this.modal.recur = '';
                this.modal.originalRecur = '';
                this.modal.originalDates = null;
                this.modal.originalFilterName = '';
                this.modal.originalFilterValue = '';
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

                    if (project) taskParts.push(`project:${project}`);
                    tags.forEach((tag) => taskParts.push(`+${tag}`));
                    if (priority) taskParts.push(`priority:${priority}`);
                    for (const field of EDIT_DATE_FIELDS) {
                        const date = String(this.modal[field] || '').trim();
                        if (date) taskParts.push(`${field}:${date}`);
                    }
                    const recur = String(this.modal.recur || '').trim();
                    if (recur) {
                        if (!this.validateIterationDate(taskParts)) return;
                        taskParts.push(`iter:${recur}`, `iter_type:${this.modal.iterType}`);
                    }

                    const annotation = String(this.modal.initialAnnotation || '').trim() || undefined;
                    const result = await commandService.addTask(taskParts, annotation);
                    if (result.success) {
                        const taskUuid = String(result.uuid || '');
                        if (result.error) {
                            this.showToast(`Added task. ${String(result.error).trim()}`, 'error', 5000, { taskUuid });
                        } else if (annotation) {
                            // add + annotate are two commands; one `task undo` would only revert the annotation.
                            this.showToast('Added task', 'success', 5000, { taskUuid });
                        } else {
                            this.showUndoToast('Added task', { taskUuid });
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

                    for (const field of EDIT_DATE_FIELDS) {
                        const date = String(this.modal[field] || '').trim();
                        if (date !== this.modal.originalDates[field]) parts.push(`${field}:${date}`);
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

                    const recur = String(this.modal.recur || '').trim();
                    const recurChanged = recur !== String(this.modal.originalRecur || '').trim();
                    if (!this.legacyRecurrence) {
                        if (recur && !this.validateIterationDate()) return;
                        if (recurChanged) parts.push(`iter:${recur}`);
                        const iterType = recur ? this.modal.iterType : '';
                        if (iterType !== (this.modal.editTaskData.iter_type || '')) parts.push(`iter_type:${iterType}`);
                    } else if (recurChanged) {
                        if (recur && !String(this.modal.due || '').trim()) {
                            this.showToast('A repeating task needs a due date', 'error');
                            return;
                        }
                        parts.push(`recur:${recur}`);
                    }

                    if (parts.length === 0) {
                        this.closeModal();
                        return;
                    }

                    // Changing the recurrence of an instance should apply to the whole series
                    // (template and pending instances), not just this occurrence.
                    const result = recurChanged && this.legacyRecurrence
                        ? await commandService.modifyTasks([taskId], parts, ['rc.recurrence.confirmation=yes'])
                        : await commandService.modifyTask(taskId, ...parts);
                    if (result.success) {
                        this.showUndoToast('Updated task', { taskUuid: taskId });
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

                if (type === 'filter') {
                    const name = String(this.modal.filterName || '').trim();
                    const filter = String(this.modal.filterValue || '').trim();
                    if (!name || !filter) return;

                    const payload = { name, filter };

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

                let task = this.tasks.find((t) => String(t.uuid) === uuid);
                if (!task || !Object.hasOwn(task, this.modalRescheduleField)) {
                    try {
                        const exportResult = await commandService.exportTask(uuid);
                        if (exportResult.success) {
                            const payload = String(exportResult.output || '').trim();
                            const parsed = payload ? JSON.parse(payload) : [];
                            const exportedTask = Array.isArray(parsed) ? parsed.find((entry) => entry?.uuid === uuid) : parsed;
                            if (exportedTask?.uuid === uuid) task = { ...task, ...exportedTask };
                        }
                    } catch {
                        // Keep the loaded task when its full export failed.
                    }
                }

                if (requestId !== this.editTaskRequestId) return;
                if (!task) {
                    this.showToast('Task not found', 'error');
                    return;
                }

                const currentDescription = String(task.description || '');
                const currentProject = String(task.project || '');
                const currentTags = Array.isArray(task.tags) ? task.tags.join(', ') : '';
                const currentPriority = String(task.priority || '');
                const currentRecur = String(task.iter || task.recur || '');
                const dates = Object.fromEntries(EDIT_DATE_FIELDS.map((field) => [field, String(task[field] || '')]));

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
                    editTaskData: task,
                    filterId: null,
                    filterName: '',
                    filterValue: '',
                    description: currentDescription,
                    project: currentProject,
                    tags: currentTags,
                    priority: currentPriority,
                    recur: currentRecur,
                    iterType: task.iter_type || 'fixed',
                    ...dates,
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
                    originalRecur: currentRecur,
                    originalDates: dates,
                    parentDescription: '',
                };

                this.setTaskUrl(uuid);
                this.loadModalParentDescription();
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
