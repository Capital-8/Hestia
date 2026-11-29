/**
 * Vão de contorno em PAREDE INCLINADA RETA com o Rust REAL (docs/esquadrias/FURO-INCLINADO §6, passo EV-INCL-1): o contorno vai
 * comprimido em z por `cos(θ)` e o cortador é cisalhado (`z -= (s - s_mid)·sen`), o prisma perpendicular às faces igual ao
 * retângulo atual. O removido por camada é literal `A · e` (área real da forma × espessura), `openingsArea` é `A` e o 3D usa a
 * malha do contorno com o `tiltMap`. A curva inclinada segue retangular nesta entrega.
 *
 * Roda só em `npm run test:wasm` (`KERNEL_WASM_PATH=$PWD/packages/geom/assets/geom_wasm.wasm`); sem as exportações, é pulada.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, makeWall, type Opening, type OpeningShape, type Project } from '@hestia/model';
import {
  areaPerimetroDoContorno, camadaFurada, clienteFuroContorno, computeSection, definirClienteFuroContorno, frameOfWall, instalarClienteFuroReal,
  openingGeometry, openingShapeIssues, quantifyLevel, resolveLevel, rotaDoVao, type ClienteFuroContorno, type ResolvedLayer,
  type ResolvedWall,
} from '../packages/engine/src/index.ts';
import { buildLevelSolids, clearWallLayerCache } from '../packages/render/src/index.ts';
import { arcPointAt, type MultiPolygon } from '../packages/geom/src/index.ts';
import { outline as contornoDaForma } from '../packages/model/src/openingShape.ts';
import { FORMAS_VARREDURA, PAREDES_VARREDURA, projetoVarredura, type FormaVarredura } from './helpers/varreduraFuro.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const temExportacoes = ((): boolean => {
  if (!bytes) return false;
  try {
    const n = WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(bytes))).map((e) => e.name);
    return ['furo_prisma_furar_inclinado', 'furo_prisma_inclinado_abi_versao'].every((x) => n.includes(x));
  } catch {
    return false;
  }
})();

const H = 3;
const CIRCULO: OpeningShape = { kind: 'circle', width: 0.8, height: 0.8 };
const MEIA_LUA: OpeningShape = { kind: 'round', width: 1.2, height: 0.6 };
const ABATIDO: OpeningShape = { kind: 'segmental', width: 1.4, height: 2.4, rise: 0.3 };
const POLI_RET: OpeningShape = { kind: 'polygon', width: 0.8, height: 0.8, points: [{ u: 0, v: 0 }, { u: 0.8, v: 0 }, { u: 0.8, v: 0.8 }, { u: 0, v: 0.8 }] };

interface Vao {
  id: string;
  forma?: OpeningShape;
  w: number;
  h: number;
  sill: number;
  kind: 'window' | 'door';
  offset: number;
}
const circulo: Vao = { id: 'circ', forma: CIRCULO, w: 0.8, h: 0.8, sill: 1.2, kind: 'window', offset: 1.2 };
const lua: Vao = { id: 'lua', forma: MEIA_LUA, w: 1.2, h: 0.6, sill: 2.1, kind: 'window', offset: 3 };
const arco: Vao = { id: 'arco', forma: ABATIDO, w: 1.4, h: 2.4, sill: 0, kind: 'door', offset: 4.8 };
const poliRet: Vao = { id: 'pret', forma: POLI_RET, w: 0.8, h: 0.8, sill: 1.2, kind: 'window', offset: 2 };

/** Parede de 6 m e altura `H` com a inclinação `tilt` (graus, com sinal), a flecha opcional `sag` e os vãos dados. */
function projeto(vaos: Vao[], tilt: number, sag = 0): Project {
  const base = createEmptyProject();
  for (const v of vaos) base.openingTypes[`ot_${v.id}`] = { ...base.openingTypes.ot_j120!, id: `ot_${v.id}`, width: v.w, height: v.h, sill: v.sill, leaves: 0, closure: 'none', ...(v.forma ? { shape: v.forma } : {}) };
  const s = new ProjectStore(base);
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', height: H, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, tilt, ...(sag ? { sag } : {}) }) });
  for (const v of vaos) s.exec({ type: 'addOpening', opening: { id: `o_${v.id}`, kind: v.kind, typeId: `ot_${v.id}`, hostId: 'w1', offset: v.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening, legado: true });
  return s.project;
}

const lv = (p: Project) => resolveLevel(p, 'lv_0');
const geom = (p: Project, id: string) => openingGeometry(p, p.elements[id] as Opening, frameOfWall(p, 'w1')!);
const espDe = (p: Project, l: ResolvedLayer): number => p.wallTypes.wt_alv14!.layers[l.layerIndex]!.thickness;
const somaEsp = (p: Project): number => p.wallTypes.wt_alv14!.layers.reduce((s, l) => s + l.thickness, 0);

/**
 * Fator da rampa do arco no piso (FURO-INCLINADO §5): `1 − sen θ·(s_c − s_ref)/H`, com `s_c` o meio da camada (na convenção
 * da premap, `rw.a`/`rw.n`), `s_ref` o meio da parede e `H = 2,4·cos θ` a altura comprimida do arco.
 */
function fatorRampaArco(rw: ResolvedWall, l: ResolvedLayer, tiltDeg: number): number {
  const th = (tiltDeg * Math.PI) / 180;
  const ss = l.bands.flatMap((b) => b.poly.flatMap((pl) => pl.flatMap((r) => r.map((q) => (q.x - rw.a.x) * rw.n.x + (q.y - rw.a.y) * rw.n.y))));
  const sc = (Math.min(...ss) + Math.max(...ss)) / 2;
  const sRef = (rw.sLo + rw.sHi) / 2;
  const H = ABATIDO.height * Math.cos(th);
  return 1 - (Math.sin(th) * (sc - sRef)) / H;
}

/** Volume de um conjunto de lotes pela divergência (malha fechada de parede). */
function volumeDasMalhas(pp: Project): number {
  clearWallLayerCache();
  const bs = buildLevelSolids(lv(pp)).batches;
  return Math.abs(bs.reduce((s, b) => {
    let v = 0;
    for (let i = 0; i < b.indices.length; i += 3) {
      const k = (j: number) => [b.positions[b.indices[i + j]! * 3]!, b.positions[b.indices[i + j]! * 3 + 1]!, b.positions[b.indices[i + j]! * 3 + 2]!] as const;
      const [a, c, d] = [k(0), k(1), k(2)];
      v += (a[0] * (c[1] * d[2] - c[2] * d[1]) - a[1] * (c[0] * d[2] - c[2] * d[0]) + a[2] * (c[0] * d[1] - c[1] * d[0])) / 6;
    }
    return s + v;
  }, 0));
}

/** Aviso de forma ignorada na parede (não deve aparecer na inclinada reta com o furo real). */
const avisoIgnorada = (p: Project): boolean => openingShapeIssues(p).some((i) => i.code === 'forma-vao-ignorada-na-parede');

let real: ClienteFuroContorno;

describe.skipIf(!temExportacoes)(`furo por contorno em parede inclinada reta, Rust real (pulado sem as exportações; wasm: ${caminho})`, () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    const r = await instalarClienteFuroReal(bytes as Uint8Array);
    expect(r).toMatchObject({ instalado: true, prisma: true, retorno: true });
    real = clienteFuroContorno()!;
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  it('o cliente real declara `inclinada`; a rota da inclinada RETA vai por contorno e a curva inclinada/perfil continuam retangulares', () => {
    expect(real.inclinada).toBe(true);
    const p = projeto([lua], 10);
    expect(rotaDoVao(geom(p, 'o_lua'), { tilt: 10 })).toEqual({ via: 'contorno' });
    expect(rotaDoVao(geom(p, 'o_lua'), { tilt: 10, perfil: true })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    definirClienteFuroContorno({ ...real, inclinada: undefined });
    expect(rotaDoVao(geom(p, 'o_lua'), { tilt: 10 })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    expect(avisoIgnorada(p)).toBe(true);
    definirClienteFuroContorno(real);
    expect(avisoIgnorada(p)).toBe(false);
    // Curva inclinada (sag + tilt) vai por contorno com o cliente `curva` (EV-INCL-3); sem ele, retangular com o aviso.
    const comArco = projeto([lua], 10, 1);
    expect(rotaDoVao(geom(comArco, 'o_lua'), { tilt: 10 })).toEqual({ via: 'contorno' });
    expect(avisoIgnorada(comArco)).toBe(false);
    definirClienteFuroContorno({ ...real, curva: undefined });
    expect(rotaDoVao(geom(comArco, 'o_lua'), { tilt: 10 })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    expect(avisoIgnorada(comArco)).toBe(true);
    definirClienteFuroContorno(real);
  });

  for (const tilt of [10, -10]) {
    describe(`parede inclinada ${tilt > 0 ? '+' : '−'}10° (reta)`, () => {
      it('círculo, meia-lua e arco abatido furam por contorno: removido por camada = A·e, área do vão = A, sem aviso', () => {
        const p = projeto([circulo, lua, arco], tilt);
        const rw = lv(p).walls.w1!;
        expect(rw.furosContorno).toHaveLength(3);
        expect(avisoIgnorada(p)).toBe(false);
        const areas = [CIRCULO, MEIA_LUA, ABATIDO].map((s) => areaPerimetroDoContorno(s).area);
        let total = 0;
        for (const l of rw.layers) {
          const cf = camadaFurada(rw, l, l.bands)!;
          expect(cf.malhas, `camada ${l.layerIndex}`).not.toBeNull();
          total += cf.removido;
          // Circulo e meia-lua (soleira > 0): A·e da camada. Arco no piso: a rampa tira A·e·(1 − sen θ·(s_c − s_ref)/H) (§5).
          const esperado = (areas[0]! + areas[1]!) * espDe(p, l) + areas[2]! * espDe(p, l) * fatorRampaArco(rw, l, tilt);
          expect(Math.abs(cf.removido - esperado), `camada ${l.layerIndex}: ${cf.removido} x ${esperado}`).toBeLessThanOrEqual(1e-6);
        }
        // Total da parede: A·e exato (o deslocamento da rampa soma zero em torno do meio da parede).
        expect(Math.abs(total - (areas[0]! + areas[1]! + areas[2]!) * somaEsp(p))).toBeLessThanOrEqual(1e-6);
        const q = quantifyLevel(p, lv(p)).walls[0]!;
        expect(q.openingsArea).toBeCloseTo(areas[0]! + areas[1]! + areas[2]!, 9);
      });

      it('quantitativo: volume da parede = sem vão − removido (sem aplicar a correção do retângulo duas vezes)', () => {
        const p = projeto([circulo, lua, arco], tilt);
        const sem = projeto([], tilt);
        const rw = lv(p).walls.w1!;
        const removido = rw.layers.reduce((s, l) => s + camadaFurada(rw, l, l.bands)!.removido, 0);
        const retornos = rw.layers.reduce((s, l) => s + camadaFurada(rw, l, l.bands)!.retornos.reduce((a, r) => a + r.volume, 0), 0);
        expect(retornos).toBe(0); // retorno oblíquo é dívida (EV-INCL-4): sem retorno errado
        const q = quantifyLevel(p, lv(p));
        const q0 = quantifyLevel(sem, lv(sem));
        expect(q.walls[0]!.volume).toBeCloseTo(q0.walls[0]!.volume - removido, 6);
        // A soma dos volumes por material é o volume da parede (mesma partição).
        expect(Object.values(q.volumeByMaterial).reduce((a, b) => a + b, 0)).toBeCloseTo(q.walls[0]!.volume, 6);
      });

      it('3D: a malha do contorno com o tiltMap tem volume = sem vão − removido', () => {
        const p = projeto([circulo, lua, arco], tilt);
        const sem = projeto([], tilt);
        const rw = lv(p).walls.w1!;
        const removido = rw.layers.reduce((s, l) => s + camadaFurada(rw, l, l.bands)!.removido, 0);
        const esperado = volumeDasMalhas(sem) - removido;
        expect(Math.abs(volumeDasMalhas(p) - esperado)).toBeLessThanOrEqual(1e-6 * Math.abs(esperado) + 1e-6);
      });
    });
  }

  it('polígono retangular 0,8 × 0,8 na inclinada: o mesmo volume do furo retangular de hoje (w·h·e)', () => {
    const p = projeto([poliRet], 10);
    const rw: ResolvedWall = lv(p).walls.w1!;
    expect(rw.furosContorno).toHaveLength(1);
    expect(areaPerimetroDoContorno(rw.furosContorno![0]!.g.forma!).area).toBeCloseTo(0.8 * 0.8, 9);
    for (const l of rw.layers) {
      const cf = camadaFurada(rw, l, l.bands)!;
      expect(cf.malhas).not.toBeNull();
      expect(Math.abs(cf.removido - 0.8 * 0.8 * espDe(p, l))).toBeLessThanOrEqual(1e-9);
    }
    // Rota retangular de hoje (cliente sem `inclinada`): o desconto de volume total é o mesmo w·h·e (0,0896 no bloco de 0,14).
    const com = projeto([poliRet], 10);
    const sem = projeto([], 10);
    definirClienteFuroContorno({ ...real, inclinada: undefined });
    const qCom = quantifyLevel(com, lv(com)).walls[0]!;
    const qSem = quantifyLevel(sem, lv(sem)).walls[0]!;
    definirClienteFuroContorno(real);
    expect(qSem.volume - qCom.volume).toBeCloseTo(0.8 * 0.8 * somaEsp(com), 6);
    expect(0.8 * 0.8 * somaEsp(com)).toBeGreaterThan(0);
  });

  it('vão sem forma continua no caminho retangular (nada muda)', () => {
    const p = projeto([{ id: 'ret', w: 0.9, h: 2.1, sill: 0, kind: 'door', offset: 0.9 }], 10);
    expect(lv(p).walls.w1!.furosContorno).toBeUndefined();
  });
});

/** Área de um MultiPolygon (externo menos furos), pelo cadarço. */
function areaDoMulti(m: MultiPolygon): number {
  let total = 0;
  for (const poly of m) {
    poly.forEach((ring, i) => {
      let a2 = 0;
      for (let k = 0; k < ring.length; k++) {
        const p = ring[k]!;
        const q = ring[(k + 1) % ring.length]!;
        a2 += p.x * q.y - q.x * p.y;
      }
      total += (i === 0 ? 1 : -1) * Math.abs(a2 / 2);
    });
  }
  return total;
}

/** Área de um MultiPolygon entre as cotas `za` e `zb` (recorte por semiplanos, Sutherland–Hodgman). */
function areaNaFaixaZ(m: MultiPolygon, za: number, zb: number): number {
  const corta = (ring: { x: number; y: number }[], dentro: (y: number) => boolean, cruz: (a: { x: number; y: number }, b: { x: number; y: number }) => { x: number; y: number }) => {
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (dentro(a.y)) {
        out.push(a);
        if (!dentro(b.y)) out.push(cruz(a, b));
      } else if (dentro(b.y)) out.push(cruz(a, b));
    }
    return out;
  };
  const cruzeY = (y: number) => (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x), y });
  return m.reduce((s, poly) => {
    const ext = poly[0]!;
    let r = corta(ext, (y) => y >= za, cruzeY(za));
    if (r.length) r = corta(r, (y) => y <= zb, cruzeY(zb));
    return s + (r.length >= 3 ? areaDoMulti([[r]]) : 0);
  }, 0);
}

