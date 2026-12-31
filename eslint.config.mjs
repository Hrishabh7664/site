import js from '@eslint/js';
import typescriptParser from '@typescript-eslint/parser';

const correctnessRules = Object.fromEntries([
  'no-dupe-args',
  'no-dupe-keys',
  'no-duplicate-case',
  'no-loss-of-precision',
  'no-unreachable',
].map(rule => [rule, js.configs.recommended.rules[rule]]));

export default [
  { ignores: ['**/dist/**', '**/node_modules/**', '**/test-results/**'] },
  { files: ['**/*.{js,mjs,ts,tsx}'], rules: correctnessRules },
  { files: ['**/*.{ts,tsx}'], languageOptions: { parser: typescriptParser } },
];
