import js from '@eslint/js'
import globals from 'globals'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'coverage', 'playwright-report', 'test-results', '.expo', 'expo-env.d.ts', 'cf-token.mjs', 'cf-token2.mjs', 'cf-token3.mjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { ecmaVersion: 2022, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // core/ は React Native へそのまま持っていく。DOM も React も触らせん。
    // このルールが壊れると「移植できる芯」という前提そのものが崩れる。
    files: ['src/core/**/*.ts'],
    languageOptions: { globals: {} },
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'window', message: 'core/ は DOM 非依存。renderer 側でやる' },
        { name: 'document', message: 'core/ は DOM 非依存。renderer 側でやる' },
        { name: 'navigator', message: 'core/ は DOM 非依存。renderer 側でやる' },
        { name: 'localStorage', message: 'core/ は DOM 非依存。renderer 側でやる' },
        { name: 'SVGElement', message: 'core/ は DOM 非依存。renderer 側でやる' },
        { name: 'DOMPoint', message: 'core/ は DOM 非依存。renderer 側でやる' },
      ],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'react/*', 'react-dom/*'], message: 'core/ は React 非依存' },
            { group: ['**/ui/**', '../ui/*', '**/app/**', '../app/*'], message: 'core/ は renderer（ui/・app/）に依存せん（依存の向きは逆）' },
            { group: ['expo-router', 'expo-router/*'], message: 'core/ はルータに依存せん' },
            { group: ['react-native', 'react-native/*', 'react-native-*', 'expo', 'expo-*', '@expo/*'], message: 'core/ は RN にも依存せん。renderer を差し替えられるのが芯の価値' },
          ],
        },
      ],
    },
  },
  {
    // Artifact として配る単一 HTML の中身。ブラウザで直に走るので DOM グローバルを許す。
    files: ['tools/calibrator/**/*.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: globals.browser },
    rules: {
      'no-undef': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'no-console': 'off',
    },
  },
  {
    files: ['scripts/**/*.ts', 'scripts/**/*.mjs', '*.config.ts', '*.config.mjs', 'e2e/**/*.ts', '.github/script/**/*.js', '.github/ci/**/*.mjs'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'off' },
  },
  {
    // GitHub Actions から直接 node で走る道具。package.json に type module を足さない限り CommonJS が正しいので、
    // TypeScript 向けの require 禁止はここでは効かせない。
    files: ['.github/script/**/*.js'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Maestro の runScript で走る。http・json・output は Maestro が渡し、大文字は maestro test -e と runScript の env
    files: ['.maestro/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        console: 'readonly',
        http: 'readonly',
        json: 'readonly',
        output: 'writable',
        WORKER: 'readonly',
        TOKEN: 'readonly',
        CHECK: 'readonly',
      },
    },
    rules: { 'no-console': 'off' },
  },
)
