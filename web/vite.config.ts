import { defineConfig } from "vite";

export default defineConfig({
  // Otherwise the first worker request triggers a reload and drops pasted input.
  optimizeDeps: { include: ["typescript", "diff"] },
});