/** Vértices de um MultiPolygon (todos os anéis). */
const verticesDe = (m: MultiPolygon): { x: number; y: number }[] => m.flatMap((poly) => poly.flatMap((r) => r));

describe.skipIf(!temExportacoes)('vistas do furo com forma (EV-INCL-2): geometria da elevação e do corte, Rust real', () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    await instalarClienteFuroReal(bytes as Uint8Array);
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  /** Linha de elevação paralela à corda da parede, 3 m à frente (fora) do meio da corda (como o usuário a desenha). */
  const linhaDaCorda = (p: Project) => {
    const w = p.elements.w1 as { a: { x: number; y: number }; b: { x: number; y: number } };
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
    const n = { x: -d.y, y: d.x };
    const m = { x: (w.a.x + w.b.x) / 2 - n.x * 3, y: (w.a.y + w.b.y) / 2 - n.y * 3 };
    return { a: { x: m.x - d.x * 4, y: m.y - d.y * 4 }, b: { x: m.x + d.x * 4, y: m.y + d.y * 4 }, depth: 7, d };
  };
  /** Linha de corte perpendicular à parede, pelo centro do vão `oid` (na convenção da seção: `a`, `b`, `depth`). */
  const linhaDoCorte = (p: Project, oid: string) => {
    const g = openingGeometry(p, p.elements[oid] as Opening, frameOfWall(p, 'w1')!);
    const { x, y } = g.center;
    const n = g.n;
    return { a: { x: x - n.x * 2, y: y - n.y * 2 }, b: { x: x + n.x * 2, y: y + n.y * 2 }, depth: 6, d: n, c: g.center, g };
  };

  it('elevação da parede inclinada: o círculo tem área A·cos θ e contorno de elipse (h·cos θ), não retângulo', () => {
    for (const tilt of [10, -10]) {
      const p = projeto([circulo, arco], tilt);
      const L = linhaDaCorda(p);
      const r = computeSection(p, L);
      const o = r.openings.find((x) => x.openingId === 'o_circ')!;
      const cos = Math.cos((tilt * Math.PI) / 180);
      expect(o.contorno, 'a elevação traz o contorno do vão').toBeDefined();
      const A = areaPerimetroDoContorno(CIRCULO).area;
      expect(Math.abs(areaDoMulti(o.polygons) - A * cos), `tilt ${tilt}: área ${areaDoMulti(o.polygons)}`).toBeLessThanOrEqual(1e-7);
      // Cada vértice está na elipse de semieixos (w/2, h·cos θ/2) centrada no vão (o contorno não é retângulo).
      const { g } = linhaDoCorte(p, 'o_circ');
      const tc = (g.center.x - L.a.x) * L.d.x + (g.center.y - L.a.y) * L.d.y;
      const zc = 1.2 + (0.8 * cos) / 2;
      for (const v of verticesDe(o.polygons)) {
        const e = ((v.x - tc) / 0.4) ** 2 + ((v.y - zc) / ((0.8 * cos) / 2)) ** 2;
        expect(Math.abs(e - 1), `vértice (${v.x}, ${v.y})`).toBeLessThanOrEqual(2e-3);
      }
      // Topo do vão no plano: 1,2 + 0,8·cos θ (não 2,0).
      expect(Math.max(...verticesDe(o.polygons).map((v) => v.y))).toBeCloseTo(1.2 + 0.8 * cos, 6);
    }
  });

  it('elevação da parede vertical reta: círculo com área A e elipse de semieixos (w/2, h/2)', () => {
    const p = projeto([circulo], 0);
    const L = linhaDaCorda(p);
    const o = computeSection(p, L).openings.find((x) => x.openingId === 'o_circ')!;
    const A = areaPerimetroDoContorno(CIRCULO).area;
    expect(Math.abs(areaDoMulti(o.polygons) - A)).toBeLessThanOrEqual(1e-9);
    const { g } = linhaDoCorte(p, 'o_circ');
    const tc = (g.center.x - L.a.x) * L.d.x + (g.center.y - L.a.y) * L.d.y;
    for (const v of verticesDe(o.polygons)) {
      expect(Math.abs(((v.x - tc) / 0.4) ** 2 + ((v.y - 1.6) / 0.4) ** 2 - 1)).toBeLessThanOrEqual(2e-3);
    }
  });

  it('elevação da parede curva: o contorno é projetado no arco (corda), e as extremidades batem com o arco', () => {
    const p = projeto([circulo], 0, 1);
    const L = linhaDaCorda(p);
    const o = computeSection(p, L).openings.find((x) => x.openingId === 'o_circ')!;
    const f = frameOfWall(p, 'w1')!;
    const arco = f.arc!;
    const { g } = linhaDoCorte(p, 'o_circ');
    // Pontos do arco nas extremidades do vão (eixo: `offset ± 0,4`, na face de meio da espessura).
    const pe = (t: number) => arcPointAt(arco, t, f.sMid);
    const tOf = (q: { x: number; y: number }) => (q.x - L.a.x) * L.d.x + (q.y - L.a.y) * L.d.y;
    const tEsq = tOf(pe(g.offset - 0.4));
    const tDir = tOf(pe(g.offset + 0.4));
    const ts = verticesDe(o.polygons).map((v) => v.x);
    expect(Math.min(...ts)).toBeCloseTo(Math.min(tEsq, tDir), 6);
    expect(Math.max(...ts)).toBeCloseTo(Math.max(tEsq, tDir), 6);
  });

  it('corte perpendicular da inclinada: a parede abre no vão, na faixa do paralelogramo do furo (área e·h, sem parede no vão)', () => {
    for (const tilt of [10, -10]) {
      const p = projeto([circulo], tilt);
      const { a, b, depth, c } = linhaDoCorte(p, 'o_circ');
      const r = computeSection(p, { a, b, depth });
      const o = r.openings.find((x) => x.openingId === 'o_circ')!;
      const e = somaEsp(p);
      // O furo perpendicular tem área e·h no plano do corte (as faces são ortogonais à normal da parede).
      // A altura do perfil no centro é a do círculo tesselado (≈ 0,8 − 6·10⁻⁶ m): tolerância de 2·10⁻⁵ m² sobre e·h.
      expect(Math.abs(areaDoMulti(o.polygons) - e * 0.8), `tilt ${tilt}`).toBeLessThanOrEqual(2e-5);
      // Parede (cortes da parede w1) na faixa do vão (1,3 a 1,9) e fora (2,1 a 2,3): aberta no meio, cheia acima.
      const cortesW1: MultiPolygon = r.cut.filter((cc) => cc.sources.some((s) => s.wallId === 'w1')).map((cc) => cc.polygons).flat();
      const emFaixa = areaNaFaixaZ(cortesW1, 1.3, 1.9);
      const acima = areaNaFaixaZ(cortesW1, 2.1, 2.3);
      expect(emFaixa, `faixa do vão tilt ${tilt}`).toBeLessThanOrEqual(1e-6);
      const cosT = Math.cos((tilt * Math.PI) / 180);
      // A área da parede cheia usa os vértices já simplificados do corte (`semFrestas`): tolerância de 5e-6 m² (≈ 1e-4 da faixa).
      expect(Math.abs(acima - 0.2 * (e / cosT)), `parede cheia acima tilt ${tilt}: ${acima}`).toBeLessThanOrEqual(5e-6);
      expect(c.x).toBeCloseTo(1.2, 9);
    }
  });

  it('corte perpendicular da parede vertical reta e da curva: a faixa do vão fica aberta e a parede cheia fora dela', () => {
    for (const [nome, sag] of [['reta', 0], ['curva', 1]] as const) {
      const p = projeto([circulo], 0, sag);
      const { a, b, depth } = linhaDoCorte(p, 'o_circ');
      const r = computeSection(p, { a, b, depth });
      const cortesW1: MultiPolygon = r.cut.filter((cc) => cc.sources.some((s) => s.wallId === 'w1')).map((cc) => cc.polygons).flat();
      const e = somaEsp(p);
      expect(areaNaFaixaZ(cortesW1, 1.3, 1.9), nome).toBeLessThanOrEqual(1e-6);
      expect(Math.abs(areaNaFaixaZ(cortesW1, 2.1, 2.3) - 0.2 * e), nome).toBeLessThanOrEqual(2e-3 * e);
    }
  });

  it('corte da inclinada no vão do piso (arco abatido): nenhum furo abaixo da soleira; a base é horizontal', () => {
    // Arco no piso dentro da parede (o `offset` é o centro do vão no eixo).
    const p = projeto([{ ...arco, offset: 3 }], 10);
    const { a, b, depth, c } = linhaDoCorte(p, 'o_arco');
    const r = computeSection(p, { a, b, depth });
    const o = r.openings.find((x) => x.openingId === 'o_arco')!;
    expect(o.cut).toBe(true);
    const ys = verticesDe(o.polygons).map((v) => v.y);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-9);
    expect(c.x).toBeCloseTo(3, 9);
  });

  it('DXF: o vão da elevação e do corte traz os anéis do contorno (fechados, com os mesmos vértices do polígono)', () => {
    const p = projeto([circulo], 10);
    const L = linhaDaCorda(p);
    const el = computeSection(p, L).openings.find((x) => x.openingId === 'o_circ')!;
    expect(el.contorno!.aneis.length).toBeGreaterThan(0);
    const pontosAneis = el.contorno!.aneis.flatMap((an) => an.map((s) => s.a));
    expect(pontosAneis.length).toBe(verticesDe(el.polygons).length);
    const { a, b, depth } = linhaDoCorte(p, 'o_circ');
    const co = computeSection(p, { a, b, depth }).openings.find((x) => x.openingId === 'o_circ')!;
    expect(co.contorno!.aneis.length).toBeGreaterThan(0);
  });
});

