import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      'node_modules/**',
      'test-results/**',
      'tests/e2e/**',
      'tests/perf/**/*.mjs',
      'scripts/**/*',
      // A bancada de comparação (W6) é ferramental Node com testes próprios: sai do ignore amplo
      // de scripts e recebe os globals de Node logo abaixo (o comando da ficha lint-a a pasta).
      '!scripts/render-benchmark/**',
      '!scripts/render-blender/**',
      'docs/revit_ui_reference/**',
      'docs/**',
      // Alvos Rust (Tauri e crates): JS gerado pelo codegen/tauri-build, nunca é fonte nossa.
      '**/target/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // docs/01 §9: arquivos pequenos. Testes ficam de fora.
      'max-lines': ['error', { max: 420, skipBlankLines: true, skipComments: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      'no-restricted-syntax': ['error', { selector: "CallExpression[callee.name='eval']", message: 'eval é proibido.' }],
    },
  },
  { files: ['**/*.test.{ts,tsx}'], rules: { 'max-lines': 'off' } },
  // Ferramental de benchmark do render roda em Node (Buffer/process/console).
  { files: ['tests/render/**/*.mjs'], languageOptions: { globals: { ...globals.node } } },
  // Ferramental de apoio: roda em Node e, dentro do navegador de captura, usa os globais da página.
  {
    files: ['tools/vitrine/**/*.{mjs,mts}'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }] },
  },
  { files: ['scripts/render-benchmark/**/*.mjs'], languageOptions: { globals: { ...globals.node } } },
  { files: ['scripts/render-blender/**/*.mjs'], languageOptions: { globals: { ...globals.node } } },
  // Gerado a partir de crates/geom-wasm/schema/cena-v*.json (scripts/gerar-esquema-kernel.mjs): cresce com o esquema.
  { files: ['**/*.gerado.ts'], rules: { 'max-lines': 'off' } },
);
