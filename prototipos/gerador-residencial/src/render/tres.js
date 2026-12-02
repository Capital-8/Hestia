// Cena 3D esquemática. THREE é injetado (nenhum import). Eixos: X = leste, Y = cima, Z = -norte.
// Paredes são montadas em segmentos (sem CSG): trecho baixo sob o peitoril, trecho alto sobre a
// verga e trechos cheios entre aberturas. Nomes das malhas: "parede:<id>", "vidro:<id>", etc.

const CORES = {
  externa: 0xd8d2c6, interna: 0xeeebe5, laje: 0xb9b5ad, escada: 0x9c9183,
  porta: 0x8b6b4a, vidro: 0x9fd0ea,
};
const ESP_LAJE = 0.12;

export function montarCena(layout, THREE, opcoes = {}) {
  const grupo = new THREE.Group();
  grupo.name = 'casa';
  const materiais = new Map();
  const mat = (chave, cor, extra) => {
    if (!materiais.has(chave)) materiais.set(chave, new THREE.MeshStandardMaterial({ color: cor, ...(extra || {}) }));
    return materiais.get(chave);
  };
  const caixa = (nome, w, h, d, cx, cy, cz, material, rotY) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.name = nome;
    m.position.set(cx, cy, cz);
    if (rotY && m.rotation) m.rotation.y = rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    grupo.add(m);
    return m;
  };

  const pavs = new Map((layout.pavimentos || []).map((p) => [p.indice, p]));
  const pav = (i) => pavs.get(i) || { cota: 0, pe_direito: 2.8 };
  const aberturas = layout.aberturas || [];

  // paredes
  for (const p of layout.paredes || []) {
    const { cota, pe_direito: H } = pav(p.pavimento);
    const [ax, ay] = p.a, [bx, by] = p.b;
    const L = Math.hypot(bx - ax, by - ay);
    if (L < 1e-6) continue;
    const ux = (bx - ax) / L, uy = (by - ay) / L;
    const e = p.espessura;
    const rotY = Math.atan2(uy, ux); // gira a caixa (comprimento em X) para a direção da parede em planta
    const mt = mat(`parede-${p.papel}`, CORES[p.papel] || CORES.interna);
    const ex = p.papel === 'externa' ? e / 2 : 0;
    let seq = 0;
    const seg = (t0, t1, z0, z1, nome, material) => {
      if (t1 - t0 < 1e-4 || z1 - z0 < 1e-4) return;
      const tm = (t0 + t1) / 2;
      caixa(`${nome}#${seq++}`, t1 - t0, z1 - z0, e, ax + ux * tm, cota + (z0 + z1) / 2, -(ay + uy * tm), material, rotY);
    };
    const vaos = aberturas.filter((a) => a.parede === p.id)
      .map((a) => ({ a, t0: Math.max(0, a.ao_longo - a.largura / 2), t1: Math.min(L, a.ao_longo + a.largura / 2) }))
      .sort((u, v) => u.t0 - v.t0);
    let t = -ex;
    const nome = `parede:${p.id}`;
    for (const v of vaos) {
      seg(t, v.t0, 0, H, nome, mt);
      const pe = v.a.peitoril || 0, topo = pe + v.a.altura;
      if (pe > 1e-3) seg(v.t0, v.t1, 0, Math.min(pe, H), nome, mt);
      if (topo < H - 1e-3) seg(v.t0, v.t1, topo, H, nome, mt);
      const w = v.t1 - v.t0, tm = (v.t0 + v.t1) / 2;
      if (v.a.tipo === 'janela' || v.a.tipo === 'porta_balcao') {
        caixa(`vidro:${v.a.id}`, w, Math.max(0.05, Math.min(v.a.altura, H - pe)), 0.03, ax + ux * tm,
          cota + pe + Math.min(v.a.altura, H - pe) / 2, -(ay + uy * tm),
          mat('vidro', CORES.vidro, { transparent: true, opacity: 0.35 }), rotY);
      } else {
        caixa(`porta:${v.a.id}`, w, Math.min(v.a.altura, H), 0.04, ax + ux * tm, cota + Math.min(v.a.altura, H) / 2,
          -(ay + uy * tm), mat('porta', CORES.porta), rotY);
      }
      t = Math.max(t, v.t1);
    }
    seg(t, L + ex, 0, H, nome, mt);
  }

  // lajes: piso por cômodo (vazio de escada fica sem laje nos pavimentos acima do térreo)
  const mlaje = mat('laje', CORES.laje);
  for (const c of layout.comodos || []) {
    const { cota } = pav(c.pavimento);
    if (c.tipo === 'escada' && c.pavimento > 0) continue;
    caixa(`laje:${c.id}`, c.largura, ESP_LAJE, c.profundidade, c.x + c.largura / 2, cota - ESP_LAJE / 2,
      -(c.y + c.profundidade / 2), mlaje);
  }
  if (opcoes.cobertura) {
    const ult = [...pavs.values()].sort((a, b) => b.indice - a.indice)[0];
    const cs = (layout.comodos || []).filter((c) => !ult || c.pavimento === ult.indice);
    if (ult && cs.length) {
      const x0 = Math.min(...cs.map((c) => c.x)), x1 = Math.max(...cs.map((c) => c.x + c.largura));
      const y0 = Math.min(...cs.map((c) => c.y)), y1 = Math.max(...cs.map((c) => c.y + c.profundidade));
      caixa('laje:cobertura', x1 - x0 + 0.4, ESP_LAJE, y1 - y0 + 0.4, (x0 + x1) / 2,
        ult.cota + ult.pe_direito + ESP_LAJE / 2, -(y0 + y1) / 2, mlaje);
    }
  }

  // escadas: blocos escalonados
  for (const e of layout.escadas || []) {
    const base = pav(e.de).cota;
    const vert = e.direcao === 'N' || e.direcao === 'S';
    const prof = Math.min(e.piso, e.comprimento / Math.max(1, e.degraus));
    const sinal = (e.direcao === 'N' || e.direcao === 'L') ? 1 : -1;
    for (let i = 0; i < e.degraus; i++) {
      const alt = (i + 1) * e.espelho;
      const along = sinal > 0 ? (i + 0.5) * prof : e.comprimento - (i + 0.5) * prof;
      const cx = vert ? e.x + e.largura / 2 : e.x + along;
      const cy = vert ? e.y + along : e.y + e.largura / 2;
      caixa(`escada:${e.id}#${i}`, vert ? e.largura : prof, alt, vert ? prof : e.largura, cx, base + alt / 2, -cy,
        mat('escada', CORES.escada));
    }
  }

  grupo.userData = { pavimentos: layout.pavimentos ? layout.pavimentos.length : 0 };
  return grupo;
}
