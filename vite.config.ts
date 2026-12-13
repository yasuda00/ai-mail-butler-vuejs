import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const { AUTH_API_TARGET = 'http://localhost:3000' } = loadEnv(mode, process.cwd(), 'AUTH_API_TARGET')
  const { APP_PUBLIC_URL } = loadEnv(mode, process.cwd(), 'APP_PUBLIC_URL')
  return {
    plugins: [vue(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      strictPort: true,
      allowedHosts: APP_PUBLIC_URL ? [new URL(APP_PUBLIC_URL).hostname] : [],
      proxy: { '/api/auth/': AUTH_API_TARGET, '/api/mail-butler/': AUTH_API_TARGET },
    },
  }
})