import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import api from './server/api.js'

export default defineConfig(({ mode }) => ({
  plugins: [react(), api(loadEnv(mode, process.cwd(), ''))],
  build: { chunkSizeWarningLimit: 1500 },
}))