/** Raio médio de uma faixa (planta do arco): média entre o menor e o maior raio dos vértices. */
function raioMedioDaFaixa(poly: MultiPolygon, c: { x: number; y: number }): number {
  const rs = poly.flatMap((pl) => (pl[0] ? pl[0] : [])).map((q) => Math.hypot(q.x - c.x, q.y - c.y));
  return (Math.min(...rs) + Math.max(...rs)) / 2;
}

/** Linha de elevação paralela à corda da parede, 3 m à frente do meio da corda (mesmo critério do bloco de vistas). */
function linhaDaCordaG(p: Project): { a: { x: number; y: number }; b: { x: number; y: number }; depth: number } {
  const w = p.elements.w1 as { a: { x: number; y: number }; b: { x: number; y: number } };
  const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const d = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
  const n = { x: -d.y, y: d.x };
  const m = { x: (w.a.x + w.b.x) / 2 - n.x * 3, y: (w.a.y + w.b.y) / 2 - n.y * 3 };
  return { a: { x: m.x - d.x * 4, y: m.y - d.y * 4 }, b: { x: m.x + d.x * 4, y: m.y + d.y * 4 }, depth: 7 };
}

/** Linha de corte perpendicular à parede no centro do vão `oid` (`a`, `b`, `depth`). */
function linhaDoCorteG(p: Project, oid: string): { a: { x: number; y: number }; b: { x: number; y: number }; depth: number } {
  const g = openingGeometry(p, p.elements[oid] as Opening, frameOfWall(p, 'w1')!);
  const { x, y } = g.center;
  const n = g.n;
  return { a: { x: x - n.x * 2, y: y - n.y * 2 }, b: { x: x + n.x * 2, y: y + n.y * 2 }, depth: 6 };
}

