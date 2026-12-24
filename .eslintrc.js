// ESLint config (moved here from package.json "eslintConfig" in T-038 so the exceptions can carry
// their reasons). `npm run lint` must stay at 0 errors and 0 warnings; `npm run check` runs it first.
module.exports = {
  root: true,
  env: {
    node: true,
  },
  extends: [
    'plugin:vue/vue3-essential',
  ],
  parserOptions: {
    parser: '@babel/eslint-parser',
  },
  rules: {},
  overrides: [
    {
      // Button.vue is a `<script setup>` component, so its name comes from the file name, and
      // eslint-plugin-vue 8 doesn't read `defineOptions({ name })`. T-037 replaces/deletes it;
      // renaming the file now would touch every importer for nothing. Remove this entry with it.
      files: ['src/components/GeneralComponents/Button.vue'],
      rules: {
        'vue/multi-word-component-names': 'off',
      },
    },
  ],
};
