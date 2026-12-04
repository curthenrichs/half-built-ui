import { defineConfig } from "astro/config";

/* Built by component-props-build.test.ts. The output goes under
   node_modules: the prerender step resolves packages from there, and
   nothing lands in the tree. */
export default defineConfig({
  root: import.meta.dirname,
  outDir: "../../../../node_modules/.cache/component-props/dist",
  cacheDir: "../../../../node_modules/.cache/component-props/cache",
  devToolbar: { enabled: false },
  compressHTML: false,
});