describe.skipIf(!temExportacoes)('parede CURVA inclinada (EV-INCL-3, FURO-INCLINADO §5): volume, rota e 3D, Rust real', () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    await instalarClienteFuroReal(bytes as Uint8Array);
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  it('a rota da curva inclinada vai por contorno com o cliente `curva` + `inclinada`; sem `curva` fica retangular com o aviso', () => {
    const p = projeto([circulo], 10, 1);
    const g = geom(p, 'o_circ');
    expect(rotaDoVao(g, { tilt: 10, clusterInclinado: false })).toEqual({ via: 'contorno' });
    expect(avisoIgnorada(p)).toBe(false);
    definirClienteFuroContorno({ ...real, curva: undefined });
    expect(rotaDoVao(g, { tilt: 10 })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    expect(avisoIgnorada(p)).toBe(true);
    definirClienteFuroContorno(real);
  });

  it('o vão com plano VERTICAL numa parede inclinada (reta ou curva) fica retangular com o aviso', () => {
    for (const sag of [0, 1]) {
      const s = new ProjectStore(createEmptyProject());
      const base = s.project;
      base.openingTypes.ot_c = { ...base.openingTypes.ot_j120!, id: 'ot_c', width: 0.8, height: 0.8, sill: 1.2, leaves: 0, closure: 'none', shape: CIRCULO };
      s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', height: H, a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, tilt: 10, ...(sag ? { sag } : {}) }) });
      s.exec({ type: 'addOpening', opening: { id: 'o_circ', kind: 'window', typeId: 'ot_c', hostId: 'w1', offset: 1.2, flipHand: false, flipFacing: false, sillOverride: null, mark: '', plano: 'vertical' } as Opening, legado: true });
      const p = s.project;
      const g = openingGeometry(p, p.elements.o_circ as Opening, frameOfWall(p, 'w1')!);
      expect(rotaDoVao(g, { tilt: 10, planoVertical: true, ...(sag ? { curve: undefined } : {}) })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
      expect(lv(p).walls.w1!.furosContorno, `sag ${sag}: sem furo por contorno`).toBeUndefined();
      expect(avisoIgnorada(p), `sag ${sag}`).toBe(true);
    }
  });

  for (const tilt of [10, -10]) {
    it(`círculo na curva inclinada ${tilt > 0 ? '+' : '−'}10°: removido por camada = A·e·(1 + (ρ−R)/(R·cosθ) + k·z̄·tanθ/R) (tolerância 5e-3)`, () => {
      const p = projeto([circulo], tilt, 1);
      const rw = lv(p).walls.w1!;
      expect(rw.furosContorno).toHaveLength(1);
      const arc = rw.furosContorno![0]!.g.curve!.arc;
      const th = (tilt * Math.PI) / 180;
      const z̄ = 1.2 + (0.8 * Math.cos(th)) / 2;
      const A = areaPerimetroDoContorno(CIRCULO).area;
      for (const l of rw.layers) {
        const cf = camadaFurada(rw, l, l.bands)!;
        expect(cf.malhas).not.toBeNull();
        const rho = raioMedioDaFaixa(l.bands[0]!.poly, arc.center);
        const fechada = A * espDe(p, l) * (1 + (rho - arc.radius) / (Math.cos(th) * (arc.radius + arc.k * z̄ * Math.tan(th))));
        expect(Math.abs(cf.removido - fechada), `camada ${l.layerIndex}: ${cf.removido} x ${fechada}`).toBeLessThanOrEqual(5e-3 * fechada);
      }
    });
  }

  it('elevação e corte da curva inclinada: a elevação é a da curva vertical vezes cos θ (área e cotas); o corte pelo círculo abre a faixa', () => {
    const pV = projeto([circulo], 0, 1);
    const pI = projeto([circulo], 10, 1);
    const cos = Math.cos((10 * Math.PI) / 180);
    const oV = computeSection(pV, linhaDaCordaG(pV)).openings.find((x) => x.openingId === 'o_circ')!;
    const oI = computeSection(pI, linhaDaCordaG(pI)).openings.find((x) => x.openingId === 'o_circ')!;
    expect(oI.contorno, 'elevação com contorno').toBeDefined();
    // A elevação inclinada é a vertical com as cotas × cosθ (o contorno é comprimido em z): área e topo.
    expect(Math.abs(areaDoMulti(oI.polygons) - cos * areaDoMulti(oV.polygons))).toBeLessThanOrEqual(1e-6);
    expect(Math.max(...verticesDe(oI.polygons).map((v) => v.y))).toBeCloseTo(1.2 + 0.8 * cos, 3);
    // Corte radial pelo centro do círculo: a parede fica aberta na faixa do vão e cheia acima (como na reta, com a curvatura).
    const { a, b, depth } = linhaDoCorteG(pI, 'o_circ');
    const r = computeSection(pI, { a, b, depth });
    const cortesW1: MultiPolygon = r.cut.filter((cc) => cc.sources.some((s) => s.wallId === 'w1')).map((cc) => cc.polygons).flat();
    expect(areaNaFaixaZ(cortesW1, 1.3, 1.9), 'faixa do vão').toBeLessThanOrEqual(2e-3);
    expect(areaNaFaixaZ(cortesW1, 2.1, 2.3), 'parede cheia acima').toBeGreaterThan(0.02);
  });

  it('3D: a malha furada da curva inclinada tem o volume do bloco sem vão menos o removido (tolerância de corda 5e-3)', () => {
    const p = projeto([circulo], 10, 1);
    const sem = projeto([], 10, 1);
    const rw = lv(p).walls.w1!;
    const removido = rw.layers.reduce((s, l) => s + camadaFurada(rw, l, l.bands)!.removido, 0);
    const esperado = volumeDasMalhas(sem) - removido;
    expect(Math.abs(volumeDasMalhas(p) - esperado) / esperado).toBeLessThanOrEqual(5e-3);
  });
});

/** Largura em x do contorno fechado [x, z] na cota z (regra par-ímpar). */
function larguraNaCota(c: number[][], y: number): number {
  const xs: number[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i]!;
    const b = c[(i + 1) % c.length]!;
    if ((a[1]! <= y) !== (b[1]! <= y)) xs.push(a[0]! + ((y - a[1]!) / (b[1]! - a[1]!)) * (b[0]! - a[0]!));
  }
  xs.sort((p, q) => p - q);
  let tot = 0;
  for (let i = 0; i + 1 < xs.length; i += 2) tot += xs[i + 1]! - xs[i]!;
  return tot;
}

