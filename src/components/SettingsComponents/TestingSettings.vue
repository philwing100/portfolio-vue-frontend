<template>
  <section class="testing-settings" data-testid="testing-settings">
    <h1>Testing</h1>
    <p class="testing-hint">
      Test pages for features that can only be checked on a real device. They run in production,
      on your own account, and don't change your decks or study history.
    </p>

    <article v-for="tool in tools" :key="tool.id" class="testing-tool" :data-testid="`testing-${tool.id}`">
      <div class="testing-tool-header">
        <h2>{{ tool.title }}</h2>
        <a class="testing-open" :href="tool.href" :data-testid="`testing-${tool.id}-open`">Open</a>
      </div>
      <dl>
        <dt>What it does</dt>
        <dd>{{ tool.does }}</dd>
        <dt>Expected result</dt>
        <dd>{{ tool.expected }}</dd>
        <dt>How to run it</dt>
        <dd>{{ tool.howTo }}</dd>
      </dl>
    </article>
  </section>
</template>

<script>
// Settings → Testing (T-021). Each entry links to a standalone page under public/.
export const TESTING_TOOLS = [
  {
    id: 'car-audio',
    title: 'Car audio test (T-016)',
    href: '/car-test/index.html',
    does: 'Plays a hands-free flashcard session with 12 built-in sample cards through the phone\'s '
      + 'media player, so the car\'s Next and Previous buttons grade cards (Next = Good, Previous = Again). '
      + 'It reads the prompt, waits 15 s, plays a soft 5 s warning, then reads the answer. It keeps a '
      + 'log of every button press, interruption and pause on the phone, and has the voice samples '
      + 'to choose from.',
    expected: 'Next and Previous on the car grade the card and the answer is read out. It keeps '
      + 'working with the screen off, after the power button, with another app open and through a '
      + '30-minute session. After a phone call or a Maps prompt it carries on by itself with the same '
      + 'card. Three unanswered cards in a row pause it, and any button resumes it. The log shows a '
      + 'heartbeat every minute with no gaps.',
    howTo: 'On the phone, in Chrome, open it once with signal and reload once, until it says '
      + '"Offline ready: yes". Pair the car, tap Start session, then use the car\'s buttons. Parked '
      + 'only. The test plan on the page lists each test; tap a test\'s Mark button before doing it, '
      + 'then Download the log afterwards.',
  },
];

export default {
  name: 'TestingSettings',
  data() {
    return { tools: TESTING_TOOLS };
  },
};
</script>

<style scoped>
.testing-settings {
  color: var(--accentColor);
  padding: 1rem 1.5rem 2rem;
  max-width: 60rem;
}
.testing-settings h1 { margin: 0; }
.testing-hint { opacity: 0.75; font-size: 0.9rem; }
.testing-tool {
  border: 1px solid var(--secondaryColor);
  border-radius: 0.6rem;
  padding: 0.75rem 1rem;
  margin-top: 0.75rem;
}
.testing-tool-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}
.testing-tool h2 { margin: 0; font-size: 1.1rem; }
/* a link that looks like a primary BaseButton (T-037) */
.testing-open {
  display: inline-flex;
  align-items: center;
  min-height: 2.25rem;
  background-color: var(--accentColor);
  color: var(--primaryColor);
  border-radius: var(--radius-md);
  padding: var(--space-2) var(--space-4);
  font-size: var(--font-size-md);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}
.testing-open:hover { opacity: 0.85; }
.testing-open:focus-visible { outline: 0.125rem solid var(--color-focus); outline-offset: 0.125rem; }
@media (pointer: coarse) { .testing-open { min-height: var(--tap-target-min); } }
dl { margin: 0.5rem 0 0; font-size: 0.9rem; }
dt { font-weight: 600; margin-top: 0.5rem; }
dd { margin: 0.15rem 0 0; opacity: 0.85; }
</style>
