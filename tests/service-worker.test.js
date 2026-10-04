import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

async function workerFixture() {
  const handlers = new Map()
  const stores = new Map()
  let fetcher = async (request) =>
    new Response(`asset: ${typeof request === 'string' ? request : request.url}`, {
      headers: { 'Content-Type': 'text/html' },
    })
  let skipped = false
  let claimed = false
  const scope = 'https://app.example.test/menu/'
  const cacheStore = (key) => {
    if (!stores.has(key)) stores.set(key, new Map())
    const entries = stores.get(key)
    const cacheKey = (request) => (typeof request === 'string' ? request : request.url)
    return {
      async addAll(urls) {
        for (const url of urls) entries.set(url, await fetcher(url))
      },
      async put(request, response) {
        entries.set(cacheKey(request), response)
      },
      async match(request) {
        return entries.get(cacheKey(request))?.clone()
      },
    }
  }
  const source = (await readFile(new URL('../public/sw.js', import.meta.url), 'utf8'))
    .replace('__BUILD_VERSION__', 'test-build')
    .replace(
      '/* __BUILD_ASSETS__ */ []',
      JSON.stringify(['./assets/main-test.js', './assets/main-test.css']),
    )
  vm.runInNewContext(source, {
    self: {
      registration: { scope },
      location: { origin: 'https://app.example.test' },
      addEventListener: (name, listener) => handlers.set(name, listener),
      skipWaiting: async () => {
        skipped = true
      },
      clients: {
        claim: async () => {
          claimed = true
        },
      },
    },
    caches: {
      open: async (key) => cacheStore(key),
      keys: async () => [...stores.keys()],
      delete: async (key) => stores.delete(key),
    },
    fetch: (...args) => fetcher(...args),
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  })
  const lifecycle = async (name) => {
    let pending
    handlers.get(name)({
      waitUntil: (promise) => {
        pending = promise
      },
    })
    await pending
  }
  const request = (overrides = {}) => {
    let pending
    handlers.get('fetch')({
      request: {
        method: 'GET',
        url: `${scope}assets/main-test.js`,
        mode: 'cors',
        destination: 'script',
        ...overrides,
      },
      respondWith: (promise) => {
        pending = promise
      },
    })
    return pending
  }
  return {
    stores,
    lifecycle,
    request,
    setFetch: (next) => {
      fetcher = next
    },
    flags: () => ({ skipped, claimed }),
    scope,
  }
}

test('installation precaches executable assets and offline navigation works immediately under a subpath', async () => {
  const worker = await workerFixture()
  await worker.lifecycle('install')
  const cache = worker.stores.get('menu-diario-shell-v3-test-build')
  assert.ok(cache.has(`${worker.scope}assets/main-test.js`))
  assert.ok(cache.has(`${worker.scope}assets/main-test.css`))
  assert.equal(worker.flags().skipped, true)
  worker.setFetch(async () => {
    throw new TypeError('Offline')
  })
  const script = await worker.request()
  assert.match(await script.text(), /main-test.js/)
  const page = await worker.request({
    url: `${worker.scope}compra`,
    mode: 'navigate',
    destination: 'document',
  })
  assert.match(await page.text(), /index.html/)
})

test('failed navigation responses never overwrite the cached app shell', async () => {
  const worker = await workerFixture()
  await worker.lifecycle('install')
  worker.setFetch(
    async () =>
      new Response('<html>Maintenance</html>', {
        status: 503,
        headers: { 'Content-Type': 'text/html' },
      }),
  )
  const failed = await worker.request({
    url: `${worker.scope}platos`,
    mode: 'navigate',
    destination: 'document',
  })
  assert.match(await failed.text(), /index.html/)
  worker.setFetch(async () => {
    throw new TypeError('Offline')
  })
  const offline = await worker.request({ mode: 'navigate', destination: 'document' })
  assert.match(await offline.text(), /index.html/)
})

test('activation only removes this app shell caches; API requests and writes bypass the worker', async () => {
  const worker = await workerFixture()
  worker.stores.set('other-app-cache', new Map())
  worker.stores.set('menu-diario-shell-v2', new Map())
  await worker.lifecycle('install')
  await worker.lifecycle('activate')
  assert.ok(worker.stores.has('other-app-cache'))
  assert.ok(!worker.stores.has('menu-diario-shell-v2'))
  assert.equal(worker.flags().claimed, true)
  assert.equal(
    worker.request({
      method: 'POST',
      url: 'https://api.example.test/menudiario/save_day',
      destination: '',
    }),
    undefined,
  )
  assert.equal(
    worker.request({ url: 'https://api.example.test/menudiario/dishes', destination: '' }),
    undefined,
  )
  assert.equal(
    worker.request({ url: `${worker.scope}api/menudiario/dishes`, destination: '' }),
    undefined,
  )
})
