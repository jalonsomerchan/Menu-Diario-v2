import test from 'node:test'
import assert from 'node:assert/strict'
import { createOfflineAccess } from '../src/lib/offline.js'
import { createApiClient } from '../src/lib/api.js'

const profile = { uid: 'alice', displayName: 'Ana', email: 'ana@example.test' }
const menuPath = 'menudiario/range?from=2026-10-04&to=2026-10-10&include_context=0'
const dishes = { dishes: [{ id: 1, name: 'Lentejas', ingredients: ['Lentejas', 'Cebolla'] }] }
const context = {
  group: { id: 1 },
  preferences: { enabled_meals: ['lunch'] },
  daily_options: [],
  global_alerts: [],
}
const day = { week_start: '2026-09-28', meals: { lunch: { items: ['Lentejas'] } } }
function fixture({ storage, online = true, fetcher, timeoutMs } = {}) {
  let connected = online
  const records = new Map()
  storage ||= {
    getItem: (key) => records.get(key) || null,
    setItem: (key, value) => records.set(key, value),
    removeItem: (key) => records.delete(key),
  }
  const access = createOfflineAccess({
    namespace: 'test-api',
    storage,
    isOnline: () => connected,
    now: () => 123456,
  })
  access.rememberUser(profile)
  const api = createApiClient({ baseUrl: 'https://api.example.test', access, fetcher, timeoutMs })
  return {
    access,
    api,
    records,
    storage,
    setOnline: (value) => {
      connected = value
    },
  }
}
const response = (data, status = 200) =>
  new Response(JSON.stringify({ ok: status < 400, data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

test('successful reads persist by account, reload offline without credentials, and return independent copies', async () => {
  let requests = 0
  const { access, api, records, storage } = fixture({
    fetcher: async (_, options) => {
      requests++
      assert.equal(options.headers.Authorization, 'Bearer secret-token')
      return response(dishes)
    },
  })
  await api.getJson('menudiario/dishes', 'secret-token')
  assert.equal(requests, 1)
  assert.ok(!JSON.stringify([...records]).includes('secret-token'))
  const reloaded = createOfflineAccess({ namespace: 'test-api', storage, isOnline: () => false })
  assert.deepEqual(reloaded.restoreUser(), profile)
  const offlineApi = createApiClient({
    access: reloaded,
    fetcher: () => assert.fail('Offline reads must not fetch'),
  })
  const saved = await offlineApi.getJson('menudiario/dishes', '')
  saved.dishes[0].name = 'Unsaved edit'
  assert.equal(reloaded.read('menudiario/dishes').dishes[0].name, 'Lentejas')
  assert.equal(access.getState().savedAt, 123456)
})

test('manual offline mode survives reload and blocks every write and upload without any requests', async () => {
  let requests = 0
  const { access, api, storage } = fixture({
    fetcher: async () => {
      requests++
      return response(dishes)
    },
  })
  access.save('menudiario/dishes', dishes)
  access.useOffline()
  assert.deepEqual(await api.getJson('menudiario/dishes', 'unused'), dishes)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    await assert.rejects(api.apiRequest('menudiario/save_day', '', { method, body: '{}' }), {
      code: 'offline_read_only',
    })
  }
  assert.throws(() => api.uploadFile('menudiario/upload_dish_photo', '', new Blob(['photo'])), {
    code: 'offline_read_only',
  })
  assert.equal(requests, 0)
  const reload = createOfflineAccess({ namespace: 'test-api', storage })
  assert.equal(reload.getState().manual, true)
  assert.equal(reload.getState().offline, true)
  access.markConnected()
  assert.equal(access.getState().offline, true)
})

test('network loss immediately serves cached reads and blocks writes even before the offline event', async () => {
  const { access, api, setOnline } = fixture({ fetcher: () => assert.fail('Must not fetch') })
  access.save('menudiario/dishes', dishes)
  setOnline(false)
  assert.deepEqual(await api.getJson('menudiario/dishes', ''), dishes)
  assert.equal(access.getState().offline, true)
  await assert.rejects(api.postJson('menudiario/save_dish', '', {}), { code: 'offline_read_only' })
})

test('network failures, server failures and invalid JSON use the last saved data', async () => {
  const failures = [
    async () => {
      throw new TypeError('Failed to fetch')
    },
    async () => response({}, 503),
    async () => new Response('<html>maintenance</html>', { status: 200 }),
  ]
  for (const fetcher of failures) {
    const { access, api } = fixture({ fetcher })
    access.save('menudiario/dishes', dishes)
    assert.deepEqual(await api.getJson('menudiario/dishes', ''), dishes)
    assert.equal(access.getState().offline, true)
    await assert.rejects(api.postJson('menudiario/save_dish', '', {}), {
      code: 'offline_read_only',
    })
  }
})

test('authorization and validation errors never fall back to cached data', async () => {
  for (const status of [400, 401, 403, 404]) {
    for (const payload of [
      JSON.stringify({ ok: false, message: 'Rejected' }),
      '<html>Error</html>',
      'null',
    ]) {
      const { access, api } = fixture({ fetcher: async () => new Response(payload, { status }) })
      access.save('menudiario/dishes', dishes)
      await assert.rejects(
        api.getJson('menudiario/dishes', ''),
        (reason) => reason.status === status,
      )
      assert.equal(access.getState().offline, false)
    }
  }
})

test('timeout uses cache; cancellation by the caller does not change connection state', async () => {
  const fetcher = (_, { signal }) =>
    new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))),
    )
  const { access, api } = fixture({ fetcher, timeoutMs: 5 })
  access.save('menudiario/dishes', dishes)
  assert.deepEqual(await api.getJson('menudiario/dishes', ''), dishes)
  assert.equal(access.getState().offline, true)
  access.markConnected()
  const controller = new AbortController()
  const cancelled = api.getJson('menudiario/dishes', '', { signal: controller.signal })
  controller.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  assert.equal(access.getState().offline, false)
})

