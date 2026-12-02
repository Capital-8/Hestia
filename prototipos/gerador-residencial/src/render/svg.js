// Renderização SVG esquemática: planta e elevação. Funções puras, só geram strings.
// Convenções: x = leste, y = norte (metros). `layout.norte_graus` (opcional, padrão 0) é a rotação,
// em graus no sentido horário, com que a seta de norte é desenhada a partir da vertical.

const NOMES = {
  sala: 'Sala', cozinha: 'Cozinha', suite: 'Suíte', banheiro: 'Banheiro', quarto: 'Quarto',
  circulacao: 'Circulação', escada: 'Escada', varanda: 'Varanda', garagem: 'Garagem', lavabo: 'Lavabo',
  area_servico: 'Área de serviço', servico: 'Serviço', escritorio: 'Escritório', hall: 'Hall',
  jantar: 'Jantar', closet: 'Closet', corredor: 'Corredor', despensa: 'Despensa', lavanderia: 'Lavanderia',
  sala_estar: 'Sala de estar', sala_jantar: 'Sala de jantar', quintal: 'Quintal', terraco: 'Terraço',
};
const CORES_COMODO = {
  sala: '#f3ead8', cozinha: '#f6e3d3', suite: '#e3ebf3', quarto: '#e3ebf3', banheiro: '#dcecec',
  lavabo: '#dcecec', circulacao: '#efefef', corredor: '#efefef', hall: '#efefef', escada: '#e6e1d8',
  varanda: '#e6f0dc', garagem: '#e8e8e8', area_servico: '#ede6f0', servico: '#ede6f0',
};

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const n2 = (x) => String(Math.round(x * 100) / 100);
const f1 = (x) => (Math.round(x * 10) / 10).toFixed(1).replace('.', ',');
const f2 = (x) => (Math.round(x * 100) / 100).toFixed(2).replace('.', ',');

function nomeComodo(c) {
  if (c.nome) return String(c.nome);
  const chave = (s) => String(s).toLowerCase();
  const lim = (s) => chave(s).replace(/_\d+$/, '').replace(/\d+$/, '').replace(/_$/, '');
  const num = (String(c.id).match(/(\d+)$/) || [])[1];
  const base = NOMES[lim(c.id)] || NOMES[lim(c.tipo)];
  if (base) return num ? `${base} ${num}` : base;
  const t = String(c.id).replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}
const nomePav = (i) => (i === 0 ? 'Térreo' : `Pavimento ${i}`);

function geoParede(p) {
  const [ax, ay] = p.a, [bx, by] = p.b;
  const L = Math.hypot(bx - ax, by - ay) || 1e-9;
  const ux = (bx - ax) / L, uy = (by - ay) / L;
  return { ax, ay, L, ux, uy, nx: -uy, ny: ux, e: p.espessura };
}

const FUNDO = '#fbfaf7';
const estiloBase = `<style>text{font-family:"Helvetica Neue",Arial,sans-serif;fill:#222}`
  + `.halo{paint-order:stroke;stroke:#fff;stroke-width:3;stroke-linejoin:round}</style>`;

function cabecalho(w, h, titulo) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(w)}" height="${n2(h)}" viewBox="0 0 ${n2(w)} ${n2(h)}" role="img" aria-label="${esc(titulo)}">`
    + `<title>${esc(titulo)}</title>${estiloBase}<rect width="${n2(w)}" height="${n2(h)}" fill="${FUNDO}"/>`;
}

function setaNorte(cx, cy, graus) {
  return `<g transform="translate(${n2(cx)} ${n2(cy)}) rotate(${n2(graus)})" aria-label="Norte">`
    + `<circle r="22" fill="#fff" stroke="#444" stroke-width="1"/>`
    + `<polygon points="0,-18 7,8 0,3 -7,8" fill="#222"/>`
    + `<text y="-24" text-anchor="middle" font-size="12" font-weight="bold">N</text></g>`;
}

