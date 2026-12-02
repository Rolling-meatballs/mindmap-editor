import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Hosts: JetBrains JCEF (served at http://mindmap/), VS Code webviews and web
// pages embedding it from any sub-path. JCEF's runtime is Chromium 137, so we target modern output; the conservative
// chrome87 target from the spike is no longer needed. Tailwind v4 emits modern
// CSS (cascade layers, @property), hence a recent cssTarget.
export default defineConfig({
  // Relative base: the build works from any sub-path (/mindmap-editor/ etc.).
  // JCEF serves it at the origin root, where './' resolves the same way.
  base: './',
  plugins: [react(), tailwindcss()],
  server: { port: 5188, host: '127.0.0.1' },
  build: {
    target: 'chrome120',
    cssTarget: 'chrome120',
    outDir: 'dist',
    emptyOutDir: true,
    // demo.html is the reference web host (iframe embedding); ship it so
    // integrators can open it next to the editor.
    rollupOptions: { input: { index: 'index.html', demo: 'demo.html' } },
  },
});
