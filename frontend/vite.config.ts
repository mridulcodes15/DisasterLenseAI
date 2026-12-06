import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The frontend calls /api/... on its own origin; Vite forwards those requests
// to the FastAPI backend. One address for the browser means no CORS issues and
// it works in browsers that block calls to other local ports.
const backend = process.env.DISASTERLENSE_BACKEND || 'http://127.0.0.1:8000'
const proxy = { '/api': { target: backend, changeOrigin: true, timeout: 180_000, proxyTimeout: 180_000 } }

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy },
})
