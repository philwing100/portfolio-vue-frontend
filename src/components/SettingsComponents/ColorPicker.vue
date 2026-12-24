<template>
  <!-- T-041: the picker is announced with its label ("Primary colour" etc.), not only vue-color's
       generic "Chrome Color Picker" -->
  <div class="color-picker-root" role="group" :aria-labelledby="label ? labelId : null">
    <label v-if="label" :id="labelId" class="color-picker-label">{{ label }}</label>
    <ChromePicker :value="modelValue" @input="updateColor" />
  </div>
</template>

<script>
let pickerCount = 0; // unique ids for aria-labelledby
</script>

<script setup>
import { ChromePicker } from 'vue-color';
import 'vue-color/style.css';

const props = defineProps({
  label: {
    type: String,
    default: '',
  },
  modelValue: {
    type: String,
    default: '#68CCCA',
  },
});
const emit = defineEmits(['update:modelValue']);
const labelId = `color-picker-label-${++pickerCount}`;

function updateColor(newColor) {
  emit('update:modelValue', newColor.hex || newColor);
}
</script>

<style scoped>
.color-picker-root {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
.color-picker-label {
  margin-left:2rem;
  margin-right:1rem;
  margin-top:1rem;
  margin-bottom: 0.5rem;
  font-weight: 500;
  font-size: 1rem;
  filter: invert(100%);
}

/* Phones (T-028): full width, and vue-color's tiny fields made tappable and readable */
@media (max-width: 768px) {
  .color-picker-root {
    width: 100%;
  }
  .color-picker-label {
    margin-left: 0;
  }
  .color-picker-root :deep(.vc-chrome-picker) {
    width: 100%;
    box-sizing: border-box;
  }
  .color-picker-root :deep(.vc-input-input) {
    min-height: var(--tap-target-min);
    min-width: 2.5rem;
    font-size: 0.875rem;
    box-sizing: border-box;
  }
  .color-picker-root :deep(.vc-input-label) {
    font-size: 0.75rem;
  }
  .color-picker-root :deep(.toggle-btn) {
    min-width: var(--tap-target-min);
    min-height: var(--tap-target-min);
  }
}
</style>