import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', proxy: { '/api': process.env.API_PROXY_TARGET || 'http://127.0.0.1:3001' } },
  test: { environment: 'node', include: ['tests/**/*.test.ts'], testTimeout: 10_000 }
});