/**
 * Juiz independente do kernel (FURO-INCLINADO §5): integra o removido da camada sobre a forma na face, com o jacobiano do tiltMap
 * radial. Coordenadas: t (comprimento de eixo, = x do contorno), s (lateral; ρ = R + k·s), z (cota). Na premapa o furo é o contorno
 * comprimido em z e cisalhado: `z_contorno = z − sill + (s − s_ref)·sen θ`. O volume do mundo é ∫ w(s,z)·ρ'/(R·cosθ) ds dz, com
 * ρ' = R + k·z·tanθ + k·s/cosθ, e w a largura do contorno na cota do contorno. Grade de 200 × 1500: erro de grade ~5·10⁻⁴.
 */
function removidoPelaIntegral(rw: ResolvedWall, l: ResolvedLayer, forma: FormaVarredura, tiltDeg: number): number {
  const arc = rw.furosContorno![0]!.g.curve!.arc;
  const th = (tiltDeg * Math.PI) / 180;
  const cs = Math.cos(th), sn = Math.sin(th), tn = Math.tan(th);
  const R = arc.radius, k = arc.k;
  const c = contornoDaForma(forma.shape).map(([x, z]) => [x, z * cs] as number[]);
  const zmax = Math.max(...c.map((q) => q[1]!));
  const rs = l.bands.flatMap((b) => b.poly.flatMap((pl) => (pl[0] ? pl[0] : []))).map((q) => Math.hypot(q.x - arc.center.x, q.y - arc.center.y));
  const sa = Math.min(k * (Math.min(...rs) - R), k * (Math.max(...rs) - R));
  const sb = Math.max(k * (Math.min(...rs) - R), k * (Math.max(...rs) - R));
  const sRef = (rw.sLo + rw.sHi) / 2;
  const nS = 200, nZ = 1500;
  const z0 = forma.sill - 0.05, z1 = forma.sill + zmax + 0.05;
  let tot = 0;
  for (let i = 0; i < nS; i++) {
    const s = sa + ((sb - sa) * (i + 0.5)) / nS;
    for (let j = 0; j < nZ; j++) {
      const z = z0 + ((z1 - z0) * (j + 0.5)) / nZ;
      const w = larguraNaCota(c, z - forma.sill + (s - sRef) * sn);
      if (w === 0) continue;
      // Largura tangencial constante: o ângulo é t/R_z(z), então o elemento de volume do pré-mapa é (ρ/R_z)·dt·ds·dz.
      tot += w * ((R + k * z * tn + (k * s) / cs) / ((R + k * z * tn) * cs)) * ((sb - sa) / nS) * ((z1 - z0) / nZ);
    }
  }
  return tot;
}

