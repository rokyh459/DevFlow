import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'dist', target: 'es2022', assetsInlineLimit: 0,
    // three.js is loaded after the page shows, as its own file.
    chunkSizeWarningLimit: 700,
    rollupOptions: { output: { manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : undefined) } },
  },
  server: { port: 5180 },
})
