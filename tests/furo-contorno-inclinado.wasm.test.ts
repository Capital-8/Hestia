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
  areaPerimetroDoContorno, camadaFurada, clienteFuroContorno, definirClienteFuroContorno, frameOfWall, instalarClienteFuroReal,
  openingGeometry, openingShapeIssues, quantifyLevel, resolveLevel, rotaDoVao, type ClienteFuroContorno, type ResolvedLayer,
  type ResolvedWall,
} from '../packages/engine/src/index.ts';
import { buildLevelSolids, clearWallLayerCache } from '../packages/render/src/index.ts';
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
  for (const v of vaos) s.exec({ type: 'addOpening', opening: { id: `o_${v.id}`, kind: v.kind, typeId: `ot_${v.id}`, hostId: 'w1', offset: v.offset, flipHand: false, flipFacing: false, sillOverride: null, mark: '' } as Opening });
  return s.project;
}

const lv = (p: Project) => resolveLevel(p, 'lv_0');
const geom = (p: Project, id: string) => openingGeometry(p, p.elements[id] as Opening, frameOfWall(p, 'w1')!);
const espDe = (p: Project, l: ResolvedLayer): number => p.wallTypes.wt_alv14!.layers[l.layerIndex]!.thickness;
const somaEsp = (p: Project): number => p.wallTypes.wt_alv14!.layers.reduce((s, l) => s + l.thickness, 0);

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
    expect(rotaDoVao(geom(p, 'o_lua'), { tilt: 10, perfil: true })).toEqual({ via: 'retangular', motivo: 'parede-com-perfil' });
    definirClienteFuroContorno({ ...real, inclinada: undefined });
    expect(rotaDoVao(geom(p, 'o_lua'), { tilt: 10 })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    expect(avisoIgnorada(p)).toBe(true);
    definirClienteFuroContorno(real);
    expect(avisoIgnorada(p)).toBe(false);
    // Curva inclinada (sag + tilt) segue retangular e com o aviso nesta entrega.
    const comArco = projeto([lua], 10, 1);
    expect(rotaDoVao(geom(comArco, 'o_lua'), { tilt: 10 })).toEqual({ via: 'retangular', motivo: 'parede-inclinada' });
    expect(avisoIgnorada(comArco)).toBe(true);
  });

  for (const tilt of [10, -10]) {
    describe(`parede inclinada ${tilt > 0 ? '+' : '−'}10° (reta)`, () => {
      it('círculo, meia-lua e arco abatido furam por contorno: removido por camada = A·e, área do vão = A, sem aviso', () => {
        const p = projeto([circulo, lua, arco], tilt);
        const rw = lv(p).walls.w1!;
        expect(rw.furosContorno).toHaveLength(3);
        expect(avisoIgnorada(p)).toBe(false);
        const areas = [CIRCULO, MEIA_LUA, ABATIDO].map((s) => areaPerimetroDoContorno(s).area);
        for (const l of rw.layers) {
          const cf = camadaFurada(rw, l, l.bands)!;
          expect(cf.malhas, `camada ${l.layerIndex}`).not.toBeNull();
          // Valor literal: área real da forma × espessura da camada (o mesmo A·e da parede vertical).
          const esperado = (areas[0]! + areas[1]! + areas[2]!) * espDe(p, l);
          expect(Math.abs(cf.removido - esperado), `camada ${l.layerIndex}: ${cf.removido} x ${esperado}`).toBeLessThanOrEqual(1e-6);
        }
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
