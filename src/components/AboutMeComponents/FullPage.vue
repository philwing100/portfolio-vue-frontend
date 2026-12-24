<!-- eslint-disable -->
<template>
  <div class="fullpage-container" :class="{ mobile: isMobile }" ref="container" data-testid="about-me"
    @wheel="handleScroll" @scroll.passive="onNativeScroll">
    <div class="section" v-for="(section, index) in sections" :key="section.id" :ref="`section-${index}`"
      :class="`section-${index}`" :data-section="index">
      <ProfilePicture v-if="index === 0 && isShown(0)"/>


      <transition name="fade" @before-leave="beforeLeave">
        <SideScrolling v-if="index === 1 && isShown(1)" />
      </transition>
      <h2 class="content">{{ section.title }}</h2>
      <p class="content" v-html="section.content.replace(/\n/g, '<br>')"></p>

      <Projects v-if="index === 2 && isShown(2)" />
      <ConnectWithMe v-if="(index === 0 && isShown(0))" :isBlack="true" />
      <ConnectWithMe v-if="(index === 3 && isShown(3))" :isBlack="false" />
      <Experience  v-if="(index === 3 && isShown(3))" :experiences="[
        {
          title: 'Software Engineer',
          company: 'Heartland National TB Center',
          date: 'July 2025 - Present',
          bulletPoints: [
            'Translate medical requirements from doctors and nurses into technical solutions used in production.',
            'Use C#, JavaScript, and MS SQL to build a consultation database receiving 1,600+ consultations per year.',
            'Work with IT operations leadership to secure resources and deploy solutions reliably.',
            'Aggregate data from website forms into a single cloud-accessible source of truth.'
          ]
        },
        {
          title: 'Software Engineer Intern',
          company: 'zdSCADA',
          date: 'Sep 2024 - Dec 2024',
          bulletPoints: [
            'Built full-stack services using C# .NET, Vue.js, and MS SQL Server for industrial SCADA systems.',
            'Implemented a backend logging solution that surfaced critical defects early and reduced production incidents.',
            'Enhanced site stability and performance by adding API endpoints and fixing UI bugs across multiple views.',
            'Utilized Azure DevOps for branch management, user stories, and streamlined pull request workflows.'
          ]
        }
      ]" />


    </div>
    <!-- T-041: the section boxes work from the keyboard too (Tab, then Enter or Space). -->
    <nav class="scroll-indicator" v-if="showIndicator" aria-label="About Me sections">
      <div class="button-container" v-for="(section, index) in sections" :key="index"
        role="button" tabindex="0" :aria-label="`Go to ${section.title}`"
        :aria-current="activeSection === index ? 'true' : null"
        data-testid="about-section-button"
        @click="goToSection(index)"
        @keydown.enter.prevent="goToSection(index)"
        @keydown.space.prevent="goToSection(index)">
        <div>
          <div :style="activeSection === 0 ? { color: 'white' } : {}" class="pageButtons">{{ section.title }} </div>
        </div>
        <div class="box"></div>
      </div>
    </nav>
  </div>
</template>

<script>
import SideScrolling from './SideScrolling.vue';
import Projects from './Projects.vue';
import ConnectWithMe from './ConnectWithMe.vue';
import ProfilePicture from './ProfilePicture.vue'
import Experience from './Experience.vue'

