// Colours that JavaScript needs as values (T-037). CSS uses the tokens in views/cssViews/globals.css;
// keep the two in step. Outside this file and globals.css, e2e/no-hardcoded-colors-unit.spec.js fails
// on these literals.

// Default colour of a new task list, event or recurring rule.
export const DEFAULT_ITEM_COLOR = '#2196f3';

// For places that must hold a colour value, not a CSS variable (canvas, stored data, inline SVG).
export const DANGER_COLOR = '#e53935';
export const SUCCESS_COLOR = '#43a047';
