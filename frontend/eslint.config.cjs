const next = require('@next/eslint-plugin-next');
const react = require('eslint-plugin-react');
const hooks = require('eslint-plugin-react-hooks');
const globals = require('globals');
module.exports = [
  { ignores: ['.next/**','node_modules/**','out/**','coverage/**'] },
  { files: ['**/*.{js,jsx}'],
    languageOptions: { sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.browser, ...globals.node } },
    plugins: { '@next/next': next, react, 'react-hooks': hooks },
    settings: { react: { version: '19.2' }, next: { rootDir: __dirname } },
    rules: { ...next.configs.recommended.rules, ...next.configs['core-web-vitals'].rules,
      ...react.configs.recommended.rules, ...react.configs['jsx-runtime'].rules, ...hooks.configs.recommended.rules,
      'react/prop-types': 'off',
      'no-undef': 'error', 'no-unreachable': 'error', 'no-dupe-keys': 'error' },
  },
  { files: ['**/*.cjs','next.config.js'], languageOptions: { sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-undef': 'error','no-unreachable': 'error','no-dupe-keys': 'error' } },
  { files: ['public/**/*.js'], languageOptions: { globals: globals.worker } },
];
