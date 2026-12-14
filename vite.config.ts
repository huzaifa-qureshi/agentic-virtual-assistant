import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/** https://github.com/<owner>/<repo> from package.json "repository": the one place the repo is named. */
function repoUrl(): string {
  const { repository: r } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const m = /github\.com[/:]([^/]+)\/([^/#]+?)(?:\.git)?(?:#.*)?$/.exec((typeof r === 'string' ? r : r?.url) ?? '');
  if (!m) throw new Error('package.json "repository" must be a GitHub URL.');
  return `https://github.com/${m[1]}/${m[2]}`;
}

export default defineConfig({
  root: 'web',
  plugins: [react()],
  define: { __VA_REPO_URL__: JSON.stringify(repoUrl()) },
  build: { outDir: '../dist/web', emptyOutDir: true },
  server: {
    port: 5177,
    proxy: { '/api': { target: 'http://127.0.0.1:4777', changeOrigin: false } },
  },
});