test('failed writes are never queued or replayed on reconnect; only a successful read restores online mode', async () => {
  const requests = []
  let failed = true
  const { access, api } = fixture({
    fetcher: async (_, options) => {
      requests.push(options.method || 'GET')
      if (failed) throw new TypeError('Network down')
      return response(context)
    },
  })
  access.save('menudiario/planner_context', context)
  await assert.rejects(api.postJson('menudiario/save_day', '', { day_date: '2026-10-04' }), {
    code: 'network',
  })
  await api.getJson('menudiario/planner_context', '', { reconnect: true })
  assert.equal(access.getState().offline, true)
  failed = false
  await api.getJson('menudiario/planner_context', '', { reconnect: true })
  assert.equal(access.getState().offline, false)
  assert.deepEqual(requests, ['POST', 'GET', 'GET'])
})

test('cache misses are explicit; overlapping ranges only return dates actually cached', async () => {
  const { access, api } = fixture({ online: false, fetcher: () => assert.fail('Must not fetch') })
  await assert.rejects(api.getJson('menudiario/tasks', ''), { code: 'offline_cache_miss' })
  access.save(menuPath, { days: { '2026-10-04': day, '2026-10-05': day } })
  access.save('menudiario/range?from=2026-10-05&to=2026-10-06', { days: { '2026-10-06': day } })
  const cached = await api.getJson('menudiario/range?from=2026-10-03&to=2026-10-08', '')
  assert.deepEqual(Object.keys(cached.days), ['2026-10-06', '2026-10-05', '2026-10-04'])
  await assert.rejects(api.getJson('menudiario/range?from=2027-01-01&to=2027-01-07', ''), {
    code: 'offline_cache_miss',
  })
})

test('confirmed menu, dish, task and notification changes update the cache', () => {
  const { access } = fixture()
  access.save('menudiario/settings_context', {
    ...context,
    notifications: [{ id: 1, read: false }],
    notification_unread_count: 1,
  })
  access.save('menudiario/dishes', dishes)
  access.save(menuPath, { days: { '2026-10-04': day } })
  const changed = { meals: { lunch: { items: ['Tortilla'] } } }
  access.save(
    'menudiario/save_day',
    { day: changed },
    { day_date: '2026-10-04', week_start: '2026-09-28' },
  )
  assert.deepEqual(access.read(menuPath).days['2026-10-04'].meals, changed.meals)
  access.save('menudiario/move_dish', {
    menus: [{ week_start: '2026-09-28', days: { '2026-10-04': { meals: {} } } }],
  })
  assert.deepEqual(access.read(menuPath).days['2026-10-04'].meals, {})
  access.save('menudiario/upload_dish_photo', {
    dish: { ...dishes.dishes[0], photo_url: '/new.jpg' },
  })
  assert.equal(access.read('menudiario/dishes').dishes[0].photo_url, '/new.jpg')
  access.save('menudiario/save_task', {
    tasks: [{ id: 7, status: 'completed' }],
    pending_task_count: 0,
  })
  assert.equal(access.read('menudiario/tasks').tasks[0].status, 'completed')
  access.save('menudiario/mark_notification_read', { notification_unread_count: 0 }, { id: 1 })
  assert.equal(access.read('menudiario/settings_context').notifications[0].read, true)
  access.save('menudiario/dish_stats?dish_id=1', { stats: { total: 3, my_rating: 1 } })
  access.save(
    'menudiario/save_dish_rating',
    { rating: { my_rating: 4, average: 4, count: 1, total: 4 } },
    { dish_id: 1 },
  )
  assert.equal(access.read('menudiario/dish_stats?dish_id=1').stats.my_rating, 4)
})

test('accounts and API environments are isolated; group changes and logout remove prior data', () => {
  const { access, storage } = fixture()
  access.save('menudiario/planner_context', context)
  access.save('menudiario/dishes', dishes)
  access.save(menuPath, { days: { '2026-10-04': day } })
  access.rememberUser({ uid: 'bob' })
  assert.equal(access.read('menudiario/dishes'), null)
  access.rememberUser(profile)
  assert.deepEqual(access.read('menudiario/dishes').dishes, dishes.dishes)
  const otherApi = createOfflineAccess({ namespace: 'other-api', storage })
  assert.equal(otherApi.restoreUser(), null)
  access.save('menudiario/join_group', { group: { id: 2 } })
  assert.equal(access.read(menuPath), null)
  assert.equal(access.read('menudiario/dishes'), null)
  access.forgetUser()
  assert.equal(access.restoreUser(), null)
  assert.equal(access.needsSignOut(), true)
  access.rememberUser(profile)
  assert.equal(access.read('menudiario/dishes'), null)
  assert.equal(access.needsSignOut(), false)
})

test('in-flight reads cannot populate another account or return data after logout', async () => {
  let complete
  const { access, api } = fixture({
    fetcher: () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  })
  const request = api.getJson('menudiario/dishes', '')
  access.rememberUser({ uid: 'bob' })
  complete(response(dishes))
  await assert.rejects(request, { code: 'session_changed' })
  assert.equal(access.read('menudiario/dishes'), null)
})

test('storage corruption or quota failures do not break reads, and persistence failure is visible', () => {
  const storage = {
    getItem: () => 'broken JSON',
    setItem: () => {
      throw new Error('Quota exceeded')
    },
    removeItem: () => {},
  }
  const { access } = fixture({ storage })
  access.save('menudiario/dishes', dishes)
  assert.equal(access.getState().cacheError, true)
  access.goOffline()
  assert.deepEqual(access.read('menudiario/dishes'), dishes)
})