function barraEscala(x, y, s) {
  const m = s * 1 >= 40 ? 1 : 2;
  return `<g><line x1="${n2(x)}" y1="${n2(y)}" x2="${n2(x + m * s)}" y2="${n2(y)}" stroke="#222" stroke-width="2"/>`
    + `<line x1="${n2(x)}" y1="${n2(y - 4)}" x2="${n2(x)}" y2="${n2(y + 4)}" stroke="#222"/>`
    + `<line x1="${n2(x + m * s)}" y1="${n2(y - 4)}" x2="${n2(x + m * s)}" y2="${n2(y + 4)}" stroke="#222"/>`
    + `<text x="${n2(x + m * s + 6)}" y="${n2(y + 4)}" font-size="11">${m} m</text></g>`;
}

// ---------------------------------------------------------------- planta

export function planta(layout, pavimento = 0, opcoes = {}) {
  const comodos = layout.comodos.filter((c) => c.pavimento === pavimento);
  const paredes = layout.paredes.filter((p) => p.pavimento === pavimento);
  const escadas = (layout.escadas || []).filter((e) => e.de === pavimento || e.para === pavimento);
  const idsParede = new Set(paredes.map((p) => p.id));
  const aberturas = (layout.aberturas || []).filter((a) => idsParede.has(a.parede));
  const comodoPorId = new Map(layout.comodos.map((c) => [c.id, c]));

  // caixa em metros
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const ext = (x, y) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); };
  for (const c of comodos) { ext(c.x, c.y); ext(c.x + c.largura, c.y + c.profundidade); }
  for (const p of paredes) { ext(p.a[0], p.a[1]); ext(p.b[0], p.b[1]); }
  const lote = opcoes.lote;
  if (lote) { ext(lote.x || 0, lote.y || 0); ext((lote.x || 0) + lote.largura, (lote.y || 0) + lote.profundidade); }
  if (!isFinite(minx)) { minx = miny = 0; maxx = maxy = 1; }
  const bw = maxx - minx, bh = maxy - miny;

  const W = opcoes.largura || 900, H = opcoes.altura || 800;
  const mx = 40, topo = 50, rodape = 44;
  const s = opcoes.escala || Math.min((W - 2 * mx) / bw, (H - topo - rodape - 20) / bh);
  const larg = Math.max(bw * s + 2 * mx, 260), alt = bh * s + topo + rodape + 20;
  const ox = mx + (larg - 2 * mx - bw * s) / 2, oy = topo + 10;
  const X = (x) => ox + (x - minx) * s, Y = (y) => oy + (maxy - y) * s;

  const titulo = `Planta — ${nomePav(pavimento)}`;
  const o = [cabecalho(larg, alt, titulo)];
  o.push(`<text x="${mx}" y="30" font-size="16" font-weight="bold">${esc(titulo)}</text>`);

  if (lote) {
    o.push(`<rect x="${n2(X(lote.x || 0))}" y="${n2(Y((lote.y || 0) + lote.profundidade))}" width="${n2(lote.largura * s)}" height="${n2(lote.profundidade * s)}" fill="none" stroke="#8a8a8a" stroke-width="1.2" stroke-dasharray="8 4"/>`);
  }

  // cômodos
  o.push('<g id="comodos">');
  for (const c of comodos) {
    o.push(`<rect data-comodo="${esc(c.id)}" x="${n2(X(c.x))}" y="${n2(Y(c.y + c.profundidade))}" width="${n2(c.largura * s)}" height="${n2(c.profundidade * s)}" fill="${CORES_COMODO[c.tipo] || '#f1efea'}"/>`);
  }
  o.push('</g>');

  // paredes (com vãos)
  o.push('<g id="paredes">');
  const polig = (g, t0, t1, cor) => {
    const h = g.e / 2;
    const pts = [[t0, h], [t1, h], [t1, -h], [t0, -h]].map(([t, d]) => {
      const x = g.ax + g.ux * t + g.nx * d, y = g.ay + g.uy * t + g.ny * d;
      return `${n2(X(x))},${n2(Y(y))}`;
    });
    return `<polygon points="${pts.join(' ')}" fill="${cor}" stroke="${cor}" stroke-width="0.6" stroke-linejoin="miter"/>`;
  };
  const minPx = 2 / s; // espessura mínima visível
  for (const p of paredes) {
    const ex = p.papel === 'externa';
    const g = geoParede({ ...p, espessura: Math.max(p.espessura, minPx) });
    const cor = ex ? '#262626' : '#5b5b5b';
    const vaos = aberturas.filter((a) => a.parede === p.id)
      .map((a) => [a.ao_longo - a.largura / 2, a.ao_longo + a.largura / 2]).sort((u, v) => u[0] - v[0]);
    let t = ex ? -g.e / 2 : 0;
    const fim = ex ? g.L + g.e / 2 : g.L;
    for (const [v0, v1] of vaos) {
      if (v0 > t + 1e-6) o.push(polig(g, t, Math.min(v0, fim), cor));
      t = Math.max(t, v1);
    }
    if (fim > t + 1e-6) o.push(polig(g, t, fim, cor));
  }
  o.push('</g>');

  // aberturas
  o.push('<g id="aberturas">');
  for (const a of aberturas) {
    const p = paredes.find((q) => q.id === a.parede);
    const g = geoParede(p);
    const pt = (t, d = 0) => [X(g.ax + g.ux * t + g.nx * d), Y(g.ay + g.uy * t + g.ny * d)];
    const t0 = a.ao_longo - a.largura / 2, t1 = a.ao_longo + a.largura / 2;
    if (a.tipo === 'janela') {
      const h = g.e / 2;
      let d = `<g data-abertura="${esc(a.id)}" data-tipo="janela" stroke="#2a6f97" stroke-width="1" fill="none">`;
      for (const off of [-h, 0, h]) {
        const [x0, y0] = pt(t0, off), [x1, y1] = pt(t1, off);
        d += `<line x1="${n2(x0)}" y1="${n2(y0)}" x2="${n2(x1)}" y2="${n2(y1)}"/>`;
      }
      const [ja, jb] = [pt(t0, -h), pt(t0, h)], [jc, jd] = [pt(t1, -h), pt(t1, h)];
      d += `<line x1="${n2(ja[0])}" y1="${n2(ja[1])}" x2="${n2(jb[0])}" y2="${n2(jb[1])}" stroke="#262626"/>`;
      d += `<line x1="${n2(jc[0])}" y1="${n2(jc[1])}" x2="${n2(jd[0])}" y2="${n2(jd[1])}" stroke="#262626"/></g>`;
      o.push(d);
      continue;
    }
    // porta: folha + arco
    const sobre = comodoPorId.get(a.abre_para) || comodoPorId.get((a.liga || []).find((i) => i !== 'externo'));
    let lado = 1;
    if (sobre) {
      const cx = sobre.x + sobre.largura / 2, cy = sobre.y + sobre.profundidade / 2;
      const mxp = g.ax + g.ux * a.ao_longo, myp = g.ay + g.uy * a.ao_longo;
      lado = ((cx - mxp) * g.nx + (cy - myp) * g.ny) >= 0 ? 1 : -1;
    }
    const tH = a.dobradica === 'a' ? t0 : t1, tJ = a.dobradica === 'a' ? t1 : t0;
    const H = pt(tH), J = pt(tJ), Lw = pt(tH, lado * a.largura);
    const cross = (Lw[0] - H[0]) * (J[1] - H[1]) - (Lw[1] - H[1]) * (J[0] - H[0]);
    const sweep = cross > 0 ? 1 : 0;
    const r = a.largura * s;
    o.push(`<g data-abertura="${esc(a.id)}" data-tipo="porta" fill="none">`
      + `<line x1="${n2(H[0])}" y1="${n2(H[1])}" x2="${n2(Lw[0])}" y2="${n2(Lw[1])}" stroke="#1d1d1d" stroke-width="2"/>`
      + `<path d="M ${n2(Lw[0])} ${n2(Lw[1])} A ${n2(r)} ${n2(r)} 0 0 ${sweep} ${n2(J[0])} ${n2(J[1])}" stroke="#555" stroke-width="1" stroke-dasharray="3 2"/></g>`);
  }
  o.push('</g>');

  // escadas
  o.push('<g id="escadas">');
  for (const e of escadas) {
    const vert = e.direcao === 'N' || e.direcao === 'S';
    const w = vert ? e.largura : e.comprimento, h = vert ? e.comprimento : e.largura;
    const sobe = e.de === pavimento;
    const dash = sobe ? '' : ' stroke-dasharray="5 3"';
    o.push(`<g data-escada="${esc(e.id)}"><rect x="${n2(X(e.x))}" y="${n2(Y(e.y + h))}" width="${n2(w * s)}" height="${n2(h * s)}" fill="#fff" fill-opacity="0.7" stroke="#444" stroke-width="1"${dash}/>`);
    const ds = vert ? (e.direcao === 'N' ? 1 : -1) : (e.direcao === 'L' ? 1 : -1);
    const comp = e.comprimento;
    for (let i = 1; i < e.degraus; i++) {
      const f = i / e.degraus, pos = ds > 0 ? f * comp : (1 - f) * comp;
      const [x0, y0, x1, y1] = vert
        ? [X(e.x), Y(e.y + pos), X(e.x + w), Y(e.y + pos)]
        : [X(e.x + pos), Y(e.y), X(e.x + pos), Y(e.y + h)];
      o.push(`<line x1="${n2(x0)}" y1="${n2(y0)}" x2="${n2(x1)}" y2="${n2(y1)}" stroke="#777" stroke-width="0.8"/>`);
    }
    // seta ao longo do eixo (subida no pavimento de origem; descida no de chegada)
    const sentido = sobe ? ds : -ds;
    const cxm = e.x + w / 2, cym = e.y + h / 2;
    const ini = 0.2, fimm = comp - 0.2;
    const a0 = sentido > 0 ? ini : fimm, a1 = sentido > 0 ? fimm : ini;
    const pnt = (q) => (vert ? [X(cxm), Y(e.y + q)] : [X(e.x + q), Y(cym)]);
    const [sx, sy] = pnt(a0), [tx, ty] = pnt(a1);
    const ang = Math.atan2(ty - sy, tx - sx), hl = 9;
    const ah = [[tx, ty], [tx - hl * Math.cos(ang - 0.4), ty - hl * Math.sin(ang - 0.4)], [tx - hl * Math.cos(ang + 0.4), ty - hl * Math.sin(ang + 0.4)]];
    o.push(`<line x1="${n2(sx)}" y1="${n2(sy)}" x2="${n2(tx)}" y2="${n2(ty)}" stroke="#222" stroke-width="1.5"/>`
      + `<polygon points="${ah.map((q) => `${n2(q[0])},${n2(q[1])}`).join(' ')}" fill="#222"/>`);
    const fs = Math.max(7, Math.min(11, (w * s - 4) / 6.2));
    const tx0 = X(e.x + w / 2), ty0 = Y(e.y + h / 2);
    o.push(`<text class="halo" x="${n2(tx0)}" y="${n2(ty0 + (vert ? 0 : -8))}" text-anchor="middle" font-size="${n2(fs)}">`
      + `<tspan x="${n2(tx0)}">${sobe ? 'Sobe' : 'Desce'}</tspan><tspan x="${n2(tx0)}" dy="${n2(fs + 1)}">${e.degraus} degraus</tspan></text></g>`);
  }
  o.push('</g>');

  // rótulos
  o.push('<g id="rotulos">');
  const comEscada = (c) => c.tipo === 'escada' && escadas.length > 0;
  for (const c of comodos) {
    if (comEscada(c)) continue;
    const nome = nomeComodo(c), area = `${f1(c.largura * c.profundidade)} m²`;
    const wpx = c.largura * s - 6;
    const fs = Math.max(8, Math.min(13, wpx / (Math.max(nome.length, 7) * 0.62)));
    const cx = X(c.x + c.largura / 2), cy = Y(c.y + c.profundidade / 2);
    o.push(`<text data-rotulo="${esc(c.id)}" x="${n2(cx)}" y="${n2(cy - 2)}" text-anchor="middle" font-size="${n2(fs)}" font-weight="bold">${esc(nome)}</text>`
      + `<text x="${n2(cx)}" y="${n2(cy + fs)}" text-anchor="middle" font-size="${n2(fs * 0.9)}" fill="#444" style="fill:#444">${esc(area)}</text>`);
  }
  o.push('</g>');

  o.push(setaNorte(larg - 45, 48, Number(layout.norte_graus) || 0));
  o.push(barraEscala(mx, alt - 20, s));
  o.push('</svg>');
  return o.join('');
}

