// Chat de Miguel, Rafa y Claude sobre issues de GitHub.
// Canal = issue con la etiqueta de canal; mensaje = comentario del issue.
// Sin dependencias ni build: se sirve tal cual como página estática.
(function () {
  "use strict";

  const C = window.CHAT_CONFIG;
  const API = "https://api.github.com";
  const CLAVE_TOKEN = "chat-bridge-token";
  const $ = (id) => document.getElementById(id);

  const estado = {
    token: localStorage.getItem(CLAVE_TOKEN) || "",
    yo: null,            // login del usuario
    canal: null,         // issue abierto
    mensajes: new Map(), // id → comentario
    desde: null,         // updated_at más reciente visto, para pedir sólo lo nuevo
    temporizador: null,
    ultimaActividad: Date.now(), // último mensaje nuevo, enviado o tecleado
  };

  // Caché de respuestas por URL para peticiones condicionales (ETag / If-None-Match).
  // Si no hay cambios GitHub responde 304, que no gasta límite de uso.
  const cacheEtag = new Map(); // url → { etag, datos, link }

  // ───── API de GitHub ─────

  class ErrorApi extends Error {
    constructor(status, mensaje) { super(mensaje); this.status = status; }
  }

  async function api(ruta, opciones = {}) {
    const url = ruta.startsWith("http") ? ruta : API + ruta;
    const esGet = !opciones.method || opciones.method === "GET";
    const enCache = esGet ? cacheEtag.get(url) : null;
    const resp = await fetch(url, {
      ...opciones,
      cache: "no-store", // el navegador no mezcla su caché con la nuestra
      headers: {
        Accept: "application/vnd.github.full+json",
        Authorization: "Bearer " + estado.token,
        "X-GitHub-Api-Version": "2022-11-28",
        ...(opciones.body ? { "Content-Type": "application/json" } : {}),
        ...(enCache ? { "If-None-Match": enCache.etag } : {}),
      },
    });
    if (resp.status === 304 && enCache) {
      return { datos: enCache.datos, link: enCache.link, sinCambios: true };
    }
    if (!resp.ok) {
      let texto = "";
      try { texto = (await resp.json()).message || ""; } catch (_) { /* sin cuerpo */ }
      throw new ErrorApi(resp.status, texto || resp.statusText);
    }
    const datos = resp.status === 204 ? null : await resp.json();
    const link = resp.headers.get("Link") || "";
    const etag = resp.headers.get("ETag");
    if (esGet && etag) {
      cacheEtag.set(url, { etag, datos, link });
      if (cacheEtag.size > 200) cacheEtag.delete(cacheEtag.keys().next().value);
    }
    return { datos, link, sinCambios: false };
  }

  // Sigue la cabecera Link para traer todas las páginas (tope de seguridad).
  async function apiTodo(ruta, maxPaginas = 30) {
    let url = API + ruta + (ruta.includes("?") ? "&" : "?") + "per_page=100";
    const todo = [];
    for (let i = 0; url && i < maxPaginas; i++) {
      const { datos, link } = await api(url);
      todo.push(...datos);
      const m = /<([^>]+)>;\s*rel="next"/.exec(link);
      url = m ? m[1] : null;
    }
    return todo;
  }

  const repo = () => `/repos/${C.owner}/${C.repo}`;

  // ───── Utilidades ─────

  const nombre = (login) => C.nombres[login] || login;
  const esClaude = (login) => C.claude.includes(login);
  const tituloCanal = (t) => t.replace(/^#\s*/, "");

  function escapar(s) {
    const d = document.createElement("div");
    d.textContent = s;
    return d.innerHTML;
  }

  const fmtHora = (iso) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const fmtDia = (iso) => {
    const d = new Date(iso);
    const hoy = new Date();
    const ayer = new Date(); ayer.setDate(hoy.getDate() - 1);
    if (d.toDateString() === hoy.toDateString()) return "Hoy";
    if (d.toDateString() === ayer.toDateString()) return "Ayer";
    const s = d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long",
      ...(d.getFullYear() !== hoy.getFullYear() ? { year: "numeric" } : {}) });
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  const fmtCorto = (iso) => {
    const d = new Date(iso);
    return d.toDateString() === new Date().toDateString()
      ? fmtHora(iso)
      : d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
  };

  function mostrar(vista) {
    for (const v of ["vista-login", "vista-canales", "vista-canal"]) $(v).hidden = v !== vista;
  }

  // ───── Entrar / salir ─────

  async function comprobarToken() {
    const { datos } = await api("/user");
    estado.yo = datos.login;
    // Comprueba también que el token ve el repositorio.
    await api(repo());
  }

  function salir(mensaje) {
    localStorage.removeItem(CLAVE_TOKEN);
    estado.token = "";
    estado.yo = null;
    pararRefresco();
    $("campo-token").value = "";
    $("login-error").textContent = mensaje || "";
    $("login-error").hidden = !mensaje;
    mostrar("vista-login");
  }

  $("form-login").addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = e.submitter || e.target.querySelector("button");
    boton.disabled = true;
    $("login-error").hidden = true;
    estado.token = $("campo-token").value.trim();
    try {
      await comprobarToken();
      localStorage.setItem(CLAVE_TOKEN, estado.token);
      enrutar();
    } catch (err) {
      estado.token = "";
      $("login-error").textContent = err.status === 401
        ? "GitHub no reconoce ese token."
        : err.status === 404
          ? `El token no tiene acceso a ${C.owner}/${C.repo}.`
          : "No se pudo entrar: " + err.message;
      $("login-error").hidden = false;
    } finally {
      boton.disabled = false;
    }
  });

  $("btn-salir").addEventListener("click", () => salir());

  function manejarError(err, donde) {
    if (err.status === 401) return salir("La sesión ha caducado: vuelve a pegar el token.");
    donde.textContent = "Error al hablar con GitHub: " + err.message;
  }

  // ───── Canales ─────

  async function cargarCanales() {
    mostrar("vista-canales");
    document.title = "Canales · Chat";
    $("yo").textContent = estado.yo ? nombre(estado.yo) + " (@" + estado.yo + ")" : "";
    const lista = $("lista-canales");
    const info = $("canales-estado");
    if (!lista.children.length) info.textContent = "Cargando…";
    try {
      const issues = await apiTodo(`${repo()}/issues?labels=${encodeURIComponent(C.etiquetaCanal)}&state=open&sort=created&direction=asc`);
      lista.innerHTML = "";
      for (const is of issues) {
        const li = document.createElement("li");
        const n = is.comments;
        li.innerHTML =
          `<a href="#/c/${is.number}">` +
          `<span class="canal-nombre"># ${escapar(tituloCanal(is.title))}<span class="canal-fecha">${fmtCorto(is.updated_at)}</span></span>` +
          `<span class="canal-ultimo">${n === 1 ? "1 mensaje" : n + " mensajes"}</span></a>`;
        lista.appendChild(li);
      }
      info.textContent = issues.length ? "" : `No hay canales. Un canal es un issue abierto con la etiqueta «${C.etiquetaCanal}».`;
    } catch (err) {
      manejarError(err, info);
    }
  }

  // ───── Un canal ─────

  function pintarMensaje(m, { inicio = false } = {}) {
    const login = m.user ? m.user.login : "";
    const div = document.createElement("div");
    div.className = "msg";
    div.dataset.id = m.id;
    if (inicio) div.classList.add("inicio");
    else if (login === estado.yo) div.classList.add("mio");
    else if (esClaude(login)) div.classList.add("claude");

    const autor = document.createElement("span");
    autor.className = "msg-autor";
    autor.innerHTML = escapar(nombre(login)) + " · " + fmtHora(m.created_at) +
      (inicio ? '<span class="etiqueta-inicio">INICIO DEL CANAL</span>' : "");
    div.appendChild(autor);

    const cuerpo = document.createElement("div");
    cuerpo.className = "msg-cuerpo";
    // body_html viene ya renderizado y saneado por GitHub (Accept: full+json).
    if (m.body_html) cuerpo.innerHTML = m.body_html;
    else cuerpo.textContent = m.body || "";
    for (const a of cuerpo.querySelectorAll("a")) { a.target = "_blank"; a.rel = "noopener"; }
    div.appendChild(cuerpo);
    return div;
  }

  function pintarCanal() {
    const caja = $("mensajes");
    const abajo = caja.scrollHeight - caja.scrollTop - caja.clientHeight < 80;
    caja.innerHTML = "";
    let ultimoDia = null;
    const ponDia = (iso) => {
      const d = new Date(iso).toDateString();
      if (d === ultimoDia) return;
      ultimoDia = d;
      const s = document.createElement("div");
      s.className = "dia";
      s.textContent = fmtDia(iso);
      caja.appendChild(s);
    };
    const c = estado.canal;
    if (c.body) { ponDia(c.created_at); caja.appendChild(pintarMensaje(c, { inicio: true })); }
    const lista = [...estado.mensajes.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const m of lista) {
      ponDia(m.created_at);
      const el = pintarMensaje(m);
      if (m._enviando) el.classList.add("enviando");
      if (m._fallido) el.classList.add("fallido");
      caja.appendChild(el);
    }
    if (!c.body && !lista.length) {
      const p = document.createElement("p");
      p.className = "estado";
      p.textContent = "Aún no hay mensajes.";
      caja.appendChild(p);
    }
    if (abajo || estado._primeraVez) caja.scrollTop = caja.scrollHeight;
    estado._primeraVez = false;
  }

  function anotar(comentarios) {
    for (const m of comentarios) {
      estado.mensajes.set(m.id, m);
      if (!estado.desde || m.updated_at > estado.desde) estado.desde = m.updated_at;
    }
  }

  async function abrirCanal(numero) {
    mostrar("vista-canal");
    pararRefresco();
    const caja = $("mensajes");
    if (!estado.canal || estado.canal.number !== numero) {
      estado.canal = null;
      estado.mensajes = new Map();
      estado.desde = null;
      caja.innerHTML = '<p class="estado">Cargando…</p>';
      $("canal-titulo").textContent = "";
    }
    try {
      const { datos: issue } = await api(`${repo()}/issues/${numero}`);
      estado.canal = issue;
      estado.ultimaActividad = Date.now();
      $("canal-titulo").textContent = "# " + tituloCanal(issue.title);
      $("canal-github").href = issue.html_url;
      document.title = "# " + tituloCanal(issue.title) + " · Chat";
      anotar(await apiTodo(`${repo()}/issues/${numero}/comments`));
      estado._primeraVez = true;
      pintarCanal();
      programarRefresco();
    } catch (err) {
      caja.innerHTML = '<p class="estado"></p>';
      manejarError(err, caja.firstChild);
    }
  }

  async function refrescarCanal() {
    if (!estado.canal || document.hidden) return;
    const n = estado.canal.number;
    try {
      const desde = estado.desde ? "?since=" + encodeURIComponent(estado.desde) : "";
      const nuevos = await apiTodo(`${repo()}/issues/${n}/comments${desde}`);
      if (!estado.canal || estado.canal.number !== n) return;
      const antes = estado.mensajes.size;
      const cambio = nuevos.some((m) => {
        const viejo = estado.mensajes.get(m.id);
        return !viejo || viejo.updated_at !== m.updated_at;
      });
      anotar(nuevos);
      if (cambio || estado.mensajes.size !== antes) {
        hayActividad();
        pintarCanal();
      }
    } catch (err) {
      if (err.status === 401) salir("La sesión ha caducado: vuelve a pegar el token.");
    }
  }

  // Refresco adaptativo: cada `activo` s mientras hay conversación, luego se espacia,
  // y se para con la pestaña oculta. Al volver a la pestaña se refresca enseguida.
  function intervaloActual() {
    const r = C.refresco;
    const quieto = (Date.now() - estado.ultimaActividad) / 60000;
    if (quieto < r.minutosActivo) return r.activo;
    if (quieto < r.minutosTranquilo) return r.tranquilo;
    return r.dormido;
  }

  function programarRefresco() {
    pararRefresco();
    if (document.hidden || !estado.canal) return;
    estado.temporizador = setTimeout(async () => {
      estado.temporizador = null;
      await refrescarCanal();
      programarRefresco();
    }, intervaloActual() * 1000);
  }
  function pararRefresco() {
    if (estado.temporizador) clearTimeout(estado.temporizador);
    estado.temporizador = null;
  }

  // Algo ha pasado en la conversación: vuelve al ritmo rápido.
  function hayActividad() {
    const ibaLento = intervaloActual() > C.refresco.activo;
    estado.ultimaActividad = Date.now();
    if (ibaLento && estado.temporizador) programarRefresco();
  }

  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) return pararRefresco();
    if (estado.canal && !$("vista-canal").hidden) {
      estado.ultimaActividad = Date.now(); // ha vuelto: lo tratamos como conversación activa
      await refrescarCanal();
      programarRefresco();
    }
  });

  // ───── Enviar ─────

  const campo = $("campo-mensaje");
  const esTactil = window.matchMedia("(pointer: coarse)").matches;

  function ajustarAltura() {
    campo.style.height = "auto";
    campo.style.height = Math.min(campo.scrollHeight + 2, 160) + "px";
  }
  campo.addEventListener("input", () => { ajustarAltura(); hayActividad(); });
  campo.addEventListener("keydown", (e) => {
    // En ordenador, Intro envía y Mayús+Intro hace salto de línea. En el móvil, Intro es salto de línea.
    if (e.key === "Enter" && !e.shiftKey && !esTactil && !e.isComposing) {
      e.preventDefault();
      $("form-mensaje").requestSubmit();
    }
  });

  $("form-mensaje").addEventListener("submit", async (e) => {
    e.preventDefault();
    const texto = campo.value.trim();
    if (!texto || !estado.canal) return;
    const n = estado.canal.number;
    const temporal = {
      id: "tmp-" + Date.now(),
      user: { login: estado.yo },
      body: texto,
      created_at: new Date().toISOString(),
      updated_at: "",
      _enviando: true,
    };
    estado.mensajes.set(temporal.id, temporal);
    hayActividad();
    campo.value = "";
    ajustarAltura();
    estado._primeraVez = true;
    pintarCanal();
    try {
      const { datos } = await api(`${repo()}/issues/${n}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: texto }),
      });
      estado.mensajes.delete(temporal.id);
      anotar([datos]);
    } catch (err) {
      temporal._enviando = false;
      temporal._fallido = true;
      campo.value = campo.value || texto;
      ajustarAltura();
      if (err.status === 401) return salir("La sesión ha caducado: vuelve a pegar el token.");
      if (err.status === 403 || err.status === 404) alertaEnvio("El token no tiene permiso para escribir en los issues.");
      else alertaEnvio("No se ha podido enviar: " + err.message);
    }
    if (estado.canal && estado.canal.number === n) pintarCanal();
  });

  function alertaEnvio(texto) {
    const p = document.createElement("p");
    p.className = "estado error";
    p.setAttribute("role", "alert");
    p.textContent = texto;
    $("mensajes").appendChild(p);
    $("mensajes").scrollTop = $("mensajes").scrollHeight;
  }

  // ───── Rutas: #/ (canales) y #/c/<número> (canal) ─────

  async function enrutar() {
    if (!estado.token) return mostrar("vista-login");
    if (!estado.yo) {
      try { await comprobarToken(); }
      catch (err) {
        return salir(err.status === 401 ? "La sesión ha caducado: vuelve a pegar el token." : "No se pudo conectar con GitHub: " + err.message);
      }
    }
    const m = /^#\/c\/(\d+)$/.exec(location.hash);
    if (m) abrirCanal(Number(m[1]));
    else { pararRefresco(); estado.canal = null; cargarCanales(); }
  }

  $("login-repo").textContent = `${C.owner}/${C.repo}`;
  window.addEventListener("hashchange", enrutar);
  enrutar();
})();
