<template>
  <!-- Mobile: a slim top bar holds the menu button, so it never sits on top of page controls -->
  <div v-if="isMobile" class="sidebar-topbar"></div>

  <button
    type="button"
    class="sidebar-toggle"
    :class="{ open: isOpen }"
    :aria-label="isOpen ? 'Close menu' : 'Open menu'"
    :aria-expanded="String(isOpen)"
    aria-controls="app-sidebar"
    data-testid="sidebar-toggle"
    @click="toggle"
  >
    <span class="toggle-bar"></span>
    <span class="toggle-bar"></span>
    <span class="toggle-bar"></span>
  </button>

  <aside
    id="app-sidebar"
    class="sidebar"
    :class="{ open: isOpen, mobile: isMobile, resizing }"
    :style="{ width: sidebarWidthPx + 'px' }"
    data-testid="sidebar"
  >
    <nav v-show="isOpen" class="sidebar-nav" aria-label="Main">
      <router-link
        v-for="route in routes"
        :key="route.path + route.label"
        :to="route.path"
        class="sidebarItem"
        :class="{ active: $route.path === route.path }"
        @click="onNavClick(route, $event)"
      >
        {{ route.label }}
      </router-link>
    </nav>

    <!-- Desktop: drag (or use arrow keys on) the edge to resize; double-click resets -->
    <div
      v-if="!isMobile && isOpen"
      class="sidebar-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      :aria-valuenow="desktopWidth"
      :aria-valuemin="MIN_WIDTH"
      :aria-valuemax="MAX_WIDTH"
      tabindex="0"
      data-testid="sidebar-resizer"
      @pointerdown="startResize"
      @keydown="onResizerKey"
      @dblclick="resetWidth"
    ></div>
  </aside>

  <!-- Mobile backdrop: tap to close -->
  <div v-if="isMobile && isOpen" class="sidebar-overlay" data-testid="sidebar-overlay" @click="close"></div>

  <!-- The routed page's root is the one scroll container (.app-content, T-040). While the mobile menu
       is open the page behind is inert (no focus, no taps) and can't scroll. -->
  <router-view
    class="app-content"
    :class="{ resizing, 'scroll-locked': pageLocked, 'app-content--fixed': fixedHeight }"
    :style="contentStyle"
    :inert="pageLocked"
  ></router-view>
</template>

<script>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { useStore } from 'vuex';
import { useRouter, useRoute } from 'vue-router';

// Layout sizes in px
const MOBILE_BREAKPOINT = 768;
const RAIL_WIDTH = 52;        // desktop collapsed: a slim rail that keeps the toggle
const TOPBAR_HEIGHT = 52;     // mobile: bar that holds the toggle
const MOBILE_WIDTH = 256;     // mobile drawer width
const DEFAULT_WIDTH = 180;    // desktop expanded default
const MIN_WIDTH = 160;
const MAX_WIDTH = 400;
const STORAGE_KEY = 'sidebar:desktop';
const LEGACY_KEY = 'isSideBarExtended'; // old key; true meant "collapsed"

const clampWidth = (w) => Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w)));

function loadDesktopState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved) return { open: saved.open !== false, width: clampWidth(saved.width || DEFAULT_WIDTH) };
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy !== null) return { open: !JSON.parse(legacy), width: DEFAULT_WIDTH };
  } catch (e) {
    /* fall through to defaults */
  }
  return { open: true, width: DEFAULT_WIDTH };
}

