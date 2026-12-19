// Attribute chips in the add/edit modal.

import { EDIT_DATE_FIELDS, resolveAbbreviatedAttr } from '../lib/attributes.js';
import { resolvePresetValue } from '../lib/reschedule-presets.js';
import { replaceRange } from '../lib/task-args.js';

const DATE_LABELS = { due: 'Due', scheduled: 'Scheduled', wait: 'Wait', until: 'Until' };
const DATE_ICONS = {
    due: 'M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z',
    scheduled: 'M19 3h-1V1h-2v2H8V1H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H5V9h14zm-8-2 5-5-1.4-1.4L11 14.2l-1.6-1.6L8 14z',
    wait: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm1 2h-2v7l5 3 1-1.7-4-2.3z',
    until: 'M6 2h12v2h-1v4l-4 4 4 4v4h1v2H6v-2h1v-4l4-4-4-4V4H6zm3 2v3.2l3 3 3-3V4zm3 9.8-3 3V20h6v-3.2z',
};

export function createModalAttributesFeature() {
    return {
        computed: {
            modalRescheduleField() {
                return resolveAbbreviatedAttr(this.rescheduleFieldName(), EDIT_DATE_FIELDS) || 'due';
            },

            modalDateChips() {
                return EDIT_DATE_FIELDS
                    .filter((field) => this.modal[field] || field === this.modalRescheduleField || field === this.modal.activeAttributeDropdown)
                    .map((field) => ({ field, label: DATE_LABELS[field], icon: DATE_ICONS[field] }));
            },

            modalDateDropdownActive() {
                return EDIT_DATE_FIELDS.includes(this.modal.activeAttributeDropdown);
            },

            modalUnsetDateFields() {
                return EDIT_DATE_FIELDS.filter((field) => !this.modal[field] && field !== this.modalRescheduleField)
                    .map((field) => ({ field, label: DATE_LABELS[field] }));
            },
        },
        methods: {
            toggleModalDatePicker() {
                if (this.modal.datePickerOpen) {
                    this.modal.datePickerOpen = false;
                    return;
                }
                this.commitAttributeInput();
                this.modal.datePickerOpen = true;
                this.$nextTick(() => this.$refs.datePickerOptions?.querySelector('button')?.focus());
            },

            closeModalDatePicker(restoreFocus = false) {
                this.modal.datePickerOpen = false;
                if (restoreFocus) this.$refs.datePickerTrigger?.focus();
            },

            handleModalDatePickerFocusout(event) {
                if (!event.currentTarget.contains(event.relatedTarget)) this.closeModalDatePicker();
            },

            displayModalDate(value) {
                return this.formatTaskDateInput(value).replace(/^(\d{2}\.\d{2}\.)\d{4}/, '$1');
            },

            attributeLabel(attribute) {
                if (this.modal.type === 'edit-multi' && attribute === 'due') return `${this.rescheduleFieldLabel()} date`;
                if (EDIT_DATE_FIELDS.includes(attribute)) return `${DATE_LABELS[attribute]} date`;
                return { priority: 'Priority', project: 'Project', tags: 'Tags', recur: 'Repeat' }[attribute];
            },

            restoreDateAttributeFocus(attribute) {
                if (!EDIT_DATE_FIELDS.includes(attribute) || this.modal.type === 'edit-multi') return;
                this.$nextTick(() => {
                    const chip = this.$refs.modalDialog?.querySelector(`[data-date-field="${attribute}"]`);
                    (chip || this.$refs.datePickerTrigger)?.focus();
                });
            },
            // Quick picks in the modal date dropdown (same toolbar as the list reschedule popover).
            applyModalDatePreset(preset) {
                const attribute = this.modal.activeAttributeDropdown;
                if (!EDIT_DATE_FIELDS.includes(attribute)) return;
                this.modal.attributeInputValue = resolvePresetValue(preset, this.modalPresetBase(attribute));
                this.commitAttributeInput();
                this.restoreDateAttributeFocus(attribute);
            },

            // What `{field}` in a preset refers to for a modal date field:
            // - several tasks: the field itself, resolved per task by Taskwarrior;
            // - an unchanged stored date: the field itself (keeps the stored time);
            // - something typed or picked before: that expression ("tomorrow+1d");
            // - nothing yet: today.
            modalPresetBase(attribute) {
                if (this.modal.type === 'edit-multi') return this.rescheduleFieldName();
                const typed = String(this.modal.attributeInputValue ?? '').trim();
                const initial = this.modal.attributeInitial;
                const current = initial?.attribute === attribute && typed === initial.display ? String(initial.raw || '').trim() : typed;
                if (!current) return '';
                if (this.modal.type === 'edit' && current === this.modal.originalDates?.[attribute]) return attribute;
                return current;
            },

            // Calendar picks only fill the input; confirm with Enter or the Set button.
            setModalDateFromCalendar(value) {
                if (!EDIT_DATE_FIELDS.includes(this.modal.activeAttributeDropdown)) return;
                this.modal.attributeInputValue = String(value || '');
                this.resetCompletion();
                this.$nextTick(() => this.$refs.attributeInput?.focus());
            },

            confirmModalDateInput() {
                const attribute = this.modal.activeAttributeDropdown;
                this.commitAttributeInput();
                this.restoreDateAttributeFocus(attribute);
            },

            clearModalDateAttribute() {
                const attribute = this.modal.activeAttributeDropdown;
                if (!EDIT_DATE_FIELDS.includes(attribute)) return;
                this.clearAttribute(attribute);
                this.restoreDateAttributeFocus(attribute);
            },

            // Apply the pending attribute input to its field and close the dropdown.
            commitAttributeInput() {
                const attribute = this.modal.activeAttributeDropdown;
                if (!attribute) return;
                const value = String(this.modal.attributeInputValue ?? '');
                if (EDIT_DATE_FIELDS.includes(attribute)) {
                    // The input shows a readable form of stored dates; keep the stored value when untouched.
                    const initial = this.modal.attributeInitial;
                    const untouched = initial?.attribute === attribute && value.trim() === initial.display;
                    this.modal[attribute] = untouched ? initial.raw : value.trim();
                } else {
                    this.modal[attribute] = value;
                }
                this.modal.attributeInitial = null;
                this.modal.activeAttributeDropdown = null;
                this.modal.attributeInputValue = '';
                this.resetCompletion();
            },

            // Tags are comma separated: complete only the entry at the cursor.
            // Other attributes hold a single value: complete the whole input.
            getAttributeTokenInfo(text, cursorIndex) {
                const value = String(text || '');
                if (this.modal.activeAttributeDropdown !== 'tags') {
                    return { token: value.trim(), start: 0, end: value.length };
                }

                const idx = Math.max(0, Math.min(cursorIndex ?? value.length, value.length));
                const segmentStart = idx > 0 ? value.lastIndexOf(',', idx - 1) + 1 : 0;
                const nextComma = value.indexOf(',', idx);
                const end = nextComma === -1 ? value.length : nextComma;
                const start = segmentStart + (value.slice(segmentStart, end).match(/^\s*/)[0].length);
                return { token: value.slice(start, end).trim(), start, end };
            },

            toggleAttributeDropdown(attributeName) {
                const wasOpen = this.modal.activeAttributeDropdown === attributeName;
                // Keep what was typed into the previously open attribute.
                this.commitAttributeInput();
                this.closeModalDatePicker();
                if (!wasOpen) {
                    this.modal.activeAttributeDropdown = attributeName;
                    const raw = this.modal[attributeName] || '';
                    const display = EDIT_DATE_FIELDS.includes(attributeName) ? this.toDateInputValue(raw) : raw;
                    this.modal.attributeInputValue = display;
                    this.modal.attributeInitial = { attribute: attributeName, raw, display };
                    this.resetCompletion();
                    this.$nextTick(() => {
                        const input = this.$refs.attributeInput;
                        if (input) {
                            input.focus();
                            // Trigger initial completion
                            const event = { target: input };
                            this.handleAttributeInput(event);
                        }
                    });
                }
            },

            clearAttribute(attributeName) {
                this.modal[attributeName] = '';
                if (this.modal.activeAttributeDropdown === attributeName) {
                    this.modal.activeAttributeDropdown = null;
                    this.modal.attributeInputValue = '';
                    this.resetCompletion();
                }
            },

            getAttributePlaceholder(attributeName) {
                if (EDIT_DATE_FIELDS.includes(attributeName)) return 'e.g., tomorrow, eom, 2026-12-31';

                const placeholders = {
                    priority: 'H, M, L',
                    project: 'Select or type project name',
                    tags: 'Add tags (comma separated)',
                    recur: 'daily, weekly, monthly, 2weeks …',
                };
                return placeholders[attributeName] || '';
            },

            async handleAttributeKeydown(event) {
                const inputEl = event.target;
                if (!inputEl) return;

                const attribute = this.modal.activeAttributeDropdown;
                if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    this.modal.activeAttributeDropdown = null;
                    this.modal.attributeInputValue = '';
                    this.resetCompletion();
                    this.restoreDateAttributeFocus(attribute);
                    return;
                }

                if (event.key === 'Enter') {
                    event.preventDefault();
                    // Only take a suggestion the user picked (arrows/Tab); otherwise keep the typed value.
                    const suggestion = this.completion.visible && this.completion.navigated
                        ? this.completion.suggestions[this.completion.selectedIndex]
                        : null;
                    if (suggestion) this.selectAttributeSuggestion(suggestion);
                    else this.commitAttributeInput();
                    this.restoreDateAttributeFocus(attribute);
                    return;
                }

                const completionKeys = ['Tab', 'ArrowDown', 'ArrowUp'];
                if (!completionKeys.includes(event.key)) return;

                const text = String(this.modal.attributeInputValue || '');
                const tokenInfo = this.getAttributeTokenInfo(text, inputEl.selectionStart);
                const tokenChanged = this.completion.field !== 'modal.attributeInputValue'
                    || this.completion.token !== tokenInfo.token
                    || this.completion.start !== tokenInfo.start
                    || this.completion.end !== tokenInfo.end;

                // Refetching resets the highlighted entry, so only do it when the token changed.
                if (tokenChanged || this.completion.suggestions.length === 0) {
                    await this.updateAttributeCompletion(this.modal.activeAttributeDropdown, tokenInfo);
                }

                if (this.completion.suggestions.length === 0) return;

                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    this.completion.visible = true;
                    const delta = event.key === 'ArrowDown' ? 1 : -1;
                    const count = this.completion.suggestions.length;
                    // The first arrow press highlights the first/last entry instead of skipping it.
                    this.completion.selectedIndex = this.completion.navigated
                        ? (this.completion.selectedIndex + delta + count) % count
                        : (delta > 0 ? 0 : count - 1);
                    this.completion.navigated = true;
                    return;
                }

                if (event.key === 'Tab') {
                    event.preventDefault();
                    if (this.completion.suggestions.length === 1) {
                        this.selectAttributeSuggestion(this.completion.suggestions[0]);
                        this.restoreDateAttributeFocus(attribute);
                    } else {
                        this.completion.visible = true;
                        this.completion.navigated = true;
                    }
                }
            },

            async handleAttributeInput(event) {
                const inputEl = event.target;
                if (!inputEl || typeof inputEl.selectionStart !== 'number') {
                    this.resetCompletion();
                    return;
                }

                const text = String(this.modal.attributeInputValue || '');
                const tokenInfo = this.getAttributeTokenInfo(text, inputEl.selectionStart);

                await this.updateAttributeCompletion(this.modal.activeAttributeDropdown, tokenInfo);
            },

            handleAttributeBlur() {
                // Small delay to allow clicking on suggestions. Only commit the attribute that
                // blurred; another dropdown may have been opened (and this one committed) since.
                // Focus moving within the dropdown (date quick picks, calendar) keeps it open.
                const attribute = this.modal.activeAttributeDropdown;
                setTimeout(() => {
                    if (!attribute || this.modal.activeAttributeDropdown !== attribute) return;
                    const dropdown = this.$refs.attributeDropdown;
                    if (dropdown && dropdown.contains(document.activeElement)) return;
                    this.commitAttributeInput();
                }, 200);
            },

            selectAttributeSuggestion(suggestion) {
                if (!this.modal.activeAttributeDropdown) return;

                // Replace only the completed token (e.g. the last tag), not the whole input.
                const current = String(this.modal.attributeInputValue || '');
                const { field, start, end } = this.completion;
                this.modal.attributeInputValue = field === 'modal.attributeInputValue'
                    ? replaceRange(current, start, end, suggestion)
                    : suggestion;
                this.commitAttributeInput();
            },

            async updateAttributeCompletion(attributeName, tokenInfo) {
                const requestId = ++this.completionRequestId;
                const fieldByAttr = {
                    project: 'modal.project',
                    tags: 'modal.tags',
                    priority: 'modal.priority',
                    recur: 'modal.recur',
                };

                const mappedField = EDIT_DATE_FIELDS.includes(attributeName) ? `modal.${attributeName}` : fieldByAttr[attributeName];
                if (!mappedField) {
                    if (requestId === this.completionRequestId) this.resetCompletion();
                    return [];
                }

                const token = tokenInfo.token || '';
                const spec = this.getCompletionSpec(mappedField);
                if (!spec) {
                    if (requestId === this.completionRequestId) this.resetCompletion();
                    return [];
                }

                let suggestions = [];
                if (spec.type === 'local') {
                    suggestions = spec.getSuggestions(token);
                } else {
                    const raw = await this.fetchCompletionSuggestions(`${spec.requestPrefix}${token}`);
                    suggestions = this.stripPrefixFromSuggestions(raw, spec.stripPrefix);
                }

                if (requestId !== this.completionRequestId) return [];
                if (suggestions.length === 0) {
                    this.resetCompletion();
                    return [];
                }

                this.setCompletionState('modal.attributeInputValue', tokenInfo, token, suggestions, { forceVisible: true });
                return suggestions;
            },
        },
    };
}
