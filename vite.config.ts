import { defineConfig } from "vite";

// host:true expone el server en la red local / Tailscale, no solo en localhost.
// Asi podes abrir el dev server desde el celu mientras desarrollas.
export default defineConfig({
  server: {
    host: true,
    port: 5173,
  },
  build: {
    outDir: "dist",
    target: "es2022",
  },
});
