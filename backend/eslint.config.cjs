const globals = require('globals');
// Correctness baseline, deliberately independent of formatting/unused-code cleanup.
const rules = Object.fromEntries([
  'constructor-super','for-direction','getter-return','no-async-promise-executor',
  'no-class-assign','no-compare-neg-zero','no-cond-assign','no-const-assign',
  'no-constant-binary-expression','no-debugger','no-dupe-args','no-dupe-class-members',
  'no-dupe-else-if','no-dupe-keys','no-duplicate-case','no-ex-assign','no-fallthrough',
  'no-func-assign','no-import-assign','no-invalid-regexp','no-irregular-whitespace',
  'no-loss-of-precision','no-new-native-nonconstructor','no-obj-calls',
  'no-redeclare','no-self-assign','no-setter-return',
  'no-this-before-super','no-undef','no-unexpected-multiline','no-unreachable',
  'no-unreachable-loop','no-unsafe-finally','no-unsafe-negation','no-unsafe-optional-chaining',
  'no-with','require-yield','use-isnan','valid-typeof',
].map(name => [name, 'error']));
module.exports = [
  // Unwired manual probes are excluded; lint never executes these scripts.
  { ignores: ['**/node_modules/**','**/coverage/**','**/dist/**','**/generated/**','generator.js','test-redis.js'] },
  { files: ['**/*.cjs','**/*.js'], languageOptions: { sourceType: 'commonjs', globals: globals.node }, rules },
  { files: ['**/*.js'], languageOptions: { sourceType: 'module' } },
  { files: ['tests/frontend/**'], languageOptions: { globals: globals.browser } },
];
