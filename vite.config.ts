import { defineConfig } from 'vite';
import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
  resolve: {
    alias: {
      '@': path.resolve(process.cwd(), 'src/renderer/src'),
    },
  },
  optimizeDeps: {
    entries: ['index.html'],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            {
              name: 'vendor-codemirror-langs',
              test: /node_modules[\\/](@codemirror[\\/]lang-[^\\/]+|@lezer[\\/](xml|html|css|javascript|json|yaml|common|autocomplete))[\\/]/,
              priority: 18,
            },
            {
              name: 'vendor-codemirror',
              test: /node_modules[\\/](@codemirror|@lezer|codemirror|crelt|style-mod|w3c-keyname|@marijn)[\\/]/,
              priority: 15,
            },
            {
              name: 'vendor-tauri',
              test: /node_modules[\\/]@tauri-apps[\\/]/,
              priority: 10,
            },
            {
              name: 'vendor',
              test: /node_modules[\\/]/,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**', '**/dist/**', '**/release/**'],
    },
    warmup: {
      clientFiles: ['./src/renderer/src/main.tsx'],
    },
  },
});
