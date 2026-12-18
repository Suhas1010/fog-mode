import {defineConfig} from 'vite';
import {resolve} from 'node:path';

export default defineConfig({
  build:{rollupOptions:{input:{app:resolve('index.html'),sw:resolve('src/sw.ts')},output:{entryFileNames:chunk=>chunk.name==='sw'?'sw.js':'assets/[name]-[hash].js'}}},
  server: {
    proxy: {
      '/sam-api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/sam-api/, '')
      }
    }
  }
});
