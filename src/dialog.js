// Keyboard and focus behaviour shared by every dialog (T-037): GenericModal and the calendar Drawer.
//
//   const dialog = createDialog({ onEscape: () => this.$emit('close') });
//   dialog.open(rootEl);       // after the dialog is in the DOM: focus moves inside
//   <div @keydown="dialog.onKeydown">…</div>  // on the dialog's root (or its overlay)
//   dialog.close();            // when it closes or unmounts: focus goes back to the opener
//
// - Escape calls onEscape (a widget inside that wants Escape for itself must stopPropagation).
//   Tab and Shift+Tab wrap inside the dialog.
// - Only the newest open dialog reacts, so a confirm opened from a modal closes alone.
// - If focus has left the dialog anyway (e.g. a click on a persistent backdrop), the next Tab or
//   Escape is handled from the document and focus is pulled back in.

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',');

const openDialogs = [];

/**
 * Visible, focusable elements inside `root`, in tab order (DOM order; positive tabindex isn't used).
 * Elements under an `inert` ancestor (e.g. a collapsed DownwardExpandContent) can't take focus.
 */
export function focusableIn(root) {
  if (!root) return [];
  return [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0 && !el.closest('[inert]'));
}

export function createDialog({ onEscape, initialFocus } = {}) {
  const state = { root: null, opener: null, onDocumentKeydown: null };

  const isTop = () => openDialogs[openDialogs.length - 1] === state;

  function trapTab(event) {
    const items = focusableIn(state.root);
    if (!items.length) {
      event.preventDefault();
      state.root.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (!state.root.contains(active) || active === state.root) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function handle(event) {
    if (!state.root || !isTop()) return false;
    // Escape always closes, even if a widget called preventDefault (vue-color's pickers prevent every
    // key). A widget that needs Escape for itself (e.g. to close its own popup) must stopPropagation.
    if (event.key === 'Escape') {
      event.preventDefault();
      if (onEscape) onEscape(event);
      return true;
    }
    if (event.key === 'Tab' && !event.defaultPrevented) {
      trapTab(event);
      return true;
    }
    return false;
  }

  return {
    /** Bind to @keydown on the dialog root (or the overlay around it). */
    onKeydown(event) {
      // stop here so an outer dialog, the toasts and the sidebar don't also react
      if (handle(event)) event.stopPropagation();
    },

    open(root) {
      if (!root || state.root) return;
      state.root = root;
      state.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      openDialogs.push(state);
      state.onDocumentKeydown = (event) => {
        if (state.root && !state.root.contains(event.target)) handle(event);
      };
      document.addEventListener('keydown', state.onDocumentKeydown);
      const target = (initialFocus && initialFocus(root)) || focusableIn(root)[0] || root;
      target.focus({ preventScroll: true });
    },

    close() {
      if (!state.root) return;
      document.removeEventListener('keydown', state.onDocumentKeydown);
      const index = openDialogs.indexOf(state);
      if (index !== -1) openDialogs.splice(index, 1);
      const hadFocus = state.root.contains(document.activeElement) || document.activeElement === document.body;
      state.root = null;
      const opener = state.opener;
      state.opener = null;
      // give focus back only if it was still in the dialog (or lost); never steal it from elsewhere
      if (hadFocus && opener && opener.isConnected) opener.focus({ preventScroll: true });
    },
  };
}
