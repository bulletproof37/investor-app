import { defineConfig } from 'vite';

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'";

export default defineConfig({
  base: './', // läuft unter jedem Pfad, auch unter /investor-app/ auf GitHub Pages
  build: { assetsInlineLimit: 0 },
  plugins: [{
    name: 'csp', apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  }],
});
