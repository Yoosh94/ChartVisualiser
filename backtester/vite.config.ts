import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import process from 'node:process'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      // The local Node server: saved data and tags (npm start runs it with the app).
      '/api': {
        target: `http://localhost:${process.env.AI_PROXY_PORT || 8787}`,
        changeOrigin: true,
      },
    },
  },
})
