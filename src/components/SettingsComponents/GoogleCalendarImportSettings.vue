<template>
  <!-- T-009: settings for showing Google Calendar events in the app (owned by T-009). -->
  <div class="gcal-import-settings" data-testid="gcal-import-settings"></div>
</template>

<script>
export default {
  name: 'GoogleCalendarImportSettings',
  props: {
    status: { type: Object, required: true }, // from getGoogleStatus()
  },
  emits: ['refresh-status'],
};
</script>
