import { defineConfig } from 'vite';

// versi build ikut tercatat di tiap laporan error (SHA commit di CI, 'dev' di lokal)
const BUILD = (process.env.GITHUB_SHA || 'dev').slice(0, 7);

export default defineConfig({
  define: { __BUILD__: JSON.stringify(BUILD) },
  server: {
    port: 5180,
    host: true,
    // game server (npm run dev menjalankan keduanya)
    proxy: { '/ws': { target: 'ws://localhost:3001', ws: true }, '/api': { target: 'http://localhost:3001' } },
  },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 700, // chunk three ~540 KB (137 KB gzip) memang wajar
    rolldownOptions: {
      output: {
        // vendor dipisah supaya cache-nya tetap awet saat kode game berubah
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\/]three[\/]/ },
            { name: 'cannon', test: /node_modules[\/]cannon-es[\/]/ },
          ],
        },
      },
    },
  },
});