// ---------------------------------------------------------------- elevação

const NOME_FACE = { N: 'Norte', S: 'Sul', L: 'Leste', O: 'Oeste' };

function faceDaParede(p, cx, cy) {
  if (p.orientacao) return p.orientacao;
  if (p.papel !== 'externa') return null;
  const horiz = Math.abs(p.a[1] - p.b[1]) < 1e-6;
  if (horiz) return p.a[1] >= cy ? 'N' : 'S';
  return p.a[0] >= cx ? 'L' : 'O';
}

export function elevacao(layout, face = 'S', opcoes = {}) {
  const todos = layout.paredes;
  let sx = 0, sy = 0, k = 0;
  for (const p of todos) { sx += p.a[0] + p.b[0]; sy += p.a[1] + p.b[1]; k += 2; }
  const cx = k ? sx / k : 0, cy = k ? sy / k : 0;
  const paredes = todos.filter((p) => p.papel === 'externa' && faceDaParede(p, cx, cy) === face);
  const sinal = (face === 'S' || face === 'L') ? 1 : -1; // vista de fora: N e O espelham
  const eixoX = face === 'S' || face === 'N';
  const coord = (x, y) => sinal * (eixoX ? x : y);
  const pavs = [...layout.pavimentos].sort((a, b) => a.indice - b.indice);
  const estilo = (layout.fachadas && layout.fachadas.estilo) || {};
  const elementos = (layout.fachadas && layout.fachadas.elementos) || [];
  const eixos = ((layout.fachadas && layout.fachadas.eixos) || []).filter((e) => e.face === face);

  // extensão horizontal por pavimento
  const ext = new Map();
  let hmin = Infinity, hmax = -Infinity;
  for (const p of paredes) {
    const h0 = coord(p.a[0], p.a[1]), h1 = coord(p.b[0], p.b[1]);
    const e = ext.get(p.pavimento) || [Infinity, -Infinity];
    e[0] = Math.min(e[0], h0, h1); e[1] = Math.max(e[1], h0, h1);
    ext.set(p.pavimento, e);
    hmin = Math.min(hmin, h0, h1); hmax = Math.max(hmax, h0, h1);
  }
  for (const ex of eixos) { hmin = Math.min(hmin, sinal * ex.posicao); hmax = Math.max(hmax, sinal * ex.posicao); }
  if (!isFinite(hmin)) {
    // sem paredes nessa face: usa a caixa de todas
    for (const p of todos) { for (const q of [p.a, p.b]) { const h = coord(q[0], q[1]); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); } }
    if (!isFinite(hmin)) { hmin = 0; hmax = 1; }
  }
  const topo = Math.max(...pavs.map((p) => p.cota + p.pe_direito), 0);
  const temPlat = estilo.cobertura === 'platibanda' || elementos.some((e) => e.face === face && /platibanda/i.test(e.tipo));
  const temBeiral = estilo.protecao_solar === 'beiral' || estilo.cobertura === 'beiral'
    || elementos.some((e) => e.face === face && /beiral/i.test(e.tipo));
  const altPlat = temPlat ? 0.4 : 0;
  const zmax = topo + altPlat + 0.9;

  const mL = 90, mR = 130, mT = 60, mB = 60;
  const W = opcoes.largura || 900;
  const s = opcoes.escala || Math.min((W - mL - mR) / (hmax - hmin), 90);
  const larg = (hmax - hmin) * s + mL + mR, alt = (zmax + 0.3) * s + mT + mB;
  const HX = (h) => mL + (h - hmin) * s, Z = (z) => mT + (zmax - z) * s;

  const titulo = `Elevação ${NOME_FACE[face] || face}`;
  const o = [cabecalho(larg, alt, titulo)];
  o.push(`<text x="20" y="30" font-size="16" font-weight="bold">${esc(titulo)}</text>`);
  const rect = (h0, z0, h1, z1, attrs) => `<rect x="${n2(HX(h0))}" y="${n2(Z(z1))}" width="${n2((h1 - h0) * s)}" height="${n2((z1 - z0) * s)}" ${attrs}/>`;

  // solo
  o.push(`<line x1="20" y1="${n2(Z(0))}" x2="${n2(larg - 20)}" y2="${n2(Z(0))}" stroke="#222" stroke-width="2.5"/>`);
  o.push(`<rect x="20" y="${n2(Z(0))}" width="${n2(larg - 40)}" height="8" fill="#e5e1d8"/>`);

  // paredes por pavimento
  o.push('<g id="paredes">');
  for (const pv of pavs) {
    const e = ext.get(pv.indice);
    if (!e) continue;
    o.push(rect(e[0], pv.cota, e[1], pv.cota + pv.pe_direito, `data-pavimento="${pv.indice}" fill="#ebe5d9" stroke="#333" stroke-width="1.5"`));
  }
  if (temPlat && isFinite(hmin)) {
    const e = ext.get(pavs[pavs.length - 1].indice) || [hmin, hmax];
    o.push(rect(e[0] - 0.05, topo, e[1] + 0.05, topo + altPlat, 'data-elemento="platibanda" fill="#d6cfc0" stroke="#333" stroke-width="1.5"'));
  }
  o.push('</g>');

  // aberturas
  o.push('<g id="aberturas">');
  const janelasPorPav = new Map();
  for (const a of layout.aberturas || []) {
    const p = paredes.find((q) => q.id === a.parede);
    if (!p) continue;
    const pv = pavs.find((q) => q.indice === p.pavimento) || { cota: 0 };
    const g = geoParede(p);
    const h = coord(g.ax + g.ux * a.ao_longo, g.ay + g.uy * a.ao_longo);
    const h0 = h - a.largura / 2, h1 = h + a.largura / 2;
    const z0 = pv.cota + (a.peitoril || 0), z1 = z0 + a.altura;
    if (a.tipo === 'janela' || a.tipo === 'porta_balcao') {
      o.push(`<g data-abertura="${esc(a.id)}" data-tipo="${esc(a.tipo)}">` + rect(h0, z0, h1, z1, 'fill="#bcd8ea" stroke="#1f3b4d" stroke-width="1.5"')
        + `<line x1="${n2(HX(h))}" y1="${n2(Z(z1))}" x2="${n2(HX(h))}" y2="${n2(Z(z0))}" stroke="#1f3b4d"/>`
        + `<line x1="${n2(HX(h0))}" y1="${n2(Z(z0))}" x2="${n2(HX(h1))}" y2="${n2(Z(z0))}" stroke="#1f3b4d" stroke-width="3"/></g>`);
    } else {
      o.push(`<g data-abertura="${esc(a.id)}" data-tipo="${esc(a.tipo)}">` + rect(h0, z0, h1, z1, 'fill="#8b6b4a" stroke="#2b1d10" stroke-width="1.5"')
        + `<circle cx="${n2(HX(h1) - 5)}" cy="${n2((Z(z0) + Z(z1)) / 2)}" r="2" fill="#ddd"/></g>`);
    }
    if (a.tipo === 'janela' || a.tipo === 'porta_balcao') {
      const l = janelasPorPav.get(p.pavimento) || [];
      l.push({ h0, h1, z0, z1 });
      janelasPorPav.set(p.pavimento, l);
    }
  }
  o.push('</g>');

  // linhas de piso
  o.push('<g id="pisos">');
  for (const pv of pavs) {
    o.push(`<line x1="${n2(HX(hmin) - 30)}" y1="${n2(Z(pv.cota))}" x2="${n2(HX(hmax) + 30)}" y2="${n2(Z(pv.cota))}" stroke="#444" stroke-width="1" stroke-dasharray="14 3"/>`
      + `<text x="${n2(HX(hmax) + 34)}" y="${n2(Z(pv.cota) + 4)}" font-size="11">Piso ${pv.cota >= 0 ? '+' : ''}${f2(pv.cota)}</text>`);
  }
  o.push(`<text x="${n2(HX(hmax) + 34)}" y="${n2(Z(topo) + 4)}" font-size="11">Laje +${f2(topo)}</text>`);
  o.push(`<line x1="${n2(HX(hmin) - 30)}" y1="${n2(Z(topo))}" x2="${n2(HX(hmax) + 30)}" y2="${n2(Z(topo))}" stroke="#444" stroke-width="1" stroke-dasharray="14 3"/>`);
  o.push('</g>');

  // elementos de fachada (esquemáticos)
  o.push('<g id="elementos">');
  const feitos = new Set();
  const usaElem = (tipo) => elementos.filter((e) => e.face === face && new RegExp(tipo, 'i').test(e.tipo));
  if (temBeiral) {
    o.push(rect(hmin - 0.45, topo, hmax + 0.45, topo + 0.08, 'data-elemento="beiral" fill="#9a9285" stroke="#333" stroke-width="1"'));
    feitos.add('beiral');
  }
  for (const el of usaElem('brise')) {
    for (const [pi, js] of janelasPorPav) {
      if (el.pavimento !== undefined && el.pavimento !== pi) continue;
      for (const j of js) {
        const a0 = j.h0 - 0.1, a1 = j.h1 + 0.1, z0 = j.z0 - 0.05, z1 = j.z1 + 0.1;
        let d = `<g data-elemento="brise" stroke="#6b5a45" stroke-width="2">`;
        for (let h = a0; h <= a1 + 1e-6; h += 0.12) d += `<line x1="${n2(HX(h))}" y1="${n2(Z(z1))}" x2="${n2(HX(h))}" y2="${n2(Z(z0))}"/>`;
        o.push(d + '</g>');
      }
    }
    feitos.add('brise');
  }
  for (const el of usaElem('pergol')) {
    const z = Math.min(2.6, topo);
    let d = '<g data-elemento="pergolado" stroke="#6b5a45" stroke-width="2.5">';
    for (let h = hmin; h <= hmax + 1e-6; h += 0.4) d += `<line x1="${n2(HX(h))}" y1="${n2(Z(z))}" x2="${n2(HX(h))}" y2="${n2(Z(z) + 4)}"/>`;
    o.push(d + `<line x1="${n2(HX(hmin))}" y1="${n2(Z(z))}" x2="${n2(HX(hmax))}" y2="${n2(Z(z))}"/></g>`);
    feitos.add('pergolado');
  }
  // demais tipos: faixa tracejada simbólica + nome
  for (const el of elementos.filter((e) => e.face === face && !/brise|beiral|platibanda|pergol|dois_volumes|varanda_recuada|vidro_alvo|entrada|hierarquia|telhado_aparente|borboleta/i.test(e.tipo))) {
    o.push(`<text x="${n2(HX(hmin))}" y="${n2(Z(topo) - 8 - 12 * feitos.size)}" font-size="10" style="fill:#6b5a45">Elemento: ${esc(el.tipo)}</text>`);
    feitos.add(el.tipo + feitos.size);
  }
  o.push('</g>');

  // eixos de fachada
  o.push('<g id="eixos">');
  for (const ex of eixos) {
    const hx = HX(sinal * ex.posicao);
    o.push(`<line x1="${n2(hx)}" y1="${n2(Z(zmax))}" x2="${n2(hx)}" y2="${n2(Z(-0.2))}" stroke="#b5532b" stroke-width="1" stroke-dasharray="10 4 2 4"/>`
      + `<text x="${n2(hx)}" y="${n2(Z(zmax) - 6)}" text-anchor="middle" font-size="11" style="fill:#b5532b">${esc(ex.id)}</text>`);
  }
  o.push('</g>');

  // cotas de altura
  o.push('<g id="cotas">');
  const cxl = HX(hmin) - 36;
  o.push(`<line x1="${n2(cxl)}" y1="${n2(Z(0))}" x2="${n2(cxl)}" y2="${n2(Z(topo))}" stroke="#222" stroke-width="1"/>`);
  const marca = (z) => `<line x1="${n2(cxl - 4)}" y1="${n2(Z(z) + 4)}" x2="${n2(cxl + 4)}" y2="${n2(Z(z) - 4)}" stroke="#222" stroke-width="1.2"/>`;
  const niveis = [...new Set([...pavs.map((p) => p.cota), topo])];
  for (const z of niveis) o.push(marca(z));
  for (let i = 0; i < niveis.length - 1; i++) {
    const zm = (niveis[i] + niveis[i + 1]) / 2;
    o.push(`<text x="${n2(cxl - 6)}" y="${n2(Z(zm))}" text-anchor="end" font-size="11" transform="rotate(-90 ${n2(cxl - 6)} ${n2(Z(zm))})" dy="-2" style="text-anchor:middle">${f2(niveis[i + 1] - niveis[i])} m</text>`);
  }
  // largura total
  const cyl = Z(0) + 30;
  o.push(`<line x1="${n2(HX(hmin))}" y1="${n2(cyl)}" x2="${n2(HX(hmax))}" y2="${n2(cyl)}" stroke="#222"/>`
    + `<line x1="${n2(HX(hmin))}" y1="${n2(cyl - 4)}" x2="${n2(HX(hmin))}" y2="${n2(cyl + 4)}" stroke="#222"/>`
    + `<line x1="${n2(HX(hmax))}" y1="${n2(cyl - 4)}" x2="${n2(HX(hmax))}" y2="${n2(cyl + 4)}" stroke="#222"/>`
    + `<text x="${n2((HX(hmin) + HX(hmax)) / 2)}" y="${n2(cyl + 15)}" text-anchor="middle" font-size="11">${f2(hmax - hmin)} m</text>`);
  o.push('</g>');
  o.push('</svg>');
  return o.join('');
}

