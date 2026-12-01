import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// base: './' keeps asset paths relative so the same build can be wrapped by Tauri.
export default defineConfig({
  plugins: [react()],
  base: './',
  server: {
    port: 5183,
    strictPort: true,
    host: '127.0.0.1',
    // The headless test browser keeps its profile under shots/, which would
    // otherwise trigger endless HMR reloads.
    watch: { ignored: ['**/shots/**', '**/samples/**'] },
  },
  build: { target: 'chrome110', assetsInlineLimit: 0 },
})
