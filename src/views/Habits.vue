//Habits.Vue
//Button colors #383444
// Any special oractive in color gets this blue #0000dc
// Text on a white background gets this #b1b1b1
//Text on black background is white
// Most things are black, aka #000000
<template>
  <div class="habits-page">
    <div class="top-row">
      Streaks
    </div>

    <p v-if="error" class="habits-error" role="alert" data-testid="habits-error">{{ error }}</p>

    <div v-if="loadFailed" class="habits-load-error" data-testid="habits-load-error">
      <p>Couldn't load your habits.</p>
      <button type="button" class="habits-button" data-testid="habits-retry" :disabled="loading" @click="fetchStreaks">
        Retry
      </button>
    </div>

    <div v-else-if="loading" class="habits-loading" role="status" data-testid="habits-loading">Loading habits…</div>

    <div v-else class="habit-grid">
      <Habit v-for="habit in habits" :key="habit.id" :habit="habit" @check-in="checkIn" @edit="openHabitModal" />

      <!-- Add button as a tile -->
      <div class="add-card" data-testid="habit-add" @click="createNewHabit">
        <AddButton />
      </div>
    </div>

    <HabitModal :isOpen="showHabitModal" :habit="selectedHabit" :saving="saving" :error="modalError"
      @update="saveHabit" @delete="deleteHabit" @close="closeHabitModal" />
  </div>
</template>


<script>
import Habit from "@/components/HabitComponents/Habit.vue";
import AddButton from "@/components/HabitComponents/AddButton.vue";
import HabitModal from "@/components/HabitComponents/HabitModal.vue";
import { getStreaks, updateStreak, incrementStreak, deleteStreak } from '../api.js';
import {
  ALL_DAYS, fromApi, toApi, canCheckIn, checkedIn, withResets, demoHabits,
  loadLocalHabits, saveLocalHabits, nextLocalId,
} from "@/streaks";

