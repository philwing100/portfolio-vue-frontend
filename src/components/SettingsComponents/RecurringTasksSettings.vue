<template>
  <section class="recurring-settings" data-testid="recurring-settings">
    <div class="recurring-header">
      <h1>Recurring tasks</h1>
      <BaseButton variant="primary" v-if="!form" data-testid="rt-new" @click="startNew">+ New recurring task</BaseButton>
    </div>
    <p class="rt-hint">
      Recurring tasks are added to the matching day's list on the dashboard when you open that day
      (today and future days). Changing or deleting a rule only affects days that haven't been created yet.
    </p>

    <!-- Editor -->
    <form v-if="form" class="rt-form" data-testid="rt-form" @submit.prevent="save">
      <label class="rt-field wide">
        <span>Task</span>
        <input v-model="form.text" type="text" placeholder="e.g. Morning workout" data-testid="rt-text" />
      </label>

      <label class="rt-field">
        <span>List</span>
        <input v-model="form.listTitle" type="text" list="rt-list-titles" data-testid="rt-list" />
        <datalist id="rt-list-titles">
          <option v-for="title in knownListTitles" :key="title" :value="title" />
        </datalist>
      </label>

      <label class="rt-field narrow">
        <span>Colour</span>
        <input v-model="form.color" type="color" data-testid="rt-color" />
      </label>

      <label class="rt-field">
        <span>Start time</span>
        <input v-model="form.time24" type="time" data-testid="rt-time" />
      </label>

      <label class="rt-field">
        <span>Duration (min)</span>
        <input v-model.number="form.durationMinutes" type="number" min="5" step="5" data-testid="rt-duration" />
      </label>

      <label class="rt-field">
        <span>Repeats</span>
        <select v-model="form.type" data-testid="rt-type">
          <option value="daily">Every day</option>
          <option value="weekly">Weekly on chosen days</option>
          <option value="interval">Every N days</option>
          <option value="monthly">Monthly on a day</option>
        </select>
      </label>

      <div v-if="form.type === 'weekly'" class="rt-field wide" data-testid="rt-days">
        <span>On</span>
        <DaysOfTheWeek v-model="form.days" />
      </div>
      <label v-if="form.type === 'interval'" class="rt-field">
        <span>Every … days</span>
        <input v-model.number="form.intervalDays" type="number" min="1" data-testid="rt-interval" />
      </label>
      <label v-if="form.type === 'monthly'" class="rt-field">
        <span>Day of month</span>
        <input v-model.number="form.dayOfMonth" type="number" min="1" max="31" data-testid="rt-day-of-month" />
      </label>

      <label class="rt-field">
        <span>Starts</span>
        <input v-model="form.startDate" type="date" data-testid="rt-start" />
      </label>
      <label class="rt-field">
        <span>Ends (optional)</span>
        <input v-model="form.endDate" type="date" data-testid="rt-end" />
      </label>

      <label class="rt-check">
        <input v-model="form.active" type="checkbox" data-testid="rt-active" />
        Active
      </label>

      <ul v-if="errors.length" class="rt-errors" data-testid="rt-errors">
        <li v-for="e in errors" :key="e">{{ e }}</li>
      </ul>

      <div class="rt-actions">
        <BaseButton variant="primary" type="submit" data-testid="rt-save">Save</BaseButton>
        <BaseButton variant="secondary" data-testid="rt-cancel" @click="cancel">Cancel</BaseButton>
      </div>
    </form>

    <!-- Rules -->
    <ul class="rt-list" data-testid="rt-list-items">
      <li v-if="!rules.length" class="rt-empty">No recurring tasks yet.</li>
      <li
        v-for="rule in rules"
        :key="rule.id"
        class="rt-rule"
        :class="{ paused: rule.active === false }"
        data-testid="rt-rule"
        :data-rule-text="rule.text"
      >
        <span class="rt-dot" :style="{ backgroundColor: rule.color || defaultItemColor }"></span>
        <div class="rt-rule-main">
          <div class="rt-rule-text">{{ rule.text }} <span v-if="rule.active === false" class="rt-badge">paused</span></div>
          <div class="rt-rule-desc" data-testid="rt-rule-desc">
            {{ describe(rule) }} · {{ rule.listTitle }} · from {{ rule.startDate }}<template v-if="rule.endDate"> to {{ rule.endDate }}</template>
          </div>
          <div class="rt-rule-stats" data-testid="rt-rule-stats">{{ describeStats(stats[rule.id]) }}</div>
        </div>
        <div class="rt-rule-actions">
          <BaseButton variant="secondary" data-testid="rt-edit" @click="edit(rule)">Edit</BaseButton>
          <BaseButton variant="secondary" data-testid="rt-toggle" @click="toggleActive(rule)">
            {{ rule.active === false ? 'Resume' : 'Pause' }}
          </BaseButton>
          <BaseButton variant="danger" data-testid="rt-delete" @click="remove(rule)">Delete</BaseButton>
        </div>
      </li>
    </ul>
  </section>