export default {
  name: 'SideBar',
  setup() {
    const store = useStore();
    const router = useRouter();
    const route = useRoute();

    const isAuthenticated = computed(() => store.state.isAuthenticated);

    const baseRoutes = [
      { path: '/',        label: 'Dashboard' },
      { path: '/board',   label: 'Board'     },
      { path: '/Streaks', label: 'Streaks'   },
      { path: '/study',   label: 'Study'     },
      { path: '/About-me', label: 'About Me' },
      { path: '/Stats',   label: 'Stats'     },
      { path: '/Settings', label: 'Settings' },
    ];

    const routes = computed(() => [
      ...baseRoutes,
      { path: '/login', label: isAuthenticated.value ? 'Logout' : 'Login', isAuth: true },
    ]);

    const initial = loadDesktopState();
    const isMobile = ref(typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT);
    const desktopOpen = ref(initial.open);
    const desktopWidth = ref(initial.width);
    const mobileOpen = ref(false); // mobile always starts closed and is not persisted
    const resizing = ref(false);

    const isOpen = computed(() => (isMobile.value ? mobileOpen.value : desktopOpen.value));
    const pageLocked = computed(() => isMobile.value && mobileOpen.value);
    // Pages that are exactly one screen and scroll inside themselves, if at all (route meta, T-040)
    const fixedHeight = computed(() => route.matched.some((r) => r.meta && r.meta.fixedHeight));

    const sidebarWidthPx = computed(() => {
      if (isMobile.value) return isOpen.value ? MOBILE_WIDTH : 0;
      return isOpen.value ? desktopWidth.value : RAIL_WIDTH;
    });

    const contentStyle = computed(() =>
      isMobile.value
        ? { paddingLeft: '0px', marginTop: TOPBAR_HEIGHT + 'px' } // the scroll area starts under the top bar
        : { paddingLeft: sidebarWidthPx.value + 'px' }
    );

    const saveDesktopState = () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ open: desktopOpen.value, width: desktopWidth.value }));
      localStorage.removeItem(LEGACY_KEY);
    };

    const open = () => {
      if (isMobile.value) mobileOpen.value = true;
      else { desktopOpen.value = true; saveDesktopState(); }
    };
    const close = () => {
      if (isMobile.value) mobileOpen.value = false;
      else { desktopOpen.value = false; saveDesktopState(); }
    };
    const toggle = () => (isOpen.value ? close() : open());

    const onNavClick = async (item, event) => {
      if (item.isAuth && isAuthenticated.value) {
        event.preventDefault();
        try {
          await store.dispatch('logout');
        } finally {
          router.push({ name: 'Login' });
        }
      }
      if (isMobile.value) mobileOpen.value = false;
    };

    // .app-content (and pages that size themselves with vh) subtract this.
    watch(isMobile, (mobile) => {
      document.documentElement.style.setProperty('--app-topbar-height', mobile ? TOPBAR_HEIGHT + 'px' : '0px');
    }, { immediate: true });

    // Any navigation closes the mobile drawer.
    watch(() => route.fullPath, () => { mobileOpen.value = false; });

    // Escape closes the mobile drawer. It never opens anything.
    const handleKeyup = (event) => {
      if (event.key === 'Escape' && isMobile.value && mobileOpen.value) mobileOpen.value = false;
    };

    const updateIsMobile = () => {
      const mobile = window.innerWidth <= MOBILE_BREAKPOINT;
      if (mobile !== isMobile.value) {
        isMobile.value = mobile;
        mobileOpen.value = false;
      }
    };

    // ── desktop resize ────────────────────────────────────────────────────
    const onPointerMove = (event) => {
      desktopWidth.value = clampWidth(event.clientX);
    };
    const stopResize = () => {
      if (!resizing.value) return;
      resizing.value = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', stopResize);
      saveDesktopState();
    };
    const startResize = (event) => {
      event.preventDefault();
      resizing.value = true;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', stopResize);
    };
    const onResizerKey = (event) => {
      const step = event.shiftKey ? 48 : 16;
      if (event.key === 'ArrowRight') desktopWidth.value = clampWidth(desktopWidth.value + step);
      else if (event.key === 'ArrowLeft') desktopWidth.value = clampWidth(desktopWidth.value - step);
      else return;
      event.preventDefault();
      saveDesktopState();
    };
    const resetWidth = () => {
      desktopWidth.value = DEFAULT_WIDTH;
      saveDesktopState();
    };

    onMounted(() => {
      document.addEventListener('keyup', handleKeyup);
      window.addEventListener('resize', updateIsMobile);
    });

    onUnmounted(() => {
      document.removeEventListener('keyup', handleKeyup);
      window.removeEventListener('resize', updateIsMobile);
      stopResize();
    });

    return {
      routes,
      isMobile,
      isOpen,
      pageLocked,
      fixedHeight,
      resizing,
      desktopWidth,
      sidebarWidthPx,
      contentStyle,
      toggle,
      close,
      onNavClick,
      startResize,
      onResizerKey,
      resetWidth,
      MIN_WIDTH,
      MAX_WIDTH,
    };
  },
};
</script>