// ---------------------------------------------------------------- legenda

export function legenda() {
  const l = [];
  const linha = (i, simb, txt) => l.push(`<g transform="translate(0 ${i * 24})">${simb}<text x="60" y="14" font-size="12">${esc(txt)}</text></g>`);
  l.push(`<svg xmlns="http://www.w3.org/2000/svg" width="260" height="${5 * 24 + 10}" viewBox="0 0 260 ${5 * 24 + 10}">${estiloBase}<rect width="260" height="${5 * 24 + 10}" fill="${FUNDO}"/><g transform="translate(10 5)">`);
  linha(0, '<rect x="0" y="6" width="50" height="6" fill="#262626"/>', 'Parede externa');
  linha(1, '<rect x="0" y="8" width="50" height="3" fill="#5b5b5b"/>', 'Parede interna');
  linha(2, '<g stroke="#2a6f97"><line x1="0" y1="5" x2="50" y2="5"/><line x1="0" y1="9" x2="50" y2="9"/><line x1="0" y1="13" x2="50" y2="13"/></g>', 'Janela');
  linha(3, '<line x1="5" y1="14" x2="5" y2="0" stroke="#1d1d1d" stroke-width="2"/><path d="M5 0 A14 14 0 0 1 19 14" fill="none" stroke="#555" stroke-dasharray="3 2"/>', 'Porta (arco da folha)');
  linha(4, '<g stroke="#777"><rect x="0" y="0" width="30" height="16" fill="#fff" stroke="#444"/><line x1="10" y1="0" x2="10" y2="16"/><line x1="20" y1="0" x2="20" y2="16"/></g>', 'Escada (seta = subida)');
  l.push('</g></svg>');
  return l.join('');
}
