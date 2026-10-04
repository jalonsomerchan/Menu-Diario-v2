import { fileURLToPath, URL } from 'node:url'
import process from 'node:process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const githubPagesBase = repositoryName ? `/${repositoryName}/` : '/'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages project sites are served below /<repository-name>/.
  // VITE_BASE_PATH can override this for a custom domain or another host.
  base: process.env.VITE_BASE_PATH || (process.env.GITHUB_ACTIONS ? githubPagesBase : '/'),
  plugins: [
    vue(),
    vueDevTools(),
    {
      name: 'offline-app-shell',
      apply: 'build',
      async writeBundle(options, bundle) {
        const assets = Object.keys(bundle)
          .filter((path) => /\.(js|css)$/.test(path))
          .sort()
        const source = await readFile(new URL('./public/sw.js', import.meta.url), 'utf8')
        const index = await readFile(resolve(options.dir, 'index.html'), 'utf8')
        const version = createHash('sha256')
          .update(source + index + assets.join('\n'))
          .digest('hex')
          .slice(0, 12)
        const worker = source
          .replace('__BUILD_VERSION__', version)
          .replace('/* __BUILD_ASSETS__ */ []', JSON.stringify(assets.map((path) => `./${path}`)))
        await writeFile(resolve(options.dir, 'sw.js'), worker)
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
