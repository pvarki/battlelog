import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import importSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig([
  globalIgnores([
    ".claude/worktrees/**",
    "**/dist/**",
    "**/coverage/**",
    "server/uploads/**",
    "server/src/env.d.ts",
  ]),
  {
    files: ["**/*.{js,jsx,cjs,mjs,ts,tsx,cts,mts}"],
    extends: [js.configs.recommended],
    plugins: { "simple-import-sort": importSort },
    rules: {
      "simple-import-sort/imports": [
        "error",
        { groups: [["^\\u0000", "^node:", "^@?\\w", "^", "^\\."]] },
      ],
      "simple-import-sort/exports": "error",
    },
  },
  { files: ["**/*.{ts,tsx,cts,mts}"], extends: [tseslint.configs.recommended] },
  {
    files: ["**/*.{js,cjs,mjs}"],
    ignores: ["web/src/**"],
    languageOptions: { globals: globals.node },
  },
  {
    files: ["{web,rm-guide}/src/**/*.{js,jsx,mjs,ts,tsx,mts}"],
    languageOptions: { globals: globals.browser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
]);
