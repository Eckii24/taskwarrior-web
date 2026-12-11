// Attribute chips (project/tags/priority/due) in the add/edit modal.

import { replaceRange } from '../lib/task-args.js';

export function createModalAttributesFeature() {
    return {
        methods: {
            // Apply the pending attribute input to its field and close the dropdown.
            commitAttributeInput() {
                const attribute = this.modal.activeAttributeDropdown;
                if (!attribute) return;
                this.modal[attribute] = String(this.modal.attributeInputValue ?? '');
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
                if (!wasOpen) {
                    this.modal.activeAttributeDropdown = attributeName;
                    this.modal.attributeInputValue = this.modal[attributeName] || '';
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
                const scheduleField = this.rescheduleFieldName();

                const placeholders = {
                    due: `e.g., tomorrow, eom, 2024-12-31 (sets ${scheduleField})`,
                    priority: 'H, M, L',
                    project: 'Select or type project name',
                    tags: 'Add tags (comma separated)',
                };
                return placeholders[attributeName] || '';
            },

            async handleAttributeKeydown(event) {
                const inputEl = event.target;
                if (!inputEl) return;

                if (event.key === 'Escape') {
                    event.preventDefault();
                    this.modal.activeAttributeDropdown = null;
                    this.modal.attributeInputValue = '';
                    this.resetCompletion();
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
                const attribute = this.modal.activeAttributeDropdown;
                setTimeout(() => {
                    if (attribute && this.modal.activeAttributeDropdown === attribute) {
                        this.commitAttributeInput();
                    }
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
                    due: 'modal.due',
                };

                const mappedField = fieldByAttr[String(attributeName || '')];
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
