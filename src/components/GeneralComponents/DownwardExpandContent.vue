<template>
    <div class="expand-container">
        <!-- a real button (keyboard, aria-expanded); collapsed content is inert so Tab skips it (T-055).
             T-068: #header replaces the label inside the button; #aside sits beside it (its own buttons) -->
        <div class="header-row" :class="{ 'header-row--sticky': stickyHeader }">
            <button type="button" class="header" :aria-expanded="String(isOpen)" @click="toggleExpand">
                <slot name="header" :expanded="isOpen"><span class="label">{{ label }}</span></slot>
                <span class="arrow" :class="{ 'rotated': isOpen }" aria-hidden="true">▼</span>
            </button>
            <slot name="aside" :expanded="isOpen"></slot>
        </div>
        <div class="content" :class="{ 'expanded': isOpen, 'content--unbounded': unbounded }" :inert="isOpen ? null : ''">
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
            default: '' // required unless the #header slot is used
        },
        initiallyExpanded: {
            type: Boolean,
            default: false
        },
        // T-068: controlled open state (v-model:expanded); null = the component keeps its own
        expanded: {
            type: Boolean,
            default: null
        },
        // T-068: no height limit when open (long lists); without it the content is capped at 31.25rem
        unbounded: {
            type: Boolean,
            default: false
        },
        // T-068: the header row sticks to the top of the scrolling container while its section is in view
        stickyHeader: {
            type: Boolean,
            default: false
        }
    },
    emits: ['update:expanded'],
    data() {
        return {
            isExpanded: this.initiallyExpanded
        };
    },
    computed: {
        isOpen() {
            return this.expanded === null ? this.isExpanded : this.expanded;
        }
    },
    methods: {
        toggleExpand() {
            const next = !this.isOpen;
            this.isExpanded = next;
            this.$emit('update:expanded', next);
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

.header-row {
  display: flex;
  align-items: stretch;
  gap: 0.25rem;
}

.header-row--sticky {
  position: sticky;
  top: 0;
  z-index: 2;
}

.header {
  flex: 1;
  min-width: 0;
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
  /* hidden for real once closed (T-068: tests and assistive tech see collapsed rows as hidden) */
  visibility: hidden;
  transition: max-height 0.3s ease, visibility 0s linear 0.3s;
}

.content.expanded {
  visibility: visible;
  transition: max-height 0.3s ease, visibility 0s linear 0s;
  max-height: 31.25rem;
  overflow: visible; /* pop-ups inside (time picker) aren't clipped */
}

.content.expanded.content--unbounded {
  max-height: none;
}

.content-inner {
  padding: 1rem;
  color: var(--accentColor);
}
</style>