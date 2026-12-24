<template>
  <!-- The one modal shell (T-037): role="dialog", Escape / backdrop close, focus moved in, trapped
       and given back. See src/components/UI.md → GenericModal. -->
  <div
    v-if="isOpen"
    class="modal-overlay"
    @mousedown.self="backdropPressed = true"
    @click.self="onBackdropClick"
  >
    <div
      ref="dialog"
      class="modal-content"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="$slots.header ? titleId : null"
      :aria-label="$slots.header ? null : label"
      tabindex="-1"
      data-testid="modal"
      @keydown="dialog.onKeydown"
    >
      <div class="modal-header">
        <BaseButton
          variant="ghost"
          class="close-button"
          aria-label="Close"
          data-testid="modal-close"
          @click="$emit('close')"
        >
          <font-awesome-icon icon="xmark" aria-hidden="true" />
        </BaseButton>
        <div :id="titleId" class="modal-title-slot">
          <slot name="header"></slot>
        </div>
      </div>

      <div class="modal-body">
        <slot name="body"></slot>
      </div>

      <div v-if="$slots.footer" class="modal-footer">
        <slot name="footer"></slot>
      </div>
    </div>
  </div>
</template>

<script>
import BaseButton from './BaseButton.vue';
import { createDialog } from '@/dialog';

let nextId = 0;

export default {
  name: 'GenericModal',
  components: { BaseButton },
  props: {
    isOpen: Boolean,
    // a backdrop click doesn't close it (forms you'd lose work in); Escape and × still do
    persistent: { type: Boolean, default: false },
    // accessible name when there is no header slot
    label: { type: String, default: 'Dialog' },
  },
  emits: ['close'],
  data() {
    nextId += 1;
    return {
      titleId: `modal-title-${nextId}`,
      backdropPressed: false,
      dialog: createDialog({ onEscape: () => this.$emit('close') }),
    };
  },
  watch: {
    isOpen: {
      immediate: true,
      handler(open) {
        if (open) this.$nextTick(() => this.dialog.open(this.$refs.dialog));
        else this.dialog.close();
      },
    },
  },
  beforeUnmount() {
    this.dialog.close();
  },
  methods: {
    onBackdropClick() {
      // only a press that started on the backdrop: dragging out of a text field mustn't close it
      const pressed = this.backdropPressed;
      this.backdropPressed = false;
      if (pressed && !this.persistent) this.$emit('close');
    },
  },
};
</script>


<style scoped>
.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.modal-content:focus {
  outline: none;
}

.modal-content {
  background-color: var(--primaryColor);
  border-radius: 0.5rem;
  box-shadow: 0 0.25rem 0.75rem rgba(0, 0, 0, 0.15);
  max-width: 90%;
  max-height: 90%;
  position: relative;
  /* T-030: header and footer stay put and the body scrolls, so a tall form (habit modal on a phone,
     or with the keyboard open) keeps Save / Cancel in view */
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 1.25rem 1.5rem;
  border-bottom: 0.0625rem solid var(--secondaryColor);
  background-color: var(--secondaryColor);
  border-radius: 0.5rem 0.5rem 0 0;
  flex-shrink: 0;
}

.modal-title {
  font-size: 1.25rem;
  font-weight: 600;
  color: var(--accentColor);
  margin: 0;
}

.modal-header .close-button {
  width: 2.5rem;
  height: 2.5rem;
  min-height: 2.5rem;
  padding: 0;
  border-radius: 50%;
  font-size: 1.25rem;
  flex-shrink: 0;
}

.modal-title-slot {
  flex: 1;
  min-width: 0;
}

.modal-body {
  padding: 1.5rem;
  color: var(--accentColor);
  line-height: 1.6;
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
}

.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem 1.5rem;
  border-top: 0.0625rem solid var(--secondaryColor);
  background-color: var(--secondaryColor);
  border-radius: 0 0 0.5rem 0.5rem;
  flex-shrink: 0;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>