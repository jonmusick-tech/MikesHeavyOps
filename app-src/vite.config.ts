import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    // One bundle on purpose. Split chunks from an old deployment disappear from GitHub Pages and break tabs left open.
    chunkSizeWarningLimit: 1400,
  },
  test: { include: ['tests/**/*.test.ts'] },
})
