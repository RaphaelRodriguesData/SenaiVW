import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// base './' permite abrir o build em qualquer pasta ou servidor estático.
// `npm run build:offline` (mode "single") gera UM arquivo .html com tudo dentro:
// abre com duplo clique, sem Node, sem servidor e sem internet.
// `npm run build:vr` (mode "vr") gera o arquivo único da versão para óculos VR Box (celular).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' || mode === 'vr' || mode === 'vrexp' ? [react(), viteSingleFile()] : [react()],
  build: {
    chunkSizeWarningLimit: 8000,
    ...(mode === 'single' ? { outDir: 'dist-offline', assetsInlineLimit: 100_000_000, copyPublicDir: false } : {}),
    ...(mode === 'vr'
      ? { outDir: 'dist-vr', assetsInlineLimit: 100_000_000, copyPublicDir: false, rollupOptions: { input: 'vr.html' } }
      : {}),
    ...(mode === 'vrexp'
      ? { outDir: 'dist-vr-exp', assetsInlineLimit: 100_000_000, copyPublicDir: false, rollupOptions: { input: 'vr-explodida.html' } }
      : {}),
  },
}))
