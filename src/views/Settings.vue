<template>
  <div class="settings-root">
    <h1>Select Site Themes</h1>
    <div class="ColorPickerContainer">
      <colorpicker
        class="colorpicker primary"
        label="Primary"
        v-model="tempColors.primary"
      />
      <colorpicker
        class="colorpicker secondary"
        label="Secondary"
        v-model="tempColors.secondary"
      />
      <colorpicker
        class="colorpicker accents"
        label="Accent"
        v-model="tempColors.accent"
      />
    </div>
    <div class="button-row">
      <BaseButton variant="primary" data-testid="settings-save" @click="saveColors">Save</BaseButton>
      <BaseButton variant="secondary" data-testid="settings-revert" @click="revertColors">Revert</BaseButton>
    </div>
    <RecurringTasksSettings />
    <GoogleCalendarSettings />
    <DataSettings @restored="onRestored" />
    <TestingSettings />
  </div>
</template>

<script>
import colorpicker from '@/components/SettingsComponents/ColorPicker.vue';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';
import RecurringTasksSettings from '@/components/SettingsComponents/RecurringTasksSettings.vue';
import GoogleCalendarSettings from '@/components/SettingsComponents/GoogleCalendarSettings.vue';
import DataSettings from '@/components/SettingsComponents/DataSettings.vue';
import TestingSettings from '@/components/SettingsComponents/TestingSettings.vue';

export default {
  name: 'SettingsView',
  components: {
    colorpicker,
    BaseButton,
    RecurringTasksSettings,
    GoogleCalendarSettings,
    DataSettings,
    TestingSettings,
  },
  data() {
    return {
      initialColors: {
        primary: getComputedStyle(document.documentElement).getPropertyValue('--primaryColor').trim() || 'black',
        secondary: getComputedStyle(document.documentElement).getPropertyValue('--secondaryColor').trim() || '#343541',
        accent: getComputedStyle(document.documentElement).getPropertyValue('--accentColor').trim() || 'white',
      },
      tempColors: {
        primary: '',
        secondary: '',
        accent: '',
      },
    };
  },
  created() {
    // Load from localStorage if available, else use initial
    const saved = JSON.parse(localStorage.getItem('siteColors') || 'null');
    if (saved) {
      this.tempColors = { ...saved };
      this.initialColors = { ...saved };
    } else {
      this.tempColors = { ...this.initialColors };
    }
  },
  watch: {
    tempColors: {
      handler(newColors) {
        // Only apply colors to settings page, not global
        this.applyColorsToSettings(newColors);
      },
      deep: true,
    },
  },
  methods: {
    applyColorsToSettings(colors) {
      // Apply colors to settings page only (scoped styles or inline)
      // Example: could set style on root element of settings page
      this.$el.style.setProperty('--primaryColor', colors.primary);
      this.$el.style.setProperty('--secondaryColor', colors.secondary);
      this.$el.style.setProperty('--accentColor', colors.accent);
    },
    saveColors() {
      // Save to localStorage
      localStorage.setItem('siteColors', JSON.stringify(this.tempColors));
      // What Revert goes back to: the saved colours. Before T-038 Revert after a Save showed the
      // pre-save colours in the pickers while the page kept the saved ones.
      this.initialColors = { ...this.tempColors };
      // Apply globally
      document.documentElement.style.setProperty('--primaryColor', this.tempColors.primary);
      document.documentElement.style.setProperty('--secondaryColor', this.tempColors.secondary);
      document.documentElement.style.setProperty('--accentColor', this.tempColors.accent);
      // Skeleton for backend call
      this.sendColorsToBackend(this.tempColors);
    },
    // T-042: a restore that brought back siteColors applies them now, like Save would
    onRestored({ keys }) {
      if (!keys.includes('siteColors')) return;
      const saved = JSON.parse(localStorage.getItem('siteColors') || 'null');
      if (!saved) return;
      this.tempColors = { ...saved };
      this.initialColors = { ...saved };
      document.documentElement.style.setProperty('--primaryColor', saved.primary);
      document.documentElement.style.setProperty('--secondaryColor', saved.secondary);
      document.documentElement.style.setProperty('--accentColor', saved.accent);
    },
    revertColors() {
      this.tempColors = { ...this.initialColors };
    },
    sendColorsToBackend(colors) {
      // Skeleton: Replace with actual API call
      // Example:
      // fetch('/api/user/colors', {
      //   method: 'POST',
      //   headers: { 'Content-Type': 'application/json' },
      //   body: JSON.stringify(colors),
      // });
    },
  },
};
</script>

<style scoped>
.settings-root {
  background: var(--primaryColor);
  color: var(--accentColor); /* was --primaryColor: the "Select Site Themes" heading was invisible (T-024) */
  /* the page root is the scroll container (.app-content, T-040) */
}
.ColorPickerContainer {
  margin-left: 1rem;
  margin-top: 1rem;
  display: flex;
  flex-direction: row;
  padding: 1rem;
}
.colorpicker {
  margin: 1rem;
}
.button-row {
  display: flex;
  gap: 1rem;
  margin-top: 1.5rem;
}

/* Phones (T-028): the pickers stack and fill the width; Save / Revert follow right below */
@media (max-width: 768px) {
  .settings-root h1 {
    font-size: 1.5rem;
    margin: 1rem 1rem 0;
  }
  .ColorPickerContainer {
    flex-direction: column;
    gap: 1.25rem;
    margin: 0;
    padding: 1rem;
  }
  .colorpicker {
    margin: 0;
    width: 100%;
  }
  .button-row {
    margin: 0 1rem 1.5rem;
  }
}
</style>