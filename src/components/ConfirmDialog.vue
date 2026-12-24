<template>
  <GenericModal :isOpen="isOpen" @close="onCancel">
    <template #header>
      <span class="modal-title">{{ title }}</span>
    </template>

    <template #body>
      <p class="confirm-message">{{ message }}</p>
    </template>

    <template #footer>
      <BaseButton variant="secondary" data-testid="confirm-cancel" @click="onCancel">Cancel</BaseButton>
      <BaseButton variant="danger" data-testid="confirm-ok" @click="onConfirm">{{ confirmLabel }}</BaseButton>
    </template>
  </GenericModal>
</template>

<script>
import GenericModal from '@/components/GeneralComponents/GenericModal.vue';
import BaseButton from '@/components/GeneralComponents/BaseButton.vue';

export default {
  name: 'ConfirmDialog',
  components: { GenericModal, BaseButton },
  props: {
    isOpen: { type: Boolean, default: false },
    title: { type: String, default: 'Confirm' },
    message: { type: String, default: 'Are you sure?' },
    confirmLabel: { type: String, default: 'Delete' },
  },
  emits: ['confirm', 'cancel', 'close'],
  methods: {
    onConfirm() {
      this.$emit('confirm');
      this.$emit('close');
    },
    onCancel() {
      this.$emit('cancel');
      this.$emit('close');
    },
  },
};
</script>

<style scoped>
.modal-title {
  font-size: 1.1rem;
  font-weight: 600;
  color: var(--accentColor);
}

.confirm-message {
  color: var(--accentColor);
  margin: 0;
  line-height: 1.5;
}

</style>
