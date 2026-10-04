const contextFields = [
  'preferences',
  'group',
  'daily_options',
  'global_alerts',
  'notifications',
  'notification_unread_count',
  'telegram',
  'dishes',
  'ingredients',
  'ingredient_list',
  'supermarkets',
  'tasks',
  'pending_task_count',
]
const cachedEndpoints = {
  'menudiario/planner_context': ['preferences', 'group'],
  'menudiario/settings_context': ['preferences', 'group'],
  'menudiario/dishes': ['dishes'],
  'menudiario/ingredients': ['ingredients', 'dishes'],
  'menudiario/tasks': ['tasks'],
  'menudiario/telegram_status': ['telegram'],
}
const clone = (value) => JSON.parse(JSON.stringify(value))
const emptyCache = () => ({ context: {}, days: {}, responses: {}, savedAt: null })

// Keep data separate by API and account. Never persist credentials or pending writes.
export function createOfflineAccess({
  namespace = 'default',
  storage,
  isOnline = () => true,
  now = Date.now,
} = {}) {
  const prefix = `menu-diario-offline-v1:${namespace}:`
  const listeners = new Set()
  let profile = null
  let cache = emptyCache()
  let state = {
    offline: !isOnline(),
    reason: !isOnline() ? 'connection' : '',
    manual: false,
    savedAt: null,
    cacheError: false,
  }
  const readStorage = (key) => {
    try {
      return JSON.parse(storage?.getItem(prefix + key) || 'null')
    } catch {
      return null
    }
  }
  const emit = () => listeners.forEach((listener) => listener({ ...state }))
  const writeStorage = (key, value) => {
    try {
      storage?.setItem(prefix + key, JSON.stringify(value))
      state.cacheError = !storage
    } catch {
      state.cacheError = true
    }
  }
  state.manual = readStorage('manual') === true
  if (state.manual) Object.assign(state, { offline: true, reason: 'manual' })

  const access = {
    userId: () => profile?.uid || null,
    getState: () => ({ ...state }),
    subscribe(listener) {
      listeners.add(listener)
      listener({ ...state })
      return () => listeners.delete(listener)
    },
    rememberUser(user) {
      const nextProfile = {
        uid: user.uid,
        displayName: user.displayName || '',
        email: user.email || '',
      }
      if (profile?.uid !== user.uid) {
        const stored = readStorage(`account:${user.uid}`)
        cache = stored?.context && stored?.days && stored?.responses ? stored : emptyCache()
      }
      profile = nextProfile
      state.savedAt = cache.savedAt
      writeStorage('profile', profile)
      writeStorage('signed-out', false)
      emit()
    },
    restoreUser() {
      const stored = readStorage('profile')
      if (!stored?.uid) return null
      access.rememberUser(stored)
      return clone(stored)
    },
    forgetUser() {
      try {
        if (profile) storage?.removeItem(prefix + `account:${profile.uid}`)
        storage?.removeItem(prefix + 'profile')
        storage?.removeItem(prefix + 'manual')
      } catch {
        /* Logout must also work when browser storage is unavailable. */
      }
      profile = null
      cache = emptyCache()
      writeStorage('signed-out', true)
      Object.assign(state, { savedAt: null, manual: false })
      emit()
    },
    needsSignOut: () => readStorage('signed-out') === true,
    goOffline(reason = 'connection') {
      Object.assign(state, { offline: true, reason: state.manual ? 'manual' : reason })
      emit()
    },
    useOffline() {
      state.manual = true
      writeStorage('manual', true)
      access.goOffline('manual')
    },
    allowReconnect() {
      state.manual = false
      writeStorage('manual', false)
      emit()
    },
    markConnected() {
      // A response from a request already in flight cannot override offline mode.
      if (!state.manual && isOnline()) Object.assign(state, { offline: false, reason: '' })
      emit()
    },
    canRequest: () => !state.manual && !state.offline && isOnline(),
    save(path, data, body = {}) {
      if (!profile || !data || typeof data !== 'object') return
      const endpoint = path.split('?')[0]
      if (!endpoint.startsWith('menudiario/') && endpoint !== 'telegram/send_alert_now') return
      if (endpoint === 'menudiario/day_share') return
      if (
        ['menudiario/join_group', 'menudiario/leave_group'].includes(endpoint) ||
        (data.group && cache.context.group && data.group.id !== cache.context.group.id)
      )
        cache = emptyCache()
      const savedAt = now()
      for (const field of contextFields) {
        if (Object.hasOwn(data, field)) cache.context[field] = clone(data[field])
      }
      if (data.dish && cache.context.dishes) {
        cache.context.dishes = cache.context.dishes.map((dish) =>
          String(dish.id) === String(data.dish.id) ? clone(data.dish) : dish,
        )
      }
      const saveDays = (days, weekStart) => {
        for (const [date, day] of Object.entries(days || {})) {
          cache.days[date] = { ...clone(day), week_start: day.week_start || weekStart }
        }
      }
      saveDays(data.days)
      for (const menu of data.menus || []) saveDays(menu.days, menu.week_start)
      if (data.menu) saveDays(data.menu.days, data.menu.week_start)
      if (data.day && body.day_date) saveDays({ [body.day_date]: data.day }, body.week_start)
      if (endpoint === 'menudiario/mark_notification_read' && cache.context.notifications) {
        cache.context.notifications = cache.context.notifications.map((item) =>
          String(item.id) === String(body.id) ? { ...item, read: true } : item,
        )
      }
      if (endpoint === 'menudiario/mark_all_notifications_read' && cache.context.notifications) {
        cache.context.notifications = cache.context.notifications.map((item) => ({
          ...item,
          read: true,
        }))
      }
      // Detail endpoints are cached verbatim; aggregate screens use the latest fields.
      if (endpoint === 'menudiario/dish_stats')
        cache.responses[path] = { data: clone(data), savedAt }
      if (endpoint === 'menudiario/save_dish_rating') {
        const detail =
          cache.responses[`menudiario/dish_stats?dish_id=${encodeURIComponent(body.dish_id)}`]
        if (detail?.data.stats && data.rating)
          Object.assign(detail.data.stats, {
            my_rating: data.rating.my_rating,
            rating_average: data.rating.average,
            rating_count: data.rating.count,
            rating_total: data.rating.total,
          })
      }
      cache.responses = Object.fromEntries(
        Object.entries(cache.responses)
          .sort((a, b) => b[1].savedAt - a[1].savedAt)
          .slice(0, 40),
      )
      cache.days = Object.fromEntries(
        Object.entries(cache.days)
          .sort(([a], [b]) => b.localeCompare(a))
          .slice(0, 366),
      )
      cache.savedAt = savedAt
      state.savedAt = savedAt
      writeStorage(`account:${profile.uid}`, cache)
      emit()
    },
    read(path) {
      if (!profile) return null
      const [endpoint, query = ''] = path.split('?')
      if (endpoint === 'menudiario/range') {
        const params = new URLSearchParams(query)
        const from = params.get('from')
        const to = params.get('to')
        const days = Object.fromEntries(
          Object.entries(cache.days).filter(([date]) => date >= from && date <= to),
        )
        if (!Object.keys(days).length) return null
        return clone({ ...cache.context, from, to, days })
      }
      const required = cachedEndpoints[endpoint]
      if (required?.every((field) => Object.hasOwn(cache.context, field)))
        return clone(cache.context)
      return cache.responses[path] ? clone(cache.responses[path].data) : null
    },
    context: () => clone(cache.context),
  }
  return access
}

let browserStorage
try {
  browserStorage = globalThis.localStorage
} catch {
  /* Private browsing can deny storage. */
}
export const offlineAccess = createOfflineAccess({
  namespace:
    import.meta.env?.VITE_API_BASE ||
    (typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
      ? 'http://localhost/OV2/api'
      : 'https://alon.one/api'),
  storage: browserStorage,
  isOnline: () => globalThis.navigator?.onLine !== false,
})