describe.skipIf(!temExportacoes)('juiz independente: removido da curva inclinada (meia-lua e trapézio) = integral = fórmula fechada (FURO-INCLINADO §5)', () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    await instalarClienteFuroReal(bytes as Uint8Array);
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  for (const nome of ['meia-lua', 'trapézio (topo maior)']) {
    for (const tiltNome of ['curva +1 inclinada +10', 'curva +1 inclinada -10']) {
      it(`${nome}, ${tiltNome}: kernel e integral dentro de 1·10⁻³, e a fórmula fechada dentro de 1·10⁻³ (camadas 0 e 1)`, () => {
        const forma = FORMAS_VARREDURA.find((f) => f.nome === nome)!;
        const parede = PAREDES_VARREDURA.find((x) => x.nome === tiltNome)!;
        const p = projetoVarredura(forma, parede);
        const rw = lv(p).walls.w1!;
        const arc = rw.furosContorno![0]!.g.curve!.arc;
        const th = (parede.extra.tilt! * Math.PI) / 180;
        const cs = Math.cos(th), tn = Math.tan(th);
        const pts = contornoDaForma(forma.shape).map(([x, z]) => [x, z * cs] as number[]);
        let a2 = 0, mz = 0;
        for (let i = 0; i < pts.length; i++) {
          const q0 = pts[i]!, q1 = pts[(i + 1) % pts.length]!;
          const cr = q0[0]! * q1[1]! - q1[0]! * q0[1]!;
          a2 += cr;
          mz += (q0[1]! + q1[1]!) * cr;
        }
        const zbar = forma.sill + mz / (3 * a2); // centroide em z do contorno comprimido, cota absoluta
        const A = areaPerimetroDoContorno(forma.shape).area;
        for (const l of rw.layers.slice(0, 2)) {
          const kernel = camadaFurada(rw, l, l.bands)!.removido;
          const integral = removidoPelaIntegral(rw, l, forma, parede.extra.tilt!);
          const rhos = l.bands.flatMap((b) => b.poly.flatMap((pl) => (pl[0] ? pl[0] : []))).map((q) => Math.hypot(q.x - arc.center.x, q.y - arc.center.y));
          const rho = (Math.min(...rhos) + Math.max(...rhos)) / 2;
          const e = espDe(p, l);
          const formula = A * e * (1 + (rho - arc.radius) / (cs * (arc.radius + arc.k * zbar * tn)));
          expect(Math.abs(kernel / integral - 1), `camada ${l.layerIndex}: kernel ${kernel} x integral ${integral}`).toBeLessThanOrEqual(1e-3);
          expect(Math.abs(integral / formula - 1), `camada ${l.layerIndex}: integral ${integral} x fórmula ${formula}`).toBeLessThanOrEqual(1e-3);
        }
      });
    }
  }
});

