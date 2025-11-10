import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,            // listen 0.0.0.0
    port: 5173,            // đúng port bạn đang expose
    allowedHosts: ['react-iot.haonika.id.vn'],
    // HMR qua Cloudflare Tunnel
    hmr: {
      host: 'react-iot.haonika.id.vn',
      protocol: 'wss',
      clientPort: 443,     // bắt buộc khi đi qua HTTPS proxy
    },
  },
  // nếu bạn dùng `vite preview` thay vì `vite`:
  preview: {
    allowedHosts: ['react-iot.haonika.id.vn'],
  },
})
