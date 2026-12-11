// Per-task reschedule button + popover (shares state with the root app via `$root`).
export const taskRescheduleControl = {
    props: {
        taskUuid: { type: String, required: true },
        taskDescription: { type: String, default: '' },
        disabled: { type: Boolean, default: false },
    },
    data() {
        return {
            popoverStyle: {},
        };
    },
    computed: {
        root() {
            return this.$root;
        },
        triggerLabel() {
            return this.taskDescription ? `Reschedule task: ${this.taskDescription}` : 'Reschedule task';
        },
        isOpen() {
            return this.root.reschedule.open
                && !this.root.reschedule.multiSelect
                && this.root.reschedule.taskUuid === this.taskUuid;
        },
    },
    watch: {
        isOpen(open) {
            if (!open) return this.stopPositionTracking();
            this.startPositionTracking();
            this.$nextTick(() => this.updatePopoverPosition());
        },
    },
    beforeUnmount() {
        this.stopPositionTracking();
    },
    methods: {
        startPositionTracking() {
            window.addEventListener('resize', this.updatePopoverPosition);
            window.addEventListener('scroll', this.updatePopoverPosition, true);
        },
        stopPositionTracking() {
            window.removeEventListener('resize', this.updatePopoverPosition);
            window.removeEventListener('scroll', this.updatePopoverPosition, true);
        },
        toggle() {
            this.root.toggleReschedule(this.taskUuid);
            this.$nextTick(() => this.updatePopoverPosition());
        },
        updatePopoverPosition() {
            if (!this.isOpen || !this.$refs.trigger) return;

            const rect = this.$refs.trigger.getBoundingClientRect();
            const width = 260;
            const gutter = 8;
            const maxLeft = Math.max(gutter, window.innerWidth - width - gutter);
            const left = Math.max(gutter, Math.min(rect.right - width, maxLeft));

            this.popoverStyle = {
                top: `${Math.max(gutter, rect.bottom + gutter)}px`,
                left: `${left}px`,
            };
        },
    },
    template: `
        <div class="reschedule">
            <button
                ref="trigger"
                class="icon-btn small"
                type="button"
                title="Reschedule task"
                :aria-label="triggerLabel"
                :aria-expanded="isOpen"
                @click.stop="toggle"
                :disabled="disabled"
            >
                <svg class="svg-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="currentColor" d="M7 11h2v2H7v-2zm14-7v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h1V0h2v2h8V0h2v2h1a2 2 0 0 1 2 2zm-2 6H5v10h14V10z"/>
                </svg>
            </button>
            <Teleport to="body">
                <div v-if="isOpen" class="reschedule-pop reschedule-pop-teleported" :style="popoverStyle" @click.stop>
                    <div class="reschedule-header-row">
                        <div class="reschedule-title">Date</div>
                        <button class="btn small" type="button" @click="root.reschedule.showFieldPicker = !root.reschedule.showFieldPicker">{{ root.rescheduleFieldLabelForClear() }}</button>
                    </div>
                    <div v-if="root.reschedule.showFieldPicker" class="settings-multi-chip">
                        <label class="settings-chip" :class="{ active: root.isRescheduleFieldSelected('due', { preferReschedule: true }) }"><input type="checkbox" :checked="root.isRescheduleFieldSelected('due', { preferReschedule: true })" @change="root.toggleRescheduleField('due', { preferReschedule: true })"><span>due</span></label>
                        <label class="settings-chip" :class="{ active: root.isRescheduleFieldSelected('scheduled', { preferReschedule: true }) }"><input type="checkbox" :checked="root.isRescheduleFieldSelected('scheduled', { preferReschedule: true })" @change="root.toggleRescheduleField('scheduled', { preferReschedule: true })"><span>scheduled</span></label>
                        <label class="settings-chip" :class="{ active: root.isRescheduleFieldSelected('wait', { preferReschedule: true }) }"><input type="checkbox" :checked="root.isRescheduleFieldSelected('wait', { preferReschedule: true })" @change="root.toggleRescheduleField('wait', { preferReschedule: true })"><span>wait</span></label>
                        <label class="settings-chip" :class="{ active: root.isRescheduleFieldSelected('until', { preferReschedule: true }) }"><input type="checkbox" :checked="root.isRescheduleFieldSelected('until', { preferReschedule: true })" @change="root.toggleRescheduleField('until', { preferReschedule: true })"><span>until</span></label>
                    </div>
                    <div class="reschedule-toolbar">
                        <button class="schedule-btn" type="button" title="Today" aria-label="Today" @click="root.applyReschedulePreset(taskUuid, 'today')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="M4.93 4.93l1.41 1.41"></path><path d="M17.66 17.66l1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="M4.93 19.07l1.41-1.41"></path><path d="M17.66 6.34l1.41-1.41"></path></svg></button>
                        <button class="schedule-btn" type="button" title="Tomorrow" aria-label="Tomorrow" @click="root.applyReschedulePreset(taskUuid, 'tomorrow')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 8v-2"></path><path d="M7.5 9.5l-1.5-1.5"></path><path d="M16.5 9.5l1.5-1.5"></path><path d="M9 6h6"></path></svg></button>
                        <button class="schedule-btn" type="button" title="Next week" aria-label="Next week" @click="root.applyReschedulePreset(taskUuid, 'sonw')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v2"></path><path d="M17 3v2"></path><path d="M4 7h16"></path><path d="M5 5h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"></path><path d="M14 11h4"></path><path d="M14 11v4"></path></svg></button>
                        <label class="schedule-btn schedule-date-btn" title="Calendar"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v2"></path><path d="M17 3v2"></path><path d="M4 7h16"></path><path d="M5 5h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"></path><path d="M8 11h.01"></path><path d="M12 11h.01"></path><path d="M16 11h.01"></path><path d="M8 15h.01"></path><path d="M12 15h.01"></path><path d="M16 15h.01"></path></svg><input type="date" class="reschedule-calendar-input" aria-label="Calendar" :value="root.reschedule.custom" @change="root.reschedule.custom = $event.target.value"></label>
                        <button class="schedule-btn danger" type="button" title="Clear" aria-label="Clear" @click="root.clearRescheduleField(taskUuid)" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18"></path><path d="M6 6l12 12"></path></svg></button>
                    </div>
                    <div class="reschedule-custom">
                        <input type="text" class="text-input compact" v-model="root.reschedule.custom" :aria-label="root.rescheduleFieldName() + ' value'" :placeholder="root.rescheduleFieldName() + ' value (e.g. 2025-01-03, eom)'" autocomplete="off" @keydown.enter.prevent="root.applyRescheduleCustom(taskUuid)">
                        <button class="schedule-btn primary" type="button" title="Set" aria-label="Set" @click="root.applyRescheduleCustom(taskUuid)" :disabled="!root.reschedule.custom || disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"></path></svg></button>
                    </div>
                </div>
            </Teleport>
        </div>
    `,
};
