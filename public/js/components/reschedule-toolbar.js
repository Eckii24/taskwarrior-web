// Date quick picks (Today, Tomorrow, Next week, Calendar, Clear) shared by the
// list reschedule popovers and the modal date fields.
export const rescheduleToolbar = {
    props: {
        calendarValue: { type: String, default: '' },
        disabled: { type: Boolean, default: false },
    },
    emits: ['preset', 'calendar', 'clear'],
    computed: {
        // <input type="date"> only accepts YYYY-MM-DD; ignore other values (e.g. "eom").
        dateInputValue() {
            const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(this.calendarValue || ''));
            return match ? match[1] : '';
        },
    },
    template: `
        <div class="reschedule-toolbar">
            <button class="schedule-btn" type="button" title="Today" aria-label="Today" @click="$emit('preset', 'today')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2"></path><path d="M12 20v2"></path><path d="M4.93 4.93l1.41 1.41"></path><path d="M17.66 17.66l1.41 1.41"></path><path d="M2 12h2"></path><path d="M20 12h2"></path><path d="M4.93 19.07l1.41-1.41"></path><path d="M17.66 6.34l1.41-1.41"></path></svg></button>
            <button class="schedule-btn" type="button" title="Tomorrow" aria-label="Tomorrow" @click="$emit('preset', 'tomorrow')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18h18"></path><path d="M7 18a5 5 0 0 1 10 0"></path><path d="M12 8v-2"></path><path d="M7.5 9.5l-1.5-1.5"></path><path d="M16.5 9.5l1.5-1.5"></path><path d="M9 6h6"></path></svg></button>
            <button class="schedule-btn" type="button" title="Next week" aria-label="Next week" @click="$emit('preset', 'sonw')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v2"></path><path d="M17 3v2"></path><path d="M4 7h16"></path><path d="M5 5h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"></path><path d="M14 11h4"></path><path d="M14 11v4"></path></svg></button>
            <label class="schedule-btn schedule-date-btn" title="Calendar"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v2"></path><path d="M17 3v2"></path><path d="M4 7h16"></path><path d="M5 5h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"></path><path d="M8 11h.01"></path><path d="M12 11h.01"></path><path d="M16 11h.01"></path><path d="M8 15h.01"></path><path d="M12 15h.01"></path><path d="M16 15h.01"></path></svg><input type="date" class="reschedule-calendar-input" aria-label="Calendar" :value="dateInputValue" :disabled="disabled" @change="$emit('calendar', $event.target.value)"></label>
            <button class="schedule-btn danger" type="button" title="Clear" aria-label="Clear" @click="$emit('clear')" :disabled="disabled"><svg class="svg-icon schedule-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6L6 18"></path><path d="M6 6l12 12"></path></svg></button>
        </div>
    `,
};