export default {
  components: {
    SideScrolling,
    Projects,
    ConnectWithMe,
    ProfilePicture,
    Experience
  },
  props: {
    sections: {
      type: Array,
      required: true
    },
    showIndicator: {
      type: Boolean,
      default: true
    }
  },
  data() {
    return {
      activeSection: 0,
      isScrolling: false,
      isLeaving: false,
      // Phones (same breakpoint as the sidebar): the sections become one natively scrolling,
      // snapping column, so a swipe moves through them and every section's content is rendered.
      isMobile: false,
      mobileQuery: null
    };
  },
  methods: {
    isShown(index) {
      return this.isMobile || this.activeSection === index;
    },
    onMobileQueryChange() {
      this.isMobile = !!(this.mobileQuery && this.mobileQuery.matches);
      // the layout changed under us (window resized / rotated): line the current section up again
      this.$nextTick(() => this.scrollToSection(this.activeSection));
    },
    onNativeScroll() {
      // Mobile only: keep activeSection in step with the section at the top of the screen.
      if (!this.isMobile) return;
      const container = this.$refs.container;
      if (!container) return;
      const probe = container.scrollTop + container.clientHeight / 3;
      let current = 0;
      this.sections.forEach((_, index) => {
        const section = this.$refs[`section-${index}`][0];
        if (section && section.offsetTop <= probe) current = index;
      });
      this.activeSection = current;
    },
    goToSection(index) {
      this.scrollToSection(index);
      this.activeSection = index;
    },
    scrollToSection(index) {
      const section = this.$refs[`section-${index}`][0];
      if (section && this.isMobile) {
        // Scroll only our own column (scrollIntoView would also nudge the page behind it).
        this.$refs.container.scrollTo({ top: section.offsetTop, behavior: 'smooth' });
        return;
      }
      if (section) {
        section.scrollIntoView({ behavior: 'smooth' });

        // Set a delay after the animation to prevent accepting new inputs too soon
        setTimeout(() => {
          this.isScrolling = false;
        }, 1200); // Delay for accepting new scroll inputs
      }
    },
    handleScroll(event) {
      if (this.isMobile) return; // native scrolling (with snap points) handles it
      if (this.isScrolling) return;

      this.isScrolling = true;

      const direction = event.deltaY > 0 ? 1 : -1;
      this.activeSection += direction;

      if (this.activeSection < 0) {
        this.activeSection = 0;
      } else if (this.activeSection >= this.sections.length) {
        this.activeSection = this.sections.length - 1;
      }
      setTimeout(() => {
        this.scrollToSection(this.activeSection);
      }, 100);
      console.log(this.activeSection);

    },
    computeGradient(index, totalSections) {
      const step = 255 / (totalSections - 1);
      const rgbValue = Math.round(step * index);
      return `linear-gradient(rgb(${rgbValue}, ${rgbValue}, ${rgbValue}), rgb(${rgbValue + step}, ${rgbValue + step}, ${rgbValue + step}))`;
    },
    applyGradients() {
      this.sections.forEach((_, index) => {
        const section = this.$refs[`section-${index}`][0];
        if (section) {
          section.style.backgroundImage = this.computeGradient(index, this.sections.length);
        }
      });
    },
    beforeLeave(el) {
      // Add a delay before the component is removed
      setTimeout(() => {
        // This will trigger the actual removal
        el.style.opacity = 0;
      }, 500);
    }
  },
  created() {
    if (typeof window !== 'undefined' && window.matchMedia) {
      this.mobileQuery = window.matchMedia('(max-width: 768px)');
      this.isMobile = this.mobileQuery.matches;
    }
  },
  beforeUnmount() {
    if (this.mobileQuery) this.mobileQuery.removeEventListener('change', this.onMobileQueryChange);
  },
  mounted() {
    if (this.mobileQuery) this.mobileQuery.addEventListener('change', this.onMobileQueryChange);
    this.$nextTick(() => {
      // If routed here with a specific section (e.g. from a project detail), honor that
      const sectionFromRoute = this.$route && this.$route.query && this.$route.query.section;
      if (sectionFromRoute === 'projects') {
        this.activeSection = 2; // index of "Featured Projects" in sections array
      }
      this.applyGradients();
      this.scrollToSection(this.activeSection);
    });
  }
};
</script>

<style scoped>
.box {
  border: solid black 5px;
  padding: 5px;
  background-color: white;
  margin: 5 px;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.5s ease;
}

.fade-enter,
.fade-leave-to {
  opacity: 0;
}

.fullpage-container {
  overflow: hidden;
  height: 100vh;
  position: relative;
}

.section {
  height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  flex-direction: column;
}

.section:nth-child(1) .content {
  color: white;
}

.content {
  z-index: 2;
}

.sidescroll-container {
  color: white;
  align-items: center;
  justify-content: center;
  display: flex;
  flex-wrap: nowrap;
  width: 80%;
  margin-right: 5px;
}

.scroll-indicator {
  position: fixed;
  right: 10px;
  top: 50%;
  transform: translateY(-50%);
  flex-direction: column;
}

.button-container {
  flex-direction: row;
  padding-top: 10px;
  justify-content: right;
  padding-right: 5px;
}

.pageButtons {
  white-space: nowrap;
  position: absolute;
  transition: transform 0.5s ease 0.05s, opacity 0.5s ease 0.05s;
  opacity: 0;
  padding-right: 100%;
}

/* Plain outline for keyboard focus; T-037 can swap the colour for its focus token. */
.button-container:focus-visible {
  outline: 3px solid var(--accentColor, #68ccca);
  outline-offset: 2px;
}

.button-container:hover .pageButtons,
.button-container:focus-visible .pageButtons {
  /* Make the text slide out and become visible when hovering the whole button area */
  transform: translateX(-20%);
  opacity: 1;
}

/* Phones (T-029): one natively scrolling column instead of wheel-driven full pages. A swipe
   scrolls and stops at the top of the next section (snap-stop: a fling never skips one); inside a
   section taller than the screen it scrolls freely. */
.fullpage-container.mobile {
  height: calc(100vh - var(--app-topbar-height, 0px));
  height: calc(100dvh - var(--app-topbar-height, 0px));
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-snap-type: y mandatory;
}

.mobile .section {
  height: auto;
  min-height: 100%;
  box-sizing: border-box;
  flex-wrap: nowrap;
  gap: 16px;
  padding: 24px 16px 32px;
  scroll-snap-align: start;
  scroll-snap-stop: always;
}

.mobile .content {
  margin: 0;
  max-width: 100%;
  overflow-wrap: break-word;
}

/* The page dots would cover the text on a phone; swiping does the same job. */
.mobile .scroll-indicator {
  display: none;
}

/* Child roots: the skills marquee spans the screen edge to edge; boxes stay inside the padding. */
.mobile #scroll-container {
  width: auto;
  align-self: stretch;
  margin: 0 -16px;
}

.mobile .projects-container,
.mobile .connect-container,
.mobile .experience-container {
  box-sizing: border-box;
  width: 100%;
  max-width: 700px;
}

/* The section heading already says "Experience". */
.mobile .section-3 :deep(.experience-title) {
  display: none;
}

/* End the last section with the call to action, after the roles. */
.mobile .section-3 > .connect-container {
  order: 1;
}
</style>
