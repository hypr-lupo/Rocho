/* Atlas Criminal de América Latina. Lógica de la interfaz.
   Datos: window.ATLAS (data/atlas.js, generado por tools/build.py) y window.ATLAS_GEO (data/geo.js).
   Todo texto proveniente de los datos se inserta con textContent; los enlaces solo admiten http(s). */
(function () {
  'use strict';

  const A = window.ATLAS;
  const GEO = window.ATLAS_GEO;
  if (!A || !GEO || !window.d3 || !window.topojson) {
    document.getElementById('main').textContent =
      'El atlas no pudo cargar sus datos o sus bibliotecas. Asegúrese de que las carpetas data/ y assets/vendor/ estén en la misma carpeta que index.html.';
    return;
  }

  /* ---------------- Utilidades ---------------- */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  function h(tag, props, ...kids) {
    const n = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') n.className = v;
        else if (k === 'text') n.textContent = v;
        else if (k === 'style') n.style.cssText = v;
        else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
        else n.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of kids.flat(Infinity)) {
      if (c == null || c === false) continue;
      n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return n;
  }

  function fill(node, ...kids) {
    node.replaceChildren(
      ...kids
        .flat(Infinity)
        .filter((c) => c != null && c !== false)
        .map((c) => (c instanceof Node ? c : document.createTextNode(String(c))))
    );
    return node;
  }

  function safeUrl(u) {
    try {
      const x = new URL(u);
      return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null;
    } catch (e) {
      return null;
    }
  }

  const pl = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
  function fmtFecha(f) {
    if (!f) return 'sin fecha';
    const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(f);
    if (!m) return f;
    const [, y, mo, d] = m;
    if (d) return `${+d} ${MESES[+mo - 1]} ${y}`;
    if (mo) return `${MESES[+mo - 1]} ${y}`;
    return y;
  }

  function store(key, val) {
    try {
      if (val === undefined) return localStorage.getItem(key);
      localStorage.setItem(key, val);
    } catch (e) {
      return null;
    }
    return null;
  }

  /* ---------------- Índices ---------------- */
  const T = A.tax;
  const byId = (arr) => Object.fromEntries(arr.map((x) => [x.id, x]));
  const DEL = byId(T.delitos);
  const NIV = byId(T.niveles);
  const VIN = byId(T.vinculos);
  const TIPO = byId(T.tipos);
  const FAM = byId(T.familias);
  const CONF = byId(T.confianza);
  const MOD = byId(T.modelos || []);
  const CTX = A.contexto || {};
  const N_REG = A.orgs.filter((o) => o.registro_nacional).length;
  const ORG = byId(A.orgs);
  const EXT = byId(A.externos);
  const NIV_ORD = { base: 0, consolidada: 1, operativa: 2, limitada: 3 };
  const pais = (a3) => (A.paises[a3] && A.paises[a3].n) || a3;
  const nodeName = (id) => (ORG[id] ? ORG[id].nombre : EXT[id] ? EXT[id].nombre : id);
  const nodeShort = (id) => (ORG[id] ? ORG[id].corto : EXT[id] ? EXT[id].corto : id);

  // Vínculos por nodo
  const VINC_DE = {};
  A.vinculos.forEach((v, i) => {
    v.i = i;
    (VINC_DE[v.a] = VINC_DE[v.a] || []).push(v);
    (VINC_DE[v.b] = VINC_DE[v.b] || []).push(v);
  });

  /* ---------------- Estado ---------------- */
  const state = {
    view: 'mapa',
    familia: 'todas',
    delito: '',
    org: '',
    extent: 'region',
    msort: 'region',
    csort: 'nombre',
    q: '',
    edges: Object.fromEntries(T.vinculos.map((v) => [v.id, true])),
    ext: true,
    registro: true,
    redModo: 'focal',
  };

  // Familia y registro nacional (sin el filtro de delito).
  const famPasa = (o) =>
    (state.familia === 'todas' || o.familia === state.familia) && (state.registro || !o.registro_nacional);
  const orgPasa = (o) => famPasa(o) && (!state.delito || o.delitos.includes(state.delito));

  // Presencias que cumplen los filtros (familia + delito en ese país).
  function presencias() {
    const out = [];
    for (const o of A.orgs) {
      if (!famPasa(o)) continue;
      for (const p of o.presencia) {
        if (state.delito && !p.delitos.includes(state.delito)) continue;
        out.push({ o, p });
      }
    }
    return out;
  }

  /* ---------------- Tooltip ---------------- */
  const tipEl = $('#tip');
  const tip = {
    show(ev, nodes) {
      fill(tipEl, nodes);
      tipEl.hidden = false;
      this.move(ev);
    },
    move(ev) {
      if (tipEl.hidden) return;
      const pad = 14;
      const r = tipEl.getBoundingClientRect();
      let x = (ev.clientX || 0) + pad;
      let y = (ev.clientY || 0) + pad;
      if (ev.clientX === undefined && ev.target && ev.target.getBoundingClientRect) {
        const b = ev.target.getBoundingClientRect();
        x = b.right + 6;
        y = b.top;
      }
      if (x + r.width > window.innerWidth - 8) x = Math.max(8, (ev.clientX || x) - r.width - pad);
      if (y + r.height > window.innerHeight - 8) y = Math.max(8, window.innerHeight - r.height - 8);
      tipEl.style.left = x + 'px';
      tipEl.style.top = y + 'px';
    },
    hide() {
      tipEl.hidden = true;
    },
  };

  /* ---------------- Citas ---------------- */
  function Citer() {
    const order = [];
    const pos = {};
    return {
      ref(ids) {
        return (ids || [])
          .filter((g) => A.fuentes[g])
          .map((g) => {
            if (!(g in pos)) {
              order.push(g);
              pos[g] = order.length;
            }
            const n = pos[g];
            const f = A.fuentes[g];
            return h('a', {
              class: 'cite',
              href: '#',
              title: `${f.editor}: ${f.titulo}`,
              'aria-label': `Fuente ${n}`,
              onclick: (e) => {
                e.preventDefault();
                const li = document.getElementById(`src-${n}`);
                if (li) {
                  li.scrollIntoView({ block: 'center' });
                  li.setAttribute('tabindex', '-1');
                  li.focus({ preventScroll: true });
                }
              },
              text: `[${n}]`,
            });
          });
      },
      list() {
        return h(
          'ol',
          { class: 'sources' },
          order.map((g, i) => {
            const f = A.fuentes[g];
            const url = safeUrl(f.url);
            return h(
              'li',
              { id: `src-${i + 1}` },
              url
                ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: f.titulo })
                : f.titulo,
              h('span', { class: 'src-meta', text: ` · ${f.editor}, ${fmtFecha(f.fecha)} · ${CAT_NOMBRE[f.cat] || f.cat}` }),
              f.ver ? null : h('span', { class: 'badge-unv', text: ' · enlace no verificado' })
            );
          })
        );
      },
      size: () => order.length,
    };
  }
  const CAT_NOMBRE = { oficial: 'Oficial', investigacion: 'Investigación especializada', prensa: 'Prensa', academica: 'Académica' };

  /* ---------------- Encabezado ---------------- */
  function initHeader() {
    const corte = $('#corte');
    corte.textContent = fmtFecha(A.meta.corte);
    corte.setAttribute('datetime', A.meta.corte);
    const paisesSet = new Set();
    A.orgs.forEach((o) => o.presencia.forEach((p) => paisesSet.add(p.pais)));
    const tally = $('#tally');
    const item = (v, l) => h('div', null, h('dt', { text: l }), h('dd', { text: String(v) }));
    fill(tally, 
      item(A.orgs.length, 'organizaciones'),
      item(paisesSet.size, 'países con presencia'),
      item(A.vinculos.length, 'vínculos'),
      item(Object.keys(A.fuentes).length, 'fuentes')
    );

    const btn = $('#theme');
    const modos = ['sistema', 'claro', 'oscuro'];
    const aplicar = (m) => {
      const root = document.documentElement;
      if (m === 'claro') root.setAttribute('data-theme', 'light');
      else if (m === 'oscuro') root.setAttribute('data-theme', 'dark');
      else root.removeAttribute('data-theme');
      btn.textContent = `Tema: ${m}`;
      btn.title = 'Cambiar el tema de color';
    };
    let modo = store('atlas-tema') || 'sistema';
    if (!modos.includes(modo)) modo = 'sistema';
    aplicar(modo);
    btn.addEventListener('click', () => {
      modo = modos[(modos.indexOf(modo) + 1) % modos.length];
      store('atlas-tema', modo);
      aplicar(modo);
    });
  }

  /* ---------------- Filtros ---------------- */
  function initFilters() {
    const seg = $('#f-familia');
    const opts = [{ id: 'todas', nombre: 'Todas' }].concat(
      T.familias.map((f) => ({ id: f.id, nombre: FAMILIA_CORTA[f.id] || f.nombre }))
    );
    opts.forEach((f) => {
      seg.append(
        h(
          'button',
          {
            type: 'button',
            'data-fam': f.id,
            'aria-pressed': String(state.familia === f.id),
            title: FAM[f.id] ? FAM[f.id].nombre : 'Todas las familias',
            onclick: () => {
              state.familia = f.id;
              update();
            },
          },
          f.id !== 'todas' ? h('span', { class: `dot dot--${f.id}`, 'aria-hidden': 'true' }) : null,
          f.nombre
        )
      );
    });

    const sd = $('#f-delito');
    sd.append(h('option', { value: '', text: 'Todos los delitos' }));
    T.delitos.forEach((d) => sd.append(h('option', { value: d.id, text: d.nombre })));
    sd.addEventListener('change', () => {
      state.delito = sd.value;
      update();
    });

    const sr = $('#f-registro');
    sr.addEventListener('change', () => {
      state.registro = sr.checked;
      if (!state.registro && state.org && ORG[state.org] && ORG[state.org].registro_nacional) Drawer.close();
      update();
    });

    $('#f-limpiar').addEventListener('click', () => {
      state.familia = 'todas';
      state.delito = '';
      state.registro = true;
      update();
    });

    // Panel de filtros en pantallas medianas y angostas
    const abrir = $('#abrir-filtros');
    const velo = $('#velo');
    const cerrarF = () => {
      document.body.classList.remove('filtros-abiertos');
      abrir.setAttribute('aria-expanded', 'false');
      velo.hidden = true;
    };
    abrir.addEventListener('click', () => {
      document.body.classList.add('filtros-abiertos');
      abrir.setAttribute('aria-expanded', 'true');
      velo.hidden = false;
      $('#cerrar-filtros').focus();
    });
    $('#cerrar-filtros').addEventListener('click', () => {
      cerrarF();
      abrir.focus();
    });
    velo.addEventListener('click', cerrarF);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && document.body.classList.contains('filtros-abiertos')) cerrarF();
    });
  }
  const FAMILIA_CORTA = { narco: 'Cárteles y redes', faccion: 'Facciones y bandas', armado: 'Grupos armados' };

  function syncFilters() {
    $$('#f-familia button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.fam === state.familia)));
    $('#f-delito').value = state.delito;
    $('#f-registro').checked = state.registro;
    const nAct = (state.familia !== 'todas' ? 1 : 0) + (state.delito ? 1 : 0) + (!state.registro ? 1 : 0);
    $('#f-limpiar').hidden = !nAct;
    const badge = $('#n-filtros');
    badge.hidden = !nAct;
    badge.textContent = String(nAct);
    $('#abrir-filtros').setAttribute('aria-label', nAct ? `Filtros, ${nAct} activos` : 'Filtros');
    const sel = $('#sel');
    const so = state.org ? ORG[state.org] : null;
    sel.hidden = !so;
    if (so)
      fill(sel,
        h('span', { class: 'sel__t', text: 'Organización seleccionada' }),
        h('span', { class: 'sel__n', text: so.nombre }),
        h('button', { class: 'linkbtn', type: 'button', text: 'Quitar selección', onclick: () => Drawer.close() })
      );
    const n = A.orgs.filter(orgPasa).length;
    const partes = [];
    if (state.familia !== 'todas') partes.push(FAMILIA_CORTA[state.familia]);
    if (state.delito) partes.push(DEL[state.delito].nombre);
    if (!state.registro) partes.push('sin registro nacional');
    $('#f-status').textContent = partes.length
      ? `${n} de ${A.orgs.length} organizaciones ${n === 1 ? "cumple" : "cumplen"} el filtro`
      : `${A.orgs.length} organizaciones`;
  }

  /* ---------------- Vistas ---------------- */
  const VIEWS = ['mapa', 'red', 'matriz', 'fichas', 'metodo'];
  function setView(v, push) {
    if (!VIEWS.includes(v)) v = 'mapa';
    const cambio = state.view !== v;
    state.view = v;
    document.body.dataset.view = v;
    VIEWS.forEach((x) => {
      $(`#view-${x}`).hidden = x !== v;
    });
    $$('[data-view]').forEach((b) => {
      if (b.dataset.view === v) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    if (push !== false) escribirHash();
    render();
    if (cambio && push !== false && window.scrollY > 200) window.scrollTo({ top: 0 });
  }
  function initTabs() {
    $$('[data-view]').forEach((t) => t.addEventListener('click', () => setView(t.dataset.view)));
  }
  // Enlace compartible: vista y, si corresponde, la ficha abierta.
  function escribirHash() {
    const it = Drawer.actual();
    let h = state.view;
    if (it && (it.kind === 'org' || it.kind === 'pais' || it.kind === 'ext')) h += `/${it.kind === 'pais' ? 'p' : it.kind === 'ext' ? 'x' : 'o'}.${it.id}`;
    try {
      if (location.hash.slice(1) !== h) history.replaceState(null, '', '#' + h);
    } catch (e) {
      /* file:// o marco restringido */
    }
  }

  function update() {
    syncFilters();
    render();
  }
  function render() {
    tip.hide();
    if (state.view === 'mapa') Mapa.render();
    else if (state.view === 'red') Red.render();
    else if (state.view === 'matriz') Matriz.render();
    else if (state.view === 'fichas') Fichas.render();
    else if (state.view === 'metodo') Metodo.render();
    Drawer.refresh();
  }

  /* ================= MAPA ================= */
  const MAP_BINS = [1, 2, 4, 7, 11]; // 1 · 2–3 · 4–6 · 7–10 · 11+
  const binCount = (v, bins) => {
    let k = 0;
    bins.forEach((b, i) => {
      if (v >= b) k = i + 1;
    });
    return k;
  };
  const binLabel = (bins, i) => {
    const lo = bins[i];
    const hi = bins[i + 1] ? bins[i + 1] - 1 : null;
    if (hi === null) return `${lo}+`;
    return lo === hi ? `${lo}` : `${lo}–${hi}`;
  };

  // Países ordenados por número de organizaciones (equivalente tabular del mapa).
  function rankingPaises(onPick) {
    const porPais = {};
    presencias().forEach(({ o, p }) => {
      (porPais[p.pais] = porPais[p.pais] || new Map()).set(o.id, o);
    });
    const filas = Object.entries(porPais)
      .map(([a3, m]) => ({ a3, n: m.size, reg: Array.from(m.values()).filter((o) => o.registro_nacional).length }))
      .sort((a, b) => b.n - a.n || pais(a.a3).localeCompare(pais(b.a3), 'es'));
    const max = filas.length ? filas[0].n : 1;
    const latam = filas.filter((f) => A.paises[f.a3] && A.paises[f.a3].latam);
    const otros = filas.filter((f) => !(A.paises[f.a3] && A.paises[f.a3].latam));
    const fila = (f) =>
      h(
        'li',
        null,
        h(
          'button',
          { type: 'button', onclick: () => onPick(f.a3) },
          h('span', { class: 'rank__name', text: pais(f.a3) }),
          h('span', { class: 'rank__val', text: String(f.n) }),
          h('span', { class: 'rank__bar', 'aria-hidden': 'true' }, h('span', { style: `width:${(f.n / max) * 100}%` })),
          f.reg ? h('span', { class: 'rank-reg', text: `${f.reg} de ${f.n} ${f.reg === 1 ? 'proviene' : 'provienen'} del registro nacional` }) : null
        )
      );
    return {
      n: filas.length,
      lista: h(
        'ul',
        { class: 'rank' },
        latam.length ? h('li', { class: 'rank-group', text: 'América Latina y el Caribe' }) : null,
        latam.map(fila),
        otros.length ? h('li', { class: 'rank-group', text: 'Fuera de la región' }) : null,
        otros.map(fila)
      ),
    };
  }

  const Mapa = (function () {
    const svg = d3.select('#map');
    const root = svg.append('g');
    const gSphere = root.append('path').attr('class', 'sphere');
    const gGrat = root.append('path').attr('class', 'grat');
    const gCountries = root.append('g');
    const gArcs = root.append('g');
    const gMarks = root.append('g');
    const proj = d3.geoNaturalEarth1().rotate([20, 0]);
    const path = d3.geoPath(proj);
    const feats = topojson
      .feature(GEO, GEO.objects.countries)
      .features.filter((f) => f.id !== 'ATA');
    const FEAT = Object.fromEntries(feats.map((f) => [f.id, f]));
    const centro = {};
    function centroid(a3) {
      if (centro[a3]) return centro[a3];
      const f = FEAT[a3];
      if (!f) return null;
      let g = f.geometry;
      if (g.type === 'MultiPolygon') {
        let best = null;
        let area = -1;
        g.coordinates.forEach((c) => {
          const poly = { type: 'Polygon', coordinates: c };
          const ar = d3.geoArea(poly);
          if (ar > area) {
            area = ar;
            best = poly;
          }
        });
        g = best;
      }
      centro[a3] = d3.geoCentroid(g);
      return centro[a3];
    }
    const LATAM = {
      type: 'MultiPoint',
      coordinates: [
        [-117, 32.5], [-97, 27], [-80, 27], [-60, 18], [-34, -6],
        [-40, -23], [-55, -35], [-68, -55.5], [-76, -48], [-82, -5], [-92, 14], [-110, 22],
      ],
    };
    let W = 0;
    let Hh = 0;
    let k = 1;
    const zoom = d3
      .zoom()
      .scaleExtent([0.9, 24])
      .on('zoom', (e) => {
        root.attr('transform', e.transform);
        k = e.transform.k;
        gMarks.selectAll('circle').attr('r', 4.5 / k);
      });
    svg.call(zoom).on('dblclick.zoom', null);

    let paths;
    function layout() {
      const r = svg.node().getBoundingClientRect();
      if (!r.width) return false;
      W = r.width;
      Hh = r.height;
      svg.attr('viewBox', `0 0 ${W} ${Hh}`);
      proj.fitExtent([[8, 8], [W - 8, Hh - 8]], { type: 'Sphere' });
      gSphere.datum({ type: 'Sphere' }).attr('d', path);
      gGrat.datum(d3.geoGraticule10()).attr('d', path);
      paths = gCountries
        .selectAll('path')
        .data(feats, (d) => d.id)
        .join('path')
        .attr('class', 'country')
        .attr('d', path);
      return true;
    }
    function encuadre(tipo, animate) {
      let t;
      if (tipo === 'mundo') {
        t = d3.zoomIdentity;
      } else {
        const [[x0, y0], [x1, y1]] = path.bounds(LATAM);
        const s = Math.min(W / (x1 - x0), Hh / (y1 - y0)) * 0.94;
        t = d3.zoomIdentity
          .translate(W / 2, Hh / 2)
          .scale(s)
          .translate(-(x0 + x1) / 2, -(y0 + y1) / 2);
      }
      (animate ? svg.transition().duration(500) : svg).call(zoom.transform, t);
    }
    let ready = false;
    function ensure() {
      if (!ready) {
        ready = layout();
        if (ready) encuadre(state.extent, false);
      }
      return ready;
    }
    let rT;
    window.addEventListener('resize', () => {
      clearTimeout(rT);
      rT = setTimeout(() => {
        if (state.view !== 'mapa') {
          ready = false;
          return;
        }
        ready = layout();
        encuadre(state.extent, false);
        render();
      }, 150);
    });
    $$('.map-controls [data-extent]').forEach((b) =>
      b.addEventListener('click', () => {
        state.extent = b.dataset.extent;
        $$('.map-controls [data-extent]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        encuadre(state.extent, true);
      })
    );
    $('#zoom-in').addEventListener('click', () => svg.transition().duration(250).call(zoom.scaleBy, 1.6));
    $('#zoom-out').addEventListener('click', () => svg.transition().duration(250).call(zoom.scaleBy, 1 / 1.6));

    function render() {
      if (!ensure()) return;
      const org = state.org ? ORG[state.org] : null;
      const legend = $('#map-legend');
      gArcs.selectAll('*').remove();
      gMarks.selectAll('*').remove();

      if (!org) {
        // Modo agregado: número de organizaciones por país
        const porPais = {};
        presencias().forEach(({ o, p }) => {
          (porPais[p.pais] = porPais[p.pais] || new Map()).set(o.id, p);
        });
        paths
          .classed('has', (d) => !!porPais[d.id])
          .attr('tabindex', (d) => (porPais[d.id] ? 0 : null))
          .attr('role', (d) => (porPais[d.id] ? 'button' : null))
          .attr('aria-label', (d) => (porPais[d.id] ? `${pais(d.id)}: ${pl(porPais[d.id].size, 'organización', 'organizaciones')}` : null))
          .style('fill', (d) => {
            const n = porPais[d.id] ? porPais[d.id].size : 0;
            return n ? `var(--seq-${binCount(n, MAP_BINS)})` : null;
          });
        bindCountry((d) => {
          const m = porPais[d.id];
          if (!m) return null;
          const lista = Array.from(m.keys()).map((id) => ORG[id].corto);
          const nReg = Array.from(m.keys()).filter((id) => ORG[id].registro_nacional).length;
          return [
            h('strong', { text: pais(d.id) }),
            h('span', { class: 'tip__val', text: `${m.size} ` }),
            h('span', { text: m.size === 1 ? 'organización' : 'organizaciones' }),
            nReg ? h('div', { text: `${nReg} de ellas ${nReg === 1 ? 'proviene' : 'provienen'} del registro nacional` }) : null,
            h('div', { class: 'tip__muted', text: lista.sort((a, b) => a.localeCompare(b, 'es')).join(', ') }),
          ];
        });
        $('#map-title').textContent = state.delito
          ? `Organizaciones con delitos de la categoría «${DEL[state.delito].nombre.toLowerCase()}», por país`
          : 'Organizaciones con presencia documentada, por país';
        fill(legend, 
          h('span', { class: 'legend__title', text: 'Organizaciones por país' }),
          MAP_BINS.map((b, i) =>
            h('span', { class: 'legend__item' }, h('span', { class: 'swatch', style: `background:var(--seq-${i + 1})` }), binLabel(MAP_BINS, i))
          ),
          h('span', { class: 'legend__item' }, h('span', { class: 'swatch', style: 'background:var(--land)' }), 'Sin registro'),
          h('span', { class: 'legend__note', text: 'Seleccione un país para ver su detalle. Arrastre el mapa para moverlo y use la rueda o los botones + y − para acercarlo.' })
        );
      } else {
        // Modo organización
        const pres = org.presencia.filter((p) => !state.delito || p.delitos.includes(state.delito));
        const P = Object.fromEntries(pres.map((p) => [p.pais, p]));
        paths
          .classed('has', (d) => !!P[d.id])
          .attr('tabindex', (d) => (P[d.id] ? 0 : null))
          .attr('role', (d) => (P[d.id] ? 'button' : null))
          .attr('aria-label', (d) => (P[d.id] ? `${pais(d.id)}: presencia ${NIV[P[d.id].nivel].nombre.toLowerCase()}` : null))
          .style('fill', (d) => (P[d.id] ? `var(--lvl-${P[d.id].nivel})` : null));
        bindCountry((d) => {
          const p = P[d.id];
          if (!p) return null;
          return [
            h('strong', { text: pais(d.id) }),
            h('span', { class: 'tip__val', text: `Presencia ${NIV[p.nivel].nombre.toLowerCase()}` }),
            p.zonas.length ? h('div', { text: `Zonas: ${p.zonas.slice(0, 6).join(', ')}${p.zonas.length > 6 ? '…' : ''}` }) : null,
            h('div', { class: 'tip__muted', text: p.delitos.map((x) => DEL[x].corto).join(' · ') }),
          ];
        });
        // Arcos desde el país de origen
        const o0 = centroid(org.pais_origen);
        if (o0) {
          const destinos = pres.filter((p) => p.pais !== org.pais_origen && centroid(p.pais));
          gArcs
            .selectAll('path')
            .data(destinos)
            .join('path')
            .attr('class', 'arc')
            .attr('d', (p) => path({ type: 'LineString', coordinates: [o0, centroid(p.pais)] }));
          const xy = proj(o0);
          if (xy) gMarks.append('circle').attr('class', 'origin').attr('cx', xy[0]).attr('cy', xy[1]).attr('r', 4.5 / k);
        }
        $('#map-title').textContent = `${org.nombre}: presencia${state.delito ? ' con delitos de la categoría «' + DEL[state.delito].nombre.toLowerCase() + '»' : ''}`;
        fill(legend, 
          h('span', { class: 'legend__title', text: 'Nivel de presencia' }),
          T.niveles.map((n) =>
            h('span', { class: 'legend__item', title: n.def }, h('span', { class: 'swatch', style: `background:var(--lvl-${n.id})` }), n.nombre)
          ),
          h('span', { class: 'legend__item' }, h('span', { class: 'swatch', style: 'background:var(--focus);border-radius:50%;width:12px' }), 'Origen'),
          h('span', { class: 'legend__note', text: 'Las líneas unen el país de origen con cada país de presencia.' })
        );
      }
    }
    function relayout() {
      ready = false;
      if (state.view === 'mapa') render();
    }
    function bindCountry(content) {
      paths
        .on('pointerenter', function (ev, d) {
          const c = content(d);
          if (!c) return;
          tip.show(ev, c);
        })
        .on('pointermove', (ev) => tip.move(ev))
        .on('pointerleave', () => tip.hide())
        .on('focus', function (ev, d) {
          const c = content(d);
          if (c) tip.show({ target: this }, c);
        })
        .on('blur', () => tip.hide())
        .on('click', (ev, d) => {
          if (content(d)) Drawer.open({ kind: 'pais', id: d.id });
        })
        .on('keydown', (ev, d) => {
          if ((ev.key === 'Enter' || ev.key === ' ') && content(d)) {
            ev.preventDefault();
            Drawer.open({ kind: 'pais', id: d.id });
          }
        });
    }
    return { render, relayout };
  })();

  // En el teléfono, el mapa y la red se ajustan al espacio que deja libre la hoja de la ficha.
  function relayout() {
    if (state.view === 'mapa') Mapa.relayout();
    else if (state.view === 'red') Red.render();
  }

  /* ================= RED ================= */
  const Red = (function () {
    const svg = d3.select('#net');
    const defs = svg.append('defs');
    defs
      .append('marker')
      .attr('id', 'arrow')
      .attr('viewBox', '0 -5 10 10')
      .attr('refX', 9)
      .attr('refY', 0)
      .attr('markerWidth', 7)
      .attr('markerHeight', 7)
      .attr('orient', 'auto')
      .append('path')
      .attr('class', 'arrow')
      .attr('d', 'M0,-4.5L10,0L0,4.5Z');
    const root = svg.append('g');
    const gE = root.append('g');
    const gH = root.append('g');
    const gN = root.append('g');
    const zoom = d3
      .zoom()
      .scaleExtent([0.3, 5])
      .on('zoom', (e) => root.attr('transform', e.transform));
    svg.call(zoom).on('dblclick.zoom', null);
    const pos = {}; // posiciones persistentes por id
    let ultimaClave = null;
    let sim = null;
    let rT;
    $$('#net-modo button').forEach((b) =>
      b.addEventListener('click', () => {
        state.redModo = b.dataset.modo;
        render();
      })
    );
    window.addEventListener('resize', () => {
      clearTimeout(rT);
      rT = setTimeout(() => {
        if (state.view === 'red') render();
      }, 200);
    });

    function legend() {
      const L = $('#net-legend');
      fill(L, 
        h('span', { class: 'legend__title', text: 'Nodos' }),
        T.familias.map((f) => h('span', { class: 'legend__item' }, h('span', { class: `dot dot--${f.id}` }), FAMILIA_CORTA[f.id])),
        h('span', { class: 'legend__item' }, h('span', { class: 'dot dot--ext' }), 'Actor fuera del catálogo'),
        h('span', { class: 'legend__title', text: 'Vínculos', style: 'margin-left:8px' }),
        T.vinculos.map((v) =>
          h(
            'button',
            {
              type: 'button',
              class: 'toggle',
              'aria-pressed': String(state.edges[v.id]),
              title: v.def,
              onclick: () => {
                state.edges[v.id] = !state.edges[v.id];
                render();
              },
            },
            edgeSample(v.id),
            v.nombre
          )
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'toggle',
            'aria-pressed': String(state.ext),
            onclick: () => {
              state.ext = !state.ext;
              render();
            },
          },
          h('span', { class: 'dot dot--ext', 'aria-hidden': 'true' }),
          'Actores fuera del catálogo'
        ),
        h('span', {
          class: 'legend__note',
          text: focal()
            ? 'La organización seleccionada ocupa el centro. Sus contrapartes se ordenan por tipo de vínculo. Una línea tenue indica confianza baja o un vínculo entre dos contrapartes.'
            : 'Los nodos se agrupan por región de origen. Una línea tenue indica confianza baja. La red omite las organizaciones sin vínculos documentados.',
        })
      );
    }
    function edgeSample(tipo) {
      const ns = 'http://www.w3.org/2000/svg';
      const s = document.createElementNS(ns, 'svg');
      s.setAttribute('class', 'legend-edge');
      s.setAttribute('viewBox', '0 0 30 10');
      s.setAttribute('aria-hidden', 'true');
      const l = document.createElementNS(ns, 'line');
      l.setAttribute('x1', '1');
      l.setAttribute('y1', '5');
      l.setAttribute('x2', tipo === 'suministro' ? '22' : '29');
      l.setAttribute('y2', '5');
      const dash = { rivalidad: '6 3', lavado: '1.5 3', escision: '7 2 2 2' }[tipo];
      if (dash) l.setAttribute('stroke-dasharray', dash);
      if (tipo === 'lavado') l.setAttribute('stroke-linecap', 'round');
      s.append(l);
      if (tipo === 'suministro') {
        const p = document.createElementNS(ns, 'path');
        p.setAttribute('d', 'M21,1.5L29,5L21,8.5Z');
        p.setAttribute('class', 'arrow');
        s.append(p);
      }
      return s;
    }

    // Anclas geográficas aproximadas: los nodos se agrupan por región de origen.
    const ANCLAS = {
      mex: [-260, -230], nam: [-260, -400], mca: [-60, -230], car: [260, -230],
      norandino: [0, 0], andes: [-230, 170], conosur: [80, 330], eur: [420, 60], afr: [420, 300], asi: [-520, -120],
    };
    function ancla(d) {
      const a3 = d.ext ? EXT[d.id].pais : ORG[d.id].pais_origen;
      const r = A.paises[a3] ? A.paises[a3].r : 'eur';
      let k = r;
      if (a3 === 'MEX') k = 'mex';
      else if (r === 'sud') k = ['COL', 'VEN'].includes(a3) ? 'norandino' : ['ECU', 'PER', 'BOL'].includes(a3) ? 'andes' : 'conosur';
      const a = ANCLAS[k] || [0, 0];
      return [a[0] * escala, a[1] * escala];
    }
    let escala = 1;

    function datos() {
      const orgs = A.orgs.filter(orgPasa);
      const ids = new Set(orgs.map((o) => o.id));
      const links = A.vinculos.filter((v) => {
        if (!state.edges[v.tipo]) return false;
        if (!state.ext && (EXT[v.a] || EXT[v.b])) return false;
        const a = ids.has(v.a) || (EXT[v.a] && ids.has(v.b));
        const b = ids.has(v.b) || (EXT[v.b] && ids.has(v.a));
        return a && b;
      });
      const nodeIds = new Set(ids);
      links.forEach((v) => {
        nodeIds.add(v.a);
        nodeIds.add(v.b);
      });
      const grado = {};
      links.forEach((v) => {
        grado[v.a] = (grado[v.a] || 0) + 1;
        grado[v.b] = (grado[v.b] || 0) + 1;
      });
      // Las organizaciones sin vínculos visibles no aparecen, salvo la seleccionada en el filtro.
      const aislados = Array.from(nodeIds).filter((id) => !grado[id] && id !== state.org);
      aislados.forEach((id) => nodeIds.delete(id));
      const nodes = Array.from(nodeIds).map((id) => {
        const o = ORG[id];
        const n = {
          id,
          ext: !o,
          fam: o ? o.familia : 'ext',
          r: o ? 7 + Math.sqrt(o.presencia.length) * 2.2 : 6,
          label: nodeShort(id),
          grado: grado[id] || 0,
        };
        if (pos[id]) {
          n.x = pos[id].x;
          n.y = pos[id].y;
        }
        return n;
      });
      return { nodes, links: links.map((v) => ({ v, source: v.a, target: v.b })), aislados };
    }

    const focal = () => state.redModo === 'focal' && !!state.org && !!ORG[state.org];
    const visible = (v) => state.edges[v.tipo] && (state.ext || !(EXT[v.a] || EXT[v.b]));

    // Red focal: la organización seleccionada al centro y sus contrapartes directas en círculo.
    function datosFocal() {
      const f = state.org;
      const directos = (VINC_DE[f] || []).filter(visible);
      const ids = new Set([f]);
      directos.forEach((v) => {
        ids.add(v.a);
        ids.add(v.b);
      });
      const links = A.vinculos.filter((v) => visible(v) && ids.has(v.a) && ids.has(v.b));
      const grado = {};
      links.forEach((v) => {
        grado[v.a] = (grado[v.a] || 0) + 1;
        grado[v.b] = (grado[v.b] || 0) + 1;
      });
      const ordenTipo = Object.fromEntries(T.vinculos.map((t, i) => [t.id, i]));
      const tipoDe = {};
      directos.forEach((v) => {
        const o = v.a === f ? v.b : v.a;
        if (tipoDe[o] === undefined || ordenTipo[v.tipo] < tipoDe[o]) tipoDe[o] = ordenTipo[v.tipo];
      });
      const vecinos = Array.from(ids)
        .filter((id) => id !== f)
        .sort((a, b) => tipoDe[a] - tipoDe[b] || nodeName(a).localeCompare(nodeName(b), 'es'));
      const R = Math.max(180, (vecinos.length * 56) / (2 * Math.PI));
      const mk = (id) => {
        const o = ORG[id];
        return { id, ext: !o, fam: o ? o.familia : 'ext', r: o ? 7 + Math.sqrt(o.presencia.length) * 2.2 : 6, label: nodeShort(id), grado: grado[id] || 0 };
      };
      const centro = Object.assign(mk(f), { x: 0, y: 0, r: Math.max(14, mk(f).r) });
      const nodes = [centro].concat(
        vecinos.map((id, i) => {
          const ang = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, vecinos.length);
          return Object.assign(mk(id), { x: Math.cos(ang) * R, y: Math.sin(ang) * R, izq: Math.cos(ang) < -0.01, ang: (ang * 180) / Math.PI });
        })
      );
      const N = Object.fromEntries(nodes.map((n) => [n.id, n]));
      return {
        nodes,
        links: links.map((v) => ({ v, source: N[v.a], target: N[v.b], sec: v.a !== f && v.b !== f })),
        aislados: [],
        R,
      };
    }

    function curva(l) {
      const s = l.source;
      const t = l.target;
      const dx = t.x - s.x;
      const dy = t.y - s.y;
      const d = Math.hypot(dx, dy) || 1;
      const off = l.curv || 0;
      const cx = (s.x + t.x) / 2 + (-dy / d) * off;
      const cy = (s.y + t.y) / 2 + (dx / d) * off;
      let tx = t.x;
      let ty = t.y;
      if (l.v.dir) {
        const ex = t.x - cx;
        const ey = t.y - cy;
        const ed = Math.hypot(ex, ey) || 1;
        tx = t.x - (ex / ed) * (t.r + 4);
        ty = t.y - (ey / ed) * (t.r + 4);
      }
      return `M${s.x},${s.y}Q${cx},${cy} ${tx},${ty}`;
    }

    function render() {
      const esFocal = focal();
      $$('#net-modo button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === (esFocal || (state.redModo === 'focal' && !state.org) ? 'focal' : 'completa'))));
      const so = state.org && ORG[state.org];
      $('#net-title').textContent = esFocal ? `Red focal: ${so.nombre}` : 'Red de vínculos';
      fill($('#net-help'),
        esFocal
          ? `La red muestra a ${so.corto} al centro y a sus contrapartes directas. Seleccione un nodo para centrar la red en esa organización. La red focal no aplica los filtros de familia ni de delito.`
          : state.redModo === 'focal'
            ? [h('span', { class: 'net-help-b', text: 'Seleccione una organización ' }), 'en el buscador, en el mapa o en esta red para ver su red focal. Mientras tanto, la vista muestra la red completa.']
            : 'La red completa muestra los vínculos de alianza, suministro, lavado, rivalidad y escisión entre todas las organizaciones que cumplen los filtros. Pase el cursor sobre un nodo para resaltar sus vínculos.'
      );
      legend();
      const { nodes, links, aislados } = esFocal ? datosFocal() : datos();
      const clave = esFocal ? state.org : 'completa';
      if (clave !== ultimaClave) {
        ultimaClave = clave;
        svg.call(zoom.transform, d3.zoomIdentity);
      }
      // Curvatura para pares con varios vínculos
      const pares = {};
      links.forEach((l) => {
        const k = [l.source.id || l.source, l.target.id || l.target].sort().join('|');
        (pares[k] = pares[k] || []).push(l);
      });
      Object.values(pares).forEach((arr) =>
        arr.forEach((l, i) => {
          l.curv = arr.length > 1 ? (i - (arr.length - 1) / 2) * 26 : 0;
        })
      );
      // Separación de las anclas según el tamaño del contenedor, para que el grafo quepa sin reducir las etiquetas.
      const caja = svg.node().getBoundingClientRect();
      escala = Math.max(0.55, Math.min(1, (caja.width || 1200) / 1300, (caja.height || 800) / 950));
      if (sim) sim.stop();
      sim = null;
      if (!esFocal) {
      sim = d3
        .forceSimulation(nodes)
        .force('link', d3.forceLink(links).id((d) => d.id).distance((l) => (l.v.tipo === 'escision' ? 70 : 120)).strength(0.12))
        .force('charge', d3.forceManyBody().strength((d) => (d.ext ? -260 : -520)).distanceMax(420))
        .force('collide', d3.forceCollide().radius((d) => d.r + 10 + Math.min(d.label.length, 24) * 2.6).strength(0.9))
        .force('x', d3.forceX((d) => ancla(d)[0]).strength(0.5))
        .force('y', d3.forceY((d) => ancla(d)[1]).strength(0.5))
        .stop();
      const fresh = nodes.some((n) => n.x === undefined);
      if (!fresh) sim.alpha(0.2);
      for (let i = 0; i < (fresh ? 420 : 120); i++) sim.tick();
      nodes.forEach((n) => (pos[n.id] = { x: n.x, y: n.y }));
      }

      // Encuadre: escala 1 si el contenido cabe; si no, reducir hasta que quepa.
      const xs = nodes.map((n) => n.x);
      const ys = nodes.map((n) => n.y);
      const x0 = Math.min(...xs, 0) - (esFocal ? 150 : 40);
      const x1 = Math.max(...xs, 0) + (esFocal ? 150 : 130);
      const y0 = Math.min(...ys, 0) - (esFocal ? 130 : 30);
      const y1 = Math.max(...ys, 0) + (esFocal ? 130 : 30);
      const box = svg.node().getBoundingClientRect();
      const W = box.width || 900;
      const Hh = box.height || 600;
      const s = Math.min(esFocal ? 1.35 : 1, W / (x1 - x0), Hh / (y1 - y0));
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      svg.attr('viewBox', `${cx - W / (2 * s)} ${cy - Hh / (2 * s)} ${W / s} ${Hh / s}`);

      const focus = state.org;
      const vecinos = new Set(focus ? [focus] : []);
      if (focus) links.forEach((l) => {
        if (l.source.id === focus) vecinos.add(l.target.id);
        if (l.target.id === focus) vecinos.add(l.source.id);
      });

      const edges = gE
        .selectAll('path')
        .data(links, (l) => l.v.i)
        .join('path')
        .attr('class', (l) => `edge edge--${l.v.tipo}${l.v.confianza === 'baja' ? ' edge--baja' : ''}${l.sec ? ' edge--sec' : ''}`)
        .attr('marker-end', (l) => (l.v.dir ? 'url(#arrow)' : null))
        .attr('d', curva);
      const hits = gH
        .selectAll('path')
        .data(links, (l) => l.v.i)
        .join('path')
        .attr('class', 'edge-hit')
        .attr('d', curva)
        .on('pointerenter', (ev, l) => tip.show(ev, edgeTip(l.v)))
        .on('pointermove', (ev) => tip.move(ev))
        .on('pointerleave', () => tip.hide());

      const node = gN
        .selectAll('g.node')
        .data(nodes, (d) => d.id)
        .join((enter) => {
          const g = enter.append('g');
          g.append('circle').attr('class', 'hit');
          return g;
        })
        .attr('class', (d) => `node node--${d.fam}${d.id === focus ? ' is-focus' : ''}${d.izq ? ' lbl-izq' : ''}`)
        .attr('tabindex', 0)
        .attr('role', 'button')
        .attr('aria-label', (d) => `${nodeName(d.id)}: ${pl(d.grado, 'vínculo visible', 'vínculos visibles')}`)
        .attr('transform', (d) => `translate(${d.x},${d.y})`);
      node.selectAll('circle:not(.hit), rect, text').remove();
      node.select('circle.hit').attr('r', (d) => Math.max(14, d.r + 6));
      node
        .filter((d) => !d.ext)
        .append('circle')
        .attr('r', (d) => d.r);
      node
        .filter((d) => d.ext)
        .append('rect')
        .attr('x', -6)
        .attr('y', -6)
        .attr('width', 12)
        .attr('height', 12)
        .attr('transform', 'rotate(45)');
      node
        .append('text')
        .attr('x', (d) => (d.izq ? -(d.r + 5) : d.r + 5))
        .attr('dy', '0.35em')
        .attr('transform', (d) => (d.ang == null ? null : `rotate(${d.izq ? d.ang + 180 : d.ang})`))
        .text((d) => d.label);

      const near = (id) => {
        const s = new Set([id]);
        links.forEach((l) => {
          if (l.source.id === id) s.add(l.target.id);
          if (l.target.id === id) s.add(l.source.id);
        });
        return s;
      };
      const dim = (set, centerId) => {
        svg.classed('is-dimmed', !!set);
        if (!set) return;
        node.classed('is-near', (d) => set.has(d.id));
        edges.classed('is-near', (l) => l.source.id === centerId || l.target.id === centerId);
      };
      const reposo = () => (focus && !esFocal ? dim(vecinos, focus) : dim(null));
      reposo();

      node
        .on('pointerenter', function (ev, d) {
          dim(near(d.id), d.id);
          tip.show(ev, nodeTip(d));
        })
        .on('pointermove', (ev) => tip.move(ev))
        .on('pointerleave', () => {
          tip.hide();
          reposo();
        })
        .on('focus', function (ev, d) {
          dim(near(d.id), d.id);
          tip.show({ target: this }, nodeTip(d));
        })
        .on('blur', () => {
          tip.hide();
          reposo();
        })
        .on('click', (ev, d) => {
          if (ev.defaultPrevented) return;
          Drawer.open({ kind: d.ext ? 'ext' : 'org', id: d.id });
        })
        .on('keydown', (ev, d) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            Drawer.open({ kind: d.ext ? 'ext' : 'org', id: d.id });
          }
        });

      const ticked = () => {
        node.attr('transform', (d) => `translate(${d.x},${d.y})`);
        edges.attr('d', curva);
        hits.attr('d', curva);
      };
      node.call(
        d3
          .drag()
          .on('start', (ev, d) => {
            if (!sim) return;
            sim.alphaTarget(0.15).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (ev, d) => {
            if (!sim) {
              d.x = ev.x;
              d.y = ev.y;
              ticked();
              return;
            }
            d.fx = ev.x;
            d.fy = ev.y;
          })
          .on('end', (ev, d) => {
            if (!sim) return;
            sim.alphaTarget(0);
            d.fx = null;
            d.fy = null;
            pos[d.id] = { x: d.x, y: d.y };
          })
      );
      if (sim) sim.on('tick', ticked);

      // Tabla equivalente
      const tabla = $('#net-table');
      const filas = links
        .map((l) => l.v)
        .sort((a, b) => nodeName(a.a).localeCompare(nodeName(b.a), 'es') || a.tipo.localeCompare(b.tipo));
      $('#net-count').textContent =
        `${pl(filas.length, 'vínculo', 'vínculos')}.` +
        (aislados.length
          ? ` La red omite ${pl(aislados.length, 'organización', 'organizaciones')} sin vínculos documentados: ${aislados.map(nodeName).sort((a, b) => a.localeCompare(b, 'es')).join(', ')}.`
          : '');
      fill(tabla, 
        h('thead', null, h('tr', null, ['Organización', 'Tipo', 'Contraparte', 'Descripción', 'Confianza', 'Fuentes'].map((t) => h('th', { scope: 'col', text: t })))),
        h(
          'tbody',
          null,
          filas.map((v) =>
            h(
              'tr',
              null,
              h('td', null, nodeLink(v.a)),
              h('td', { text: VIN[v.tipo].nombre + (v.dir ? ' →' : '') }),
              h('td', null, nodeLink(v.b)),
              h('td', null, v.textos.map((t) => h('div', { text: t.t }))),
              h('td', { text: CONF[v.confianza].nombre + (v.vigencia === 'incierta' ? ' · vigencia incierta' : '') }),
              h(
                'td',
                null,
                v.f.map((g, i) => {
                  const f = A.fuentes[g];
                  const url = f && safeUrl(f.url);
                  return url ? [i ? ', ' : '', h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', title: f.titulo, text: f.editor })] : null;
                })
              )
            )
          )
        )
      );
    }

    function nodeTip(d) {
      if (d.ext) {
        const e = EXT[d.id];
        return [h('strong', { text: e.nombre }), h('div', { class: 'tip__muted', text: `${pais(e.pais)} · ${pl(d.grado, 'vínculo visible', 'vínculos visibles')}` })];
      }
      const o = ORG[d.id];
      return [
        h('strong', { text: o.nombre }),
        h('div', { text: `${TIPO[o.tipo].nombre} · origen: ${pais(o.pais_origen)}` }),
        h('div', { class: 'tip__muted' }, h('span', { class: 'tip__val', text: String(d.grado) }), d.grado === 1 ? ' vínculo visible · ' : ' vínculos visibles · ', pl(o.presencia.length, 'país', 'países')),
      ];
    }
    function edgeTip(v) {
      return [
        h('strong', { text: `${nodeShort(v.a)} ${v.dir ? '→' : '·'} ${nodeShort(v.b)}` }),
        h('span', { class: 'tip__val', text: VIN[v.tipo].nombre }),
        v.textos.slice(0, 2).map((t) => h('div', { text: t.t })),
        h('div', { class: 'tip__muted', text: `Confianza ${CONF[v.confianza].nombre.toLowerCase()} · ${v.f.length} fuente${v.f.length === 1 ? '' : 's'}${v.vigencia === 'incierta' ? ' · vigencia incierta' : ''}` }),
      ];
    }
    return { render };
  })();

  function nodeLink(id) {
    return h('button', {
      type: 'button',
      class: 'linkbtn',
      onclick: () => Drawer.open({ kind: ORG[id] ? 'org' : 'ext', id }),
      text: nodeName(id),
    });
  }

  /* ================= MATRIZ ================= */
  const M_BINS = [1, 2, 4, 7, 10]; // 1 · 2–3 · 4–6 · 7–9 · 10+
  const Matriz = (function () {
    $$('#m-sort button').forEach((b) =>
      b.addEventListener('click', () => {
        state.msort = b.dataset.sort;
        $$('#m-sort button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        render();
      })
    );
    function render() {
      const orgs = A.orgs.filter(famPasa);
      const celdas = {};
      const total = {};
      orgs.forEach((o) =>
        o.presencia.forEach((p) => {
          (total[p.pais] = total[p.pais] || new Set()).add(o.id);
          p.delitos.forEach((d) => {
            const k = p.pais + '|' + d;
            (celdas[k] = celdas[k] || []).push(o.id);
          });
        })
      );
      let paises = Object.keys(total);
      const tot = (a3) => total[a3].size;
      const porTotal = (a, b) => tot(b) - tot(a) || pais(a).localeCompare(pais(b), 'es');
      let grupos;
      if (state.msort === 'region') {
        grupos = A.regiones
          .map((r) => ({ r, items: paises.filter((a3) => (A.paises[a3] ? A.paises[a3].r : 'otr') === r.id).sort(porTotal) }))
          .filter((g) => g.items.length);
      } else {
        grupos = [{ r: null, items: paises.sort(porTotal) }];
      }
      const cols = T.delitos;
      const t = $('#matrix');
      const head = h(
        'thead',
        null,
        h(
          'tr',
          null,
          h('th', { scope: 'col' }, h('span', { class: 'sr-only', text: 'País' })),
          cols.map((d) =>
            h(
              'th',
              { scope: 'col' },
              h('button', {
                class: 'col-h',
                type: 'button',
                title: `${d.nombre}: ${d.def}`,
                'aria-pressed': String(state.delito === d.id),
                text: d.corto,
                onclick: () => {
                  state.delito = state.delito === d.id ? '' : d.id;
                  update();
                },
              })
            )
          ),
          h('th', { scope: 'col', class: 'tot', text: 'Org.' })
        )
      );
      const body = h('tbody');
      grupos.forEach((g) => {
        if (g.r) body.append(h('tr', { class: 'grp' }, h('th', { colspan: cols.length + 2, scope: 'colgroup', text: g.r.nombre })));
        g.items.forEach((a3) => {
          body.append(
            h(
              'tr',
              null,
              h('th', { scope: 'row' }, h('button', { class: 'row-h', type: 'button', text: pais(a3), onclick: () => Drawer.open({ kind: 'pais', id: a3 }) })),
              cols.map((d) => {
                const ids = celdas[a3 + '|' + d.id] || [];
                const v = ids.length;
                const cls = ['cell'];
                if (v) cls.push('cell--' + binCount(v, M_BINS));
                if (state.org && ids.includes(state.org)) cls.push('is-org');
                return h(
                  'td',
                  { class: state.delito === d.id ? 'col-on' : null },
                  h('button', {
                    type: 'button',
                    class: cls.join(' '),
                    'data-v': v ? String(v) : null,
                    disabled: v ? null : true,
                    'aria-label': `${pais(a3)}, ${d.nombre}: ${pl(v, 'organización', 'organizaciones')}`,
                    text: v ? String(v) : '',
                    onpointerenter: v
                      ? (ev) =>
                          tip.show(ev, [
                            h('strong', { text: `${pais(a3)} · ${d.nombre}` }),
                            h('span', { class: 'tip__val', text: `${v} ` }),
                            v === 1 ? 'organización' : 'organizaciones',
                            h('div', { class: 'tip__muted', text: ids.map((id) => ORG[id].corto).join(', ') }),
                          ])
                      : null,
                    onpointermove: v ? (ev) => tip.move(ev) : null,
                    onpointerleave: v ? () => tip.hide() : null,
                    onclick: v ? () => Drawer.open({ kind: 'celda', id: a3, delito: d.id }) : null,
                  })
                );
              }),
              h('td', { class: 'tot', text: String(tot(a3)) })
            )
          );
        });
      });
      fill(t, head, body);
      fill($('#m-legend'), 
        h('span', { class: 'legend__title', text: 'Organizaciones por celda' }),
        M_BINS.map((b, i) => h('span', { class: 'legend__item' }, h('span', { class: 'swatch', style: `background:var(--seq-${i + 1})` }), binLabel(M_BINS, i))),
        state.org ? h('span', { class: 'legend__item' }, h('span', { class: 'swatch', style: 'box-shadow:inset 0 0 0 2px var(--focus)' }), `Incluye a ${ORG[state.org].corto}`) : null
      );
    }
    return { render };
  })();

  /* ================= FICHAS ================= */
  const Fichas = (function () {
    $('#q').addEventListener('input', (e) => {
      state.q = e.target.value.trim().toLowerCase();
      render();
    });
    $$('#c-sort button').forEach((b) =>
      b.addEventListener('click', () => {
        state.csort = b.dataset.sort;
        $$('#c-sort button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        render();
      })
    );
    const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    function render() {
      const q = norm(state.q);
      let orgs = A.orgs.filter(orgPasa).filter((o) => !q || norm([o.nombre, o.corto].concat(o.alias).join(' ')).includes(q));
      const nv = (o) => (VINC_DE[o.id] || []).length;
      if (state.csort === 'paises') orgs.sort((a, b) => b.presencia.length - a.presencia.length || a.nombre.localeCompare(b.nombre, 'es'));
      else if (state.csort === 'vinculos') orgs.sort((a, b) => nv(b) - nv(a) || a.nombre.localeCompare(b.nombre, 'es'));
      else orgs.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
      const box = $('#cards');
      if (!orgs.length) {
        fill(box, h('p', { text: 'Ninguna organización coincide con la búsqueda y los filtros actuales.' }));
        return;
      }
      fill(box, 
        ...orgs.map((o) =>
          h(
            'button',
            {
              type: 'button',
              class: 'card',
              style: state.org === o.id ? 'border-color:var(--focus);box-shadow:0 0 0 1px var(--focus)' : null,
              onclick: () => Drawer.open({ kind: 'org', id: o.id }),
            },
            h('span', { class: 'card__type' }, h('span', { class: `dot dot--${o.familia}`, 'aria-hidden': 'true' }), TIPO[o.tipo].nombre),
            o.registro_nacional ? h('span', { class: 'chip chip--reg', text: `Registro nacional · ${pais(o.registro_nacional)}` }) : null,
            h('h3', { text: o.nombre }),
            o.alias.length ? h('p', { class: 'card__alias', text: o.alias.slice(0, 3).join(' · ') }) : null,
            h(
              'span',
              { class: 'card__meta' },
              h('span', null, 'Origen: ', h('b', { text: pais(o.pais_origen) })),
              h('span', null, h('b', { text: String(o.presencia.length) }), o.presencia.length === 1 ? ' país' : ' países'),
              h('span', null, h('b', { text: String(nv(o)) }), nv(o) === 1 ? ' vínculo' : ' vínculos')
            ),
            h('p', { class: 'card__crimes', text: o.delitos.map((d) => DEL[d].corto).join(' · ') })
          )
        )
      );
    }
    return { render };
  })();

  /* ================= MÉTODO ================= */
  const Metodo = (function () {
    let hecho = false;
    function render() {
      if (hecho) return;
      hecho = true;
      const m = $('#metodo-texto');
      fill(m, 
        h('h2', { text: 'Alcance' }),
        h('p', {
          text: `El atlas reúne ${A.orgs.length} organizaciones criminales que operan en América Latina, vigentes al ${fmtFecha(A.meta.corte)}. Incluye cárteles y redes criminales, facciones carcelarias, megabandas, bandas y pandillas transnacionales. También incluye grupos armados de origen político o paramilitar que hoy dependen de economías ilícitas. Se eligió cada organización por su alcance transnacional o por su impacto en la seguridad del país donde opera.`,
        }),
        h('p', {
          text: `${N_REG} de las organizaciones son fichas del registro nacional de Chile (vea la sección siguiente). El atlas no incluye una línea de tiempo. Describe la situación a la fecha de corte (la fecha hasta la que llegan los datos).`,
        }),
        h('h2', { text: 'Fuentes y verificación' }),
        h('p', {
          text: 'Cada presencia, vínculo, líder y designación cita al menos una fuente. El atlas usa cuatro categorías de fuentes, en este orden de preferencia: fuentes oficiales, investigación especializada, prensa de referencia y literatura académica. Las fuentes oficiales incluyen la Oficina de las Naciones Unidas contra la Droga y el Delito (UNODC, por su sigla en inglés), Europol (la agencia policial de la Unión Europea), gobiernos y fiscalías. También incluyen tres departamentos del Gobierno de EE. UU.: Estado, Tesoro y Justicia. La investigación especializada incluye InSight Crime, Global Initiative Against Transnational Organized Crime, International Crisis Group y centros académicos y de seguridad. El atlas excluye las enciclopedias abiertas, los blogs y los medios sin autoría.',
        }),
        h('p', {
          text: 'El proceso tuvo tres etapas. Primero, agentes de investigación recopilaron los datos con búsquedas en la web. Luego, verificadores independientes revisaron cada ficha con criterio adversarial: su tarea era encontrar errores. Los verificadores abrieron las fuentes, actualizaron los hechos de 2026 y eliminaron o rebajaron las afirmaciones sin respaldo. Por último, una revisión de coherencia entre fichas corrigió contradicciones y agregó vínculos documentados que faltaban. Si el enlace de una fuente no se pudo abrir durante la verificación, la fuente lleva la marca «enlace no verificado».',
        }),
        h('p', {
          text: 'El 11 de diciembre de 2026, una actualización agregó los hechos principales ocurridos desde el 5 de octubre de 2026, la fecha de corte anterior. Esa actualización no repitió la verificación adversarial completa. Los textos que dicen «al 5 de octubre de 2026» describen hechos verificados a esa fecha.',
        }),
        h('h2', { text: 'Registro nacional de Chile' }),
        h('p', {
          text: 'El 18 de noviembre de 2026, la Fiscalía de Chile presentó su Informe de Crimen Organizado en Chile 2026. El informe lista 15 organizaciones criminales transnacionales con presencia acreditada en el país. El atlas incorpora las 15. Tres ya tenían ficha: el Tren de Aragua, Los Lobos y Los Pulpos. Los Chone Killers tienen ahora una ficha propia, con fuentes de Ecuador y EE. UU.',
        }),
        h('p', {
          text: `Las otras ${N_REG} organizaciones son fichas del registro nacional. Esas fichas parten del informe de la Fiscalía. Su presencia en Chile tiene nivel operativo y confianza alta, porque la fuente es oficial. En diciembre de 2026, el atlas las completó con fuentes del país de origen y con prensa chilena. Para Los Loyalty y Confederación no encontró fuentes abiertas fuera del informe.`,
        }),
        h('p', {
          text: 'El filtro «Incluir fichas del registro nacional» permite excluir estas fichas. Sin esa exclusión, el mapa y la matriz pueden sobrerrepresentar a Chile frente a países sin un registro equivalente. Al abrir Chile en el mapa o en la matriz, el panel «Contexto nacional» resume las cifras y las rutas del informe.',
        }),
        h('p', {
          text: 'El atlas asigna el tipo de estas organizaciones según el modelo de la Fiscalía. Las organizaciones de control territorial y de renta predatoria son bandas criminales. Las de infraestructura y de plataforma son redes criminales.',
        }),
        h('h2', { text: 'Modelos de organización (Fiscalía de Chile)' }),
        h('p', {
          text: 'La Fiscalía de Chile clasifica a las organizaciones de su lista según sus actividades registradas. La clasificación es provisional. Las fichas muestran el modelo en el campo «Modelo (Fiscalía de Chile)».',
        }),
        h('dl', null, (T.modelos || []).map((m) => [h('dt', { text: m.nombre }), h('dd', { text: m.def })])),
        h('h2', { text: 'Niveles de presencia' }),
        h('dl', null, T.niveles.map((n) => [h('dt', null, h('span', { class: 'chip chip--lvl-' + n.id, text: n.nombre })), h('dd', { text: n.def })])),
        h('h2', { text: 'Grado de confianza' }),
        h('dl', null, T.confianza.map((c) => [h('dt', { text: c.nombre }), h('dd', { text: c.def })])),
        h('h2', { text: 'Tipos de vínculo' }),
        h('dl', null, T.vinculos.map((v) => [h('dt', { text: v.nombre }), h('dd', { text: v.def })])),
        h('h2', { text: 'Delitos' }),
        h('dl', null, T.delitos.map((d) => [h('dt', { text: d.nombre }), h('dd', { text: d.def })])),
        h('h2', { text: 'Límites' }),
        h(
          'ul',
          null,
          h('li', { text: 'La falta de registro en un país no prueba que la organización esté ausente. El registro refleja lo que documentan las fuentes abiertas.' }),
          h('li', { text: 'Fuera de la región, la presencia suele corresponder a emisarios, socios o redes de lavado de activos, no a control territorial.' }),
          h('li', { text: 'Algunas categorías son objeto de controversia. Por ejemplo, no hay acuerdo sobre si una red de funcionarios es un cártel jerárquico. Las fichas señalan cada controversia en la sección «Controversias y advertencias».' }),
          h('li', { text: 'Una designación oficial, por ejemplo como organización terrorista, es un acto político y jurídico de cada Estado. El atlas informa cada designación como un hecho, pero no adopta su calificación. El atlas registra la declaración conjunta «Escudo de las Américas» (22 de septiembre de 2026) como una declaración política no vinculante (que no crea obligaciones jurídicas). No la registra como una designación jurídica.' }),
          h('li', { text: 'El atlas nombra a una persona como líder con base en acusaciones, sanciones o declaraciones oficiales. Mientras no exista una condena, cada persona nombrada es un presunto responsable.' }),
          h('li', { text: 'Las fichas del registro nacional repiten la información de un solo documento oficial. Una investigación posterior debe completar su actividad en el país de origen.' }),
          h('li', { text: 'El crimen organizado cambia con rapidez. Después de la fecha de corte, las detenciones, las muertes, las escisiones y las alianzas pueden cambiar este cuadro.' })
        ),
        h('h2', { text: 'Uso de los datos' }),
        h('p', null, 'Los datos fuente están en ', h('code', { text: 'data/src/orgs/*.json' }), ', con una ficha por organización. El contexto nacional está en ', h('code', { text: 'data/src/contexto/*.json' }), '. El comando ', h('code', { text: 'python3 tools/build.py' }), ' compila los datos. Antes de generar ', h('code', { text: 'data/atlas.js' }), ', el comando valida los códigos de país, los delitos, los vínculos y las fuentes.')
      );
      // Bibliografía
      const fuentes = Object.entries(A.fuentes);
      const porCat = {};
      fuentes.forEach(([g, f]) => (porCat[f.cat] = porCat[f.cat] || []).push(f));
      $('#biblio-sum').textContent = `${fuentes.length} fuentes distintas. ${['oficial', 'investigacion', 'prensa', 'academica']
        .filter((c) => porCat[c])
        .map((c) => `${CAT_NOMBRE[c]}: ${porCat[c].length}`)
        .join(' · ')}.`;
      fill($('#biblio'), 
        ...['oficial', 'investigacion', 'prensa', 'academica']
          .filter((c) => porCat[c])
          .map((c) =>
            h(
              'section',
              { style: 'margin-bottom:18px' },
              h('h3', { text: CAT_NOMBRE[c], style: 'font-size:var(--fs-m);margin:0 0 8px' }),
              h(
                'ul',
                { class: 'biblio' },
                porCat[c]
                  .sort((a, b) => a.editor.localeCompare(b.editor, 'es') || (b.fecha || '').localeCompare(a.fecha || ''))
                  .map((f) => {
                    const url = safeUrl(f.url);
                    return h(
                      'li',
                      null,
                      url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: f.titulo }) : f.titulo,
                      h('div', { class: 'src-meta', text: `${f.editor} · ${fmtFecha(f.fecha)}${f.ver ? '' : ' · enlace no verificado'}` })
                    );
                  })
              )
            )
          )
      );
    }
    return { render };
  })();

  /* ================= PANEL LATERAL ================= */
  const Drawer = (function () {
    const el = $('#drawer');
    const body = $('#drawer-body');
    const crumb = $('#drawer-crumb');
    const back = $('#drawer-back');
    const grow = $('#drawer-grow');
    const pila = [];
    let actual = null;
    let previo = null;
    body.setAttribute('tabindex', '-1');
    $('#drawer-close').addEventListener('click', () => close(true));
    back.addEventListener('click', () => {
      const p = pila.pop();
      if (p) show(p, false);
    });
    grow.addEventListener('click', () => {
      const full = !el.classList.contains('is-full');
      el.classList.toggle('is-full', full);
      grow.setAttribute('aria-expanded', String(full));
      grow.setAttribute('aria-label', full ? 'Reducir la ficha' : 'Ampliar la ficha');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && actual && !document.body.classList.contains('filtros-abiertos') && !(e.target.closest && e.target.closest('#search'))) close(true);
    });
    const angosto = () => window.matchMedia('(max-width: 860px)').matches;

    function open(item) {
      if (!actual) {
        previo = document.activeElement;
        pila.length = 0;
      } else if (!(actual.kind === item.kind && actual.id === item.id && actual.delito === item.delito)) pila.push(actual);
      show(item, true);
    }
    // Una ficha de organización también la selecciona: el mapa, la red y la matriz se centran en ella.
    function show(item, foco) {
      actual = item;
      tip.hide();
      const orgPrevia = state.org;
      if (item.kind === 'org') state.org = item.id;
      el.classList.remove('is-inicio');
      el.classList.add('is-open');
      document.body.classList.add('ficha-abierta');
      back.hidden = !pila.length;
      pintar();
      body.scrollTop = 0;
      escribirHash();
      if (state.org !== orgPrevia) update();
      if (angosto()) relayout();
      if (angosto() && foco && (state.view === 'mapa' || state.view === 'red')) {
        const v = $(`#view-${state.view} .panel`);
        const y = v.getBoundingClientRect().top + window.scrollY - 6;
        if (Math.abs(window.scrollY - y) > 40) window.scrollTo({ top: y, behavior: 'smooth' });
      }
      if (foco && angosto()) $('#drawer-close').focus({ preventScroll: true });
      else if (foco) body.focus({ preventScroll: true });
    }
    function pintar() {
      const item = actual;
      if (!item) return renderInicio();
      if (item.kind === 'org') renderOrg(ORG[item.id]);
      else if (item.kind === 'pais') renderPais(item.id);
      else if (item.kind === 'celda') renderPais(item.id, item.delito);
      else if (item.kind === 'ext') renderExt(EXT[item.id]);
    }
    function close(devolverFoco) {
      const habiaOrg = !!state.org;
      actual = null;
      pila.length = 0;
      state.org = '';
      el.classList.remove('is-open', 'is-full');
      grow.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('ficha-abierta');
      back.hidden = true;
      escribirHash();
      if (habiaOrg) update();
      else renderInicio();
      if (angosto()) relayout();
      if (devolverFoco && previo && document.contains(previo)) previo.focus({ preventScroll: true });
    }
    // Las fichas de país y el resumen dependen de los filtros: se vuelven a pintar al cambiar estos.
    function refresh() {
      if (!actual || actual.kind === 'pais' || actual.kind === 'celda') {
        const y = body.scrollTop;
        pintar();
        body.scrollTop = y;
      }
    }

    function renderInicio() {
      el.classList.add('is-inicio');
      crumb.textContent = 'Resumen';
      const paisesSet = new Set();
      A.orgs.forEach((o) => o.presencia.forEach((p) => paisesSet.add(p.pais)));
      const rk = rankingPaises((a3) => open({ kind: 'pais', id: a3 }));
      const filtrado = state.familia !== 'todas' || state.delito || !state.registro;
      fill(body,
        h('h2', { id: 'drawer-title', text: 'Panorama regional' }),
        h('p', { class: 'inicio__lede', text: 'El atlas describe las principales organizaciones criminales vigentes de América Latina. Busque una organización o un país arriba, o seleccione un país en el mapa.' }),
        h('div', { class: 'inicio__cifras' },
          [
            [A.orgs.length, 'organizaciones'],
            [paisesSet.size, 'países'],
            [A.vinculos.length, 'vínculos'],
            [Object.keys(A.fuentes).length, 'fuentes'],
          ].map(([v, t]) => h('div', null, h('b', { text: String(v) }), h('span', { text: t })))
        ),
        h('h3', { text: 'Países por número de organizaciones' }),
        h('p', { class: 'side__sub', style: 'padding:0 0 6px', text: `${pl(rk.n, 'país', 'países')} con presencia documentada${filtrado ? ' según los filtros' : ''}.` }),
        rk.lista
      );
    }

    function renderOrg(o) {
      const c = Citer();
      crumb.textContent = `Ficha · ${TIPO[o.tipo].nombre}`;
      const nodes = [];
      nodes.push(
        h('div', { class: 'card__type' }, h('span', { class: `dot dot--${o.familia}`, 'aria-hidden': 'true' }), `${FAM[o.familia].nombre} · ${TIPO[o.tipo].nombre}`),
        h('h2', { id: 'drawer-title', text: o.nombre }),
        o.alias.length ? h('p', { class: 'card__alias', text: `Otros nombres: ${o.alias.join(' · ')}` }) : null,
        h(
          'dl',
          { class: 'facts' },
          h('dt', { text: 'Origen' }),
          h('dd', { text: `${pais(o.pais_origen)}${o.fundacion ? ' · ' + o.fundacion : ''}` }),
          h('dt', { text: 'Presencia' }),
          h('dd', { text: pl(o.presencia.length, 'país', 'países') }),
          h('dt', { text: 'Confianza general' }),
          h('dd', { text: CONF[o.confianza_general].nombre }),
          o.modelo_chile && MOD[o.modelo_chile] ? h('dt', { text: 'Modelo (Fiscalía de Chile)' }) : null,
          o.modelo_chile && MOD[o.modelo_chile] ? h('dd', { title: MOD[o.modelo_chile].def, text: MOD[o.modelo_chile].nombre }) : null
        ),
        o.registro_nacional
          ? h(
              'div',
              { class: 'note-box note-box--reg', style: 'margin-top:12px' },
              h('b', { text: 'Ficha del registro nacional. ' }),
              `La ficha parte del registro oficial de ${pais(o.registro_nacional)}. Las fuentes sobre la organización fuera de ese registro son escasas. Para excluir estas fichas, desmarque el filtro «Incluir fichas del registro nacional».`
            )
          : null,
        h(
          'div',
          { class: 'chips', style: 'margin-top:12px' },
          h('button', { class: 'btn', type: 'button', onclick: () => focoEn(o.id, 'mapa'), text: 'Ver en el mapa' }),
          h('button', { class: 'btn', type: 'button', onclick: () => focoEn(o.id, 'red'), text: 'Ver en la red' }),
          h('button', { class: 'btn', type: 'button', onclick: () => focoEn(o.id, 'matriz'), text: 'Ver en la matriz' })
        ),
        h('h3', { text: 'Resumen' }),
        h('p', { text: o.resumen }),
        h('h3', { text: `Situación al ${fmtFecha(A.meta.corte)}` }),
        h('p', { text: o.situacion_actual })
      );
      if (o.estructura) nodes.push(h('h3', { text: 'Estructura' }), h('p', { text: o.estructura }));
      if (o.lideres.length)
        nodes.push(
          h('h3', { text: 'Liderazgo (presunto)' }),
          h(
            'ul',
            { class: 'leaders' },
            o.lideres.map((l) =>
              h('li', null, h('b', { text: l.nombre }), l.alias ? ` («${l.alias}»)` : '', `: ${l.rol}. `, h('span', { style: 'color:var(--ink-2)', text: l.estado }), c.ref(l.f))
            )
          )
        );
      if (o.designaciones.length)
        nodes.push(
          h('h3', { text: 'Designaciones oficiales' }),
          h(
            'ul',
            { class: 'leaders' },
            o.designaciones.map((d) => h('li', null, h('b', { text: d.autoridad }), `: ${d.categoria}`, d.fecha ? ` (${fmtFecha(d.fecha)})` : '', c.ref(d.f)))
          )
        );
      nodes.push(
        h('h3', { text: 'Delitos documentados' }),
        h('div', { class: 'chips' }, o.delitos.map((d) => h('span', { class: 'chip', title: DEL[d].def, text: DEL[d].nombre })))
      );
      const pres = o.presencia.slice().sort((a, b) => NIV_ORD[a.nivel] - NIV_ORD[b.nivel] || pais(a.pais).localeCompare(pais(b.pais), 'es'));
      nodes.push(
        h('h3', { text: `Presencia territorial (${pres.length})` }),
        h(
          'ul',
          { class: 'pres' },
          pres.map((p) =>
            h(
              'li',
              null,
              h(
                'div',
                { class: 'pres__head' },
                h('button', { class: 'linkbtn pres__name', type: 'button', text: pais(p.pais), onclick: () => open({ kind: 'pais', id: p.pais }) }),
                h('span', { class: 'chip chip--lvl-' + p.nivel, text: NIV[p.nivel].nombre }),
                p.confianza !== 'alta' ? h('span', { class: 'chip chip--conf-' + p.confianza, text: `Confianza ${CONF[p.confianza].nombre.toLowerCase()}` }) : null,
                c.ref(p.f)
              ),
              p.zonas.length ? h('div', { class: 'pres__zones' }, h('b', { text: 'Zonas: ' }), p.zonas.join(', ')) : null,
              p.nota ? h('div', { class: 'pres__note', text: p.nota }) : null,
              p.delitos.length ? h('div', { class: 'chips' }, p.delitos.map((d) => h('span', { class: 'chip', title: DEL[d].nombre, text: DEL[d].corto }))) : null
            )
          )
        )
      );
      const vs = (VINC_DE[o.id] || []).slice().sort((a, b) => a.tipo.localeCompare(b.tipo) || nodeName(otro(a, o.id)).localeCompare(nodeName(otro(b, o.id)), 'es'));
      if (vs.length)
        nodes.push(
          h('h3', { text: `Vínculos (${vs.length})` }),
          h(
            'ul',
            { class: 'vinc' },
            vs.map((v) => {
              const yo = v.a === o.id;
              const flecha = v.dir ? (yo ? 'hacia' : 'desde') : 'con';
              return h(
                'li',
                null,
                h(
                  'div',
                  { class: 'vinc__head' },
                  h('span', { class: 'chip', text: VIN[v.tipo].nombre }),
                  h('span', { style: 'color:var(--muted);font-size:var(--fs-xs)', text: flecha }),
                  nodeLink(otro(v, o.id)),
                  v.confianza !== 'alta' ? h('span', { class: 'chip chip--conf-' + v.confianza, text: `Confianza ${CONF[v.confianza].nombre.toLowerCase()}` }) : null,
                  v.vigencia === 'incierta' ? h('span', { class: 'chip', text: 'Vigencia incierta' }) : null,
                  c.ref(v.f)
                ),
                v.textos.map((t) => h('div', { style: 'color:var(--ink-2)', text: t.t }))
              );
            })
          )
        );
      if (o.notas_controversia)
        nodes.push(h('h3', { text: 'Controversias y advertencias' }), h('div', { class: 'note-box', text: o.notas_controversia }));
      nodes.push(h('h3', { text: `Fuentes (${c.size()})` }), c.list());
      fill(body, nodes.filter(Boolean));
    }
    const otro = (v, id) => (v.a === id ? v.b : v.a);

    function renderPais(a3, delito) {
      const c = Citer();
      crumb.textContent = delito ? `País · ${DEL[delito].nombre}` : 'País';
      let filas = [];
      A.orgs.forEach((o) => {
        if (!famPasa(o)) return;
        o.presencia.forEach((p) => {
          if (p.pais !== a3) return;
          const d = delito || state.delito;
          if (d && !p.delitos.includes(d)) return;
          filas.push({ o, p });
        });
      });
      filas.sort((x, y) => NIV_ORD[x.p.nivel] - NIV_ORD[y.p.nivel] || x.o.nombre.localeCompare(y.o.nombre, 'es'));
      const delitosPais = {};
      filas.forEach(({ o, p }) => p.delitos.forEach((d) => (delitosPais[d] = delitosPais[d] || []).push(o.corto)));
      const filtro = [];
      if (state.familia !== 'todas') filtro.push(FAMILIA_CORTA[state.familia]);
      if (delito || state.delito) filtro.push(DEL[delito || state.delito].nombre);
      if (!state.registro) filtro.push('sin registro nacional');
      const reg = A.paises[a3] ? A.regiones.find((r) => r.id === A.paises[a3].r) : null;
      fill(body, 
        h('div', { class: 'card__type', text: reg ? reg.nombre : '' }),
        h('h2', { id: 'drawer-title', text: pais(a3) }),
        h('p', { style: 'color:var(--ink-2)' }, h('b', { text: String(filas.length) }), filas.length === 1 ? ' organización del atlas tiene presencia documentada en el país' : ' organizaciones del atlas tienen presencia documentada en el país', filtro.length ? ` (filtro: ${filtro.join(' · ')})` : '', '.'),
        (() => {
          const nReg = filas.filter(({ o }) => o.registro_nacional).length;
          return nReg
            ? h('div', { class: 'note-box note-box--reg', style: 'margin:8px 0' },
                h('b', { text: `${nReg} de ${filas.length} ` }),
                `${nReg === 1 ? 'ficha proviene' : 'fichas provienen'} del registro nacional. Las fuentes sobre esas organizaciones fuera del registro son escasas. Para excluirlas, desmarque el filtro «Incluir fichas del registro nacional».`)
            : null;
        })(),
        filtro.length && !delito
          ? h('button', {
              class: 'btn',
              type: 'button',
              text: 'Ver sin filtros',
              onclick: () => {
                state.familia = 'todas';
                state.delito = '';
                state.registro = true;
                update();
                show({ kind: 'pais', id: a3 }, false);
              },
            })
          : null,
        CTX[a3] ? contexto(a3, CTX[a3], c, delito || state.delito) : null,
        Object.keys(delitosPais).length
          ? [
              h('h3', { text: 'Delitos documentados en el país' }),
              h(
                'table',
                null,
                h('tbody', null,
                  T.delitos
                    .filter((d) => delitosPais[d.id])
                    .map((d) => h('tr', null, h('th', { scope: 'row', text: d.nombre, style: 'font-weight:600' }), h('td', { text: delitosPais[d.id].join(', ') })))
                )
              ),
            ]
          : null,
        h('h3', { text: 'Organizaciones presentes' }),
        h(
          'ul',
          { class: 'pres' },
          filas.map(({ o, p }) =>
            h(
              'li',
              null,
              h(
                'div',
                { class: 'pres__head' },
                h('span', { class: `dot dot--${o.familia}`, 'aria-hidden': 'true' }),
                h('button', { class: 'linkbtn pres__name', type: 'button', text: o.nombre, onclick: () => open({ kind: 'org', id: o.id }) }),
                h('span', { class: 'chip chip--lvl-' + p.nivel, text: NIV[p.nivel].nombre }),
                p.confianza !== 'alta' ? h('span', { class: 'chip chip--conf-' + p.confianza, text: `Confianza ${CONF[p.confianza].nombre.toLowerCase()}` }) : null,
                c.ref(p.f)
              ),
              p.zonas.length ? h('div', { class: 'pres__zones' }, h('b', { text: 'Zonas: ' }), p.zonas.join(', ')) : null,
              p.nota ? h('div', { class: 'pres__note', text: p.nota }) : null,
              h('div', { class: 'chips' }, p.delitos.map((d) => h('span', { class: 'chip', title: DEL[d].nombre, text: DEL[d].corto })))
            )
          )
        ),
        c.size() ? [h('h3', { text: `Fuentes (${c.size()})` }), c.list()] : null
      );
    }

    // Panel «Contexto nacional»: cifras y secciones del registro oficial del país.
    function contexto(a3, x, c, delito) {
      const porModelo = {};
      if (a3 === 'CHL')
        A.orgs.forEach((o) => {
          if (o.modelo_chile && MOD[o.modelo_chile]) (porModelo[o.modelo_chile] = porModelo[o.modelo_chile] || []).push(o);
        });
      const modelos = (T.modelos || []).filter((m) => porModelo[m.id]);
      return h(
        'details',
        { class: 'ctx', open: '' },
        h('summary', null, h('span', { class: 'ctx__title', text: 'Contexto nacional' }), h('span', { class: 'ctx__src' }, `Informe oficial · ${fmtFecha(x.fecha)}`, c.ref(x.f))),
        h('p', { text: x.resumen }),
        h('p', { class: 'ctx__hint', text: 'Pulse una cifra para ver su detalle y su fuente.' }),
        h(
          'ul',
          { class: 'ctx__cifras' },
          x.cifras.map((k) =>
            h(
              'li',
              null,
              h(
                'details',
                null,
                h('summary', null, h('span', { class: 'ctx__valor', text: k.valor }), h('span', { class: 'ctx__etq', text: k.etiqueta })),
                h('span', { class: 'ctx__det' }, k.detalle, c.ref(k.f))
              )
            )
          )
        ),
        x.secciones.map((sec) =>
          h(
            'details',
            { class: 'ctx__sec', open: delito && sec.delitos.includes(delito) ? '' : null },
            h('summary', { text: sec.titulo }),
            h('p', null, sec.texto, c.ref(sec.f)),
            sec.delitos.length ? h('div', { class: 'chips' }, sec.delitos.map((d) => h('span', { class: 'chip', title: DEL[d].def, text: DEL[d].corto }))) : null
          )
        ),
        modelos.length
          ? h(
              'details',
              { class: 'ctx__sec' },
              h('summary', { text: 'Organizaciones de la lista oficial, por modelo' }),
              h('p', { text: 'La Fiscalía clasifica a las organizaciones de su lista según sus actividades. La clasificación es provisional.' }),
              h(
                'dl',
                { class: 'facts' },
                modelos.map((m) => [
                  h('dt', { title: m.def, text: m.nombre }),
                  h(
                    'dd',
                    null,
                    porModelo[m.id]
                      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
                      .map((o, i) => [i ? ', ' : '', h('button', { class: 'linkbtn', type: 'button', text: o.nombre, onclick: () => open({ kind: 'org', id: o.id }) })])
                  ),
                ])
              )
            )
          : null,
        x.limites ? h('div', { class: 'note-box', style: 'margin-top:10px', text: x.limites }) : null
      );
    }

    function renderExt(e) {
      const c = Citer();
      crumb.textContent = 'Actor fuera del catálogo';
      const vs = VINC_DE[e.id] || [];
      fill(body, 
        h('div', { class: 'card__type' }, h('span', { class: 'dot dot--ext', 'aria-hidden': 'true' }), 'Actor fuera del catálogo'),
        h('h2', { id: 'drawer-title', text: e.nombre }),
        h('dl', { class: 'facts' }, h('dt', { text: 'Base' }), h('dd', { text: pais(e.pais) })),
        h('p', { style: 'margin-top:10px' }, e.descripcion, c.ref(e.f)),
        h('h3', { text: `Vínculos con organizaciones del atlas (${vs.length})` }),
        h(
          'ul',
          { class: 'vinc' },
          vs.map((v) =>
            h(
              'li',
              null,
              h('div', { class: 'vinc__head' }, h('span', { class: 'chip', text: VIN[v.tipo].nombre }), nodeLink(otro(v, e.id)), c.ref(v.f)),
              v.textos.map((t) => h('div', { style: 'color:var(--ink-2)', text: t.t }))
            )
          )
        ),
        h('h3', { text: `Fuentes (${c.size()})` }),
        c.list()
      );
    }
    return { open, close, refresh, actual: () => actual };
  })();

  /* ================= BUSCADOR ================= */
  // Busca países, organizaciones (nombre, nombre corto y alias) y actores fuera del catálogo.
  const Buscador = (function () {
    const input = $('#buscar');
    const lista = $('#buscar-lista');
    const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const nPais = {};
    A.orgs.forEach((o) => o.presencia.forEach((p) => (nPais[p.pais] = (nPais[p.pais] || 0) + 1)));
    const indice = [];
    A.orgs.forEach((o) =>
      indice.push({
        kind: 'org',
        id: o.id,
        nombre: o.nombre,
        fam: o.familia,
        sub: `${TIPO[o.tipo].nombre} · ${pais(o.pais_origen)}${o.registro_nacional ? ' · registro nacional' : ''}`,
        claves: [o.nombre, o.corto].concat(o.alias || []),
      })
    );
    Object.keys(nPais).forEach((a3) =>
      indice.push({ kind: 'pais', id: a3, nombre: pais(a3), sub: `País · ${pl(nPais[a3], 'organización', 'organizaciones')}`, claves: [pais(a3), a3] })
    );
    A.externos.forEach((e) =>
      indice.push({ kind: 'ext', id: e.id, nombre: e.nombre, sub: `Actor fuera del catálogo · ${pais(e.pais)}`, claves: [e.nombre, e.corto] })
    );
    indice.forEach((x) => (x.n = x.claves.map(norm)));
    let res = [];
    let act = -1;

    function buscar(q) {
      const t = norm(q.trim());
      if (!t) return [];
      const out = [];
      indice.forEach((x) => {
        let mejor = 9;
        let via = null;
        x.n.forEach((k, i) => {
          const pos = k.indexOf(t);
          if (pos < 0) return;
          const r = (pos === 0 ? 0 : k.includes(' ' + t) ? 1 : 2) + (i > 1 ? 1 : 0);
          if (r < mejor) {
            mejor = r;
            via = i > 1 && x.kind === 'org' ? x.claves[i] : null;
          }
        });
        if (mejor < 9) out.push({ x, r: mejor + (x.kind === 'ext' ? 0.5 : 0), via });
      });
      out.sort((a, b) => a.r - b.r || a.x.nombre.localeCompare(b.x.nombre, 'es'));
      return out.slice(0, 9);
    }
    function pintar() {
      const abierto = !!input.value.trim();
      lista.hidden = !abierto;
      input.setAttribute('aria-expanded', String(abierto));
      if (!abierto) return;
      if (!res.length) {
        fill(lista, h('li', { class: 'r-vacio', role: 'option', 'aria-disabled': 'true', text: 'Sin resultados. Pruebe con otro nombre o alias.' }));
        input.removeAttribute('aria-activedescendant');
        return;
      }
      fill(lista,
        res.map(({ x, via }, i) =>
          h(
            'li',
            {
              id: `r-${i}`,
              role: 'option',
              'aria-selected': String(i === act),
              onpointerdown: (e) => e.preventDefault(),
              onclick: () => elegir(i),
            },
            h('span', { class: 'r-ico', 'aria-hidden': 'true' },
              x.kind === 'org' ? h('span', { class: `dot dot--${x.fam}` }) : x.kind === 'ext' ? h('span', { class: 'dot dot--ext' }) : h('span', { class: 'r-ico--pais' })
            ),
            h('span', { class: 'r-nom', text: x.nombre }),
            h('span', { class: 'r-sub', text: via ? `${x.sub} · alias: ${via}` : x.sub })
          )
        )
      );
      if (act >= 0) {
        input.setAttribute('aria-activedescendant', `r-${act}`);
        const li = $(`#r-${act}`);
        if (li) li.scrollIntoView({ block: 'nearest' });
      } else input.removeAttribute('aria-activedescendant');
    }
    function elegir(i) {
      const r = res[i];
      if (!r) return;
      input.value = '';
      res = [];
      act = -1;
      pintar();
      input.blur();
      Drawer.open({ kind: r.x.kind, id: r.x.id });
      if (state.view === 'metodo') setView('mapa');
    }
    input.addEventListener('input', () => {
      res = buscar(input.value);
      act = res.length ? 0 : -1;
      pintar();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!res.length) return;
        e.preventDefault();
        act = (act + (e.key === 'ArrowDown' ? 1 : res.length - 1)) % res.length;
        pintar();
      } else if (e.key === 'Enter') {
        if (act >= 0) {
          e.preventDefault();
          elegir(act);
        }
      } else if (e.key === 'Escape') {
        input.value = '';
        res = [];
        pintar();
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(() => {
        lista.hidden = true;
        input.setAttribute('aria-expanded', 'false');
      }, 120);
    });
    input.addEventListener('focus', () => {
      if (input.value.trim()) pintar();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) {
        e.preventDefault();
        input.focus();
      }
    });
    return {};
  })();

  function focoEn(id, vista) {
    if (state.org !== id) Drawer.open({ kind: 'org', id });
    setView(vista);
    if (window.matchMedia('(max-width: 860px)').matches) {
      $('#drawer').classList.remove('is-full');
      $(`#view-${vista}`).scrollIntoView({ block: 'start' });
    }
  }

  /* ---------------- Arranque ---------------- */
  function fromHash() {
    const t = decodeURIComponent((location.hash || '').slice(1));
    let [v, item] = t.split('/');
    if (!item && /^[opx]\./.test(v || '')) {
      item = v;
      v = '';
    }
    if (!VIEWS.includes(v)) v = 'mapa';
    setView(v, false);
    if (item) {
      const id = item.slice(2);
      if (item[0] === 'o' && ORG[id]) Drawer.open({ kind: 'org', id });
      else if (item[0] === 'p' && A.paises[id]) Drawer.open({ kind: 'pais', id });
      else if (item[0] === 'x' && EXT[id]) Drawer.open({ kind: 'ext', id });
    }
  }

  initHeader();
  initFilters();
  initTabs();
  syncFilters();
  fromHash();
  Drawer.refresh();
  window.addEventListener('hashchange', fromHash);
})();
