# Chat de Miguel, Rafa y Claude

Web estática (HTML + JS, sin dependencias ni build) para hablar a tres usando este repositorio como almacén:

- **Canal** = issue abierto con la etiqueta `canal`. El título lleva `# Nombre` (`# General` es el #12).
- **Mensaje** = comentario del issue. El texto del issue sale arriba como «inicio del canal».
- Los mensajes se ven con el formato de GitHub (Markdown ya renderizado por la API: negritas, listas, tablas, `@menciones`).
- Pinta a cada uno con su nombre (`config.js`): `malcaniz` → Miguel, `redstovely` → Rafa, y las cuentas bot → Claude.

## Qué hace este prototipo

- Lista de canales, lectura de mensajes con separadores por día y envío.
- Se actualiza sola con ritmo adaptativo: cada 6 s mientras hay conversación (un mensaje nuevo, enviado o tecleado en los últimos 2 min), cada 30 s hasta los 10 min y luego cada 2 min. Con la pestaña oculta no pide nada y al volver refresca enseguida. Los tiempos están en `config.js`.
- Pide sólo lo nuevo (`since`) y con ETag: si no hay cambios GitHub responde 304, que no gasta límite de uso (5.000 peticiones/hora por persona).
- En ordenador, Intro envía y Mayús+Intro salta de línea. En el móvil, Intro salta de línea y se envía con el botón.
- Rutas: `#/` (canales) y `#/c/12` (un canal), para poder guardar un canal en la pantalla de inicio del móvil.

Todavía no: Claude respondiendo en los canales (la Action), notificaciones, crear canales desde la app.

## Entrar (de momento, con token)

La primera vez se pega un token de GitHub; se guarda sólo en ese navegador (`localStorage`) y el botón de salir lo borra.

- **Miguel** (dueño del repo): token de grano fino en <https://github.com/settings/personal-access-tokens/new>, *Repository access* = sólo `malcaniz/bridge`, permiso *Issues: Read and write*. Caducidad a elegir.
- **Rafa** (colaborador): los tokens de grano fino sólo llegan a repos de su propia cuenta o de una organización, así que si al crearlo no aparece `malcaniz/bridge`, usar un token clásico con permiso `repo` en <https://github.com/settings/tokens/new?scopes=repo>. Ese token ve todos sus repos privados: mejor ponerle caducidad.

## Login real con la cuenta de GitHub

Con una web sin servidor no se puede hacer el login de GitHub entero: el paso final (cambiar el código por un token) exige el *client secret* y GitHub no permite llamarlo desde el navegador (sin CORS), y el *device flow* tiene la misma pega. El camino:

1. Crear una **GitHub App** (Settings → Developer settings → GitHub Apps) con permiso *Issues: Read and write*, instalada sólo en `malcaniz/bridge`, y «Callback URL» = la dirección de la web.
2. Un intermediario mínimo que guarde el secreto y haga el intercambio: un **Cloudflare Worker** gratuito de ~30 líneas (`/login` redirige a GitHub; `/callback` cambia el código por el token y vuelve a la web con él).
3. En la web, el botón «Entrar con GitHub» sustituye al campo del token. El token de usuario de una GitHub App sólo actúa en los repos donde está instalada y caduca a las 8 h (se renueva solo), así que es más seguro que el token clásico de Rafa.

## Publicarla

`malcaniz/bridge` es privado y GitHub Pages en repos privados necesita GitHub Pro, así que la web se publica desde un **repo público aparte** (propuesto: `malcaniz/bridge-chat`) que sólo tiene estos ficheros. Ahí no hay datos ni secretos: los mensajes siguen en el repo privado y sólo se leen con el token de cada uno.

1. Crear `malcaniz/bridge-chat` público y copiar ahí el contenido de `chat/`.
2. Settings → Pages → *Deploy from a branch* → `main` / raíz.
3. Queda en `https://malcaniz.github.io/bridge-chat/`.

Para probar en local basta con abrir `chat/index.html` en el navegador.
