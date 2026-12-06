<template>
  <!-- T-010: settings for putting scheduled tasks on Google Calendar (owned by T-010). -->
  <div class="gcal-export-settings" data-testid="gcal-export-settings"></div>
</template>

<script>
export default {
  name: 'GoogleCalendarExportSettings',
  props: {
    status: { type: Object, required: true }, // from getGoogleStatus()
  },
  emits: ['refresh-status'],
};
</script>
