<template>
    <div class="expand-container">
        <!-- a real button (keyboard, aria-expanded); collapsed content is inert so Tab skips it (T-055) -->
        <button type="button" class="header" :aria-expanded="String(isExpanded)" @click="toggleExpand">
            <span class="label">{{ label }}</span>
            <span class="arrow" :class="{ 'rotated': isExpanded }" aria-hidden="true">▼</span>
        </button>
        <div class="content" :class="{ 'expanded': isExpanded }" :inert="isExpanded ? null : ''">
            <slot></slot>
        </div>
    </div>
</template>

<script>
export default {
    name: 'DownwardExpandContent',
    props: {
        label: {
            type: String,
            required: true
        },
        initiallyExpanded: {
            type: Boolean,
            default: false
        }
    },
    data() {
        return {
            isExpanded: this.initiallyExpanded
        };
    },
    methods: {
        toggleExpand() {
            this.isExpanded = !this.isExpanded;
        }
    }
};
</script>

<style scoped>
.expand-content {
  background: var(--primaryColor);
  border: 0.0625rem solid var(--secondaryColor);
  border-radius: 0.375rem;
  margin-bottom: 0.625rem;
  overflow: hidden;
  transition: all 0.3s ease;
}

.header {
  box-sizing: border-box;
  width: 100%;
  min-height: var(--tap-target-min);
  background: var(--secondaryColor);
  color: var(--accentColor);
  font: inherit;
  text-align: left;
  border: none;
  border-radius: var(--radius-md);
  padding: 0.75rem 1rem;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 0.0625rem solid var(--primaryColor);
}

.header:focus-visible {
  outline: 0.125rem solid var(--color-focus);
  outline-offset: 0.125rem;
}

.header:hover {
  background: var(--primaryColor);
  color:var(--accentColor);
  border-color: var(--accentColor);
}

.title {
  font-weight: 600;
  margin: 0;
  color: var(--accentColor);
}

.arrow {
  font-size: 0.875rem;
  transition: transform 0.3s ease;
  color: var(--accentColor);
}

.arrow.rotated {
  transform: rotate(180deg);
}

.content {
  max-height: 0;
  overflow: hidden;
  transition: max-height 0.3s ease;
}

.content.expanded {
  max-height: 31.25rem;
  overflow: visible; /* pop-ups inside (time picker) aren't clipped */
}

.content-inner {
  padding: 1rem;
  color: var(--accentColor);
}
</style>