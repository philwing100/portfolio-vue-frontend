// ESLint config (moved here from package.json "eslintConfig" in T-038 so the exceptions can carry
// their reasons). `npm run lint` must stay at 0 errors and 0 warnings; `npm run check` runs it first.
module.exports = {
  root: true,
  env: {
    node: true,
    browser: true,
    es2020: true, // globalThis
    'vue/setup-compiler-macros': true, // defineProps / defineEmits in <script setup>
  },
  extends: [
    'plugin:vue/vue3-essential',
  ],
  parserOptions: {
    parser: '@babel/eslint-parser',
  },
  rules: {
    // A name used but never imported or declared (e.g. a re-exported constant used locally without an
    // import) is a runtime ReferenceError; T-042 shipped one to a branch before this was on.
    'no-undef': 'error',
  },
};