describe.skipIf(!temExportacoes)('planta da parede inclinada com vão de forma (EV-INCL-3, item 2): a largura do furo na cota do corte é a do contorno comprimido', () => {
  it('círculo 0,8 em parede inclinada ±10°: o furo da planta tem meia-largura do contorno na cota z/cosθ (e não o retângulo)', async () => {
    definirClienteFuroContorno(null);
    await instalarClienteFuroReal(bytes as Uint8Array);
    const { furoDePlanta } = await import('../packages/engine/src/resolveContorno.ts');
    for (const tilt of [10, -10]) {
      const p = projeto([circulo], tilt);
      const g = geom(p, 'o_circ');
      const cos = Math.cos((tilt * Math.PI) / 180);
      const id = 'o_circ';
      const contorno = { ids: new Set([id]), fatorPlanta: new Map([[id, cos]]), cutZ: () => 1.2 + 0.4 * cos } as never;
      // Cota do corte no centro do vão (compressa): a largura é a do diâmetro (0,8), ou seja meia-largura 0,4.
      const m = furoDePlanta(g, contorno, 0);
      const xs = m.flatMap((pl) => pl.flatMap((r) => r.map((q) => (q.x - g.center.x) * g.u.x + (q.y - g.center.y) * g.u.y)));
      expect(Math.max(...xs) - Math.min(...xs), `tilt ${tilt}`).toBeCloseTo(0.8, 6);
      // Cota fora do centro: 0,1 m acima do centro comprimido. Meia-largura do círculo na cota (1,6 + 0,1/cosθ).
      const cutZ = 1.2 + 0.4 * cos + 0.1;
      const contorno2 = { ids: new Set([id]), fatorPlanta: new Map([[id, cos]]), cutZ: () => cutZ } as never;
      const m2 = furoDePlanta(g, contorno2, 0);
      const xs2 = m2.flatMap((pl) => pl.flatMap((r) => r.map((q) => (q.x - g.center.x) * g.u.x + (q.y - g.center.y) * g.u.y)));
      const dz = 0.1 / cos;
      const hwEsp = Math.sqrt(0.16 - dz * dz);
      expect((Math.max(...xs2) - Math.min(...xs2)) / 2, `tilt ${tilt}, cota 0,1 acima`).toBeCloseTo(hwEsp, 2);
    }
  });
});
