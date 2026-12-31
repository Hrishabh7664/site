import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const compose = process.env.GUILD_DEV_IN_COMPOSE === '1';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    allowedHosts: compose ? ['web', 'gateway'] : undefined,
    watch: compose ? { usePolling: true, interval: 500 } : undefined,
    proxy: compose ? {
      '/games/slither': { target: 'http://slither:5174', ws: true },
    } : {
      '/api': 'http://127.0.0.1:8080',
      '/socket.io': { target: 'http://127.0.0.1:8080', ws: true },
    },
  },
});
