import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
const compose = process.env.GUILD_DEV_IN_COMPOSE === '1';
export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: command === 'build' || compose ? '/games/slither/' : '/',
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    watch: compose ? { usePolling: true, interval: 500 } : undefined,
  },
}));
