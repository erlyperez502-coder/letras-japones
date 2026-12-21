// Letras Japonés: letra sincronizada con romaji y traducción + shuffle sin repeticiones para Spotify.
(() => {
  const $ = (id) => document.getElementById(id);
  const CLIENT_ID = window.CLIENT_ID;
  const REDIRECT = location.origin + location.pathname;
  const SCOPES = "user-read-playback-state user-modify-playback-state user-library-read playlist-read-private playlist-read-collaborative";
  const API = "https://api.spotify.com/v1";
  const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- Navegación ----------
  for (const [n, s] of [["n-letra", "s-letra"], ["n-mezcla", "s-mezcla"]]) {
    $(n).onclick = () => {
      document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("on", b.id === n));
      document.querySelectorAll("section").forEach((x) => x.classList.toggle("on", x.id === s));
    };
  }

  // ---------- Inicio de sesión (PKCE, sin secretos) ----------
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  async function iniciarSesion() {
    const verif = b64(crypto.getRandomValues(new Uint8Array(48)));
    localStorage.setItem("verif", verif);
    const reto = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verif)));
    location.href = "https://accounts.spotify.com/authorize?" + new URLSearchParams({
      client_id: CLIENT_ID, response_type: "code", redirect_uri: REDIRECT, scope: SCOPES,
      code_challenge_method: "S256", code_challenge: reto,
    });
  }
  async function pedirToken(cuerpo) {
    const r = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: CLIENT_ID, ...cuerpo }),
    });
    if (!r.ok) throw new Error("Inicio de sesión falló (" + r.status + ")");
    const d = await r.json();
    const t = { acceso: d.access_token, refresco: d.refresh_token || JSON.parse(localStorage.getItem("tok") || "{}").refresco, vence: Date.now() + d.expires_in * 1000 - 60000 };
    localStorage.setItem("tok", JSON.stringify(t));
    return t;
  }
  async function token() {
    let t = JSON.parse(localStorage.getItem("tok") || "null");
    if (!t) return null;
    if (Date.now() > t.vence) t = await pedirToken({ grant_type: "refresh_token", refresh_token: t.refresco });
    return t.acceso;
  }
  async function spotify(metodo, ruta, cuerpo) {
    for (let intento = 0; intento < 4; intento++) {
      const r = await fetch(ruta.startsWith("http") ? ruta : API + ruta, {
        method: metodo, headers: { Authorization: "Bearer " + (await token()), "Content-Type": "application/json" },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      if (r.status === 429) { await dormir((+r.headers.get("Retry-After") || 2) * 1000); continue; }
      if (r.status === 204 || r.status === 202) return null;
      if (!r.ok) { const e = new Error("Spotify " + r.status); e.status = r.status; throw e; }
      return r.json().catch(() => null);
    }
    throw new Error("Spotify está limitando las peticiones; espera un momento");
  }

  // ---------- Romaji ----------
  const NOMBRES = { "伽椰": "かや" };
  const lecturas = new Map();
  const SCRIPTS = [
    "https://cdn.jsdelivr.net/npm/kuroshiro@1.2.0/dist/kuroshiro.min.js",
    "https://cdn.jsdelivr.net/npm/kuroshiro-analyzer-kuromoji@1.1.0/dist/kuroshiro-analyzer-kuromoji.min.js",
  ];
  const DICT = "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict";
  const KANA = /[぀-ヿｦ-ﾟ]/;
  const JAPONES = /[々぀-ヿ㐀-鿿ｦ-ﾟ]/;
  // kuromoji junta las barras de la dirección del diccionario; se corrige.
  const abrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url, ...resto) {
    const u = String(url);
    return abrir.call(this, m, u.startsWith("https:/") && !u.startsWith("https://") ? u.replace("https:/", "https://") : url, ...resto);
  };
  const cargar = (src) => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("No se pudo bajar " + src)); document.head.appendChild(s); });
  let conversor = null;
  async function prepararConversor() {
    if (!conversor) conversor = (async () => {
      for (const s of SCRIPTS) await cargar(s);
      const k = new window.Kuroshiro.default();
      await k.init(new window.KuromojiAnalyzer({ dictPath: DICT }));
      return k;
    })();
    try { return await conversor; } catch (e) { conversor = null; throw e; }
  }
  async function lecturaDe(kanji) {
    if (!lecturas.has(kanji)) {
      try {
        const r = await fetch("https://kanjiapi.dev/v1/kanji/" + encodeURIComponent(kanji));
        if (!r.ok) throw new Error(r.status);
        const d = await r.json();
        lecturas.set(kanji, (d.on_readings?.[0] || d.kun_readings?.[0] || "").replace(/-/g, "").split(".")[0]);
      } catch { return ""; }
    }
    return lecturas.get(kanji);
  }
  async function aRomaji(k, original) {
    const op = { to: "romaji", mode: "spaced" };
    let texto = original;
    for (const [n, kana] of Object.entries(NOMBRES)) texto = texto.split(n).join(kana);
    let crudo = await k.convert(texto, op);
    for (const kanji of new Set(crudo.match(/[㐀-鿿]/g))) {
      const kana = await lecturaDe(kanji);
      if (!kana) continue;
      crudo = crudo.split(kanji).join(" " + (await k.convert(kana, op)) + " ");
    }
    return crudo.replace(/ {2,}/g, " ").trim();
  }

  // ---------- Otros alfabetos: chino (pinyin), coreano, ruso, griego, árabe, hindi, tailandés… ----------
  const HANGUL = /[가-힣]/;
  const HAN = /[㐀-鿿]/;
  const OTRO = /[\u0370-\u03FF\u0400-\u052F\u0590-\u05FF\u0600-\u06FF\u0900-\u0DFF\u0E00-\u0EFF\u10A0-\u10FF]/;
  // Coreano: romanización oficial (RR) con las reglas de pronunciación (enlaces, nasales, ㅎ, palatalización).
  const J_INI = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
  const J_FIN = [[], ["ㄱ"], ["ㄲ"], ["ㄱ", "ㅅ"], ["ㄴ"], ["ㄴ", "ㅈ"], ["ㄴ", "ㅎ"], ["ㄷ"], ["ㄹ"], ["ㄹ", "ㄱ"], ["ㄹ", "ㅁ"], ["ㄹ", "ㅂ"], ["ㄹ", "ㅅ"], ["ㄹ", "ㅌ"], ["ㄹ", "ㅍ"], ["ㄹ", "ㅎ"], ["ㅁ"], ["ㅂ"], ["ㅂ", "ㅅ"], ["ㅅ"], ["ㅆ"], ["ㅇ"], ["ㅈ"], ["ㅊ"], ["ㅋ"], ["ㅌ"], ["ㅍ"], ["ㅎ"]];
  const R_INI = { ㄱ: "g", ㄲ: "kk", ㄴ: "n", ㄷ: "d", ㄸ: "tt", ㄹ: "r", ㅁ: "m", ㅂ: "b", ㅃ: "pp", ㅅ: "s", ㅆ: "ss", ㅇ: "", ㅈ: "j", ㅉ: "jj", ㅊ: "ch", ㅋ: "k", ㅌ: "t", ㅍ: "p", ㅎ: "h" };
  const R_FIN = { ㄱ: "k", ㄴ: "n", ㄷ: "t", ㄹ: "l", ㅁ: "m", ㅂ: "p", ㅇ: "ng" };
  const R_VOC = ["a","ae","ya","yae","eo","e","yeo","ye","o","wa","wae","oe","yo","u","wo","we","wi","yu","eu","ui","i"];
  const NEUTRO = { ㄱ: "ㄱ", ㄲ: "ㄱ", ㅋ: "ㄱ", ㄴ: "ㄴ", ㄷ: "ㄷ", ㅅ: "ㄷ", ㅆ: "ㄷ", ㅈ: "ㄷ", ㅊ: "ㄷ", ㅌ: "ㄷ", ㅎ: "ㄷ", ㄹ: "ㄹ", ㅁ: "ㅁ", ㅂ: "ㅂ", ㅍ: "ㅂ", ㅇ: "ㅇ" };
  const ASPIRADA = { ㄱ: "ㅋ", ㄷ: "ㅌ", ㅂ: "ㅍ", ㅈ: "ㅊ" };
  function palabraCoreana(palabra) {
    const sil = [...palabra].map((c) => {
      const n = c.charCodeAt(0) - 0xac00;
      return { i: J_INI[Math.floor(n / 588)], v: Math.floor((n % 588) / 28), f: [...J_FIN[n % 28]] };
    });
    for (let k = 0; k < sil.length; k++) {
      const s = sil[k], sig = sil[k + 1];
      if (!s.f.length) continue;
      if (sig && sig.i === "ㅇ" && s.f[s.f.length - 1] !== "ㅇ") {
        // el último sonido pasa a la sílaba siguiente (la ㅎ se pierde)
        const mov = s.f.pop();
        if (mov !== "ㅎ") sig.i = sig.v === 20 && mov === "ㄷ" ? "ㅈ" : sig.v === 20 && mov === "ㅌ" ? "ㅊ" : mov;
      }
      if (!s.f.length) continue;
      let rep = NEUTRO[s.f[0]];
      const ultimo = s.f[s.f.length - 1];
      if (s.f.length === 2 && ultimo === "ㅎ" && sig && ASPIRADA[sig.i]) { sig.i = ASPIRADA[sig.i]; s.f = [s.f[0]]; rep = NEUTRO[s.f[0]]; }
      else if (s.f.length === 1 && ultimo === "ㅎ" && sig && ASPIRADA[sig.i]) { sig.i = ASPIRADA[sig.i]; s.f = []; continue; }
      if (sig) {
        if (sig.i === "ㅎ" && ASPIRADA[rep]) { sig.i = sig.v === 20 && rep === "ㄷ" ? "ㅊ" : ASPIRADA[rep]; s.f = []; continue; }
        if (sig.i === "ㄹ" && (rep === "ㅁ" || rep === "ㅇ" || rep === "ㄱ" || rep === "ㅂ")) sig.i = "ㄴ";
        if ((sig.i === "ㄴ" || sig.i === "ㅁ")) rep = { ㄱ: "ㅇ", ㄷ: "ㄴ", ㅂ: "ㅁ" }[rep] || rep;
        if (rep === "ㄴ" && sig.i === "ㄹ") rep = "ㄹ";
        else if (rep === "ㄹ" && sig.i === "ㄴ") sig.i = "ㄹ";
      }
      s.f = [rep];
    }
    let sal = "", prevL = false;
    for (const s of sil) {
      sal += (s.i === "ㄹ" && prevL ? "l" : R_INI[s.i]) + R_VOC[s.v] + (s.f.length ? R_FIN[s.f[0]] : "");
      prevL = s.f[0] === "ㄹ";
    }
    return sal;
  }
  function aCoreano(texto) {
    return texto.replace(/[가-힣]+/g, palabraCoreana).replace(/ {2,}/g, " ").trim();
  }

  // Hindi / devanagari: con la 'a' que no se pronuncia al final y entre sílabas.
  const D_CONS = { क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "ng", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "ny", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n", त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h", "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f" };
  const D_VOC = { अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ऋ: "ri", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o" };
  const D_MAT = { "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e" };
  function palabraHindi(p) {
    p = p.normalize("NFC").replace(/क्ष/g, "क्ष").replace(/ज्ञ/g, "ग्य");
    const u = []; // unidades: { c: consonantes, v: vocal ("" = sin vocal, "a" inherente) }
    const cs = [...p];
    for (let k = 0; k < cs.length; k++) {
      let ch = cs[k];
      if (cs[k + 1] === "़") { ch += "़"; k++; }
      if (D_CONS[ch] !== undefined) {
        let c = ch === "क" && false ? "" : D_CONS[ch];
        const ult = u[u.length - 1];
        if (ult && ult.vir) { ult.c += c; ult.vir = false; ult.v = "a"; ult.inh = true; ult.grupo = true; continue; }
        u.push({ c, v: "a", inh: true, vir: false });
      } else if (ch === "्" && u.length) { const l = u[u.length - 1]; l.v = ""; l.vir = true; l.inh = false; }
      else if (D_MAT[ch] && u.length) { const l = u[u.length - 1]; l.v = D_MAT[ch]; l.inh = false; l.vir = false; }
      else if (D_VOC[ch]) u.push({ c: "", v: D_VOC[ch], inh: false, vir: false });
      else if (ch === "ं" || ch === "ँ") { if (u.length) u[u.length - 1].nas = true; }
      else if (ch === "ः") { if (u.length) u[u.length - 1].vis = true; }
      else u.push({ c: ch, v: "", inh: false, vir: false, literal: true });
    }
    // la 'a' inherente se pierde al final y en medio, si la unidad siguiente conserva su vocal y no es un grupo de consonantes
    const quedan = u.map(() => true);
    for (let k = u.length - 1; k >= 1; k--) {
      if (!u[k].inh) continue;
      const ultimo = k === u.length - 1;
      const sig = u[k + 1];
      const sigVocal = sig && !sig.literal && quedan[k + 1] && (sig.v !== "" );
      const sigGrupo = sig && sig.c.length > 1 && /[bcdfghjklmnpqrstvwxyz]{2}/.test(sig.c) && sig.c !== "ng" && !/^(kh|gh|ch|jh|th|dh|ph|bh|sh)$/.test(sig.c);
      const prevVocal = u[k - 1].v !== "" && (u[k - 1].inh ? quedan[k - 1] : true);
      if (ultimo || (!u[k].grupo && sigVocal && !sigGrupo && prevVocal)) quedan[k] = false;
    }
    return u.map((x, k) => x.c + (x.inh && !quedan[k] ? "" : x.v) + (x.nas ? "n" : "") + (x.vis ? "h" : "")).join("");
  }
  function aHindi(texto) {
    return texto.replace(/[ऀ-ॿ]+/g, palabraHindi).replace(/ {2,}/g, " ").trim();
  }
  const cargaOtras = (() => { let p; return () => (p ||= Promise.all([
    cargar("https://cdn.jsdelivr.net/npm/pinyin-pro@3.29.5/dist/index.js"),
    cargar("https://cdn.jsdelivr.net/npm/transliteration@2.7.0/dist/browser/bundle.umd.min.js"),
  ])); })();
  // Devuelve la romanización de una línea que no es japonesa, o "" si no hace falta.
  async function aLatino(linea) {
    if (HANGUL.test(linea)) return aCoreano(linea);
    if (HAN.test(linea)) {
      await cargaOtras();
      return window.pinyinPro.pinyin(linea, { toneType: "symbol", type: "string" }).replace(/ {2,}/g, " ").trim();
    }
    if (/[ऀ-ॿ]/.test(linea)) return aHindi(linea);
    if (OTRO.test(linea)) {
      await cargaOtras();
      return window.transliteration.transliterate(linea).replace(/ {2,}/g, " ").trim();
    }
    return "";
  }

  // ---------- Traducción (servicio gratuito no oficial de Google) ----------
  const TRADUCTOR = "https://clients5.google.com/translate_a/t?client=dict-chrome-ex&tl=es&sl=auto&q=";
  const simple = (t) => t.normalize("NFD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  async function traducir(lineas) {
    const sal = lineas.map(() => "");
    const grupos = [[]]; let largo = 0;
    lineas.forEach((l, i) => {
      if (!l.trim()) return;
      if (largo + l.length > 400 && grupos.at(-1).length) { grupos.push([]); largo = 0; }
      grupos.at(-1).push(i); largo += l.length;
    });
    for (const g of grupos) {
      if (!g.length) continue;
      try {
        const r = await fetch(TRADUCTOR + encodeURIComponent(g.map((i) => lineas[i]).join("\n")));
        const d = await r.json();
        const partes = String(Array.isArray(d[0]) ? d[0][0] : d[0]).split("\n");
        if (partes.length !== g.length) throw new Error("no coinciden");
        g.forEach((i, j) => { const e = partes[j].trim(); sal[i] = simple(e) === simple(lineas[i]) ? "" : e; });
      } catch (e) { console.error("[traducción]", e); }
    }
    return sal;
  }

  // ---------- Letra sincronizada (LRCLIB) ----------
  function leerLrc(txt) {
    const res = [];
    for (const raw of txt.split("\n")) {
      const m = raw.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
      if (m) res.push({ t: (+m[1] * 60 + +m[2]) * 1000, texto: m[3].trim() });
    }
    return res;
  }
  async function buscarLetra(c) {
    const q = new URLSearchParams({ track_name: c.nombre, artist_name: c.artista, album_name: c.album, duration: Math.round(c.dur / 1000) });
    let d = null;
    try { const r = await fetch("https://lrclib.net/api/get?" + q); if (r.ok) d = await r.json(); } catch {}
    if (!d) {
      try {
        const r = await fetch("https://lrclib.net/api/search?" + new URLSearchParams({ track_name: c.nombre, artist_name: c.artista }));
        const lista = r.ok ? await r.json() : [];
        d = lista.find((x) => x.syncedLyrics) || lista[0] || null;
      } catch {}
    }
    if (!d) return null;
    if (d.syncedLyrics) return { sinc: true, lineas: leerLrc(d.syncedLyrics) };
    if (d.plainLyrics) return { sinc: false, lineas: d.plainLyrics.split("\n").map((t) => ({ t: 0, texto: t.trim() })) };
    return null;
  }

  // ---------- Pantalla de letra ----------
  let cancion = null;   // { id, nombre, artista, album, dur }
  let lineas = [];      // [{ t, texto }]
  let nodos = [];
  let base = { progreso: 0, marca: 0, suena: false };
  let actual = -1;

  async function mostrarCancion(c) {
    cancion = c; actual = -1; lineas = []; nodos = [];
    $("titulo").textContent = c.nombre; $("artista").textContent = c.artista;
    $("letra").className = "msg"; $("letra").textContent = "Buscando la letra…";
    const id = c.id;
    let letra;
    try { letra = await buscarLetra(c); } catch { letra = null; }
    if (!cancion || cancion.id !== id) return;
    if (!letra || !letra.lineas.length) { $("letra").textContent = "No encontré letra para esta canción."; return; }
    lineas = letra.lineas;
    $("letra").className = "";
    $("letra").innerHTML = "";
    nodos = lineas.map((l) => {
      const d = document.createElement("div"); d.className = "l";
      d.innerHTML = '<div class="o"></div><div class="r"></div><div class="e"></div>';
      d.querySelector(".o").textContent = l.texto || "♪";
      $("letra").appendChild(d); return d;
    });
    const textos = lineas.map((l) => l.texto);
    const hayJapones = textos.some((t) => KANA.test(t)); // con kana, los kanji se leen como japonés
    // Traducción y romanización llegan después y se van poniendo.
    traducir(textos).then((es) => { if (cancion?.id === id) es.forEach((e, i) => (nodos[i].querySelector(".e").textContent = e)); });
    try {
      const k = hayJapones ? await prepararConversor() : null;
      for (let i = 0; i < textos.length; i++) {
        if (cancion?.id !== id) return;
        const linea = textos[i];
        let r = "";
        if (hayJapones && JAPONES.test(linea)) r = await aRomaji(k, linea);
        else r = await aLatino(linea);
        nodos[i].querySelector(".r").textContent = r;
      }
    } catch (e) { console.error("[romanización]", e); }
  }

  function pintarLinea() {
    if (!lineas.length) return;
    const ms = base.progreso + (base.suena ? performance.now() - base.marca : 0);
    let i = -1;
    for (let j = 0; j < lineas.length; j++) if (lineas[j].t <= ms + 150) i = j; else break;
    if (i === actual) return;
    if (actual >= 0 && nodos[actual]) nodos[actual].classList.remove("on");
    actual = i;
    if (i >= 0 && nodos[i]) {
      nodos[i].classList.add("on");
      nodos[i].scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }
  setInterval(pintarLinea, 150);

  // ---------- Estado de reproducción ----------
  async function sondear() {
    try {
      const e = await spotify("GET", "/me/player");
      if (e?.item) {
        const it = e.item;
        base = { progreso: e.progress_ms, marca: performance.now(), suena: e.is_playing };
        if (!cancion || cancion.id !== it.id) {
          mostrarCancion({ id: it.id, nombre: it.name, artista: (it.artists || []).map((a) => a.name).join(", "), album: it.album?.name || "", dur: it.duration_ms });
        }
        reponerFila(it.uri);
      }
    } catch (err) { if (err.status === 401) cerrarSesion(); }
    setTimeout(sondear, 2000);
  }

  // ---------- Shuffle sin repeticiones ----------
  const LOTE = 50;
  const mazo = () => JSON.parse(localStorage.getItem("mazo") || "null");
  const guardarMazo = (m) => localStorage.setItem("mazo", JSON.stringify(m));
  const barajar = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  async function paginas(ruta, extraer) {
    const todo = []; let url = ruta;
    while (url) { const d = await spotify("GET", url); todo.push(...extraer(d)); url = d.next; }
    return todo;
  }
  async function pistasDe(fuente) {
    if (fuente === "gustadas") return (await paginas("/me/tracks?limit=50", (d) => d.items.map((x) => x.track?.uri))).filter(Boolean);
    const id = fuente.split(":")[1];
    const extraer = (d) => d.items.map((x) => (x.track || x.item)?.uri);
    let lista;
    try { lista = await paginas(`/playlists/${id}/tracks?limit=100`, extraer); }
    catch { lista = await paginas(`/playlists/${id}/items?limit=100`, extraer); }
    return lista.filter((u) => u && u.startsWith("spotify:track:"));
  }

  const lotes = {
    get entregadas() { return JSON.parse(localStorage.getItem("entregadas") || "[]"); },
    set entregadas(v) { localStorage.setItem("entregadas", JSON.stringify(v)); },
    reponiendo: false,
  };
  function siguienteTanda(m, n) {
    const tanda = [];
    while (tanda.length < n) {
      if (m.idx >= m.orden.length) { m.orden = barajar(m.pistas); m.idx = 0; m.vueltas++; }
      tanda.push(m.orden[m.idx++]);
    }
    guardarMazo(m);
    return tanda;
  }
  async function mezclar() {
    const fuente = $("fuente").value;
    $("estado").textContent = "Leyendo tus canciones…";
    try {
      const pistas = [...new Set(await pistasDe(fuente))];
      if (!pistas.length) { $("estado").textContent = "Esa lista no tiene canciones reproducibles."; return; }
      const m = { fuente, pistas, orden: barajar(pistas), idx: 0, vueltas: 1 };
      const tanda = siguienteTanda(m, LOTE);
      await spotify("PUT", "/me/player/play", { uris: tanda });
      lotes.entregadas = tanda;
      $("estado").textContent = `Mezclé ${pistas.length} canciones. Suenan todas una vez antes de repetir.`;
    } catch (e) {
      $("estado").textContent = e.status === 404
        ? "No hay un dispositivo activo. Abre Spotify en el celular, pon cualquier canción un instante y vuelve a intentar."
        : "No se pudo: " + e.message;
    }
  }
  // Cuando quedan pocas canciones de la tanda, se agrega la siguiente a la fila.
  async function reponerFila(uriActual) {
    const m = mazo();
    if (!m || lotes.reponiendo || +localStorage.getItem("candado") > Date.now()) return;
    const pos = lotes.entregadas.indexOf(uriActual);
    if (pos < 0 || pos < lotes.entregadas.length - 6) return;
    lotes.reponiendo = true;
    localStorage.setItem("candado", Date.now() + 40000);
    try {
      const tanda = siguienteTanda(m, LOTE);
      for (const uri of tanda) { await spotify("POST", "/me/player/queue?uri=" + encodeURIComponent(uri)); await dormir(120); }
      lotes.entregadas = lotes.entregadas.concat(tanda);
    } catch (e) { console.error("[fila]", e); }
    lotes.reponiendo = false;
    localStorage.removeItem("candado");
  }
  async function llenarFuentes() {
    const sel = $("fuente");
    sel.innerHTML = '<option value="gustadas">Canciones que me gustan</option>';
    try {
      const listas = await paginas("/me/playlists?limit=50", (d) => d.items.filter(Boolean));
      for (const l of listas) { const o = document.createElement("option"); o.value = "lista:" + l.id; o.textContent = l.name; sel.appendChild(o); }
    } catch (e) { console.error(e); }
    const m = mazo();
    if (m) { sel.value = m.fuente; if (sel.value !== m.fuente) sel.value = "gustadas"; }
  }
  $("mezclar").onclick = mezclar;

  // ---------- Arranque ----------
  if (location.hash === "#flotante") document.body.classList.add("flot");
  function cerrarSesion() { localStorage.removeItem("tok"); location.reload(); }
  $("salir").onclick = cerrarSesion;
  function pantallaEntrada(texto, boton) {
    $("letra").className = "msg"; $("letra").textContent = texto + "\n\n";
    if (boton) { const b = document.createElement("button"); b.className = "v"; b.textContent = boton; b.onclick = iniciarSesion; $("letra").appendChild(b); }
  }
  async function arrancar() {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    if (!CLIENT_ID) { pantallaEntrada("Falta el Client ID de Spotify en config.js."); return; }
    const p = new URLSearchParams(location.search);
    if (p.get("code")) {
      try { await pedirToken({ grant_type: "authorization_code", code: p.get("code"), redirect_uri: REDIRECT, code_verifier: localStorage.getItem("verif") }); }
      catch (e) { pantallaEntrada(e.message, "Intentar de nuevo"); return; }
      history.replaceState({}, "", REDIRECT);
    } else if (p.get("error")) { pantallaEntrada("Spotify no dio permiso.", "Intentar de nuevo"); return; }
    if (!localStorage.getItem("tok")) {
      if (document.body.classList.contains("flot")) { $("letra").className = "msg"; $("letra").textContent = "Abre la app Letras y conecta tu cuenta de Spotify primero."; setTimeout(() => location.reload(), 5000); return; }
      pantallaEntrada("Conecta tu cuenta de Spotify para ver las letras y mezclar.", "Conectar con Spotify"); return;
    }
    $("salir").style.display = "";
    $("letra").textContent = "Pon una canción en Spotify y aparecerá aquí.";
    llenarFuentes(); sondear();
  }
  arrancar();
})();
