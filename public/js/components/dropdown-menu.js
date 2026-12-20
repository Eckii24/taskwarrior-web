// A button that opens a list of choices below it (sorting, planning actions,
// settings). With `modelValue` it is a single choice (v-model) and marks the
// current option; without, its options are actions and it emits `select`.
// Closes on a choice, Escape, Tab or a click elsewhere; arrow keys move between options.
export const dropdownMenu = {
    props: {
        label: { type: String, required: true },
        options: { type: Array, required: true },
        modelValue: { type: [String, Number, Boolean], default: undefined },
        ariaLabel: { type: String, default: '' },
        // Which edge of the button the list lines up with.
        align: { type: String, default: 'left' },
        icon: { type: String, default: '' },
    },
    emits: ['update:modelValue', 'select'],
    data() {
        return { open: false };
    },
    computed: {
        isChoice() {
            return this.modelValue !== undefined;
        },
    },
    beforeUnmount() {
        document.removeEventListener('pointerdown', this.onOutside, true);
    },
    methods: {
        toggle() {
            if (this.open) this.close();
            else this.show();
        },
        show() {
            this.open = true;
            document.addEventListener('pointerdown', this.onOutside, true);
            this.$nextTick(() => {
                const items = this.items();
                (items.find((item) => item.classList.contains('active')) || items[0])?.focus();
            });
        },
        close(focusTrigger = false) {
            if (!this.open) return;
            this.open = false;
            document.removeEventListener('pointerdown', this.onOutside, true);
            if (focusTrigger) this.$nextTick(() => this.$refs.trigger?.focus());
        },
        onOutside(event) {
            if (!this.$el.contains(event.target)) this.close();
        },
        items() {
            return Array.from(this.$refs.menu?.querySelectorAll('[role^="menuitem"]') || []);
        },
        onKeydown(event) {
            if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                this.close(true);
                return;
            }
            if (event.key === 'Tab') {
                this.close();
                return;
            }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            event.preventDefault();
            const items = this.items();
            const index = items.indexOf(document.activeElement);
            const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
        },
        choose(option) {
            if (this.isChoice) this.$emit('update:modelValue', option.value);
            this.$emit('select', option.value);
            this.close(true);
        },
    },
    template: `
        <span class="menu-wrap" @keydown="onKeydown">
            <button
                ref="trigger"
                type="button"
                class="control-btn menu-trigger"
                :class="{ active: open }"
                aria-haspopup="menu"
                :aria-expanded="open"
                :aria-label="ariaLabel || undefined"
                @click="toggle"
            >
                <svg v-if="icon" class="control-icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" :d="icon"/></svg>
                <span class="menu-trigger-label">{{ label }}</span>
                <svg class="menu-chevron" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7 10l5 5 5-5z"/></svg>
            </button>
            <div v-if="open" ref="menu" class="attribute-dropdown menu-dropdown" :class="'align-' + align" role="menu" :aria-label="ariaLabel || label">
                <button
                    v-for="option in options"
                    :key="String(option.value)"
                    type="button"
                    class="dropdown-item"
                    :class="{ active: isChoice && option.value === modelValue }"
                    :role="isChoice ? 'menuitemradio' : 'menuitem'"
                    :aria-checked="isChoice ? String(option.value === modelValue) : undefined"
                    @click="choose(option)"
                >
                    <span class="dropdown-item-label">{{ option.label }}</span>
                    <span v-if="option.hint" class="dropdown-item-hint">{{ option.hint }}</span>
                </button>
            </div>
        </span>
    `,
};
