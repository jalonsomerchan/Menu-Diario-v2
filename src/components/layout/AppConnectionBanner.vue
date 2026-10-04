<script setup>
import { computed } from 'vue'
import { PhArrowsClockwise, PhWifiSlash } from '@phosphor-icons/vue'

const props = defineProps({
  offline: Boolean,
  reason: { type: String, default: '' },
  savedAt: { type: Number, default: null },
  cacheError: Boolean,
  reconnecting: Boolean,
  authenticated: Boolean,
})
defineEmits(['offline', 'reconnect'])
const savedDate = computed(() =>
  props.savedAt
    ? new Intl.DateTimeFormat('es', { dateStyle: 'short', timeStyle: 'short' }).format(
        props.savedAt,
      )
    : '',
)
</script>

<template>
  <aside
    v-if="offline || authenticated"
    class="connection-banner"
    :class="{ 'is-offline': offline }"
  >
    <div v-if="offline" class="connection-copy" role="status" aria-live="polite">
      <PhWifiSlash :size="22" aria-hidden="true" />
      <div>
        <strong>{{
          reason === 'server' ? 'Servidor no disponible · Sin conexión' : 'Modo sin conexión'
        }}</strong>
        <p>Los cambios y envíos están bloqueados. No se guardarán envíos pendientes.</p>
        <small v-if="savedDate"
          >Copia del {{ savedDate }}. Solo están disponibles los datos y fechas guardados.</small
        >
        <small v-else
          >Abre los datos con conexión una vez para guardar una copia en este dispositivo.</small
        >
        <small v-if="cacheError"
          >El navegador no permite guardar la copia. Los datos solo estarán disponibles mientras
          mantengas esta página abierta.</small
        >
      </div>
    </div>
    <p v-else class="connection-online-copy">
      {{
        cacheError
          ? 'No se ha podido guardar la copia en este dispositivo.'
          : savedDate
            ? `Copia guardada · ${savedDate}`
            : 'La copia se guarda al consultar tus datos.'
      }}
    </p>
    <button
      v-if="offline"
      type="button"
      class="secondary-button"
      :disabled="reconnecting"
      @click="$emit('reconnect')"
    >
      <PhArrowsClockwise :size="17" :class="{ 'spin-icon': reconnecting }" aria-hidden="true" />
      {{ reconnecting ? 'Comprobando…' : 'Reintentar conexión' }}
    </button>
    <button v-else type="button" class="text-button" @click="$emit('offline')">
      <PhWifiSlash :size="17" aria-hidden="true" /> Usar sin conexión
    </button>
  </aside>
</template>

<style scoped>
.connection-banner {
  max-width: 1320px;
  margin: 1rem auto 0;
  padding: 0.75rem 1rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #fff;
}
.connection-banner.is-offline {
  background: #fff8e8;
  border-color: #e8d5a2;
}
.connection-copy {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}
.connection-copy > svg {
  flex-shrink: 0;
  color: #936613;
}
.connection-copy strong {
  font-size: 0.9rem;
}
.connection-copy p,
.connection-online-copy {
  margin: 0.3rem 0;
  font-size: 0.8rem;
  line-height: 1.5;
}
.connection-copy small {
  display: block;
  color: #766443;
  line-height: 1.5;
}
.connection-online-copy {
  color: var(--muted);
}
.connection-banner button {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}
@media (max-width: 1400px) {
  .connection-banner {
    margin-left: 4vw;
    margin-right: 4vw;
  }
}
@media (max-width: 600px) {
  .connection-banner.is-offline {
    align-items: stretch;
    flex-direction: column;
  }
  .connection-banner.is-offline button {
    align-self: flex-start;
  }
}
</style>
