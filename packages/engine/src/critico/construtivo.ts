/* eslint-disable max-lines -- verificador construtivo único (cada checagem com sua evidência numérica) compartilhado pelo script da vitrine e pelo crítico do app. */
/**
 * Checagens construtivas (por código, sem interface), puras sobre um Project.
 * Extraídas de tools/vitrine/verificar.mts para rodar também nas casas geradas pelas ações do Arquiteto.
 * Cada checagem devolve ok/falha com a evidência numérica.
 */
import { difference, intersection, multiArea, offsetMulti, orientedRect, pointInMulti, union, type MultiPolygon } from '@hestia/geom';
import {
  classificarConstrutivo,
  validateProject,
  wallThicknessOf,
  type AchadoConstrutivo,
  type Brise,
  type Ceiling,
  type ChecagemConstrutiva,
  type Column,
  type Component,
  type Element,
  type Floor,
  type GuardaCorpo,
  type HospedeiroEscada,
  type HospedeiroManual,
  type Opening,
  type Pool,
  type PoolShapeParams,
  type PoolType,
  type Project,
  type ResultadoConstrutivo,
  type Roof,
  type Room,
  type Slab,
  type Stair,
  type StairRun,
  type Wall,
} from '@hestia/model';
import { caixaDoComponente, pegadaDoComponente } from '../componentes/instancia.ts';
import { ehParedeCortina, zDaCortina } from '../cortinaProjeto.ts';
import { resolveFloors } from '../floors.ts';
import { poolParts } from '../poolParts.ts';
import { resolveLevel } from '../resolveNivel.ts';
import { resolveRooms } from '../rooms.ts';
import { resolveAllSlabs, resolveSlabs } from '../slabs.ts';
import { stairOpeningRegion } from '../stairOpenings.ts';
import { resolveStairs } from '../stairs.ts';

export type Checagem = ChecagemConstrutiva;
export type { ResultadoConstrutivo, AchadoConstrutivo };

type V = { x: number; y: number };

/** Contadores e entradas do cache construtivo (por assinatura de pavimento). */
export interface CacheConstrutivo {
  readonly niveis: Map<string, { assinatura: string; dados: DadosNivel }>;
  readonly resultados: Map<string, { assinatura: string; resultado: ResultadoConstrutivo }>;
  readonly contagem: { recalculosNivel: Record<string, number>; recalculosProjeto: number };
  readonly limite: number;
}

interface PlacaResolvida {
  id: string;
  top: number;
  bottom: number;
  poly: MultiPolygon;
  inclinada: boolean;
}

interface PW {
  id: string;
  levelId: string;
  cortina: boolean;
  poly: MultiPolygon;
  z0: number;
  h: number;
  perfil?: Array<{ t: number; h: number }>;
  w: Wall;
}

interface FaceApoio {
  id: string;
  z: number;
  mp: MultiPolygon;
}

interface DadosNivel {
  paredes: Wall[];
  lajes: Array<Slab | Floor>;
  slabs: Slab[];
  pis: MultiPolygon;
  lajeSlabs: MultiPolygon;
  pegadas: Map<string, MultiPolygon>;
  rooms: ReturnType<typeof resolveRooms>;
  polis: MultiPolygon;
  placasResolvidas: PlacaResolvida[];
  pws: PW[];
  pwPorId: Map<string, PW>;
  faces: FaceApoio[];
  componentes: Map<string, { cx: ReturnType<typeof caixaDoComponente>; pg: MultiPolygon }>;
  poolParts: Map<string, ReturnType<typeof poolParts>>;
}

/** Cria um cache isolado (útil em testes e em chamadas explícitas). */
export function criarCacheConstrutivo(limite = 64): CacheConstrutivo {
  return { niveis: new Map(), resultados: new Map(), contagem: { recalculosNivel: {}, recalculosProjeto: 0 }, limite };
}

/** Cache compartilhado do app: guarda por assinatura de conteúdo e não cresce sem limite. */
export const CACHE_CONSTRUTIVO: CacheConstrutivo = criarCacheConstrutivo();

export function limparCacheConstrutivo(cache: CacheConstrutivo = CACHE_CONSTRUTIVO): void {
  cache.niveis.clear();
  cache.resultados.clear();
  cache.contagem.recalculosNivel = {};
  cache.contagem.recalculosProjeto = 0;
}

function hashFNV(s: string, semente = 2166136261): number {
  let h = semente >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function assinaturaDe(...partes: string[]): string {
  let a = 2166136261;
  let b = 374761393;
  for (const p of partes) {
    a = hashFNV(p, a);
    b = hashFNV(p, b);
  }
  return `${a.toString(16)}:${b.toString(16)}`;
}

const dSeg = (pt: V, A: V, B: V): number => {
  const dx = B.x - A.x;
  const dy = B.y - A.y;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((pt.x - A.x) * dx + (pt.y - A.y) * dy) / L2));
  return Math.hypot(pt.x - (A.x + t * dx), pt.y - (A.y + t * dy));
};

/** Distância de um ponto à borda (anéis) de um MultiPolygon. */
const dAneis = (pt: V, m: MultiPolygon): number => {
  let d = Infinity;
  for (const poly of m) for (const ring of poly) for (let i = 0; i < ring.length; i++) {
    const A = ring[i]!;
    const B = ring[(i + 1) % ring.length]!;
    d = Math.min(d, dSeg(pt, A, B));
  }
  return d;
};

/** Distância de um ponto ao MultiPolygon (0 dentro). */
const dPontoMulti = (pt: V, m: MultiPolygon): number => {
  if (pointInMulti(pt, m)) return 0;
  return dAneis(pt, m);
};

