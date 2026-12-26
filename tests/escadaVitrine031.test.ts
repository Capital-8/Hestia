/**
 * ESC-01 da casa-vitrine estrutural: recuo de 10 cm (último e primeiro piso inteiros), vigas de apoio reais nas duas
 * pontas, furo da laje compatível, barras ancoradas dentro das vigas e desenho com as marcas reais e as cotas certas.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pointInRing, type Vec2 } from '@hestia/geom';
import {
  barrasDoElemento,
  beamElevationSpan,
  beamPolygon,
  encontroDoLance,
  isBeam,
  lancesDaEscada,
  migrateProject,
  posicoesComBarrasDoElemento,
  stairBaseZ,
  stairTopZ,
  vigaNoCanto,
  vizinhosDaEscada,
  type Beam,
  type Slab,
  type Stair,
  type StairRun,
} from '@hestia/model';
import { detalharEscada } from '../packages/render/src/detalhamento/escada.ts';
import { PALETAS } from '../packages/render/src/detalhamento/estilo.ts';
import { problemasDeTexto } from './escada/textos.ts';

const PT = { lang: 'pt' as const, perfil: 'cor' as const };
const projeto = () => migrateProject(JSON.parse(readFileSync(new URL('../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')));
const dist = (q: Vec2, a: Vec2, b: Vec2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t);
};
const panosDoPisoSuperior = (p: ReturnType<typeof projeto>): Slab[] =>
  Object.values(p.elements).filter((e): e is Slab => e.kind === 'slab' && e.levelId === (p.elements['L-SUP'] as Slab).levelId);
const borda = (q: Vec2, poly: readonly Vec2[]): number => Math.min(...poly.map((a, i) => dist(q, a, poly[(i + 1) % poly.length]!)));

describe('ESC-01 da casa-vitrine estrutural: pisos inteiros e apoios reais', () => {
  it('recua 10 cm: espelhos de y=7,17 a y=12,10, 18 espelhos de 29 cm e altura preservada', () => {
    const p = projeto();
    const st = p.elements['ESC-01'] as Stair;
    const run = st.components[0] as StairRun;
    expect(run.risers).toHaveLength(18);
    const ys = run.risers.map((r) => r.a.y);
    expect(ys[0]).toBeCloseTo(7.17, 3);
    expect(ys[17]).toBeCloseTo(12.1, 3);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(0.29, 3);
    expect(stairTopZ(p, st) - stairBaseZ(p, st)).toBeCloseTo(3.1, 3);
    // O guarda-corpo é hospedado da escada e acompanha o mesmo recuo sem ser outro elemento.
    const gc = p.elements['GC-ESCADA'] as unknown as { hospedeiro: { tipo: string; escadaId: string } };
    expect(gc.hospedeiro).toMatchObject({ tipo: 'escada', escadaId: 'ESC-01' });
  });

  it('vão da escada no piso superior acompanha o lance e termina na face sul da V-S07, sem laje sobre a pisada', () => {
    const p = projeto();
    const panos = panosDoPisoSuperior(p);
    // O piso é dividido em panos pelas vigas: o vão é o furo do pano em que o lance cai.
    const furos = panos.flatMap((s) => s.holes ?? []).filter((h) => h.some((q) => q.x > 10.7 && q.x < 12.1 && q.y > 6.8 && q.y < 12.2));
    expect(furos).toHaveLength(1);
    const hole = furos[0]!;
    const xs = hole.map((q) => q.x);
    const ys = hole.map((q) => q.y);
    expect(Math.min(...xs)).toBeCloseTo(10.775, 3);
    expect(Math.max(...xs)).toBeCloseTo(12.0, 3);
    expect(Math.min(...ys)).toBeCloseTo(6.9, 3);
    expect(Math.max(...ys)).toBeCloseTo(12.1, 3);
    const st = p.elements['ESC-01'] as Stair;
    const run = st.components[0] as StairRun;
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    for (const r of run.risers) {
      for (const q of [r.a, r.b]) expect(q.x >= minX && q.x <= maxX && q.y >= minY && q.y <= maxY).toBe(true);
      // Ponto logo dentro do contorno do furo: o lance inteiro fica no vazio da laje.
      expect(pointInRing({ x: 11.3, y: Math.min(r.a.y, maxY - 1e-6) }, hole)).toBe(true);
    }
    // Nenhum pano cobre o lance: cada espelho e cada pisada, em toda a largura, e o vão inteiro (1 cm para dentro).
    const coberto = (q: Vec2): string[] => panos.filter((s) => pointInRing(q, s.boundary) && !(s.holes ?? []).some((h) => pointInRing(q, h))).map((s) => s.id);
    const lance: Vec2[] = [];
    for (let i = 0; i < run.risers.length; i++) {
      const r = run.risers[i]!;
      const prox = run.risers[i + 1];
      for (const k of [0.01, 0.25, 0.5, 0.75, 0.99]) {
        const x = r.a.x + (r.b.x - r.a.x) * k;
        lance.push({ x, y: Math.min(r.a.y, maxY - 0.01) });
        if (prox) lance.push({ x, y: (r.a.y + prox.a.y) / 2 });
      }
    }
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 26; j++) lance.push({ x: minX + 0.01 + ((maxX - minX - 0.02) * i) / 8, y: minY + 0.01 + ((maxY - minY - 0.02) * j) / 26 });
    expect(lance.flatMap((q) => coberto(q).map((id) => `${id} em ${q.x.toFixed(3)},${q.y.toFixed(3)}`))).toEqual([]);
    // Logo fora do vão há laje nos quatro lados, como antes (o contorno único cercava o furo).
    for (let k = 0.05; k < 1; k += 0.1) {
      const x = minX + (maxX - minX) * k;
      const y = minY + (maxY - minY) * k;
      for (const q of [{ x: minX - 0.02, y }, { x: maxX + 0.02, y }, { x, y: minY - 0.02 }, { x, y: maxY + 0.02 }]) {
        expect(coberto(q), `sem laje em ${q.x.toFixed(3)},${q.y.toFixed(3)}`).not.toEqual([]);
      }
    }
  });

  it('baldrame novo V48 sob o primeiro espelho, ligado às vigas existentes, e V16 na chegada; nenhuma outra peça mudou', () => {
    const p = projeto();
    const viga = p.elements['V-B10'] as Beam;
    expect(viga).toBeTruthy();
    expect(isBeam(viga)).toBe(true);
    expect(viga.marca).toBe('V48');
    expect(viga.typeId).toBe('bt_conc_15x40');
    expect(viga.comments).toContain('primeiro degrau');
    const tipo = p.beamTypes![viga.typeId]!;
    expect(tipo.width).toBeCloseTo(0.15, 6);
    expect(tipo.depth).toBeCloseTo(0.4, 6);
    expect(tipo.armadura?.length).toBeGreaterThanOrEqual(2);
    expect(viga.a.x).toBeCloseTo(10.7, 3);
    expect(viga.a.y).toBeCloseTo(7.095, 3);
    expect(viga.b.x).toBeCloseTo(14.3, 3);
    expect(viga.b.y).toBeCloseTo(7.095, 3);
    const poly = beamPolygon(viga, tipo);
    expect(Math.max(...poly.map((q) => q.y))).toBeCloseTo(7.17, 3);
    expect(Math.min(...poly.map((q) => q.y))).toBeCloseTo(7.02, 3);
    const span = beamElevationSpan(p, viga, tipo);
    expect(span.z1).toBeCloseTo(-0.15, 3);
    expect(span.z0).toBeCloseTo(-0.55, 3);
    // A linha P7-P8 já tem a V-S07 (V16) no superior; não se cria outra viga de chegada nem se move a V-S07.
    const chegada = p.elements['V-S07'] as Beam;
    expect(chegada.marca).toBe('V16');
    expect(chegada.levelId).toBe('lv_1');
    expect(chegada.a).toEqual({ x: 10.7, y: 12.2 });
    expect(chegada.b).toEqual({ x: 18.5, y: 12.2 });
    const polyChegada = beamPolygon(chegada, p.beamTypes![chegada.typeId]!);
    expect(Math.min(...polyChegada.map((q) => q.y))).toBeCloseTo(12.1, 3);
    expect(Math.max(...polyChegada.map((q) => q.y))).toBeCloseTo(12.3, 3);
    // As marcas existentes são as mesmas; só a viga nova entra no fim.
    expect(chegada.marca).toBe('V16');
    expect((p.elements['V-B06'] as Beam).marca).toBe('V6');
    expect((p.elements['V-S09'] as Beam).marca).toBe('V18');
    expect(Object.values(p.elements).filter(isBeam).filter((b) => b.marca === 'V48')).toHaveLength(1);
    expect(Object.values(p.elements).filter(isBeam).filter((b) => b.id === 'V-B10')).toHaveLength(1);
  });

  it('todos os pisos de 29 cm ficam livres das vigas e as duas faces batem com os espelhos (1 mm)', () => {
    const p = projeto();
    const st = p.elements['ESC-01'] as Stair;
    const run = st.components[0] as StairRun;
    const ys = run.risers.map((r) => r.a.y);
    const vigas = Object.values(p.elements).filter(isBeam) as Beam[];
    const polis = vigas.map((b) => ({ id: b.id, poly: beamPolygon(b, p.beamTypes![b.typeId]!) }));
    for (let i = 0; i + 1 < ys.length; i++) {
      const y0 = ys[i]!;
      const y1 = ys[i + 1]!;
      expect(y1 - y0).toBeCloseTo(0.29, 3);
      for (const f of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const q = { x: 10.8 + (11.95 - 10.8) * f, y: (y0 + y1) / 2 };
        for (const v of polis) expect(pointInRing(q, v.poly), `${v.id} invade o piso ${i} em ${q.x.toFixed(3)},${q.y.toFixed(3)}`).toBe(false);
      }
    }
    const saida = polis.find((v) => v.id === 'V-B10')!;
    const chegada = polis.find((v) => v.id === 'V-S07')!;
    expect(Math.max(...saida.poly.map((q) => q.y))).toBeCloseTo(ys[0]!, 3);
    expect(Math.min(...chegada.poly.map((q) => q.y))).toBeCloseTo(ys[ys.length - 1]!, 3);
  });

  it('reconhece os dois apoios e ancora as barras longitudinais dentro das vigas com cobrimento', () => {
    const p = projeto();
    const st = p.elements['ESC-01'] as Stair;
    const tipo = p.stairTypes[st.typeId]!;
    const z0 = stairBaseZ(p, st);
    const z1 = stairTopZ(p, st);
    const lances = lancesDaEscada(st, tipo, z0, z1);
    const viz = vizinhosDaEscada(p, st, z0, z1);
    const l = lances[0]!;
    const ini = encontroDoLance(st, tipo, lances, viz, l, 'ini');
    const fim = encontroDoLance(st, tipo, lances, viz, l, 'fim');
    const vIni = vigaNoCanto(ini.naLinha(0.5));
    const vFim = vigaNoCanto(fim.naLinha(0.5));
    expect(vIni).toMatchObject({ id: 'V-B10', nome: 'V48', secao: '15x40' });
    expect(vFim).toMatchObject({ id: 'V-S07', nome: 'V16', secao: '20x45' });
    const barras = barrasDoElemento(p, 'ESC-01');
    const longas = barras.filter((b) => b.pontos.length === 5);
    // Largura útil entre as barras de canto de cerca de 1,08 m: teto(1,08 / 0,15) + 1 = 9 (com 8 ficariam a 15,4 cm).
    expect(longas).toHaveLength(9);
    const polyIni = beamPolygon(p.elements['V-B10'] as Beam, p.beamTypes!['bt_conc_15x40']!);
    const polyFim = beamPolygon(p.elements['V-S07'] as Beam, p.beamTypes!['bt_conc_20x45']!);
    for (const b of longas) {
      const a = b.pontos[0]!;
      const z = b.pontos[b.pontos.length - 1]!;
      expect(pointInRing({ x: a[0], y: a[1] }, polyIni), 'pé dentro do baldrame').toBe(true);
      expect(pointInRing({ x: z[0], y: z[1] }, polyFim), 'ponta dentro da V-S07').toBe(true);
      expect(borda({ x: a[0], y: a[1] }, polyIni), 'cobrimento lateral/base no baldrame').toBeGreaterThanOrEqual(0.025);
      expect(borda({ x: z[0], y: z[1] }, polyFim), 'cobrimento lateral/topo na V-S07').toBeGreaterThanOrEqual(0.025);
      expect(a[2]).toBeGreaterThanOrEqual(-0.55 + 0.025);
      expect(z[2]).toBeLessThanOrEqual(3.05 - 0.025);
    }
  });

  it('corte usa as vigas reais e suas marcas, N1 em 29 pontos, N2 desdobrada igual ao corte e cota de espessura perpendicular encostada', () => {
    const p = projeto();
    const st = p.elements['ESC-01'] as Stair;
    const dom = detalharEscada(p, 'ESC-01', PT);
    const corte = dom.desenhos.find((d) => d.id === 'corte-A')!;
    const ts = corte.lista.labels.map((l) => l.text);
    expect(ts).toContain('V48 15x40');
    expect(ts).toContain('V16 20x45');
    expect(ts).not.toContain('apoio');
    expect(ts).not.toContain('patamar');
    const pontos = corte.lista.fills.filter((f) => f.polygons[0]?.[0]?.length === 14 && f.color === PALETAS.cor.barra);
    // Pelo comprimento inclinado: 4,93 m em planta, 310 cm de altura em 18 espelhos sobre piso de 29 cm dão 5,73 m;
    // teto(5,73 / 0,20) = 29 barras, a 19,8 cm (pela horizontal sairiam 25, a 23 cm).
    expect(pontos).toHaveLength(29);
    const n2 = corte.lista.strokes.filter((s) => s.role === 'barra');
    expect(n2).toHaveLength(1);
    const pts = n2[0]!.pts;
    // A barra do corte e a desdobrada têm a mesma forma e inclinação, só deslocadas em paralelo.
    const desd = corte.lista.strokes.filter((s) => s.role === 'barra-desdobrada' && s.pts.length === pts.length);
    expect(desd).toHaveLength(1);
    const dy = desd[0]!.pts[0]!.y - pts[0]!.y;
    for (let i = 0; i < pts.length; i++) {
      expect(desd[0]!.pts[i]!.x).toBeCloseTo(pts[i]!.x, 6);
      expect(desd[0]!.pts[i]!.y - pts[i]!.y).toBeCloseTo(dy, 6);
    }
    // O C= da tabela é o mesmo da chamada no corte e da forma, sem degrau inventado.
    expect(ts.some((t) => /^9 N2 ø8,0 c\/15 C=659$/.test(t))).toBe(true);
    const pos = posicoesComBarrasDoElemento(p, 'ESC-01').find((x) => x.posicao.chamada.includes('N2'))!;
    expect(pos.posicao.comprimentoUnitarioCm).toBe(659);
    const comprimento = pts.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - pts[i]!.x, q.y - pts[i]!.y), 0) * 100;
    expect(comprimento).toBeGreaterThan(658);
    expect(comprimento).toBeLessThan(660);
    // Cota da espessura: perpendicular à laje, encostada nas duas faces (sem trecho solto fora do concreto).
    const tipo = p.stairTypes[st.typeId]!;
    const l = lancesDaEscada(st, tipo, stairBaseZ(p, st), stairTopZ(p, st))[0]!;
    const cotas = corte.lista.strokes.filter((s) => s.role === 'cota' && s.pts.length === 2);
    const espessura = cotas.find((s) => {
      const [a, b] = s.pts as [Vec2, Vec2];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      return Math.abs(Math.hypot(dx, dy) - l.esp) < 0.002 && Math.abs(dx + dy * l.tan) < 0.002;
    });
    expect(espessura, 'cota perpendicular com o comprimento da espessura').toBeDefined();
    const [a, b] = espessura!.pts as [Vec2, Vec2];
    for (const q of [a, b]) {
      const fundo = l.za + (q.x - l.s0) * l.tan - l.tv;
      const topo = l.za + (q.x - l.s0) * l.tan;
      expect(Math.min(Math.abs(q.y - fundo), Math.abs(q.y - topo)), `face da laje em ${q.x.toFixed(3)}`).toBeLessThan(0.001);
    }
    expect(problemasDeTexto(corte)).toEqual([]);
  });

  it('planta mostra P2 e P7 (uma vez), vigas V.. com nome e seção, níveis dos dois pavimentos e chamadas paralelas ao lance', () => {
    const p = projeto();
    const dom = detalharEscada(p, 'ESC-01', PT);
    const planta = dom.desenhos.find((d) => d.id === 'planta')!;
    const ts = planta.lista.labels.map((l) => l.text);
    expect(ts.filter((t) => t === 'P2 30x30')).toHaveLength(1);
    expect(ts.filter((t) => t === 'P7 30x30')).toHaveLength(1);
    expect(ts.some((t) => /^V\d+ \d+x\d+$/.test(t))).toBe(true);
    // Níveis da estrutura, os mesmos do corte.
    expect(ts).toContain('-5');
    expect(ts).toContain('305');
    const corte = dom.desenhos.find((d) => d.id === 'corte-A')!;
    const st = p.elements['ESC-01'] as Stair;
    const l = lancesDaEscada(st, p.stairTypes[st.typeId]!, stairBaseZ(p, st), stairTopZ(p, st))[0]!;
    const graus = (Math.atan(l.tan) * 180) / Math.PI;
    for (const pref of [/^29 N1 /, /^9 N2 /]) {
      const rot = corte.lista.labels.find((x) => pref.test(x.text))!.rotation ?? 0;
      expect(Math.abs(rot - graus)).toBeLessThan(0.01);
    }
    expect(problemasDeTexto(planta)).toEqual([]);
  });
});
