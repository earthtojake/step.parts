import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".agents/**",
    "out/**",
    "build/**",
    "node_modules/**",
    "next-env.d.ts",
    // Cloudflare build output.
    ".open-next/**",
    ".wrangler/**",
    "public/_catalog/**",
  ]),
]);

export default eslintConfig;