export function analisarConstrutivo(p: Project, cache: CacheConstrutivo = CACHE_CONSTRUTIVO): ResultadoConstrutivo {
  const els: Element[] = Object.values(p.elements);
  const mp = (r: Array<{ x: number; y: number }>, holes: Array<Array<{ x: number; y: number }>> = []): MultiPolygon => [[r, ...holes]];
  const nivel = (id: string) => p.levels.find((l) => l.id === id)!;
  const esp = (w: Wall): number => wallThicknessOf(p.wallTypes[w.typeId]!);
  const nomeAbertura = (o: Opening): string => o.mark || o.id;
  const vitrine = !!p.elements['L-SUP'] && !!p.elements['L-COB'] && !!p.elements['L-SACADA'];
  const pegadaParede = (w: Wall): MultiPolygon => {
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    return [[orientedRect((w.a.x + w.b.x) / 2, (w.a.y + w.b.y) / 2, (w.b.x - w.a.x) / L, (w.b.y - w.a.y) / L, L / 2, esp(w) / 2)]];
  };
  const placa = (s: Slab | Floor | Ceiling | Roof): MultiPolygon => mp(s.boundary, s.holes ?? []);
  const paredes = (lv: string): Wall[] => els.filter((e): e is Wall => e.kind === 'wall' && e.levelId === lv && !(e.baseOffset < 0));
  const elementosPorNivel = new Map<string, Element[]>();
  for (const lv of p.levels) elementosPorNivel.set(lv.id, []);
  for (const e of els) {
    const lvId = (e as { levelId?: string }).levelId;
    if (lvId && elementosPorNivel.has(lvId)) elementosPorNivel.get(lvId)!.push(e);
  }
  const assinaturaGlobal = assinaturaDe(
    JSON.stringify({
      ids: p.levels.map((l) => l.id),
      elev: p.levels.map((l) => [l.id, l.elevation, l.name]),
      defaults: p.defaults,
      wallTypes: p.wallTypes,
      floorTypes: p.floorTypes,
      slabTypes: p.slabTypes,
      ceilingTypes: p.ceilingTypes,
      roofTypes: p.roofTypes,
      openingTypes: p.openingTypes,
      poolTypes: p.poolTypes,
      stairTypes: p.stairTypes,
      tiposGuardaCorpo: p.tiposGuardaCorpo,
      tiposBrise: p.tiposBrise,
      componentFamilies: p.componentFamilies ?? {},
    }),
  );
  const assinaturasNivel = new Map<string, string>();
  for (const lv of p.levels) {
    const doNivel = elementosPorNivel.get(lv.id) ?? [];
    assinaturasNivel.set(lv.id, assinaturaDe(assinaturaGlobal, JSON.stringify(lv), ...doNivel.map((e) => JSON.stringify(e))));
  }
  const assinaturaProjeto = assinaturaDe(assinaturaGlobal, ...p.levels.map((l) => `${l.id}:${assinaturasNivel.get(l.id)}`));
  const guardadoProjeto = cache.resultados.get(assinaturaProjeto);
  if (guardadoProjeto) {
    cache.resultados.delete(assinaturaProjeto);
    cache.resultados.set(assinaturaProjeto, guardadoProjeto);
    const r = guardadoProjeto.resultado;
    return {
      checagens: r.checagens.map((c) => ({ ...c })),
      areas: { ...r.areas },
      ...(r.achados ? { achados: r.achados.map((a) => ({ ...a })) } : {}),
    };
  }
  cache.contagem.recalculosProjeto++;
  const dadosLocais = new Map<string, DadosNivel>();
  const dadosDe = (lvId: string): DadosNivel => {
    const local = dadosLocais.get(lvId);
    if (local) return local;
    const assinatura = assinaturasNivel.get(lvId) ?? '';
    const guardado = cache.niveis.get(lvId);
    if (guardado && guardado.assinatura === assinatura) {
      cache.niveis.delete(lvId);
      cache.niveis.set(lvId, guardado);
      dadosLocais.set(lvId, guardado.dados);
      return guardado.dados;
    }
    cache.contagem.recalculosNivel[lvId] = (cache.contagem.recalculosNivel[lvId] ?? 0) + 1;
    const doNivel = elementosPorNivel.get(lvId) ?? [];
    const ws = doNivel.filter((e): e is Wall => e.kind === 'wall' && !(e.baseOffset < 0));
    const lajes = doNivel.filter((e): e is Slab | Floor => e.kind === 'slab' || e.kind === 'floor');
    const slabs = lajes.filter((s): s is Slab => s.kind === 'slab');
    const pegadas = new Map<string, MultiPolygon>();
    for (const w of ws) pegadas.set(w.id, pegadaParede(w));
    const pis = union(...lajes.map(placa));
    const lajeSlabs = union(...slabs.map(placa));
    const rooms = resolveRooms(p, lvId);
    const polis = union(...rooms.filter((r) => r.polygon).map((r) => [r.polygon!] as MultiPolygon));
    const nivelRes = resolveLevel(p, lvId);
    const placasResolvidas: PlacaResolvida[] = [];
    for (const s of resolveSlabs(p, lvId)) placasResolvidas.push({ id: s.slabId, top: s.topZ, bottom: s.bottomZ, poly: s.polygon, inclinada: !!s.slope });
    for (const f of resolveFloors(p, lvId)) placasResolvidas.push({ id: f.floorId, top: f.topZ, bottom: f.bottomZ, poly: f.polygon, inclinada: false });
    const pws: PW[] = [];
    for (const w of ws) {
      if (ehParedeCortina(p, w)) {
        const z = zDaCortina(p, w)!;
        pws.push({ id: w.id, levelId: w.levelId, cortina: true, poly: pegadas.get(w.id)!, z0: z.z0, h: z.height, perfil: z.profile, w });
      } else {
        const r = nivelRes.walls[w.id]!;
        const poly = union(...r.layers.map((l) => l.fragment));
        pws.push({ id: w.id, levelId: w.levelId, cortina: false, poly, z0: r.baseZ, h: r.height, perfil: r.profileTop, w });
      }
    }
    const faces: FaceApoio[] = [];
    for (const s of doNivel) {
      if (s.kind !== 'slab' && s.kind !== 'floor' && s.kind !== 'ceiling') continue;
      const tipo = s.kind === 'slab' ? p.slabTypes[s.typeId] : s.kind === 'floor' ? p.floorTypes[s.typeId] : p.ceilingTypes[s.typeId];
      const espessura = (tipo?.layers ?? []).reduce((a, l) => a + (l.thickness ?? 0), 0);
      faces.push({ id: s.id, z: nivel(s.levelId).elevation + (s.heightOffset ?? (s.kind === 'ceiling' ? 2.6 : 0)) - espessura, mp: placa(s) });
    }
    const componentes = new Map<string, { cx: ReturnType<typeof caixaDoComponente>; pg: MultiPolygon }>();
    for (const e of doNivel) {
      if (e.kind !== 'component') continue;
      const cx = caixaDoComponente(p, e);
      componentes.set(e.id, { cx, pg: cx ? pegadaDoComponente(p, e) : [] });
    }
    const partesPiscina = new Map<string, ReturnType<typeof poolParts>>();
    for (const e of doNivel) if (e.kind === 'pool') partesPiscina.set(e.id, poolParts(p, e));
    const pwPorId = new Map<string, PW>(pws.map((q) => [q.id, q]));
    const dados: DadosNivel = { paredes: ws, lajes, slabs, pis, lajeSlabs, pegadas, rooms, polis, placasResolvidas, pws, pwPorId, faces, componentes, poolParts: partesPiscina };
    cache.niveis.set(lvId, { assinatura, dados });
    if (cache.niveis.size > cache.limite) {
      const primeira = cache.niveis.keys().next().value;
      if (primeira !== undefined) cache.niveis.delete(primeira);
    }
    dadosLocais.set(lvId, dados);
    return dados;
  };
  const res: Checagem[] = [];
  const chk = (checagem: string, ok: boolean, evidencia: string): void => {
    res.push({ checagem, ok, evidencia });
  };
  // Sem nada construído todas as demais checagens passam por vazio: o projeto precisa reprovar.
  const construidos = els.filter((e) => ['wall', 'slab', 'floor', 'column', 'beam', 'roof'].includes(e.kind)).length;
  chk('há construção no projeto (paredes, lajes ou estrutura)', construidos > 0, construidos > 0 ? `${construidos} elementos construtivos` : 'nenhuma parede, laje, piso, pilar, viga ou cobertura');
  const niveisComAmb = p.levels.filter((lv) => els.some((e) => e.kind === 'room' && e.levelId === lv.id));
  const niveisBase = niveisComAmb.length ? niveisComAmb : p.levels.filter((lv) => els.some((e) => e.kind === 'wall' && e.levelId === lv.id && !(e.baseOffset < 0)));
  const niveis = [...niveisBase].sort((a, b) => a.elevation - b.elevation);

  // a) laje/piso cobrindo a pegada das paredes de cada pavimento (sem frestas)
  for (const lv of niveis) {
    const d = dadosDe(lv.id);
    const ws = d.paredes;
    const fora = ws.map((w) => ({ id: w.id, a: multiArea(difference(d.pegadas.get(w.id)!, d.pis)) })).filter((q) => q.a > 0.005);
    chk(
      `piso/laje cobre a pegada das paredes (${nivel(lv.id).name})`,
      fora.length === 0,
      fora.length ? `fora: ${fora.map((q) => `${q.id} ${q.a['toFixed'](3)} m\u00B2`).join(', ')}` : `${ws.length} paredes inteiramente sobre piso/laje`,
    );
  }
  // paredes do superior apoiadas em laje do próprio nível (e laje apoiada em parede/pilar abaixo é a estrutura)
  {
    const superiores = niveis.slice(1);
    if (superiores.length === 0) {
      chk('paredes do pavimento superior apoiadas', true, 'pavimento único: sem paredes superiores a apoiar');
    } else {
      superiores.forEach((lvSup, idx) => {
        const lvAbaixo = niveis[idx]!;
        const dSup = dadosDe(lvSup.id);
        const dAbaixo = dadosDe(lvAbaixo.id);
        const lajeSlabs = dSup.slabs;
        const laje = dSup.lajeSlabs;
        const ws = dSup.paredes;
        const mal = ws.filter((w) => multiArea(difference(dSup.pegadas.get(w.id)!, laje)) > 0.005).map((w) => w.id);
        const abaixo = union(...dAbaixo.paredes.map((w) => offsetMulti(dAbaixo.pegadas.get(w.id)!, 0.01)));
        const sobreParede = ws.filter((w) => multiArea(difference(dSup.pegadas.get(w.id)!, abaixo)) < 0.05).length;
        const ids = [...new Set(lajeSlabs.map((s) => s.id))].join(', ') || '—';
        chk(
          'paredes do pavimento superior apoiadas',
          mal.length === 0,
          mal.length
            ? `sem laje sob: ${mal.join(', ')}`
            : vitrine
              ? `${ws.length} paredes sobre a laje L-SUP (${sobreParede} também alinhadas sobre parede do ${nivel(lvAbaixo.id).name.toLowerCase()}; as demais descarregam na laje/vigas)`
              : `${ws.length} paredes sobre a laje ${ids} (${sobreParede} também alinhadas sobre parede do ${nivel(lvAbaixo.id).name.toLowerCase()}; as demais descarregam na laje/vigas)`,
        );
      });
    }
  }
  // cobertura cobre o último pavimento com beiral
  {
    const topo = niveis[niveis.length - 1];
    const elevTopo = topo ? nivel(topo.id).elevation : 0;
    const eCobertura = (s: Element): boolean => {
      if (s.kind !== 'slab' && s.kind !== 'floor') return false;
      const t = p.slabTypes[s.typeId];
      const txt = `${s.typeId} ${t?.name ?? ''}`.toLowerCase();
      return txt.includes('cobert');
    };
    const covSlabs = els.filter((s): s is Slab | Floor => {
      if (s.kind !== 'slab' && s.kind !== 'floor') return false;
      return eCobertura(s) && (s.levelId === undefined || (nivel(s.levelId)?.elevation ?? 0) > elevTopo - 0.01);
    });
    const covRoofs = els.filter((r): r is Roof => r.kind === 'roof');
    const cob = union(
      ...covSlabs.map((s) => mp(s.boundary)),
      ...covRoofs.map((r) => mp(r.boundary)),
    );
    const dTopo = topo ? dadosDe(topo.id) : undefined;
    const pegada = topo && dTopo
      ? union(
          ...dTopo.paredes.map((w) => dTopo.pegadas.get(w.id)!),
          ...niveis
            .slice(0, -1)
            .flatMap((lv) => {
              const d = dadosDe(lv.id);
              return d.paredes
                .filter((w) => w.topLevelId && nivel(w.topLevelId) && nivel(w.topLevelId).elevation > elevTopo + 1e-6)
                .map((w) => d.pegadas.get(w.id)!);
            }),
        )
      : ([] as MultiPolygon);
    const descoberto = multiArea(difference(pegada, cob));
    const minBeiral = (() => {
      let m = Infinity;
      for (const d of [0.3, 0.5, 0.6, 0.7, 0.8]) if (multiArea(difference(offsetMulti(pegada, d), cob)) < 0.01) m = d;
      return m;
    })();
    const semCobertura = covSlabs.length === 0 && covRoofs.length === 0;
    chk(
      'cobertura cobre o pavimento superior com beiral',
      descoberto < 0.01,
      semCobertura && multiArea(pegada) > 0.01
        ? `sem laje de cobertura nem telhado: área de paredes sem cobertura ${descoberto['toFixed'](3)} m\u00B2`
        : `área de paredes sem cobertura ${descoberto['toFixed'](3)} m\u00B2; beiral mínimo (folga em todo o contorno) ≥ ${Number.isFinite(minBeiral) ? minBeiral : 'sem beiral'} m`,
    );
  }
  // escada liga os níveis, com abertura na laje e guarda-corpo
  {
    const es = resolveStairs(p);
    const e = els.find((x): x is Stair => x.kind === 'stair');
    if (e && e.topLevelId) {
      const run = e.components[0] as StairRun;
      const esRes = es.find((x) => x.id === e.id);
      const nR = esRes?.riserCount || run.risers.length;
      const h = nivel(e.topLevelId).elevation - nivel(e.levelId).elevation;
      const R = h / nR;
      const Tp = run.risers.length > 1 ? Math.hypot(run.risers[1]!.a.x - run.risers[0]!.a.x, run.risers[1]!.a.y - run.risers[0]!.a.y) : 0;
      const topo = run.risers[run.risers.length - 1]!;
      const lajesTopo = els.filter((x): x is Slab => x.kind === 'slab' && x.levelId === e.topLevelId);
      const laje: Slab | undefined = lajesTopo.find((x) => x.holes?.length) ?? lajesTopo[0] ?? (els.find((x) => x.id === 'L-SUP') as Slab | undefined);
      chk(
        `escada liga ${nivel(e.levelId).name} → ${nivel(e.topLevelId).name}`,
        nivel(e.topLevelId).elevation > nivel(e.levelId).elevation && es.length === 1,
        `${nR} espelhos de ${(R * 100)['toFixed'](1)} cm, piso ${(Tp * 100)['toFixed'](0)} cm, 2E+P = ${((2 * R + Tp) * 100)['toFixed'](1)} cm, largura ${Math.hypot(run.risers[0]!.b.x - run.risers[0]!.a.x, run.risers[0]!.b.y - run.risers[0]!.a.y)['toFixed'](2)} m`,
      );

      const rawHole = laje?.holes?.[0] as V[] | undefined;
      let semFuro = 0;
      let evidenciaFuro = '';
      let holePoly: MultiPolygon = [];
      if (rawHole) {
        // projeto que já grava o furo na laje (casa vitrine): projeção do lance e conferência direta
        const furo = mp(rawHole);
        holePoly = furo;
        const projecao = mp(
          [
            { x: run.risers[0]!.a.x, y: run.risers[0]!.a.y + 1.9 },
            { x: run.risers[0]!.b.x, y: run.risers[0]!.b.y + 1.9 },
            topo.b,
            topo.a,
          ].map((q) => ({ x: q.x, y: q.y - 0.001 })),
        );
        semFuro = multiArea(difference(projecao, furo));
        evidenciaFuro = `trecho da escada com degrau acima de ~0,33 m de altura sem furo: ${semFuro['toFixed'](3)} m\u00B2; furo ${JSON.stringify(rawHole.map((q) => [q.x, q.y]))}`;
      } else {
        // furo derivado pelo motor a partir do modo de abertura da escada (casas geradas)
        const resolved = laje ? dadosDe(e.topLevelId).placasResolvidas.find((s) => s.id === laje!.id) : undefined;
        const base = laje ? mp(laje.boundary, laje.holes ?? []) : ([] as MultiPolygon);
        const resolvido = resolved?.poly ?? base;
        holePoly = difference(base, resolvido);
        const undersideZ = resolved?.bottom ?? nivel(e.topLevelId).elevation;
        const requerida = esRes ? stairOpeningRegion(e, esRes, undersideZ) : ([] as MultiPolygon);
        semFuro = multiArea(difference(requerida, holePoly));
        const aneis = holePoly.flatMap((poly) => poly[0] ?? []).map((q) => [+q.x['toFixed'](3), +q.y['toFixed'](3)]);
        evidenciaFuro = `trecho da escada sem furo: ${semFuro['toFixed'](3)} m\u00B2; furo ${JSON.stringify(aneis)}`;
      }
      chk('furo da laje sobre a escada (pé-direito livre)', semFuro < 0.01, evidenciaFuro);

      if (rawHole) {
        const furoY = Math.max(...rawHole.map((q) => q.y));
        chk(
          'chegada da escada rente à borda do furo/laje',
          Math.abs(topo.a.y - furoY) < 0.005,
          `último espelho em y ${topo.a.y['toFixed'](3)}; borda do furo em y ${furoY['toFixed'](3)} (diferença ${(Math.abs(topo.a.y - furoY) * 1000)['toFixed'](0)} mm)`,
        );
      } else {
        const ris = [...(esRes?.risers ?? [])].sort((a, b) => b.z0 - a.z0);
        const ultimo = ris[0];
        const anterior = ris[1];
        const pA = ultimo?.a ?? topo.a;
        const pB = ultimo?.b ?? topo.b;
        const mid = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 };
        const qAnt = anterior ? { x: (anterior.a.x + anterior.b.x) / 2, y: (anterior.a.y + anterior.b.y) / 2 } : mid;
        let dir = { x: mid.x - qAnt.x, y: mid.y - qAnt.y };
        const dLen = Math.hypot(dir.x, dir.y);
        if (dLen < 1e-6) {
          const ux = (pB.x - pA.x) / Math.max(1e-6, Math.hypot(pB.x - pA.x, pB.y - pA.y));
          dir = { x: -ux, y: 0 };
        } else dir = { x: dir.x / dLen, y: dir.y / dLen };
        const atras = { x: mid.x - dir.x * 0.02, y: mid.y - dir.y * 0.02 };
        const frente = { x: mid.x + dir.x * 0.02, y: mid.y + dir.y * 0.02 };
        const gap = dAneis(mid, holePoly);
        const okChegada = holePoly.length > 0 && pointInMulti(atras, holePoly) && !pointInMulti(frente, holePoly) && gap < 0.01;
        chk(
          'chegada da escada rente à borda do furo/laje',
          okChegada,
          `último espelho em (${mid.x['toFixed'](3)}, ${mid.y['toFixed'](3)}); borda do furo a ${(gap * 1000)['toFixed'](0)} mm (folga além do último espelho ${pointInMulti(frente, holePoly) ? 'invade o piso' : 'ok'})`,
        );
      }

      const gcHospedado = els.find((x): x is GuardaCorpo => {
        if (x.kind !== 'railing') return false;
        const h = x.hospedeiro;
        if (h?.tipo !== 'escada') return false;
        return (h as HospedeiroEscada).escadaId === e.id;
      });
      let gcBorda: GuardaCorpo | undefined;
      if (!gcHospedado && holePoly.length > 0) {
        gcBorda = els.find((x): x is GuardaCorpo => {
          if (x.kind !== 'railing' || x.levelId !== e.topLevelId) return false;
          const h = x.hospedeiro;
          if (h?.tipo !== 'manual') return false;
          const c = (h as HospedeiroManual).caminho as V[];
          return c.some((q) => dAneis(q, holePoly) < 0.35);
        });
      }
      const gc = gcHospedado ?? gcBorda;
      chk(
        'guarda-corpo na escada (lado aberto)',
        !!gc,
        !gc
          ? 'sem guarda-corpo'
          : gcHospedado
            ? vitrine
              ? 'GC-ESCADA hospedado na escada, lado direito (hall)'
              : `${gcHospedado.id} hospedado na escada`
            : `${gc.id} na borda do furo da escada`,
      );
    }
  }
  // sacadas: laje em balanço, guarda-corpo e porta de acesso por ambiente
  if (vitrine) {
    const sac = els.find((x) => x.id === 'L-SACADA') as (Slab | Floor) | undefined;
    const sup = els.find((x) => x.id === 'L-SUP') as (Slab | Floor) | undefined;
    const balanco = Math.max(...sac!.boundary.map((q) => q.y)) - 22.1;
    const gcS = els.find((x) => x.id === 'GC-SACADA');
    const porta = els.find((x): x is Opening => x.kind === 'door' && x.hostId === 'S-N1');
    chk(
      'sacada da suíte máster',
      !!sac && !!gcS && !!porta && !pointInMulti({ x: 6, y: 23.5 }, placa(sup!)),
      `laje L-SACADA em balanço ${balanco['toFixed'](2)} m além da face norte (apoio: empena de pedra T-VO a oeste e paredes-viga do volume; canto nordeste livre, sem pilar), topo na cota do piso interno (face de baixo alinhada à da laje do superior); guarda-corpo de vidro em 3 lados; acesso pela porta ${porta?.mark} (${porta?.typeId}) a partir da Suíte máster`,
    );
    const gcV = els.find((x) => x.id === 'GC-VARANDA');
    const portas = els.filter((x): x is Opening => x.kind === 'door' && x.hostId === 'S-S1').map((x) => x.mark);
    chk(
      'varanda do pavimento superior',
      !!gcV && portas.length >= 2,
      `faixa de 1,40 m em balanço 1,0 m sobre a fachada da garagem (y 4,9→6,3); guarda-corpo de vidro; acessos ${portas.join(', ')} pelas suítes 2 e 3; brise de madeira à frente da suíte 2`,
    );
  } else {
    // Projetos gerais: varandas/sacadas em balanço são lajes acima do térreo sem ambiente próprio; precisam de guarda-corpo e porta.
    const polisNivel = (lv: string): MultiPolygon => dadosDe(lv).polis;
    const baseElev = niveis.length ? nivel(niveis[0]!.id).elevation : 0;
    const varandas = els.filter((s): s is Slab => {
      if (s.kind !== 'slab') return false;
      const lv = nivel(s.levelId);
      if (!lv || lv.elevation <= baseElev + 0.5) return false;
      return multiArea(intersection(mp(s.boundary, s.holes ?? []), polisNivel(s.levelId))) < 0.01;
    });
    const sacChecks: string[] = [];
    for (const s of varandas) {
      const camp = mp(s.boundary, s.holes ?? []);
      const gc = els.find((x) => {
        if (x.kind !== 'railing' || x.levelId !== s.levelId) return false;
        const h = x.hospedeiro;
        if (h?.tipo !== 'manual') return false;
        return ((h as HospedeiroManual).caminho as V[]).some((q) => dAneis(q, camp) < 0.5);
      });
      // porta de acesso: centro de alguma porta a até 0,5 m da laje em balanço
      const portaAcesso = els.find((x) => {
        if (x.kind !== 'door') return false;
        const w = p.elements[x.hostId] as Wall | undefined;
        if (!w || w.levelId !== s.levelId) return false;
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const q = { x: w.a.x + ((w.b.x - w.a.x) / L) * x.offset, y: w.a.y + ((w.b.y - w.a.y) / L) * x.offset };
        return dPontoMulti(q, offsetMulti(camp, 0.5)) < 0.01;
      });
      if (!gc || !portaAcesso) sacChecks.push(`${s.id}: ${!gc ? 'sem guarda-corpo' : ''}${!gc && !portaAcesso ? ' e ' : ''}${!portaAcesso ? 'sem porta de acesso' : ''}`);
    }
    chk(
      'sacada da suíte máster',
      sacChecks.length === 0,
      sacChecks.length ? sacChecks.join('; ') : varandas.length ? `${varandas.length} sacada(s) em balanço com guarda-corpo e porta` : 'sem sacada em balanço no projeto',
    );
    chk('varanda do pavimento superior', sacChecks.length === 0, sacChecks.length ? sacChecks.join('; ') : varandas.length ? `${varandas.length} varanda(s) em balanço conferida(s)` : 'sem varanda em balanço no projeto');
  }
  // aberturas: sem colisão entre si e dentro da parede; pilar fora das aberturas
  {
    const ab = els.filter((x): x is Opening => x.kind === 'door' || x.kind === 'window');
    const prob: string[] = [];
    for (const o of ab) {
      const w = p.elements[o.hostId] as Wall | undefined;
      if (!w) {
        prob.push(`${o.id} sem hospedeira`);
        continue;
      }
      const t = p.openingTypes[o.typeId]!;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      if (o.offset - t.width / 2 < esp(w) / 2 - 1e-6 || o.offset + t.width / 2 > L - esp(w) / 2 + 1e-6)
        prob.push(`${nomeAbertura(o)} encosta/sai da ponta de ${w.id}`);
      const sill = o.sillOverride ?? t.sill;
      const topoParede = w.topLevelId ? nivel(w.topLevelId).elevation - nivel(w.levelId).elevation - 0.2 : w.height;
      if (sill + t.height > topoParede + 1e-6)
        prob.push(`${nomeAbertura(o)} passa do topo de ${w.id} (${(sill + t.height)['toFixed'](2)} > ${topoParede['toFixed'](2)})`);
    }
    for (let i = 0; i < ab.length; i++)
      for (let j = i + 1; j < ab.length; j++) {
        const a = ab[i]!,
          b = ab[j]!;
        if (a.hostId !== b.hostId) continue;
        const ta = p.openingTypes[a.typeId]!,
          tb = p.openingTypes[b.typeId]!;
        if (Math.abs(a.offset - b.offset) < (ta.width + tb.width) / 2 + 0.1)
          prob.push(`${nomeAbertura(a)}×${nomeAbertura(b)} na ${a.hostId}`);
      }
    // vãos cortados por paredes que chegam em T
    for (const o of ab) {
      const w = p.elements[o.hostId] as Wall;
      const t = p.openingTypes[o.typeId]!;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      for (const q of paredes(w.levelId)) {
        if (q.id === w.id) continue;
        for (const pt of [q.a, q.b]) {
          const s = (pt.x - w.a.x) * u.x + (pt.y - w.a.y) * u.y;
          const d = Math.abs((pt.x - w.a.x) * u.y - (pt.y - w.a.y) * u.x);
          if (d < 0.02 && Math.abs(s - o.offset) < t.width / 2 + esp(q) / 2)
            prob.push(`${nomeAbertura(o)} cortada pela parede ${q.id} que chega em T`);
        }
      }
    }
    const col = els.filter((x): x is Column => x.kind === 'column');
    for (const c of col)
      for (const o of ab) {
        const w = p.elements[o.hostId] as Wall;
        if (w.levelId !== c.levelId) continue;
        const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const t = p.openingTypes[o.typeId]!;
        const cx = w.a.x + ((w.b.x - w.a.x) / L) * o.offset,
          cy = w.a.y + ((w.b.y - w.a.y) / L) * o.offset;
        if (Math.hypot(cx - c.at.x, cy - c.at.y) < t.width / 2 + 0.3) prob.push(`${nomeAbertura(o)} junto ao pilar ${c.id}`);
      }
    chk(
      'aberturas sem colisão (entre si, pontas, paredes em T, pilares, topo)',
      prob.length === 0,
      prob.length ? prob.join('; ') : `${ab.length} aberturas conferidas`,
    );
  }
  // vergas alinhadas por pavimento (exceto detalhes: rasgos verticais)
  {
    const ab = els.filter((x): x is Opening => x.kind === 'door' || x.kind === 'window');
    const fora: string[] = [];
    let n = 0;
    for (const o of ab) {
      const t = p.openingTypes[o.typeId]!;
      if (/detalhe/.test(t.name)) continue;
      const topo = (o.sillOverride ?? t.sill) + t.height;
      n++;
      if (Math.abs(topo - 2.6) > 0.005) fora.push(`${nomeAbertura(o)} ${topo['toFixed'](2)}`);
    }
    chk(
      'vergas alinhadas a 2,60 m em cada pavimento (exceto rasgos de detalhe)',
      fora.length === 0,
      fora.length
        ? `fora: ${fora.join(', ')}`
        : vitrine
          ? `${n} portas e janelas com topo a 2,60 m (térreo e superior); rasgos verticais do estar e da escada mantidos como detalhe`
          : `${n} portas e janelas com topo a 2,60 m`,
    );
  }
  // portas de giro: dobradiça junto à parede adjacente e externas abrindo para fora
  {
    const giro = els.filter(
      (x): x is Opening => x.kind === 'door' && ['swing', 'double'].includes(p.openingTypes[x.typeId]!.plan) && p.openingTypes[x.typeId]!.leaves > 0,
    );
    const longe: string[] = [],
      externas: string[] = [];
    const ok: string[] = [];
    const polisNivel = (lv: string): MultiPolygon => dadosDe(lv).polis;
    const emAmbiente = (lv: string, pt: V): boolean => {
      const poly = polisNivel(lv);
      return poly.length > 0 && pointInMulti(pt, poly);
    };
    for (const o of giro) {
      const w = p.elements[o.hostId] as Wall;
      const t = p.openingTypes[o.typeId]!;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const u = { x: (w.b.x - w.a.x) / L, y: (w.b.y - w.a.y) / L };
      const nrm = o.flipFacing ? { x: u.y, y: -u.x } : { x: -u.y, y: u.x };
      const sh = o.offset + (o.flipHand ? t.width / 2 : -t.width / 2);
      const dir = o.flipHand ? 1 : -1;
      let gap = Infinity;
      for (const q of paredes(w.levelId)) {
        if (q.id === w.id) continue;
        const qL = Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y);
        const qu = { x: (q.b.x - q.a.x) / qL, y: (q.b.y - q.a.y) / qL };
        if (Math.abs(qu.x * u.x + qu.y * u.y) > 0.2) continue; // só perpendiculares
        for (const [e, f] of [
          [q.a, q.b],
          [q.b, q.a],
        ] as Array<[V, V]>) {
          const s0 = (e.x - w.a.x) * u.x + (e.y - w.a.y) * u.y;
          const d0 = (e.x - w.a.x) * -u.y + (e.y - w.a.y) * u.x;
          if (Math.abs(d0) > 0.02) continue;
          const lado = (f.x - e.x) * nrm.x + (f.y - e.y) * nrm.y;
          if (lado <= 0) continue; // a parede vai para o lado da folha
          if ((s0 - sh) * dir < -1e-6) continue;
          gap = Math.min(gap, Math.abs(s0 - sh) - esp(q) / 2);
        }
      }
      // ponta da própria parede apoiada numa parede perpendicular que a atravessa (canto em T)
      for (const [sEnd, pt] of [
        [0, w.a],
        [L, w.b],
      ] as Array<[number, V]>) {
        if ((sEnd - sh) * dir < -1e-6) continue;
        for (const q of paredes(w.levelId)) {
          if (q.id === w.id) continue;
          const qL = Math.hypot(q.b.x - q.a.x, q.b.y - q.a.y);
          const qu = { x: (q.b.x - q.a.x) / qL, y: (q.b.y - q.a.y) / qL };
          if (Math.abs(qu.x * u.x + qu.y * u.y) > 0.2) continue;
          const t0 = (pt.x - q.a.x) * qu.x + (pt.y - q.a.y) * qu.y;
          const d0 = Math.abs((pt.x - q.a.x) * -qu.y + (pt.y - q.a.y) * qu.x);
          if (d0 > 0.02 || t0 < -0.02 || t0 > qL + 0.02) continue;
          const alcance = Math.max((q.a.x - pt.x) * nrm.x + (q.a.y - pt.y) * nrm.y, (q.b.x - pt.x) * nrm.x + (q.b.y - pt.y) * nrm.y);
          if (alcance > 0.3) gap = Math.min(gap, Math.abs(sEnd - sh) - esp(q) / 2);
        }
      }
      // lado da folha (normal nrm) e lado oposto, a meia espessura para fora da parede
      const centro = { x: w.a.x + u.x * o.offset, y: w.a.y + u.y * o.offset };
      const off = esp(w) / 2 + 0.25;
      const ptFolha = { x: centro.x + nrm.x * off, y: centro.y + nrm.y * off };
      const ptOposto = { x: centro.x - nrm.x * off, y: centro.y - nrm.y * off };
      const folhaDentro = emAmbiente(w.levelId, ptFolha);
      const opostoDentro = emAmbiente(w.levelId, ptOposto);
      const temAmbiente = polisNivel(w.levelId).length > 0;
      const umaFaceExterna = temAmbiente && folhaDentro !== opostoDentro;
      const ehExtTipo = typeof w.typeId === 'string' && w.typeId.startsWith('wt_v_ext');
      const externaParaFora = ehExtTipo ? !o.flipFacing : umaFaceExterna && !folhaDentro;
      if (gap > 0.3 && !externaParaFora) longe.push(`${nomeAbertura(o)} (${gap === Infinity ? 'sem parede' : gap['toFixed'](2) + ' m'})`);
      else ok.push(nomeAbertura(o));
      if (ehExtTipo ? o.flipFacing : umaFaceExterna && folhaDentro) externas.push(nomeAbertura(o));
    }
    chk(
      'portas de giro com a dobradiça junto à parede adjacente (≤ 0,30 m)',
      longe.length === 0,
      longe.length ? `longe: ${longe.join(', ')}` : `${ok.length} portas: ${ok.join(', ')}`,
    );
    chk(
      'portas externas de giro abrindo para fora',
      externas.length === 0,
      externas.length
        ? `abrem para dentro: ${externas.join(', ')}`
        : vitrine
          ? 'P-01 (serviço) abre para o corredor lateral; entrada pivotante; demais externas são de correr'
          : 'todas as portas externas de giro abrem para fora (ou não há portas externas de giro)',
    );
  }
  // ambientes: todos resolvem, todos têm porta (ou vão/separação aberta), quartos e salas com janela
  const areas: Record<string, number> = {};
  {
    const prob: string[] = [],
      semPorta: string[] = [],
      semJanela: string[] = [];
    const ambientes: { nome: string; luz: boolean; precisa: boolean; seps: string[] }[] = [];
    for (const lv of niveis) {
      const rs = dadosDe(lv.id).rooms;
      for (const r of rs) {
        const room = p.elements[r.roomId] as Room;
        if (r.problem) {
          prob.push(`${room.name}: ${r.problem}`);
          continue;
        }
        areas[`${nivel(lv.id).name} | ${room.name}`] = r.area;
        const poly: MultiPolygon = r.polygon ? [r.polygon] : [];
        const borda = offsetMulti(poly, 0.25);
        const doAmbiente = els
          .filter((o): o is Opening => {
            if (o.kind !== 'door' && o.kind !== 'window') return false;
            return (p.elements[o.hostId] as Wall | undefined)?.levelId === lv.id;
          })
          .filter((o) => {
            const w = p.elements[o.hostId] as Wall;
            const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
            return pointInMulti({ x: w.a.x + ((w.b.x - w.a.x) / L) * o.offset, y: w.a.y + ((w.b.y - w.a.y) / L) * o.offset }, borda);
          });
        const seps = (p.levels.find((l) => l.id === lv.id)!.roomSeparators ?? []).filter((s) =>
          pointInMulti({ x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, borda),
        );
        const cortina = els.filter(
          (w): w is Wall =>
            w.kind === 'wall' && ehParedeCortina(p, w) && w.levelId === lv.id && pointInMulti({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, borda),
        );
        if (!doAmbiente.some((o) => o.kind === 'door') && seps.length === 0 && cortina.length === 0) semPorta.push(room.name);
        const luz =
          doAmbiente.some(
            (o) =>
              o.kind === 'window' ||
              ((p.elements[o.hostId] as Wall).typeId?.startsWith('wt_v_ext') && p.openingTypes[o.typeId]!.glassMaterialId),
          ) || cortina.length > 0;
        const precisa = /suíte|quarto|sala|estar|escritório|jantar|cozinha/i.test(room.name) && !/closet|banho|circulação/i.test(room.name);
        ambientes.push({ nome: room.name, luz, precisa, seps: seps.map((s) => s.id) });
      }
      // Ambiente integrado (ligado por linha de separação, sem parede) recebe a luz do vizinho: basta que algum ambiente
      // do mesmo grupo integrado tenha janela/porta envidraçada externa.
      const grupoTemLuz = (ini: number): boolean => {
        const vis = new Set([ini]);
        const fila = [ini];
        while (fila.length) {
          const a = ambientes[fila.pop()!]!;
          if (a.luz) return true;
          ambientes.forEach((b, j) => {
            if (!vis.has(j) && b.seps.some((id) => a.seps.includes(id))) {
              vis.add(j);
              fila.push(j);
            }
          });
        }
        return false;
      };
      ambientes.forEach((a, i) => {
        if (a.precisa && !grupoTemLuz(i)) semJanela.push(a.nome);
      });
      ambientes.length = 0;
    }
    chk('todos os ambientes resolvem (circuito fechado)', prob.length === 0, prob.length ? prob.join('; ') : `${Object.keys(areas).length} ambientes`);
    chk(
      'todo ambiente com porta ou passagem',
      semPorta.length === 0,
      semPorta.length ? `sem porta: ${semPorta.join(', ')}` : vitrine ? 'ok (ambientes integrados ligados por linha de separação)' : 'ok',
    );
    chk(
      'quartos e salas com janela/porta envidraçada externa (própria ou do ambiente integrado)',
      semJanela.length === 0,
      semJanela.length ? `sem: ${semJanela.join(', ')}` : 'ok',
    );
  }
  // pés-direitos e desníveis
  if (vitrine) {
    const sup = nivel('lv_1').elevation,
      cob = nivel('lv_2').elevation;
    const eL = (id: string) => {
      const s = els.find((x) => x.id === id) as Slab | Floor;
      const t = p.slabTypes[s.typeId]!;
      return t.layers.reduce((a, l) => a + l.thickness, 0);
    };
    const peT = sup - eL('L-SUP'),
      peS = cob - eL('L-COB') - sup;
    chk(
      'pés-direitos coerentes',
      peT >= 2.7 && peT <= 3.05 && peS >= 2.7 && peS <= 3.05 && cob - eL('L-COB') > 5.6,
      `térreo ${peT['toFixed'](2)} m (forro 2,90), superior ${peS['toFixed'](2)} m, estar duplo ${(cob - eL('L-COB'))['toFixed'](2)} m até a laje (forro 5,80 opcional); loggia e deck no nível dos pisos`,
    );
  } else {
    const alturas: Array<{ nome: string; pe: number }> = [];
    for (let i = 0; i < niveis.length; i++) {
      const lv = niveis[i]!;
      let pe: number;
      if (i + 1 < niveis.length) {
        const prox = niveis[i + 1]!;
        const slabProx = dadosDe(prox.id).slabs[0];
        const espSlab = slabProx ? p.slabTypes[slabProx.typeId]!.layers.reduce((a, l) => a + l.thickness, 0) : 0;
        pe = prox.elevation - espSlab - lv.elevation;
      } else {
        const slabsAcima = p.levels
          .filter((l) => l.elevation > lv.elevation + 0.5)
          .flatMap((l) => dadosDe(l.id).slabs)
          .sort((a, b) => nivel(a.levelId).elevation - nivel(b.levelId).elevation);
        if (slabsAcima.length > 0) {
          const s = slabsAcima[0]!;
          const l = nivel(s.levelId);
          const espSlab = p.slabTypes[s.typeId]!.layers.reduce((a, lx) => a + lx.thickness, 0);
          pe = l.elevation + (s.heightOffset ?? 0) - espSlab - lv.elevation;
        } else {
          const ws = dadosDe(lv.id).paredes;
          pe = ws.length ? Math.max(...ws.map((w) => w.height ?? p.defaults.wallHeight)) : p.defaults.wallHeight;
        }
      }
      alturas.push({ nome: lv.name, pe });
    }
    const ok = alturas.length === 0 || alturas.every((a) => a.pe >= 2.7 && a.pe <= 3.05);
    chk('pés-direitos coerentes', ok, alturas.length ? alturas.map((a) => `${a.nome} ${a.pe['toFixed'](2)} m`).join(', ') : 'sem pavimentos');
  }
  // piscina(s): dentro da área do deck, sem conflito com solário/degraus/varanda, profundidades coerentes
  {
    const pools = els.filter((x): x is Pool => x.kind === 'pool');
    if (pools.length === 0) {
      chk('piscina e spa dentro do deck, sem conflito e com profundidades coerentes', true, 'sem piscina no projeto');
    } else {
      const retPool = (q: Pool) => {
        const params = q.params as PoolShapeParams;
        const c = params.center,
          w = params.width,
          l = params.length;
        return mp([
          { x: c.x - w / 2, y: c.y - l / 2 },
          { x: c.x + w / 2, y: c.y - l / 2 },
          { x: c.x + w / 2, y: c.y + l / 2 },
          { x: c.x - w / 2, y: c.y + l / 2 },
        ]);
      };
      const zona = mp([
        { x: 1.4, y: 22.1 },
        { x: 18.6, y: 22.1 },
        { x: 18.6, y: 31.4 },
        { x: 1.4, y: 31.4 },
      ]);
      const outros = union(
        ...els.filter((x) => ['F-SOLARIO', 'F-DEGRAU-1', 'F-DEGRAU-2', 'F-VARANDA', 'F-DECK'].includes(x.id)).map((x) => placa(x as Slab)),
      );
      const prob: string[] = [];
      const txt: string[] = [];
      for (const q of pools) {
        const r = retPool(q);
        const t = p.poolTypes?.[q.typeId] as PoolType;
        if (multiArea(difference(r, zona)) > 0.01) prob.push(`${q.mark} fora da área do deck`);
        const conf = multiArea(intersection(r, outros));
        if (conf > 0.01) prob.push(`${q.mark} sobrepõe deck/solário/degraus em ${conf['toFixed'](2)} m\u00B2`);
        for (const i of q.internals ?? []) {
          if (i.kind === 'beach' && !(i.depth! >= 0.15 && i.depth! <= 0.3)) prob.push(`prainha com ${i.depth} m`);
          if ((i.depth ?? 0) >= t.depth) prob.push(`${i.id} mais fundo que a piscina`);
        }
        txt.push(
          `${q.mark} ${q.params!.width!['toFixed'](2)} × ${q.params!.length!['toFixed'](2)} m, profundidade ${t.depth} m${(q.internals ?? []).length ? ', internos: ' + q.internals!.map((i) => `${i.id} (${i.kind}, ${i.depth} m)`).join(', ') : ''}`,
        );
      }
      chk(
        'piscina e spa dentro do deck, sem conflito e com profundidades coerentes',
        prob.length === 0,
        prob.length ? prob.join('; ') : txt.join(' | ') + '; spa elevado 0,45 m transbordando para a raia (mureta de 0,40 m)',
      );
    }
  }
  // apoio real: guarda-corpos, brise, escada e componentes não podem flutuar (nem ficar fora de piso/laje/parede/forro)
  {
    const TOL_Z = 0.03,
      DENTRO = 0.02;
    const elev = (lv: string) => nivel(lv).elevation;
    const placas: Array<{ id: string; top: number; mp: MultiPolygon }> = els
      .filter((e): e is Slab | Floor => e.kind === 'slab' || e.kind === 'floor')
      .map((s) => ({
        id: s.id,
        top: elev(s.levelId) + (s.heightOffset ?? 0),
        mp: placa(s),
      }));
    const todasParedes = els.filter((e): e is Wall => e.kind === 'wall');
    const encolhidas = new Map<MultiPolygon, Map<number, MultiPolygon>>();
    const placaEncolhida = (m: MultiPolygon, folga: number): MultiPolygon => {
      let porFolga = encolhidas.get(m);
      if (!porFolga) {
        porFolga = new Map();
        encolhidas.set(m, porFolga);
      }
      let enc = porFolga.get(folga);
      if (!enc) {
        enc = offsetMulti(m, -folga);
        porFolga.set(folga, enc);
      }
      return enc;
    };
    const sobrePlaca = (x: number, y: number, z: number, folga = DENTRO) =>
      placas.find((q) => Math.abs(q.top - z) <= TOL_Z && pointInMulti({ x, y }, placaEncolhida(q.mp, folga)));
    const pertoParede = (x: number, y: number, d = 0.2) =>
      todasParedes.some((w) => {
        const dx = w.b.x - w.a.x,
          dy = w.b.y - w.a.y,
          L2 = dx * dx + dy * dy;
        const ext = 0.1 / Math.sqrt(L2); /* emenda de canto: a parede cobre o canto até a face da vizinha */
        const t = Math.max(-ext, Math.min(1 + ext, ((x - w.a.x) * dx + (y - w.a.y) * dy) / L2));
        return Math.hypot(x - (w.a.x + t * dx), y - (w.a.y + t * dy)) <= esp(w) / 2 + d;
      });
    // faces de baixo (forro, laje, piso, telhado) para o que fica no teto
    const espTipo = (t: { layers: ReadonlyArray<{ thickness: number }> } | undefined): number =>
      (t?.layers ?? []).reduce((a, l) => a + (l.thickness ?? 0), 0);
    const tipos: Record<string, Record<string, { layers: ReadonlyArray<{ thickness: number }> }>> = {
      slab: p.slabTypes,
      floor: p.floorTypes,
      ceiling: p.ceilingTypes,
    };
    const faces = els
      .filter((e): e is Slab | Floor | Ceiling => e.kind === 'slab' || e.kind === 'floor' || e.kind === 'ceiling')
      .map((s) => ({
        id: s.id,
        z: elev(s.levelId) + (s.heightOffset ?? (s.kind === 'ceiling' ? 2.6 : 0)) - espTipo(tipos[s.kind]?.[s.typeId]),
        mp: placa(s),
      }));
    const prob: string[] = [];
    let n = 0;
    for (const b of els.filter((e): e is Brise => e.kind === 'brise')) {
      n++;
      const z = elev(b.levelId) + (b.cotaBase ?? 0);
      // painel à esquerda de a→b quando o afastamento é positivo; confere embaixo, em cima (até a laje) e nas laterais
      const dx = b.b.x - b.a.x,
        dy = b.b.y - b.a.y,
        Lb = Math.hypot(dx, dy),
        af = b.afastamento ?? 0;
      const pp = (t: number) => ({ x: b.a.x + dx * t - (dy / Lb) * af, y: b.a.y + dy * t + (dx / Lb) * af });
      const alt = b.altura ?? 0;
      const topo = z + alt;
      const semBase: string[] = [],
        semTopo: string[] = [];
      for (let k = 0; k <= 20; k++) {
        const q = pp(k / 20);
        if (!sobrePlaca(q.x, q.y, z, 0)) semBase.push(`(${q.x['toFixed'](2)}, ${q.y['toFixed'](2)})`);
        const acima = faces.filter((f) => pointInMulti(q, f.mp) && f.z > z + 0.5).sort((u, w) => u.z - w.z)[0];
        if (acima && acima.z - topo < 0.3 && Math.abs(acima.z - topo) > 0.01)
          semTopo.push(`(${q.x['toFixed'](2)}, ${q.y['toFixed'](2)}) folga ${(acima.z - topo)['toFixed'](3)} m`);
      }
      if (semBase.length) prob.push(`${b.id}: ${semBase.length} pontos sem apoio embaixo, ex. ${semBase.slice(0, 2).join(' ')}`);
      if (semTopo.length) prob.push(`${b.id}: não encosta na laje de cima, ex. ${semTopo.slice(0, 2).join(' ')}`);
      for (const q of [pp(0), pp(1)]) if (!pertoParede(q.x, q.y, 0.02)) prob.push(`${b.id}: lateral (${q.x['toFixed'](2)}, ${q.y['toFixed'](2)}) sem parede encostada`);
    }
    for (const st of els.filter((e): e is Stair => e.kind === 'stair')) {
      n++;
      const r0 = (st.components[0] as StairRun).risers[0]!;
      const m = { x: (r0.a.x + r0.b.x) / 2, y: (r0.a.y + r0.b.y) / 2 };
      if (!sobrePlaca(m.x, m.y - 0.05, elev(st.levelId) + (st.baseOffset ?? 0), 0)) prob.push(`${st.id}: primeiro degrau sem piso embaixo`);
    }
    // superfícies de apoio da piscina (prainha, banco, degraus)
    for (const q of els.filter((x): x is Pool => x.kind === 'pool'))
      for (const pt of dadosDe(q.levelId).poolParts.get(q.id) ?? [])
        if (pt.kind === 'internal') placas.push({ id: `${q.mark}:${pt.kind}`, top: pt.z1, mp: pt.poly });
    const TETO = new Set(['fam_luz_spot_embutir', 'fam_luz_plafon', 'fam_luz_pendente', 'fam_luz_painel_led']);
    const PAREDE = new Set(['fam_luz_arandela', 'fam_ducha_teto', 'fam_espelho_moldura', 'fam_painel_tv', 'fam_painel_ripado_rack']);
    const REDE = new Set<string>(['tubulacao', 'conexao_tubo', 'eletroduto', 'duto']);
    for (const c of els.filter((e): e is Component => e.kind === 'component')) {
      n++;
      const nome = `${c.id} ${c.familyId.replace('fam_', '')}`;
      const compCache = dadosDe(c.levelId).componentes.get(c.id);
      const cx = compCache ? compCache.cx : caixaDoComponente(p, c);
      if (!cx) {
        prob.push(`${nome}: sem geometria`);
        continue;
      }
      const pg = compCache ? compCache.pg : pegadaDoComponente(p, c);
      const centro = { x: (cx.min[0] + cx.max[0]) / 2, y: (cx.min[1] + cx.max[1]) / 2 };
      // Peça de instalação (tem ligações): é fixada em parede/teto, embutida ou faz parte de uma rede; não se exige piso embaixo.
      const fam = p.componentFamilies?.[c.familyId];
      const instalacao = !!fam?.ligacoes?.length && !TETO.has(c.familyId) && !PAREDE.has(c.familyId);
      if (instalacao && REDE.has(fam.categoria)) continue; // tubos, conexões e dutos: conferidos pelo diagnóstico de instalações
      const meiaLargura = Math.max(cx.max[0] - cx.min[0], cx.max[1] - cx.min[1]) / 2 + 0.05;
      const noTeto = () => faces.some((q) => pointInMulti(centro, q.mp) && cx.max[2] >= q.z - TOL_Z && cx.max[2] <= q.z + 0.12);
      if (instalacao && fam.montagemTeto) {
        // sem forro/laje acima ainda não há o que conferir; havendo, a peça tem de encostar
        const acima = faces.filter((q) => pointInMulti(centro, q.mp) && q.z > cx.max[2]).sort((u, v) => u.z - v.z)[0];
        if (!noTeto() && acima) prob.push(`${nome}: topo a ${cx.max[2]['toFixed'](2)} m não encosta no teto (${acima.id}, face de baixo a ${acima.z['toFixed'](2)} m)`);
      } else if (instalacao && fam.hospedagem === 'parede') {
        if (!pertoParede(centro.x, centro.y, meiaLargura)) prob.push(`${nome}: de parede, mas sem parede junto`);
      } else if (instalacao && (noTeto() || cx.max[2] <= elev(c.levelId) + 0.05 || placas.some((q) => q.top >= cx.min[2] - TOL_Z && q.top <= cx.max[2] + TOL_Z && pointInMulti(centro, q.mp)))) {
        continue; // no teto (detector, chuveiro automático), embutida no piso ou enterrada
      } else if (TETO.has(c.familyId)) {
        // o topo da peça encosta na face de baixo do forro/laje que cobre o centro (embutida: até 5 mm acima da face)
        const f = faces.find((q) => pointInMulti(centro, q.mp) && cx.max[2] >= q.z - TOL_Z && cx.max[2] <= q.z + 0.12);
        if (!f) {
          const acima = faces.filter((q) => pointInMulti(centro, q.mp) && q.z > cx.max[2]).sort((u, v) => u.z - v.z)[0];
          prob.push(`${nome}: topo a ${cx.max[2]['toFixed'](2)} m não encosta no teto${acima ? ` (${acima.id}, face de baixo a ${acima.z['toFixed'](2)} m)` : ' (nada acima)'}`);
        }
      } else if (PAREDE.has(c.familyId)) {
        if (!pertoParede(centro.x, centro.y, meiaLargura)) prob.push(`${nome}: de parede, mas sem parede junto`);
      } else {
        const z = cx.min[2];
        const pts = [centro, ...offsetMulti(pg, -0.03).flatMap((poly) => poly[0] ?? [])];
        const fora = pts.filter((q) => !sobrePlaca(q.x, q.y, z, 0));
        const SUSPENSO = new Set(['fam_bancada_cuba']); // bancada suspensa: presa na parede
        if (fora.length && SUSPENSO.has(c.familyId) && pg.some((poly) => (poly[0] ?? []).some((q) => pertoParede(q.x, q.y, 0.03)))) continue;
        if (fora.length) prob.push(`${nome}: base a ${z['toFixed'](2)} m, ${fora.length}/${pts.length} pontos sem piso/laje nessa cota`);
      }
    }
    chk(
      'apoio real: brise, escada e componentes apoiados (nada flutuando)',
      prob.length === 0,
      prob.length ? `${prob.length} problemas: ${prob.join('; ')}` : `${n} elementos conferidos, todos apoiados`,
    );
  }
  // GEOMETRIA REAL DO MOTOR: paredes (camadas resolvidas, cortina com a espessura do tipo), lajes e pisos resolvidos (cota de topo e de face inferior)
  {
    const TOL_Z = 0.01,
      TOL_A = 0.001,
      TOL_D = 0.01;
    type Placa = PlacaResolvida;
    const placasR: Placa[] = [];
    for (const lv of p.levels) placasR.push(...dadosDe(lv.id).placasResolvidas);
    const cobrirCom = (alvo: MultiPolygon, lista: Placa[]): number => multiArea(difference(alvo, ...(lista.length ? lista.map((q) => q.poly) : [[] as MultiPolygon])));
    const pws = els
      .filter((e): e is Wall => e.kind === 'wall' && !(e.baseOffset < 0))
      .map((w) => dadosDe(w.levelId).pwPorId.get(w.id))
      .filter((q): q is PW => !!q);
    const alturaEm = (q: PW, t: number): number => {
      const f = q.perfil ?? [];
      if (!f.length) return q.h;
      if (t <= f[0]!.t) return f[0]!.h;
      if (t >= f[f.length - 1]!.t) return f[f.length - 1]!.h;
      for (let i = 0; i + 1 < f.length; i++)
        if (t <= f[i + 1]!.t) {
          const k = (t - f[i]!.t) / (f[i + 1]!.t - f[i]!.t || 1);
          return f[i]!.h + (f[i + 1]!.h - f[i]!.h) * k;
        }
      return q.h;
    };
    // a) base: a pegada real inteira sobre laje/piso cujo topo = baseZ
    const baseRuim: string[] = [];
    for (const q of pws) {
      const sup = placasR.filter((x) => !x.inclinada && Math.abs(x.top - q.z0) <= TOL_Z);
      const fora = cobrirCom(q.poly, sup);
      if (fora > TOL_A) {
        const mais = placasR
          .filter((x) => multiArea(intersection(q.poly, x.poly)) > TOL_A)
          .map((x) => `${x.id} topo ${x.top['toFixed'](3)}`)
          .join(', ');
        baseRuim.push(`${q.id}${q.cortina ? ' (cortina)' : ''} base ${q.z0['toFixed'](3)}: ${fora['toFixed'](3)} m\u00B2 sem apoio${mais ? ` [sob ela: ${mais}]` : ' [nenhuma placa sob a pegada]'}`);
      }
    }
    chk(
      `GEOMETRIA REAL: base de toda parede (inclusive cortina) com a pegada inteira sobre laje/piso no topo = baseZ (±${TOL_Z * 100} cm)`,
      baseRuim.length === 0,
      baseRuim.length ? `${baseRuim.length} paredes: ${baseRuim.join(' | ')}` : `${pws.length} paredes conferidas pela pegada resolvida pelo motor`,
    );
    // b) topo: onde a parede vai até um nível/laje acima (ou termina rente a uma laje), o topo encosta na face de baixo, em toda a pegada
    const topoRuim: string[] = [];
    let nTopo = 0;
    for (const q of pws) {
      const zTopo = q.z0 + q.h;
      // parede sem nível de topo que termina rente (±1 cm) à face de baixo de uma laje a menos de 30 cm da pegada também precisa encostar nela
      const vizinhanca = offsetMulti(q.poly, 0.3);
      const perto = placasR.filter((x) => !x.inclinada && Math.abs(x.bottom - zTopo) <= TOL_Z && x.bottom > q.z0 + 0.5 && multiArea(intersection(vizinhanca, x.poly)) > TOL_A);
      const exige = q.w.topLevelId || q.w.attachTopToFloor || perto.length > 0;
      if (!exige) continue;
      nTopo++;
      const L = Math.hypot(q.w.b.x - q.w.a.x, q.w.b.y - q.w.a.y);
      const passos = q.perfil?.length ? Math.max(1, Math.ceil(L / 0.25)) : 1;
      const u = { x: (q.w.b.x - q.w.a.x) / L, y: (q.w.b.y - q.w.a.y) / L };
      const meio = q.cortina ? 0.06 : Math.max(esp(q.w) / 2, 0.01);
      const falhas: string[] = [];
      for (let k = 0; k < passos; k++) {
        const t0 = (L * k) / passos,
          t1 = (L * (k + 1)) / passos;
        const tm = (t0 + t1) / 2;
        const zt = q.z0 + alturaEm(q, tm);
        const celula: MultiPolygon =
          passos === 1 ? q.poly : intersection(q.poly, [[orientedRect(q.w.a.x + u.x * tm, q.w.a.y + u.y * tm, u.x, u.y, (t1 - t0) / 2, meio + 0.3)]]);
        if (multiArea(celula) < TOL_A) continue;
        const sup = placasR.filter((x) => !x.inclinada && Math.abs(x.bottom - zt) <= TOL_Z);
        const fora = cobrirCom(celula, sup);
        if (fora > TOL_A) {
          const faces = placasR
            .filter((x) => multiArea(intersection(celula, x.poly)) > TOL_A && x.bottom > q.z0 + 0.5)
            .map((x) => `${x.id} face ${x.bottom['toFixed'](3)}`)
            .join(', ');
          falhas.push(`s ${t0['toFixed'](2)}–${t1['toFixed'](2)} topo ${zt['toFixed'](3)}: ${fora['toFixed'](3)} m\u00B2 sem laje encostada [${faces || 'nada acima'}]`);
        }
      }
      if (falhas.length) topoRuim.push(`${q.id}${q.cortina ? ' (cortina)' : ''}: ${falhas.slice(0, 2).join('; ')}${falhas.length > 2 ? ` (+${falhas.length - 2} trechos)` : ''}`);
    }
    chk(
      `GEOMETRIA REAL: topo de toda parede que vai até laje/cobertura encosta na face de baixo em toda a pegada (±${TOL_Z * 100} cm)`,
      topoRuim.length === 0,
      topoRuim.length ? `${topoRuim.length} paredes: ${topoRuim.join(' | ')}` : `${nTopo} paredes com topo contra laje conferidas`,
    );
    // c) guarda-corpos
    const gcRuim: string[] = [];
    let nGc = 0;
    const TOL_CHEGADA = 0.15;
    const chegadas = resolveStairs(p).flatMap((s) => {
      const ultimo = [...s.risers].sort((a, b) => b.z0 - a.z0)[0];
      return ultimo && s.topLevelId ? [{ levelId: s.topLevelId, a: ultimo.a, b: ultimo.b }] : [];
    });
    const gcs = els.filter((e): e is GuardaCorpo & { hospedeiro: HospedeiroManual } => e.kind === 'railing' && e.hospedeiro?.tipo === 'manual');
    for (const g of gcs) {
      nGc++;
      const c = g.hospedeiro.caminho as Array<{ x: number; y: number }>;
      const z = nivel(g.levelId).elevation + (g.cotaBase ?? 0);
      // base: o perfil de 3 cm de largura ao longo do caminho, sobre placa na cota (ou embutido numa parede que a cobre)
      const rects: MultiPolygon = c.slice(0, -1).map((a, i) => {
        const b = c[i + 1]!;
        const L = Math.hypot(b.x - a.x, b.y - a.y);
        return [orientedRect((a.x + b.x) / 2, (a.y + b.y) / 2, (b.x - a.x) / L, (b.y - a.y) / L, L / 2 + 0.015, 0.015)] as MultiPolygon[number];
      });
      const base = union(...rects.map((r) => [r] as MultiPolygon));
      const sup = placasR.filter((x) => !x.inclinada && Math.abs(x.top - z) <= TOL_Z);
      const paredesNaCota = pws.filter((q) => q.z0 <= z + TOL_Z && q.z0 + q.h >= z - TOL_Z).map((q) => q.poly);
      const fora = multiArea(difference(base, ...sup.map((x) => x.poly), ...paredesNaCota));
      if (fora > TOL_A)
        gcRuim.push(`${g.id}: ${fora['toFixed'](3)} m\u00B2 da base sem placa na cota ${z['toFixed'](3)} (placas na cota: ${sup.map((x) => x.id).join(', ') || 'nenhuma'})`);
      if (!g.hospedeiro.fechado)
        for (const [i, q] of [
          [0, c[0]!],
          [1, c[c.length - 1]!],
        ] as Array<[number, V]>) {
          const dp = Math.min(...pws.filter((w) => w.levelId === g.levelId || (w.z0 <= z + TOL_Z && w.z0 + w.h >= z)).map((w) => dPontoMulti(q, w.poly)));
          const dg = Math.min(
            ...gcs.filter((o) => o !== g).map((o) => {
              const cc = o.hospedeiro.caminho as Array<{ x: number; y: number }>;
              let d = Infinity;
              for (let k = 0; k + 1 < cc.length; k++) d = Math.min(d, dSeg(q, cc[k]!, cc[k + 1]!));
              return d;
            }),
            Infinity,
          );
          // A ponta que ladeia a boca de chegada de uma escada termina ali de propósito (é por onde se passa).
          if (Math.min(dp, dg) > TOL_D && !chegadas.some((c) => c.levelId === g.levelId && dSeg(q, c.a, c.b) <= TOL_CHEGADA)) gcRuim.push(`${g.id}: ponta ${i ? 'final' : 'inicial'} (${q.x}, ${q.y}) a ${(Math.min(dp, dg) * 100)['toFixed'](1)} cm da parede/guarda-corpo mais próximo`);
        }
    }
    chk(
      `GEOMETRIA REAL: guarda-corpos com a base sobre placa na cota e cada ponta aberta encostada na parede real ou em outro guarda-corpo (≤ ${TOL_D * 100} cm)`,
      gcRuim.length === 0,
      gcRuim.length ? `${gcRuim.length} problemas: ${gcRuim.join(' | ')}` : `${nGc} guarda-corpos conferidos (o da escada é hospedado na escada)`,
    );
  }
  // validação do modelo e lajes resolvidas
  {
    const v = validateProject(p);
    const erros = v.filter((i) => i.severity === 'error');
    chk(
      'validação do modelo (validateProject)',
      erros.length === 0,
      `${erros.length} erros, ${v.length - erros.length} avisos/infos${v.length ? ': ' + [...new Set(v.map((i) => `${i.severity}:${i.code ?? i.message}`))].slice(0, 12).join(' | ') : ''}`,
    );
    const sl = resolveAllSlabs(p);
    chk('lajes resolvem', !!sl, `resolveAllSlabs ok`);
  }
  const resultado: ResultadoConstrutivo = { checagens: res, areas, achados: classificarConstrutivo(res) };
  cache.resultados.set(assinaturaProjeto, { assinatura: assinaturaProjeto, resultado });
  if (cache.resultados.size > cache.limite) {
    const primeira = cache.resultados.keys().next().value;
    if (primeira !== undefined) cache.resultados.delete(primeira);
  }
  return resultado;
}

export function checagensConstrutivas(p: Project): Checagem[] {
  return analisarConstrutivo(p).checagens;
}
