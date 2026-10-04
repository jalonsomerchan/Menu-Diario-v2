# Menu Diario

Aplicación Vue 3 + Vite para planificar las comidas.

## Recommended IDE Setup

[VS Code](https://code.visualstudio.com/) + [Vue (Official)](https://marketplace.visualstudio.com/items?itemName=Vue.volar) (and disable Vetur).

## Recommended Browser Setup

- Chromium-based browsers (Chrome, Edge, Brave, etc.):
  - [Vue.js devtools](https://chromewebstore.google.com/detail/vuejs-devtools/nhdogjmejiglipccpnnnanhbledajbpd)
  - [Turn on Custom Object Formatter in Chrome DevTools](http://bit.ly/object-formatters)
- Firefox:
  - [Vue.js devtools](https://addons.mozilla.org/en-US/firefox/addon/vue-js-devtools/)
  - [Turn on Custom Object Formatter in Firefox DevTools](https://fxdx.dev/firefox-devtools-custom-object-formatters/)

## Customize configuration

See [Vite Configuration Reference](https://vite.dev/config/).

## Project Setup

```sh
npm install
```

### Compile and Hot-Reload for Development

```sh
npm run dev
```

### Compile and Minify for Production

```sh
npm run build
```

### Lint with [ESLint](https://eslint.org/)

```sh
npm run lint
```

## PWA

La aplicación incluye manifest, iconos instalables, service worker para la shell offline y metadatos para iOS/Android. Para probar la instalación en local, genera una build y sirve `dist` con `npm run preview`; la instalación requiere HTTPS o `localhost`.

### Modo sin conexión

Los datos consultados se guardan en este navegador, separados por cuenta y API. Al perder la conexión, si Firebase no puede comprobar la sesión, o si la API falla o tarda más de 20 segundos, la aplicación permite consultar esa copia. También se puede activar con **Usar sin conexión**. El aviso muestra cuándo se actualizó la copia; solo están disponibles las pantallas y fechas guardadas, sin inventar días vacíos para fechas desconocidas.

En este modo se bloquean los cambios, las fotos, la IA y los envíos a Telegram y Alexa. No se guardan operaciones pendientes ni se reenvían al reconectar. **Reintentar conexión** comprueba la sesión y hace una lectura del servidor antes de habilitar los cambios; la recuperación de red también inicia esa comprobación, salvo que se haya elegido el modo sin conexión manualmente. Cerrar sesión borra la caché de esa cuenta y el acceso local.

La build incluye JS y CSS en la caché del service worker para poder recargar y abrir rutas sin internet después de una visita con conexión. No hace falta instalar la PWA. Si el navegador impide el almacenamiento, el aviso lo indica y la copia solo dura mientras la página permanece abierta. Las fotos externas necesitan conexión. Los enlaces temporales a menús compartidos no se guardan en la caché de datos.

## Despliegue en GitHub Pages

El workflow de [GitHub Actions](.github/workflows/deploy.yml) publica automáticamente la carpeta `dist` en GitHub Pages cada vez que se actualiza `main`. El frontend está preparado para el dominio personalizado `https://menudiario2.alon.one/`, usa la base `/` y genera `404.html` para mantener funcionando las rutas de Vue Router.

En el repositorio, configura estos secretos en `Settings → Secrets and variables → Actions` para activar el acceso con Google en producción:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_APP_ID`

La API de producción sigue siendo `https://alon.one/api`. Solo crea la variable `VITE_API_BASE` si cambia esa URL. En `Settings → Pages`, selecciona **GitHub Actions** como método de publicación y configura `menudiario2.alon.one` como dominio personalizado.

## Lista de la compra

La compra se actualiza al seleccionar platos y utiliza sus ingredientes guardados. Los platos sin ingredientes pueden completarse manualmente o con IA. Consulta los cambios y la verificación en [docs/shopping-redesign/README.md](docs/shopping-redesign/README.md).

Las reglas del frontend se comprueban con `npm test`. Las reglas PHP se comprueban con `php tests/backend-shopping.php /ruta/a/api/MenudiarioShopping.php`.
