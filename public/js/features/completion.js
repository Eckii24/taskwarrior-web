// Taskwarrior-aware autocompletion for command and filter inputs.

import { EDIT_DATE_FIELDS, resolveAbbreviatedAttr } from '../lib/attributes.js';
import { escapeRegExp, getTokenAtCursor, replaceRange } from '../lib/task-args.js';

const RECUR_SUGGESTIONS = ['daily', 'weekdays', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

export function createCompletionFeature({ apiClient }) {
    return {
        data() {
            return {
                completion: {
                    field: null,
                    token: '',
                    start: 0,
                    end: 0,
                    suggestions: [],
                    selectedIndex: 0,
                    visible: false,
                    navigated: false,
                },
                completionRequestId: 0,
            };
        },
        methods: {
            resetCompletion() {
                this.completionRequestId += 1;
                this.completion = {
                    field: null,
                    token: '',
                    start: 0,
                    end: 0,
                    suggestions: [],
                    selectedIndex: 0,
                    visible: false,
                    navigated: false,
                };
            },

            getFieldValue(field) {
                const parts = String(field).split('.');
                let obj = this;
                for (const part of parts) {
                    if (!obj) return '';
                    obj = obj[part];
                }
                return obj;
            },

            setFieldValue(field, value) {
                const parts = String(field).split('.');
                let obj = this;
                for (let i = 0; i < parts.length - 1; i++) {
                    obj = obj[parts[i]];
                }
                obj[parts[parts.length - 1]] = value;
            },

            async fetchCompletionSuggestions(requestToken) {
                const result = await apiClient.complete(requestToken);
                if (result && result.success && Array.isArray(result.suggestions)) {
                    return result.suggestions;
                }
                return [];
            },

            stripPrefixFromSuggestions(suggestions, prefixPattern) {
                const list = Array.isArray(suggestions) ? suggestions : [];
                if (!prefixPattern) return list;

                if (prefixPattern instanceof RegExp) {
                    return list.map((value) => String(value).replace(prefixPattern, ''));
                }

                const prefix = String(prefixPattern);
                return list.map((value) => {
                    const text = String(value);
                    return text.startsWith(prefix) ? text.slice(prefix.length) : text;
                });
            },

            getCompletionSpec(field) {
                const priorities = ['H', 'M', 'L'];

                if (field === 'modal.project') {
                    return { type: 'api', requestPrefix: 'project:', stripPrefix: /^project:/ };
                }
                if (field === 'modal.tags') {
                    return { type: 'api', requestPrefix: '+', stripPrefix: /^\+/ };
                }
                const dateField = field.startsWith('modal.') ? field.slice(6) : '';
                if (EDIT_DATE_FIELDS.includes(dateField)) {
                    const scheduleField = this.modal.type === 'edit-multi' ? this.rescheduleFieldName() : dateField;
                    const canonical = resolveAbbreviatedAttr(scheduleField) || scheduleField;
                    return {
                        type: 'api',
                        requestPrefix: `${scheduleField}:`,
                        stripPrefix: new RegExp(`^${escapeRegExp(canonical)}:`),
                    };
                }
                if (field === 'modal.recur') {
                    return {
                        type: 'local',
                        getSuggestions(token) {
                            const needle = String(token).toLowerCase();
                            return RECUR_SUGGESTIONS.filter((value) => value.startsWith(needle));
                        },
                    };
                }
                if (field === 'modal.priority') {
                    return {
                        type: 'local',
                        getSuggestions(token) {
                            return priorities.filter((value) => value.toLowerCase().startsWith(String(token).toLowerCase()));
                        },
                    };
                }

                return null;
            },

            setCompletionState(field, tokenInfo, token, suggestions, { forceVisible = false } = {}) {
                const keepVisible = this.completion.visible && this.completion.field === field;

                this.completion = {
                    field,
                    token,
                    start: tokenInfo.start,
                    end: tokenInfo.end,
                    suggestions,
                    selectedIndex: 0,
                    visible: forceVisible ? true : keepVisible,
                    navigated: false,
                };
            },

            async updateCompletion(field, tokenInfo, { autoTrigger = false } = {}) {
                const requestId = ++this.completionRequestId;
                const token = tokenInfo.token || '';
                const spec = this.getCompletionSpec(field);
                let suggestions = [];

                if (spec && spec.type === 'local') {
                    suggestions = spec.getSuggestions(token);
                } else if (spec && spec.type === 'api') {
                    const raw = await this.fetchCompletionSuggestions(`${spec.requestPrefix}${token}`);
                    suggestions = this.stripPrefixFromSuggestions(raw, spec.stripPrefix);
                } else {
                    const normalized = String(token).trim();
                    if (!normalized) {
                        if (requestId === this.completionRequestId) this.resetCompletion();
                        return [];
                    }
                    suggestions = await this.fetchCompletionSuggestions(normalized);
                }

                if (requestId !== this.completionRequestId) return [];
                if (suggestions.length === 0) {
                    this.resetCompletion();
                    return [];
                }

                this.setCompletionState(field, tokenInfo, token, suggestions, { forceVisible: autoTrigger });
                return suggestions;
            },

            applyCompletionSuggestion(inputEl, field, suggestion) {
                const current = String(this.getFieldValue(field) || '');
                const { start, end } = this.completion;
                const nextValue = replaceRange(current, start, end, suggestion);

                this.setFieldValue(field, nextValue);

                this.$nextTick(() => {
                    const cursor = start + suggestion.length;
                    inputEl.setSelectionRange(cursor, cursor);
                });
            },

            async applyCompletionSuggestionAndMaybeRetrigger(inputEl, field, suggestion) {
                const current = String(this.getFieldValue(field) || '');
                const { start, end } = this.completion;
                const nextValue = replaceRange(current, start, end, suggestion);
                const cursor = start + suggestion.length;
                this.setFieldValue(field, nextValue);

                this.$nextTick(() => {
                    try {
                        inputEl.setSelectionRange(cursor, cursor);
                    } catch {
                        // ignore
                    }
                });

                this.resetCompletion();
                const normalizedSuggestion = String(suggestion || '').trim();
                if (!normalizedSuggestion.endsWith(':')) return;

                const requestId = ++this.completionRequestId;
                const requestPrefix = normalizedSuggestion;
                const raw = await this.fetchCompletionSuggestions(requestPrefix);
                if (requestId !== this.completionRequestId) return;

                const stripPrefix = new RegExp(`^${escapeRegExp(requestPrefix)}`);
                const suggestions = this.stripPrefixFromSuggestions(raw, stripPrefix);
                if (suggestions.length === 0) return;

                const tokenInfo = { token: '', start: cursor, end: cursor };
                this.setCompletionState(field, tokenInfo, '', suggestions, { forceVisible: true });
            },

            async applyModalCompletion(field, suggestion) {
                const inputEl = this.$refs.modalInput;
                if (!inputEl) return;

                await this.applyCompletionSuggestionAndMaybeRetrigger(inputEl, field, suggestion);
                this.$nextTick(() => inputEl.focus());
            },

            async handleCompletionKeydown(event, field, actionName) {
                const inputEl = event.target;
                if (!inputEl || typeof inputEl.selectionStart !== 'number' || event.isComposing) return;
                if (field === 'modal.description' && event.key === 'Enter') event.preventDefault();

                // Prevent the browser from moving focus on Tab.
                // This must be synchronous (before any await).
                if (event.key === 'Tab') {
                    if (field === 'modal.description' && (!this.completion.visible || event.shiftKey)) return;
                    event.preventDefault();
                    event.stopPropagation();
                }

                const isActive = this.completion.visible && this.completion.field === field;

                if (event.key === 'Escape' && isActive) {
                    event.preventDefault();
                    this.resetCompletion();
                    return;
                }

                if (event.key === 'Enter' && !isActive) {
                    if (typeof actionName === 'string' && typeof this[actionName] === 'function') {
                        event.preventDefault();
                        await this[actionName]();
                    }
                    return;
                }

                const completionKeys = ['Tab', 'ArrowDown', 'ArrowUp', 'Enter'];
                if (!completionKeys.includes(event.key)) return;

                const text = String(this.getFieldValue(field) || '');
                const cursor = inputEl.selectionStart;
                const tokenInfo = getTokenAtCursor(text, cursor);

                const tokenChanged =
                    this.completion.field !== field ||
                    this.completion.token !== tokenInfo.token ||
                    this.completion.start !== tokenInfo.start ||
                    this.completion.end !== tokenInfo.end;

                if (tokenChanged || !isActive) {
                    await this.updateCompletion(field, tokenInfo, { autoTrigger: true });
                }

                if (this.completion.suggestions.length === 0) {
                    if (event.key === 'Tab' && isActive) {
                        this.resetCompletion();
                    }
                    return;
                }

                if (this.completion.suggestions.length === 1 && event.key === 'Tab') {
                    await this.applyCompletionSuggestionAndMaybeRetrigger(inputEl, field, this.completion.suggestions[0]);
                    return;
                }

                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    this.completion.visible = true;
                    const delta = event.key === 'ArrowDown' ? 1 : -1;
                    const count = this.completion.suggestions.length;
                    this.completion.selectedIndex = (this.completion.selectedIndex + delta + count) % count;
                    return;
                }

                if (event.key === 'Tab' && !isActive) {
                    this.completion.visible = true;
                    return;
                }

                if ((event.key === 'Enter' || event.key === 'Tab') && this.completion.visible) {
                    const suggestion = this.completion.suggestions[this.completion.selectedIndex];
                    if (suggestion) {
                        event.preventDefault();
                        await this.applyCompletionSuggestionAndMaybeRetrigger(inputEl, field, suggestion);
                    }
                }
            },

            async handleCompletionInput(event, field) {
                const inputEl = event.target;
                if (!inputEl || typeof inputEl.selectionStart !== 'number') {
                    this.resetCompletion();
                    return;
                }

                let text = String(this.getFieldValue(field) || '');
                const cursor = inputEl.selectionStart;
                if (field === 'modal.description' && text.includes('\n')) {
                    const end = inputEl.selectionEnd;
                    text = text.replace(/\n/g, ' ');
                    this.setFieldValue(field, text);
                    inputEl.value = text;
                    inputEl.setSelectionRange(cursor, end);
                }
                const tokenInfo = getTokenAtCursor(text, cursor);

                // Auto-trigger completion when token has meaningful length (>= 2 chars)
                const shouldAutoTrigger = tokenInfo.token && tokenInfo.token.length >= 2;

                if (this.completion.visible && this.completion.field === field) {
                    await this.updateCompletion(field, tokenInfo);
                } else if (shouldAutoTrigger) {
                    await this.updateCompletion(field, tokenInfo, { autoTrigger: true });
                } else {
                    this.resetCompletion();
                }
            },

            handleCompletionBlur(field) {
                // Delay so mousedown on a suggestion can apply it.
                setTimeout(() => {
                    if (this.completion.field === field) this.resetCompletion();
                }, 150);
            },
        },
    };
}