<style>
.sidebar {
  height: 100vh;
  position: fixed;
  z-index: 4;
  top: 0;
  left: 0;
  overflow: hidden;
  transition: width 0.3s ease-out;
  display: flex;
  flex-direction: column;
  background-color: var(--primaryColor);
}

.sidebar.mobile {
  z-index: 5; /* above the backdrop */
}

.sidebar.resizing,
.app-content.resizing {
  transition: none;
  user-select: none;
}

.sidebar-nav {
  padding-top: 3.5rem; /* room for the toggle */
  overflow-y: auto;
  overscroll-behavior: contain; /* scrolling the menu never scrolls the page */
}

.sidebarItem {
  display: block;
  margin: 0.125rem 0.5rem;
  padding: 0.625rem 0.75rem;
  border-radius: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-decoration: none;
  font-size: 1.25rem;
  color: var(--accentColor);
  transition: background-color 0.2s ease-out;
}

.sidebarItem:hover,
.sidebarItem:focus-visible,
.sidebarItem.active {
  background-color: var(--secondaryColor);
  color: var(--accentColor);
}

.sidebar-toggle {
  position: fixed;
  top: 0.25rem;
  left: 0.25rem;
  z-index: 6;
  width: 44px;
  height: 44px;
  padding: 0;
  border: none;
  border-radius: 0.5rem;
  background: transparent;
  color: var(--accentColor);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

.sidebar-toggle:hover,
.sidebar-toggle:focus-visible {
  background-color: var(--secondaryColor);
}

.toggle-bar {
  display: block;
  width: 22px;
  height: 2px;
  border-radius: 1px;
  background-color: currentColor;
  transition: transform 0.25s ease-out, opacity 0.2s ease-out;
}

/* Hamburger turns into an X when open */
.sidebar-toggle.open .toggle-bar:nth-child(1) { transform: translateY(7px) rotate(45deg); }
.sidebar-toggle.open .toggle-bar:nth-child(2) { opacity: 0; }
.sidebar-toggle.open .toggle-bar:nth-child(3) { transform: translateY(-7px) rotate(-45deg); }

.sidebar-topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  height: 52px;
  z-index: 3;
  background-color: var(--primaryColor);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
}

.sidebar-resizer {
  position: absolute;
  top: 0;
  right: 0;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  touch-action: none;
}

.sidebar-resizer:hover,
.sidebar-resizer:focus-visible {
  background-color: var(--secondaryColor);
  outline: none;
}

/* One scroll model for every page (T-040): the routed page's root is the app's only scroll
   container, exactly the screen below the mobile top bar (contentStyle adds the bar as a top margin
   and the desktop sidebar as left padding). The document itself never scrolls. Page roots set no
   height, overflow or margin of their own; a child that fills the page uses min-height: 100%. */
.app-content {
  box-sizing: border-box;
  height: calc(100vh - var(--app-topbar-height, 0px));
  height: calc(100dvh - var(--app-topbar-height, 0px));
  flex: none;
  overflow-x: hidden;
  overflow-y: auto;
  transition: padding-left 0.3s ease-out;
}

/* Fixed-height pages (route meta fixedHeight: Dashboard, Board, About Me) don't scroll as a whole;
   their own panels scroll. */
.app-content.app-content--fixed {
  overflow: hidden;
}

/* Mobile menu open: the page keeps its scroll position but can't be scrolled */
.app-content.scroll-locked {
  overflow: hidden !important;
}

.sidebar-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  z-index: 4; /* covers page controls in the menu bar, under the drawer */
  touch-action: none; /* swiping the backdrop doesn't scroll anything */
  overscroll-behavior: contain;
}
</style>
