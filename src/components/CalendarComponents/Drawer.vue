<template>
  <div class="drawer-overlay" @mousedown.self="backdropPressed = true" @click.self="onBackdropClick">
    <!-- A side sheet with the same keyboard and focus rules as GenericModal (T-037, src/dialog.js) -->
    <div
      ref="sheet"
      class="drawer-sheet"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      data-testid="list-drawer"
      @keydown="dialog.onKeydown"
    >
      <div class="drawer-header">
        <span :id="titleId" class="drawer-title">{{ listTitle || 'List Settings' }}</span>
        <BaseButton variant="ghost" class="drawer-close-btn" aria-label="Close" @click="closeDrawer">
          <font-awesome-icon icon="xmark" aria-hidden="true" />
        </BaseButton>
      </div>
      <div class="drawer-body">
        <div class="drawer-section">
          <label class="drawer-label">Event Color</label>
          <ColorPicker v-model="localColor" />
        </div>
        <BaseButton variant="primary" class="drawer-save-btn" @click="saveChanges">Save</BaseButton>
      </div>
    </div>
  </div>
</template>

<script>
import BaseButton from '../GeneralComponents/BaseButton.vue';
import ColorPicker from '../SettingsComponents/ColorPicker.vue';
import { createDialog } from '@/dialog';
import { DEFAULT_ITEM_COLOR } from '@/theme';

let nextId = 0;

export default {
  name: 'CalendarDrawer',
  components: { BaseButton, ColorPicker },
  props: {
    event: {
      type: Object,
      required: true,
    },
    listTitle: {
      type: String,
      default: '',
    },
    color: {
      type: String,
      default: DEFAULT_ITEM_COLOR,
    },
  },
  emits: ['close', 'update-list-color'],
  data() {
    nextId += 1;
    return {
      localColor: this.color,
      titleId: `drawer-title-${nextId}`,
      backdropPressed: false,
      dialog: createDialog({ onEscape: () => this.closeDrawer() }),
    };
  },
  mounted() {
    this.dialog.open(this.$refs.sheet);
  },
  beforeUnmount() {
    this.dialog.close();
  },
  methods: {
    closeDrawer() {
      this.$emit('close');
    },
    onBackdropClick() {
      const pressed = this.backdropPressed;
      this.backdropPressed = false;
      if (pressed) this.closeDrawer();
    },
    emitColor() {
      this.$emit('update-list-color', this.localColor);
    },
    saveChanges() {
      this.emitColor();
      this.closeDrawer();
    },
  },
  watch: {
    color(newVal) {
      this.localColor = newVal;
    },
  },
};
</script>

<style scoped>
.drawer-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.25);
  z-index: 3000;
  display: flex;
  justify-content: flex-end;
  align-items: stretch;
}

.drawer-sheet {
  background: var(--primaryColor);
  width: 22rem;
  max-width: 100vw;
  height: 100%;
  box-shadow: -2px 0 16px rgba(0,0,0,0.15);
  display: flex;
  flex-direction: column;
  padding: 1.5rem 1rem;
  border-top-left-radius: 1rem;
  border-bottom-left-radius: 1rem;
}

.drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 1rem;
}

.drawer-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--accentColor);
}

.drawer-header .drawer-close-btn {
  width: 2.5rem;
  height: 2.5rem;
  min-height: 2.5rem;
  padding: 0;
  border-radius: 50%;
  font-size: 1.25rem;
}

.drawer-sheet:focus {
  outline: none;
}

.drawer-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.drawer-section {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.drawer-label {
  font-size: 0.875rem;
  color: var(--accentColor);
}
.drawer-body .drawer-save-btn {
  align-self: flex-start;
}
</style>