</template>

<script>
import DaysOfTheWeek from '@/components/GeneralComponents/DaysOfTheWeek.vue';
import { getTodayDate } from '@/date.js';
import { loadRules, upsertRule, removeRule, restoreRule, describeRule, describeStats, validateRule, weekdayBit } from '@/recurring.js';
import { showToast, dismissToast } from '@/toast.js';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import { DEFAULT_ITEM_COLOR } from '@/theme';

const to24 = (t) => {
  const m = /^(\d{1,2}):(\d{2})(am|pm)$/i.exec(t || '');
  if (!m) return '';
  let h = parseInt(m[1], 10) % 12;
  if (m[3].toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};
const to12 = (t) => {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '');
  if (!m) return '';
  const h = parseInt(m[1], 10);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]}${h >= 12 ? 'pm' : 'am'}`;
};

export default {
  name: 'RecurringTasksSettings',
  components: { BaseButton, DaysOfTheWeek },
  data() {
    return { defaultItemColor: DEFAULT_ITEM_COLOR, rules: [], stats: {}, form: null, errors: [], undoToastIds: [], left: false };
  },
  computed: {
    isAuth() {
      return !!this.$store.state.isAuthenticated;
    },
    knownListTitles() {
      const titles = new Set(['Daily List']);
      try {
        const today = JSON.parse(localStorage.getItem(`dashboard-list-object:${getTodayDate()}`) || 'null');
        (today?.lists || []).forEach((l) => l.title && titles.add(l.title));
      } catch (e) { /* ignore */ }
      this.rules.forEach((r) => r.listTitle && titles.add(r.listTitle));
      return [...titles];
    },
  },
  watch: {
    // T-053: the command menu's "New recurring task" opens /settings?new=recurring
    '$route.query.new': {
      immediate: true,
      handler(value) {
        if (value === 'recurring') this.startNewFromRoute();
      },
    },
  },
  async created() {
    await this.refresh();
  },
  // T-034: leaving the page before pressing Undo lets the delete stand
  unmounted() {
    this.left = true;
    [...this.undoToastIds].forEach((id) => dismissToast(id));
    this.undoToastIds = [];
  },
  methods: {
    async refresh() {
      this.show(await loadRules(this.isAuth));
    },
    show(state) {
      this.rules = state.rules;
      this.stats = state.stats || {};
    },
    describe(rule) {
      return describeRule(rule);
    },
    describeStats(stats) {
      return describeStats(stats);
    },
    startNewFromRoute() {
      if (!this.form) this.startNew();
      const query = { ...this.$route.query };
      delete query.new;
      this.$router.replace({ query, hash: this.$route.hash });
      this.$nextTick(() => {
        const field = this.$el && this.$el.querySelector && this.$el.querySelector('[data-testid="rt-text"]');
        if (!field) return;
        field.scrollIntoView({ block: 'center' });
        field.focus({ preventScroll: true });
      });
    },
    startNew() {
      const today = getTodayDate();
      this.errors = [];
      this.form = {
        id: null, text: '', listTitle: 'Daily List', color: DEFAULT_ITEM_COLOR,
        time24: '09:00', durationMinutes: 30,
        type: 'daily', days: weekdayBit(today), intervalDays: 2, dayOfMonth: Number(today.slice(8)),
        startDate: today, endDate: '', active: true, createdAt: null,
      };
    },
    edit(rule) {
      this.errors = [];
      this.form = { ...rule, time24: to24(rule.startTime), endDate: rule.endDate || '' };
    },
    cancel() {
      this.form = null;
      this.errors = [];
    },
    async save() {
      const { time24, ...rest } = this.form;
      const rule = {
        ...rest,
        text: (rest.text || '').trim(),
        listTitle: (rest.listTitle || '').trim() || 'Daily List',
        startTime: to12(time24),
        endDate: rest.endDate || null,
        days: Number(rest.days) || 0,
        intervalDays: Number(rest.intervalDays) || 1,
        dayOfMonth: Number(rest.dayOfMonth) || 1,
        durationMinutes: Number(rest.durationMinutes) || 30,
      };
      if (!rule.id) delete rule.id;
      this.errors = validateRule(rule);
      if (this.errors.length) return;
      const { state } = await upsertRule(rule, this.isAuth);
      this.show(state);
      this.form = null;
    },
    async toggleActive(rule) {
      const { state } = await upsertRule({ ...rule, active: rule.active === false }, this.isAuth);
      this.show(state);
    },
    async remove(rule) {
      const { state, removed } = await removeRule(rule.id, this.isAuth);
      this.show(state);
      if (this.form && this.form.id === rule.id) this.form = null;
      if (removed && !this.left) this.offerUndo(removed);
    },
    // T-034: "Recurring task deleted · Undo" puts the rule back with its id, place and stats
    offerUndo(removed) {
      const id = showToast({
        message: 'Recurring task deleted',
        actionLabel: 'Undo',
        onAction: () => this.undoRemove(removed),
        onClose: () => { this.undoToastIds = this.undoToastIds.filter((x) => x !== id); },
      });
      this.undoToastIds.push(id);
    },
    async undoRemove(removed) {
      if (this.left) return;
      const state = await restoreRule(removed, this.isAuth);
      if (!this.left) this.show(state);
    },
  },
};
</script>

<style scoped>
.recurring-settings {
  color: var(--accentColor);
  padding: 1rem 1.5rem 2rem;
  max-width: 60rem;
}
.recurring-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
}
.recurring-header h1 { margin: 0; }
.rt-hint { opacity: 0.75; font-size: 0.9rem; }
.rt-form {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  align-items: flex-end;
  border: 1px solid var(--secondaryColor);
  border-radius: 0.6rem;
  padding: 1rem;
  margin-bottom: 1rem;
}
.rt-field {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.85rem;
  flex: 1 1 10rem;
}
.rt-field.wide { flex-basis: 100%; }
.rt-field.narrow { flex: 0 0 4rem; }
.rt-field input,
.rt-field select {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid transparent;
  border-radius: 0.35rem;
  padding: 0.45rem 0.5rem;
  font: inherit;
  color-scheme: dark;
}
.rt-field input[type="color"] { padding: 0.1rem; height: 2.25rem; }
.rt-check { display: flex; align-items: center; gap: 0.4rem; }
/* Phones (T-028): the whole row is the tap target */
@media (max-width: 768px) {
  .rt-check { min-height: var(--tap-target-min); }
  .rt-check input { width: 1.25rem; height: 1.25rem; }
}
.rt-errors { flex-basis: 100%; margin: 0; padding-left: 1.1rem; color: var(--color-error-text); font-size: 0.85rem; }
.rt-actions { flex-basis: 100%; display: flex; gap: 0.5rem; }
.rt-list { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 0.5rem; }
.rt-empty { opacity: 0.7; }
.rt-rule {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  border: 1px solid var(--secondaryColor);
  border-radius: 0.5rem;
  padding: 0.6rem 0.75rem;
  flex-wrap: wrap;
}
.rt-rule.paused { opacity: 0.6; }
.rt-dot { width: 0.75rem; height: 0.75rem; border-radius: 50%; flex: 0 0 auto; }
.rt-rule-main { flex: 1 1 14rem; min-width: 0; }
.rt-rule-text { font-weight: 600; }
.rt-rule-desc { font-size: 0.82rem; opacity: 0.8; }
.rt-rule-stats { font-size: 0.78rem; opacity: 0.7; margin-top: 0.1rem; }
.rt-badge { font-size: 0.7rem; font-weight: 400; border: 1px solid currentColor; border-radius: 0.6rem; padding: 0 0.4rem; }
.rt-rule-actions { display: flex; gap: 0.4rem; }
</style>
