import path from 'node:path';
import react from '@vitejs/plugin-react';
import Unfonts from 'unplugin-fonts/vite';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const host = process.env.TAURI_DEV_HOST;
const envDir = path.resolve(__dirname, '../..');

// React Scan must load before React, so inject it ahead of main.tsx in dev only.
const reactScan = (): Plugin => ({
  name: 'react-scan',
  apply: (_, { command, mode }) =>
    command === 'serve' &&
    loadEnv(mode, envDir, 'DMM_REACT_SCAN').DMM_REACT_SCAN === '1',
  transformIndexHtml: () => [
    {
      tag: 'script',
      attrs: { type: 'module', src: '/src/lib/react-scan.ts' },
      injectTo: 'head-prepend',
    },
  ],
});

// https://vitejs.dev/config/
export default defineConfig(async () => ({
  envDir,
  plugins: [
    reactScan(),
    react(),
    Unfonts({
      custom: {
        families: [
          {
            name: 'Forevs',
            local: 'Forevs',
            src: './src/assets/fonts/primary/*.otf',
          },
        ],
        display: 'auto',
        preload: true,
        prefetch: false,
        injectTo: 'head-prepend',
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
    // @hookform/resolvers imports zod without declaring it, and pnpm doesn't hoist it.
    dedupe: ['react', 'react-dom', 'zod'],
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'react/jsx-runtime'],
  },
  build: {
    rolldownOptions: {
      output: {
        // V8 stores a script as two bytes a character once one falls outside Latin-1.
        charset: 'ascii',
        codeSplitting: {
          // Splitting by shared module alone spreads startup over some 300
          // files, each a separate request through the app's own protocol.
          groups: [{ name: 'startup', tags: ['$initial'] }],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host,
    hmr: host
      ? {
          protocol: 'ws',
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ['**/src-tauri/**', '**/target/**'],
    },
  },
}));
