//HabitModal.vue
<template class="all">
    <GenericModal :isOpen="isOpen" persistent @close="$emit('close')">
        <template v-slot:header>
            <span data-testid="habit-modal-title">{{ isEditing ? 'Edit habit' : 'Create habit' }}</span>
        </template>

        <template v-slot:body>
            <p v-if="error" class="habit-modal-error" role="alert" data-testid="habit-modal-error">{{ error }}</p>
            <TextField v-model="editableHabit.title" label="Title" />
            <TextField v-model="editableHabit.notes" label="Notes" />
            <label class="section-label">Complete every day or only some days?</label>
            <div class="side-by-side">
                <BooleanSlider v-model="editableHabit.daily" label="" aria-label="Every day" />
                <div :class="{ 'disabled-days': editableHabit.daily }">
                    <DaysOfTheWeek v-model="editableHabit.days" :disabled="editableHabit.daily" />
                </div>
            </div>

            <!-- Tags Dropdown -->
            <div class="side-by-side">
                <IntInput v-model="editableHabit.goal" label="Goal" :min="0" :max="999" />
                <div>
                    <label style="font-weight: bold;">Tags: </label>
                    <Dropdown :options="availableTags" v-model="editableHabit.tag" />
                </div>
            </div>


            <DownwardExpandContent label="Habit Color">
                <ColorPicker v-model="editableHabit.color" />
            </DownwardExpandContent>

            <!-- Streak Display -->
            <div class="side-by-side">
                <div> Current Streak: {{ editableHabit.currentStreak }} &nbsp;&nbsp;&nbsp;</div>
                <div> Highest Streak: {{ editableHabit.highestStreak }}</div>
            </div>

            <slot></slot>
        </template>

        <template v-slot:footer>
            <div class="habit-footer">
                <div v-if="isEditing" class="habit-footer-delete">
                    <BaseButton v-if="!showDeleteConfirm" variant="ghost" data-testid="habit-delete" :disabled="saving"
                        @click="showDeleteConfirm = true">Delete…</BaseButton>
                    <template v-else>
                        <span class="habit-delete-question">Delete this habit?</span>
                        <BaseButton variant="danger" data-testid="habit-delete-yes" :disabled="saving"
                            @click="deleteHabit">Yes, delete</BaseButton>
                        <BaseButton variant="secondary" data-testid="habit-delete-no" @click="showDeleteConfirm = false">No</BaseButton>
                    </template>
                </div>
                <BaseButton variant="secondary" data-testid="habit-cancel" @click="$emit('close')">Cancel</BaseButton>
                <BaseButton variant="primary" data-testid="habit-save" :disabled="!canSave" @click="saveHabit">Save Habit</BaseButton>
            </div>
        </template>
    </GenericModal>
</template>


<script>
import GenericModal from "@/components/GeneralComponents/GenericModal.vue";
import BaseButton from "@/components/GeneralComponents/BaseButton.vue";
import BooleanSlider from "../ListItems/BooleanSlider.vue";
import DaysOfTheWeek from "../GeneralComponents/DaysOfTheWeek.vue";
import TextField from "../GeneralComponents/TextField.vue";
import Dropdown from "../GeneralComponents/Dropdown.vue";
import IntInput from "../GeneralComponents/IntInput.vue";
import DownwardExpandContent from '@/components/GeneralComponents/DownwardExpandContent.vue';
import ColorPicker from "../SettingsComponents/ColorPicker.vue";

export default {
    components: {
        GenericModal,
        BaseButton,
        BooleanSlider,
        DaysOfTheWeek,
        TextField,
        Dropdown,
        IntInput,
        DownwardExpandContent,
        ColorPicker
    },
    props: {
        isOpen: Boolean,
        habit: Object,
        // Set by the parent while a save/delete request runs, and when it failed (T-036).
        saving: { type: Boolean, default: false },
        error: { type: String, default: '' },
    },
    emits: ['update', 'delete', 'close'],
    data() {
        return {
            editableHabit: {}, // local copy of habit
            availableTags: ["Health", "Productivity", "Mindset", "Fitness", "Other", "Daily"],
            showDeleteConfirm: false,
        };
    },
    watch: {
        habit: {
            handler(newVal) {
                const copy = JSON.parse(JSON.stringify(newVal || {}));
                copy.daily = copy.days === 0b1111111;
                this.editableHabit = copy;
                this.showDeleteConfirm = false;
            },
            immediate: true,
            deep: true,
        },
        'editableHabit.daily'(newVal) {
            if (newVal) {
                this.editableHabit.days = 0b1111111;
            }
        }
    },

    computed: {
        isEditing() {
            return this.habit?.id != null;
        },
        canSave() {
            return !this.saving && String(this.editableHabit.title || '').trim() !== '';
        },
    },

    methods: {
        // The parent saves and closes the modal when the save worked (it stays open with `error` if not).
        saveHabit() {
            if (!this.canSave) return;
            const habit = { ...this.editableHabit, title: this.editableHabit.title.trim() };
            delete habit.daily; // modal-only toggle
            this.$emit("update", habit);
        },
        deleteHabit() {
            this.showDeleteConfirm = false;
            this.$emit("delete", this.editableHabit.id);
        },
    }
};
</script>

<style scoped>
.all {
    overflow: scroll;
}

.toggle-circle {
    width: 2.5rem;
    height: 2.5rem;
    border-radius: 50%;
    border: none;
    background-color: var(--primaryColor);
    color: var(--accentColor);
    font-size: 1.5rem;
    font-weight: bold;
    cursor: pointer;
    transition: background-color 0.2s ease;
}

.side-by-side {
    display: flex;
    flex-direction: row;
    justify-content: space-between;
    padding: 0.75rem;
    gap: 0.75rem;
    align-items: center;
}

.section-label {
    display: block;
    font-weight: bold;
    margin-top: 2rem;
    margin-bottom: 1rem;
}

.disabled-days {
    opacity: 0.5;
    pointer-events: none;
}

.habit-modal-error {
    margin: 0 0 0.75rem;
    padding: 0.4rem 0.6rem;
    border-radius: 0.4rem;
    background: color-mix(in srgb, var(--color-danger) 20%, transparent);
    border: 1px solid var(--color-danger);
    font-size: 0.85rem;
}

.habit-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
    width: 100%;
}

/* delete sits on the left, away from Save */
.habit-footer-delete {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    margin-right: auto;
}

.habit-delete-question {
    font-size: var(--font-size-sm);
}

@media (max-width: 768px) {
    .side-by-side {
        flex-wrap: wrap;
        padding: var(--space-2) 0;
    }
    .section-label {
        margin-top: var(--space-4);
        margin-bottom: var(--space-2);
    }
}
</style>
