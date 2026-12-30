import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  // Keep the simulator's physical tile and settlement checks in browser builds.
  resolve: {
    alias: { "node:assert/strict": fileURLToPath(new URL("./src/play/assert.js", import.meta.url)) },
  },
  build: {
    outDir: "dist/client",
    // Keep the actor weights cacheable across unrelated UI releases.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith("/src/policy/weights.js")) return "ppo03-weights";
        },
      },
    },
  },
  optimizeDeps: {
    include: ["react", "react-dom/client"],
  },
  server: {
    host: "0.0.0.0",
    allowedHosts: ["terminal.local"],
    warmup: {
      clientFiles: ["./src/main.jsx"],
    },
  },
  plugins: [react()],
});
