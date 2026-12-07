import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5180,
    host: true,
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
