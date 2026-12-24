<template>
  <!-- The one modal shell (T-037): role="dialog", Escape / backdrop close, focus moved in, trapped
       and given back. See src/components/UI.md → GenericModal. -->
  <div
    v-if="isOpen"
    class="modal-overlay"
    :class="{ 'modal-overlay--sheet': placement === 'sheet' }"
    :style="placement === 'sheet' ? { '--sheet-keyboard-inset': `${keyboardInset}px` } : null"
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
        <span v-if="placement === 'sheet'" class="modal-grab-bar" aria-hidden="true"></span>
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
    // 'center' (default) or 'sheet': docked to the bottom on phones (≤ 768 px), centred above (T-055)
    placement: { type: String, default: 'center', validator: (v) => ['center', 'sheet'].includes(v) },
    // CSS selector of the element to focus on open (default: the first focusable one, the ×)
    initialFocus: { type: String, default: '' },
  },
  emits: ['close'],
  data() {
    nextId += 1;
    return {
      titleId: `modal-title-${nextId}`,
      backdropPressed: false,
      keyboardInset: 0, // px of the screen the on-screen keyboard covers (sheet placement)
      dialog: createDialog({
        onEscape: () => this.$emit('close'),
        initialFocus: (root) => (this.initialFocus ? root.querySelector(this.initialFocus) : null),
      }),
    };
  },
  watch: {
    isOpen: {
      immediate: true,
      handler(open) {
        if (open) this.$nextTick(() => this.dialog.open(this.$refs.dialog));
        else this.dialog.close();
        this.watchKeyboard(open && this.placement === 'sheet');
      },
    },
  },
  beforeUnmount() {
    this.dialog.close();
    this.watchKeyboard(false);
  },
  methods: {
    /** Sheet: keep the footer above the on-screen keyboard (it shrinks the visual viewport only). */
    watchKeyboard(on) {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      if (!vv) return;
      if (on && !this.onViewport) {
        this.onViewport = () => {
          this.keyboardInset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        };
        vv.addEventListener('resize', this.onViewport);
        vv.addEventListener('scroll', this.onViewport);
        this.onViewport();
      } else if (!on && this.onViewport) {
        vv.removeEventListener('resize', this.onViewport);
        vv.removeEventListener('scroll', this.onViewport);
        this.onViewport = null;
        this.keyboardInset = 0;
      }
    },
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

/* placement="sheet" (T-055): a bottom sheet on phones, the normal centred dialog above */
.modal-grab-bar {
  display: none;
}

@media (max-width: 768px) {
  .modal-overlay--sheet {
    align-items: flex-end;
    box-sizing: border-box;
    padding-bottom: var(--sheet-keyboard-inset, 0px);
  }

  .modal-overlay--sheet .modal-content {
    width: 100%;
    max-width: 100%;
    max-height: calc(90dvh - var(--sheet-keyboard-inset, 0px));
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
    box-shadow: 0 -0.25rem 0.75rem rgba(0, 0, 0, 0.3);
  }

  .modal-overlay--sheet .modal-header {
    position: relative;
    padding: 1.25rem 1rem 0.75rem;
    border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  }

  .modal-overlay--sheet .modal-header .close-button {
    width: var(--tap-target-min);
    height: var(--tap-target-min);
    min-height: var(--tap-target-min);
  }

  .modal-overlay--sheet .modal-grab-bar {
    display: block;
    position: absolute;
    top: 0.4rem;
    left: 50%;
    transform: translateX(-50%);
    width: 3rem;
    height: 0.3rem;
    border-radius: 999px;
    background-color: var(--accentColor);
    opacity: 0.35;
  }

  .modal-overlay--sheet .modal-body {
    padding: 1rem;
  }

  .modal-overlay--sheet .modal-footer {
    padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom, 0px));
    border-radius: 0;
  }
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