// T-036. Logged in: habits come from /streaks (the server picks ids, checks ownership and resets
// broken streaks); every change is awaited and rolled back with a visible error if it fails.
// Logged out: habits live in localStorage('streaks'); the demo habits show only when nothing is stored.
export default {
  name: "HabitsPage",
  components: {
    Habit,
    AddButton,
    HabitModal,
  },
  data() {
    return {
      habits: [],
      loading: true,
      loadFailed: false,
      error: "",
      showHabitModal: false,
      selectedHabit: null,
      saving: false,
      modalError: "",
    };
  },
  computed: {
    loggedIn() {
      return !!this.$store.state.isAuthenticated;
    },
  },
  async created() {
    await this.fetchStreaks();
  },
  methods: {
    async fetchStreaks() {
      this.loading = true;
      this.loadFailed = false;
      this.error = "";
      try {
        await this.$store.dispatch('checkAuth');
      } catch {
        // checkAuth keeps the stored user when offline; decide below from the store
      }
      if (this.loggedIn) {
        try {
          const response = await getStreaks();
          const rows = Array.isArray(response?.data) ? response.data : [];
          this.habits = rows.map(fromApi);
        } catch (err) {
          console.warn("Error fetching streaks:", err?.message || err);
          this.habits = [];
          this.loadFailed = true; // never show demo habits to a logged-in user
        }
      } else {
        const stored = loadLocalHabits();
        this.habits = stored ? withResets(stored) : demoHabits();
      }
      this.loading = false;
    },

    persistLocal() {
      if (!this.loggedIn) saveLocalHabits(this.habits);
    },

    replaceHabit(habit) {
      const index = this.habits.findIndex((h) => h.id === habit.id);
      if (index !== -1) this.habits.splice(index, 1, habit);
    },

    async checkIn(habit) {
      const current = this.habits.find((h) => h.id === habit.id);
      if (!current || !canCheckIn(current)) return;
      const previous = { ...current };
      this.error = "";
      this.replaceHabit(checkedIn(current)); // optimistic

      if (!this.loggedIn) {
        this.persistLocal();
        return;
      }
      try {
        const result = await incrementStreak(current.id);
        if (result?.success) {
          if (result.data) this.replaceHabit(fromApi(result.data));
        } else if (result?.data) {
          this.replaceHabit(fromApi(result.data)); // already counted today: show the server's values
        } else {
          this.replaceHabit(previous);
        }
      } catch (err) {
        console.warn("Error saving check-in:", err?.message || err);
        this.replaceHabit(previous);
        this.error = `Couldn't save your check-in for "${previous.title}". Please try again.`;
      }
    },

    openHabitModal(habit) {
      this.selectedHabit = { ...habit };
      this.modalError = "";
      this.showHabitModal = true;
    },
    closeHabitModal() {
      if (this.saving) return;
      this.showHabitModal = false;
      this.modalError = "";
    },
    createNewHabit() {
      this.openHabitModal({
        id: null,
        title: "",
        notes: "",
        goal: 1,
        tag: "",
        currentStreak: 0,
        highestStreak: 0,
        days: ALL_DAYS,
        lastUpdated: null,
        color: "#00BFFF",
      });
    },

    async saveHabit(edited) {
      this.modalError = "";
      if (!this.loggedIn) {
        if (edited.id == null) {
          this.habits.push(fromApi({ ...edited, id: nextLocalId(this.habits) }));
        } else {
          const existing = this.habits.find((h) => h.id === edited.id) || {};
          this.replaceHabit(fromApi({ ...existing, ...edited, currentStreak: existing.currentStreak, highestStreak: existing.highestStreak, lastUpdated: existing.lastUpdated }));
        }
        this.persistLocal();
        this.showHabitModal = false;
        return;
      }

      this.saving = true;
      try {
        const result = await updateStreak(toApi(edited));
        if (!result?.success || !result.data) throw new Error(result?.message || 'Save failed');
        const saved = fromApi(result.data);
        if (edited.id == null) this.habits.push(saved);
        else this.replaceHabit(saved);
        this.showHabitModal = false;
      } catch (err) {
        console.warn("Error saving habit:", err?.message || err);
        this.modalError = err?.response?.status === 404
          ? "This habit no longer exists. Reload the page."
          : "Couldn't save the habit. Please try again.";
      } finally {
        this.saving = false;
      }
    },

    async deleteHabit(habitId) {
      this.modalError = "";
      const remove = () => {
        this.habits = this.habits.filter((h) => h.id !== habitId);
        this.persistLocal();
        this.showHabitModal = false;
      };
      if (!this.loggedIn) {
        remove();
        return;
      }
      this.saving = true;
      try {
        await deleteStreak(habitId);
        remove();
      } catch (err) {
        if (err?.response?.status === 404) {
          remove(); // already gone on the server
        } else {
          console.warn("Error deleting habit:", err?.message || err);
          this.modalError = "Couldn't delete the habit. Please try again.";
        }
      } finally {
        this.saving = false;
      }
    },
  },
};

</script>
<style scoped>
/* The page root scrolls (.app-content, T-040). */
.habits-page {
  background-color: var(--primaryColor);
  color: var(--accentColor);
}

.habit-grid {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem;
  background-color: var(--primaryColor);
}

.habit-grid>* {
  width: 100%;
  box-sizing: border-box;
}

.add-card {
  display: flex;
  align-items: center;
  justify-content: center;
  border: 0.125rem dashed var(--accentColor);
  border-radius: 1rem;
  padding: 1rem;
  min-height: 10rem;
  cursor: pointer;
  background-color: var(--secondaryColor);
  transition: background-color 0.2s ease;
  color: var(--accentColor);
}

.add-card:hover {
  background-color: var(--accentColor);
  color: var(--primaryColor);
}

.top-row {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  height: 10vh;
  padding: 0 1.25rem;
  color: var(--accentColor);
  background-color: var(--primaryColor);
  font-size: 1.5rem;
}
.habits-error {
  margin: 0 1rem;
  padding: 0.4rem 0.6rem;
  border-radius: 0.4rem;
  background: color-mix(in srgb, var(--color-danger) 20%, transparent);
  border: 1px solid var(--color-danger);
  font-size: 0.85rem;
}

.habits-load-error,
.habits-loading {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.75rem;
  padding: 2rem 1rem;
}

.habits-button {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
  border: 1px solid var(--secondaryColor);
  border-radius: 0.4rem;
  padding: 0.4rem 0.8rem;
  cursor: pointer;
  font: inherit;
}

.habits-button:hover {
  border-color: var(--accentColor);
}

.habits-button:disabled {
  opacity: 0.6;
  cursor: default;
}
</style>
