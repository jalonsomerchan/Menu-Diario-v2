import { offlineAccess } from './offline.js'

const configuredBase = import.meta.env?.VITE_API_BASE
const defaultBase =
  typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)
    ? 'http://localhost/OV2/api'
    : 'https://alon.one/api'
export const API_BASE = (configuredBase || defaultBase).replace(/\/$/, '')

export class ApiError extends Error {
  constructor(message, { status = 0, code = '', details = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

function responseErrorMessage(payload, status) {
  const message = payload.message || `La API respondió con ${status}.`
  if (payload.code === 'INTERNAL_ERROR' && payload.details?.message) {
    const exception = payload.details.exception ? `${payload.details.exception}: ` : ''
    const location = payload.details.file
      ? ` (${payload.details.file}:${payload.details.line || 0})`
      : ''
    const reference = payload.error_id ? ` [${payload.error_id}]` : ''
    return `${message} ${exception}${payload.details.message}${location}${reference}`
  }
  return payload.error_id ? `${message} [${payload.error_id}]` : message
}

export function createApiClient({
  baseUrl = API_BASE,
  access = offlineAccess,
  fetcher = (...args) => fetch(...args),
  timeoutMs = 20000,
} = {}) {
  const cachedRead = (path) => {
    const cached = access.read(path)
    if (cached !== null) return cached
    throw new ApiError(
      'No hay una copia guardada de estos datos. Ábrelos con conexión para poder consultarlos después.',
      { code: 'offline_cache_miss' },
    )
  }
  const assertCanWrite = () => {
    if (!access.canRequest()) {
      throw new ApiError(
        'Estás en modo sin conexión. Solo puedes consultar los datos guardados; no se enviarán ni quedarán cambios pendientes.',
        { code: 'offline_read_only' },
      )
    }
  }

  async function request(path, token, options = {}) {
    path = path.replace(/^\//, '')
    const { reconnect = false, ...fetchOptions } = options
    const isRead = (options.method || 'GET').toUpperCase() === 'GET'
    if (!isRead) assertCanWrite()
    else if (!access.canRequest() && !reconnect) {
      if (!access.getState().offline) access.goOffline('connection')
      return cachedRead(path)
    }
    if (reconnect && (access.getState().manual || globalThis.navigator?.onLine === false))
      return cachedRead(path)
    const requestedUser = access.userId()
    const controller = new AbortController()
    const abort = () => controller.abort()
    options.signal?.addEventListener('abort', abort, { once: true })
    if (options.signal?.aborted) controller.abort()
    const timeout = setTimeout(abort, timeoutMs)
    let data
    try {
      const response = await fetcher(`${baseUrl}/${path}`, {
        ...fetchOptions,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...options.headers,
        },
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        // Keep authentication/validation failures distinct from an unavailable server.
        if (response.status >= 400 && response.status < 500) {
          throw new ApiError(`La API respondió con ${response.status}.`, {
            status: response.status,
          })
        }
        throw new ApiError('El servidor no ha devuelto datos válidos.', {
          status: response.status,
          code: 'invalid_response',
        })
      }
      if (!payload || typeof payload !== 'object')
        throw new ApiError('El servidor no ha devuelto datos válidos.', {
          status: response.status,
          code: 'invalid_response',
        })
      if (!response.ok || payload.ok === false) {
        const authReason = import.meta.env?.DEV ? payload.details?.auth?.reason : ''
        throw new ApiError(
          `${responseErrorMessage(payload, response.status)}${authReason ? ` (${authReason})` : ''}`,
          {
            status: response.status,
            code: payload.code || '',
            details: payload.details || null,
          },
        )
      }
      data = payload.data ?? payload
    } catch (reason) {
      if (options.signal?.aborted) throw reason
      const unavailable =
        reason instanceof TypeError ||
        controller.signal.aborted ||
        (reason instanceof ApiError &&
          (reason.status >= 500 ||
            (reason.code === 'invalid_response' && !(reason.status >= 400 && reason.status < 500))))
      if (!unavailable) throw reason
      access.goOffline(reason instanceof ApiError && reason.status >= 500 ? 'server' : 'connection')
      if (isRead && requestedUser === access.userId()) return cachedRead(path)
      throw new ApiError(
        'No se pudo confirmar la operación. Revisa los datos al recuperar la conexión. No se reintentará ni se enviará automáticamente.',
        { code: controller.signal.aborted ? 'timeout' : 'network' },
      )
    } finally {
      clearTimeout(timeout)
      options.signal?.removeEventListener('abort', abort)
    }
    if (requestedUser && requestedUser !== access.userId()) {
      throw new ApiError('La sesión ha cambiado. Vuelve a cargar los datos de tu cuenta.', {
        code: 'session_changed',
      })
    }
    if (requestedUser === access.userId()) {
      let body = {}
      if (typeof options.body === 'string') {
        try {
          body = JSON.parse(options.body)
        } catch {
          /* No JSON body to reconcile. */
        }
      }
      access.save(path, data, body)
      if (isRead) access.markConnected()
    }
    return data
  }

  return {
    apiRequest: request,
    getJson: (path, token, options = {}) => request(path, token, options),
    postJson: (path, token, body) =>
      request(path, token, { method: 'POST', body: JSON.stringify(body) }),
    uploadFile(path, token, file, fields = {}) {
      assertCanWrite()
      const formData = new FormData()
      Object.entries(fields).forEach(([key, value]) => formData.append(key, String(value)))
      formData.append('file', file)
      return request(path, token, { method: 'POST', body: formData })
    },
  }
}

export const { apiRequest, getJson, postJson, uploadFile } = createApiClient()
