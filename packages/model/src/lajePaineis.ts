/* eslint-disable max-lines -- divisão de laje, encontros de vigas de borda e classificação de apoios no mesmo módulo puro. */
/**
 * Divisão de uma laje (contorno livre + furos) em painéis pelas vigas do nível.
 *
 * Módulo puro: só calcula e devolve dados; não altera o projeto nem cria elementos. A regra de apoio é única:
 * - viga com laje dos dois lados: cada painel termina no EIXO real da seção (respeitando `justify`);
 * - viga de borda com laje de um lado só: o painel termina na FACE DE FORA da viga (o contorno encosta nela);
 * - contorno que passa além da viga de borda por mais de meia largura: divide no eixo e a sobra é um painel em
 *   balanço, com as bordas livres identificadas.
 * Furos caem no painel que os contém (ou são repartidos pela viga que os corta). Sem cálculo estrutural.
 */
import {
  boxOf,
  difference,
  intersectLines,
  multiArea,
  pointInPolygon,
  pointInRing,
  ringArea,
  union,
  type MultiPolygon,
  type Vec2,
} from '@hestia/geom';
import { beamAxisPolyline, beamStripPolygon, type Beam } from './beam.ts';
import {
  anelParaMulti,
  classificarApoio,
  copiarAnel,
  distPontoPolilinha,
  limparAnel,
  normalizarPoligono,
  pontoDentro,
  pontoMaisProximoContorno,
  pontoMaisProximoPolilinha,
  poligonoBruto,
  simplificarAnelComApoios,
} from './lajePaineisGeometria.ts';
import { facesPlanas } from './lajePaineisMalha.ts';
import {
  classificarViga,
  estaPertoDeContorno,
  motivoAlturaOk,
  pontoViga,
  vigaInfo,
  type VigaInfo,
} from './lajePaineisVigas.ts';
import { levelElevation } from './queries.ts';
import { slabTypeThickness } from './slab.ts';
import type { ApoioBordaLaje, Id, Project, Slab, TipoApoioBordaLaje } from './types.ts';

export type MotivoVigaIgnoradaLaje = 'altura' | 'extremidade-livre' | 'fora-do-contorno' | 'muito-curta';

export interface VigaIgnoradaLaje {
  id: Id;
  vigaId: Id;
  motivo: MotivoVigaIgnoradaLaje;
}

export interface PainelLajeCalculado {
  boundary: Vec2[];
  holes: Vec2[][];
  area: number;
  /** Marca sugerida em ordem de leitura: L1, L2, ... */
  marca: string;
  ordemLeitura: number;
  grupoLancamento?: string;
  apoiosBorda: ApoioBordaLaje[];
  balanco?: boolean;
}

export interface ResultadoPaineisLaje {
  paineis: PainelLajeCalculado[];
  ignoradas: VigaIgnoradaLaje[];
}

export interface OpcoesPaineisLaje {
  /** Padrão verdadeiro. Falso devolve uma única laje inteira, sem dividir. */
  dividir?: boolean;
  /** Identificador do grupo de lançamento gravado nos painéis (opcional). */
  grupoLancamento?: string;
}

export interface EntradaPaineisLaje extends OpcoesPaineisLaje {
  boundary: Vec2[];
  holes?: Vec2[][];
  typeId: Id;
  levelId: Id;
  heightOffset?: number;
  /** Vigas a considerar; ausente usa todas as vigas do projeto. */
  vigas?: readonly Beam[];
  /** Grupo do próprio painel sendo redivisórios: seus painéis ativos não contam como lajes vizinhas. */
  ignorarGrupoVizinho?: string;
}

let calculosPaineis = 0;

/** Contador de diagnóstico: quantas vezes a conta de divisão foi executada (não é cache nem resultado). */
export function estatisticasPaineisLaje(): { calculos: number } {
  return { calculos: calculosPaineis };
}

/** Zera o contador de diagnóstico dos testes de fluidez. */
export function zerarEstatisticasPaineisLaje(): void {
  calculosPaineis = 0;
}

function painelUnico(
  boundary: readonly Vec2[],
  holes: readonly (readonly Vec2[])[],
  grupo: string | undefined,
  tipoApoio?: TipoApoioBordaLaje,
  ignoradas: VigaIgnoradaLaje[] = [],
): ResultadoPaineisLaje {
  const b = copiarAnel(boundary);
  const apoios: ApoioBordaLaje[] = b.map((_, i) => ({ borda: i, tipo: tipoApoio ?? 'livre' }));
  return {
    paineis: [
      {
        boundary: b,
        holes: holes.map(copiarAnel),
        area: multiArea([poligonoBruto(b, holes)]),
        marca: 'L1',
        ordemLeitura: 1,
        ...(grupo !== undefined ? { grupoLancamento: grupo } : {}),
        apoiosBorda: apoios,
      },
    ],
    ignoradas,
  };
}


/** Compara dois anéis fechados como o mesmo contorno (aceita sentido e ponto inicial diferentes). */
function mesmoAnel(a: readonly Vec2[], b: readonly Vec2[], tol = 1e-6): boolean {
  const n = a.length;
  if (b.length !== n) return false;
  for (const sentido of [1, -1]) {
    for (let off = 0; off < n; off++) {
      let ok = true;
      for (let i = 0; i < n; i++) {
        const j = (((sentido * i + off) % n) + n) % n;
        const p = a[i]!;
        const q = b[j]!;
        if (Math.abs(p.x - q.x) > tol || Math.abs(p.y - q.y) > tol) {
          ok = false;
          break;
        }
      }
      if (ok) return true;
    }
  }
  return false;
}

function distPontoSegmentoLocal(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function distEntreSegmentos(a0: Vec2, a1: Vec2, b0: Vec2, b1: Vec2): number {
  return Math.min(
    distPontoSegmentoLocal(a0, b0, b1),
    distPontoSegmentoLocal(a1, b0, b1),
    distPontoSegmentoLocal(b0, a0, a1),
    distPontoSegmentoLocal(b1, a0, a1),
  );
}

interface ExtensaoFaceViga {
  inicio?: Vec2;
  fim?: Vec2;
}

/**
 * Resolve os encontros entre vigas de borda: o paralelogramo que fecha o dente no canto (limitado pelas faces
 * de fora) e a extensão da face de fora até a esquadria, para reconhecer esses trechos como apoio de face.
 */
function encontrarCantosVigasBorda(vigas: ReadonlyArray<{ info: VigaInfo; lado: 'esq' | 'dir' }>): {
  preenchimentos: Vec2[][];
  extensoes: Map<Id, ExtensaoFaceViga>;
} {
  const preenchimentos: Vec2[][] = [];
  const extensoes = new Map<Id, ExtensaoFaceViga>();
  const retas = vigas.filter((v) => !v.info.beam.sag);
  const pontoFace = (info: VigaInfo, dir: Vec2, s: number): Vec2 => ({
    x: info.beam.a.x + (-dir.y) * s,
    y: info.beam.a.y + dir.x * s,
  });
  for (let i = 0; i < retas.length; i++) {
    const a = retas[i]!.info;
    const dirA = { x: a.beam.b.x - a.beam.a.x, y: a.beam.b.y - a.beam.a.y };
    const lenA = Math.hypot(dirA.x, dirA.y);
    if (lenA < 1e-9) continue;
    dirA.x /= lenA;
    dirA.y /= lenA;
    for (let j = i + 1; j < retas.length; j++) {
      const b = retas[j]!.info;
      const dirB = { x: b.beam.b.x - b.beam.a.x, y: b.beam.b.y - b.beam.a.y };
      const lenB = Math.hypot(dirB.x, dirB.y);
      if (lenB < 1e-9) continue;
      dirB.x /= lenB;
      dirB.y /= lenB;
      if (Math.abs(dirA.x * dirB.y - dirA.y * dirB.x) < 0.15) continue;
      const perto = distEntreSegmentos(a.beam.a, a.beam.b, b.beam.a, b.beam.b);
      if (perto > Math.max(a.halfWidth, b.halfWidth) + 0.06) continue;

      const pts: Vec2[] = [];
      for (const sa of [a.o1, a.o2]) {
        const pA = pontoFace(a, dirA, sa);
        for (const sb of [b.o1, b.o2]) {
          const pB = pontoFace(b, dirB, sb);
          const hit = intersectLines(pA, dirA, pB, dirB);
          if (hit) pts.push(hit.point);
        }
      }
      if (pts.length >= 3) {
        if (pts.length > 1) {
          const primeiro = pts[0]!;
          const ultimo = pts[pts.length - 1]!;
          const duplicado = pts
            .slice(0, -1)
            .some((q) => Math.hypot(q.x - primeiro.x, q.y - primeiro.y) < 1e-8 && Math.hypot(ultimo.x - primeiro.x, ultimo.y - primeiro.y) < 1e-8);
          if (duplicado) pts.pop();
        }
        if (pts.length >= 3) {
          const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length;
          const cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
          pts.sort((p, q) => Math.atan2(p.y - cy, p.x - cx) - Math.atan2(q.y - cy, q.x - cx));
          preenchimentos.push(pts);
        }
      }

      const saOut = retas[i]!.lado === 'esq' ? a.o2 : a.o1;
      const sbOut = retas[j]!.lado === 'esq' ? b.o2 : b.o1;
      const miter = intersectLines(pontoFace(a, dirA, saOut), dirA, pontoFace(b, dirB, sbOut), dirB);
      if (!miter) continue;
      const estender = (info: VigaInfo, dir: Vec2, outroA: Vec2, outroB: Vec2, comp: number): void => {
        const dInicio = distPontoSegmentoLocal(info.beam.a, outroA, outroB);
        const dFim = distPontoSegmentoLocal(info.beam.b, outroA, outroB);
        const inicio = dInicio <= dFim;
        const proj = ((miter.point.x - info.beam.a.x) * dir.x + (miter.point.y - info.beam.a.y) * dir.y) / comp;
        if (inicio && proj < -1e-7) {
          const atual = extensoes.get(info.beam.id) ?? {};
          atual.inicio = miter.point;
          extensoes.set(info.beam.id, atual);
        } else if (!inicio && proj > 1 + 1e-7) {
          const atual = extensoes.get(info.beam.id) ?? {};
          atual.fim = miter.point;
          extensoes.set(info.beam.id, atual);
        }
      };
      estender(a, dirA, b.beam.a, b.beam.b, a.comp);
      estender(b, dirB, a.beam.a, a.beam.b, b.comp);
    }
  }
  return { preenchimentos, extensoes };
}

function recortarSegmentoCaixaLocal(a: Vec2, b: Vec2, caixa: { minX: number; minY: number; maxX: number; maxY: number }): { a: Vec2; b: Vec2 } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - caixa.minX, caixa.maxX - a.x, a.y - caixa.minY, caixa.maxY - a.y];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    const pi = p[i]!;
    const qi = q[i]!;
    if (Math.abs(pi) < 1e-12) {
      if (qi < -1e-9) return null;
      continue;
    }
    const r = qi / pi;
    if (pi < 0) {
      if (r > t1) return null;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return null;
      if (r < t1) t1 = r;
    }
  }
  if (t1 - t0 < 1e-9) return null;
  return {
    a: { x: a.x + dx * t0, y: a.y + dy * t0 },
    b: { x: a.x + dx * t1, y: a.y + dy * t1 },
  };
}

function polilinhaSobreContorno(pts: readonly Vec2[], rings: readonly (readonly Vec2[])[], tol = 1e-4): boolean {
  if (pts.length < 2) return false;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
      if (pontoMaisProximoContorno(p, rings).d > tol) return false;
    }
  }
  return true;
}

/**
 * Calcula os painéis de uma laje livre (contorno + furos) cortada pelas vigas elegíveis do projeto.
 * Devolve os painéis em ordem de leitura (marca L1, L2, ...) e as vigas ignoradas com o motivo.
 */
export function dividirLajePorVigas(p: Project, entrada: EntradaPaineisLaje): ResultadoPaineisLaje {
  calculosPaineis += 1;
  if (entrada.boundary.length < 3) throw new Error('O contorno da laje precisa de ao menos 3 pontos.');
  if (entrada.holes?.some((h) => h.length < 3)) throw new Error('O contorno da laje precisa de ao menos 3 pontos.');
  const holes = entrada.holes ?? [];
  const grupo = entrada.grupoLancamento;
  if (entrada.dividir === false) return painelUnico(entrada.boundary, holes, grupo);

  const slabTipo = p.slabTypes?.[entrada.typeId];
  const espessura = slabTipo ? slabTypeThickness(slabTipo) : 0;
  const topo = levelElevation(p, entrada.levelId) + (entrada.heightOffset ?? 0);
  const fundo = topo - espessura;

  const todas = entrada.vigas ?? (Object.values(p.elements).filter((e): e is Beam => e?.kind === 'beam'));
  const ignoradas: VigaIgnoradaLaje[] = [];
  const elegiveis: VigaInfo[] = [];
  for (const b of todas) {
    if (!motivoAlturaOk(p, b, topo, fundo)) {
      ignoradas.push({ id: b.id, vigaId: b.id, motivo: 'altura' });
      continue;
    }
    const info = vigaInfo(b, p);
    if (info.comp < 1e-3) {
      ignoradas.push({ id: b.id, vigaId: b.id, motivo: 'muito-curta' });
      continue;
    }
    elegiveis.push(info);
  }
  if (elegiveis.length === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  const bruto = poligonoBruto(entrada.boundary, holes);
  const ringsOriginais: Vec2[][] = [entrada.boundary, ...holes];
  const P0: MultiPolygon = [normalizarPoligono(entrada.boundary, holes)];

  // Lajes vizinhas do mesmo nível: evitam que uma viga compartilhada vire borda (face) ao dividir um painel já pronto,
  // e impedem que a faixa de borda avance sobre o painel vizinho. Fora da caixa próxima nem entram na conta.
  const caixa0 = boxOf(entrada.boundary);
  const vizinhas: MultiPolygon = [];
  for (const e of Object.values(p.elements)) {
    if (!e || e.kind !== 'slab' || e.levelId !== entrada.levelId) continue;
    if (mesmoAnel(e.boundary, entrada.boundary)) continue;
    if (entrada.ignorarGrupoVizinho !== undefined && e.grupoLancamento === entrada.ignorarGrupoVizinho) continue;
    const cb = boxOf(e.boundary);
    if (cb.maxX < caixa0.minX - 0.05 || cb.minX > caixa0.maxX + 0.05 || cb.maxY < caixa0.minY - 0.05 || cb.minY > caixa0.maxY + 0.05) continue;
    vizinhas.push(normalizarPoligono(e.boundary, e.holes));
  }
  const vizMulti: MultiPolygon | undefined = vizinhas.length > 0 ? vizinhas : undefined;

  // Viga que morre no meio do vão não divide: extremidade estritamente dentro do contorno e sem tocar contorno/outra viga.
  const ativas = new Set<VigaInfo>(elegiveis);
  let removeu = true;
  while (removeu) {
    removeu = false;
    for (const info of ativas) {
      let solta = false;
      for (const pt of [pontoViga(info, 0, info.sMid), pontoViga(info, info.comp, info.sMid)]) {
        if (!pointInPolygon(pt, bruto)) continue;
        if (estaPertoDeContorno(pt, ringsOriginais, Math.max(0.03, info.halfWidth + 0.03))) continue;
        let conectada = false;
        for (const outra of ativas) {
          if (outra === info) continue;
          if (distPontoPolilinha(pt, outra.eixo) <= outra.halfWidth + 0.05) {
            conectada = true;
            break;
          }
        }
        if (!conectada) {
          solta = true;
          break;
        }
      }
      if (solta) {
        ativas.delete(info);
        ignoradas.push({ id: info.beam.id, vigaId: info.beam.id, motivo: 'extremidade-livre' });
        removeu = true;
        break;
      }
    }
  }
  if (ativas.size === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  const cortar: VigaInfo[] = [];
  const encostar: Array<{ info: VigaInfo; lado: 'esq' | 'dir' }> = [];
  for (const info of ativas) {
    const classe = classificarViga(info, P0, vizMulti);
    if (classe.tipo === 'fora') {
      ignoradas.push({ id: info.beam.id, vigaId: info.beam.id, motivo: 'fora-do-contorno' });
    } else if (classe.tipo === 'cortar') {
      cortar.push(info);
    } else {
      encostar.push({ info, lado: classe.lado });
    }
  }
  if (cortar.length === 0 && encostar.length === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  // Preparo do contorno: vigas de borda encostam o contorno na face de fora; sobra estreita (< meia largura) é aparada.
  let Pmulti: MultiPolygon = [normalizarPoligono(entrada.boundary, holes)];
  let extensoesFaces = new Map<Id, ExtensaoFaceViga>();
  if (encostar.length > 0) {
    const tiras: MultiPolygon[] = [];
    const faixas: MultiPolygon[] = [];
    const cantos = encontrarCantosVigasBorda(encostar);
    extensoesFaces = cantos.extensoes;
    for (const pts of cantos.preenchimentos) tiras.push(anelParaMulti(pts));
    const caixa = boxOf(entrada.boundary);
    for (const { info, lado } of encostar) {
      const recorte = info.beam.sag ? null : recortarSegmentoCaixaLocal(info.beam.a, info.beam.b, caixa);
      const vigaFaixa = recorte ? { ...info.beam, a: recorte.a, b: recorte.b } : info.beam;
      const strip = beamStripPolygon(vigaFaixa, info.o1, info.o2);
      tiras.push(anelParaMulti(strip));
      if (lado === 'esq') {
        const band = beamStripPolygon(info.beam, info.o2, info.o2 + info.halfWidth + 1e-5);
        faixas.push(anelParaMulti(band));
      } else {
        const band = beamStripPolygon(info.beam, info.o1 - info.halfWidth - 1e-5, info.o1);
        faixas.push(anelParaMulti(band));
      }
    }
    // Apara primeiro a sobra do contorno original além da face de fora; só depois soma as faixas das vigas
    // (a ordem inversa cortava a faixa da viga vizinha no canto que entra do contorno em L).
    if (faixas.length > 0) Pmulti = difference(Pmulti, ...faixas);
    if (tiras.length > 0) Pmulti = union(Pmulti, ...tiras);
    if (vizMulti) Pmulti = difference(Pmulti, vizMulti);
  }

  // Eixos reais das vigas que dividem; pontas encostam no contorno ou na viga vizinha.
  const polilinhas = cortar.map((info) => info.eixo.map((q) => ({ x: q.x, y: q.y })));
  const contornoRings: Vec2[][] = Pmulti.flatMap((pl) => pl);
  const maiorMeiaLargura = cortar.reduce((m, info) => Math.max(m, info.halfWidth), 0);
  for (let i = 0; i < polilinhas.length; i++) {
    const pl = polilinhas[i]!;
    if (pl.length < 2) continue;
    const info = cortar[i]!;
    const tol = Math.max(0.15, info.halfWidth + 0.1, maiorMeiaLargura + 0.05);
    for (const extremidade of [0, pl.length - 1]) {
      const pt = pl[extremidade]!;
      let melhor = { pt, d: Infinity };
      const noContorno = pontoMaisProximoContorno(pt, contornoRings);
      if (noContorno.d < melhor.d) melhor = noContorno;
      for (let j = 0; j < polilinhas.length; j++) {
        if (j === i) continue;
        const outra = pontoMaisProximoPolilinha(pt, polilinhas[j]!);
        if (outra.d < melhor.d) melhor = outra;
      }
      if (melhor.d <= tol) pl[extremidade] = melhor.pt;
    }
  }
  const azuis = cortar.map((info, i) => ({ vigaId: info.beam.id, pts: polilinhas[i]! }));

  // Os eixos das vigas entram no grafo já com as pontas ajustadas. Eixo que coincide com uma borda já existente
  // (painel já dividido) não divide de novo nem cria vértices extras na aresta.
  const eixosGrafo = polilinhas.filter((pl) => !polilinhaSobreContorno(pl, contornoRings));
  const faces = facesPlanas(contornoRings, eixosGrafo);

  // Furos que não foram tocados por vigas ficam pendurados no painel que os contém.
  const furosBase: Vec2[][] = Pmulti.flatMap((pl) => pl.slice(1));
  const paineisCrus: Array<{ ring: Vec2[]; holes: Vec2[][] }> = [];
  for (const face of faces) {
    const ring = limparAnel(face);
    if (ring.length < 3 || ringArea(ring) <= 1e-8) continue;
    // Amostra à esquerda da aresta (o sentido do percurso mantém a face à esquerda).
    let dentro = false;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy);
      if (l < 1e-8) continue;
      const delta = Math.min(1e-5, l * 0.05);
      const amostra = { x: (a.x + b.x) / 2 - (dy / l) * delta, y: (a.y + b.y) / 2 + (dx / l) * delta };
      if (pontoDentro(Pmulti, amostra)) {
        dentro = true;
        break;
      }
    }
    if (!dentro) continue;
    const holes: Vec2[][] = [];
    for (const furo of furosBase) {
      if (furo.length < 3) continue;
      let todosDentro = true;
      for (const q of furo) {
        if (!pointInRing(q, ring)) {
          todosDentro = false;
          break;
        }
      }
      if (todosDentro) holes.push(copiarAnel(furo));
    }
    paineisCrus.push({ ring, holes });
  }
  if (paineisCrus.length === 0) return painelUnico(entrada.boundary, holes, grupo, undefined, ignoradas);

  const facesVigas = encostar.map(({ info, lado }) => {
    const pts = beamAxisPolyline(info.beam, lado === 'esq' ? info.o2 : info.o1, 0.005).map((q) => ({ x: q.x, y: q.y }));
    const ext = extensoesFaces.get(info.beam.id);
    if (ext?.inicio) pts.unshift(ext.inicio);
    if (ext?.fim) pts.push(ext.fim);
    return { vigaId: info.beam.id, pts };
  });

  const paineis: Array<Omit<PainelLajeCalculado, 'marca' | 'ordemLeitura'>> = paineisCrus.map(({ ring, holes: furos }) => {
    const rawApoios: ApoioBordaLaje[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      rawApoios.push(classificarApoio(a, b, azuis, facesVigas));
    }
    const { boundary, apoiosBorda } = simplificarAnelComApoios(ring, rawApoios);
    const poligono = poligonoBruto(boundary, furos);
    const area = multiArea([poligono]);
    const idsEixo = new Set(apoiosBorda.filter((x) => x.tipo === 'eixo' && x.vigaId).map((x) => x.vigaId));
    const temFace = apoiosBorda.some((x) => x.tipo === 'face');
    const temLivre = apoiosBorda.some((x) => x.tipo === 'livre');
    const balanco = !temFace && temLivre && idsEixo.size >= 1 && apoiosBorda.length > 1;
    return {
      boundary,
      holes: furos.map(copiarAnel),
      area,
      ...(grupo !== undefined ? { grupoLancamento: grupo } : {}),
      apoiosBorda,
      ...(balanco ? { balanco: true } : {}),
    };
  });

  // Ordem de leitura: linhas de cima para baixo, depois da esquerda para a direita.
  const infos = paineis.map((p) => {
    const b = boxOf(p.boundary);
    return { p, cx: (b.minX + b.maxX) / 2, cy: (b.minY + b.maxY) / 2, h: b.maxY - b.minY };
  });
  infos.sort((a, b) => {
    const tol = Math.min(a.h, b.h) * 0.4;
    if (Math.abs(a.cy - b.cy) > tol) return b.cy - a.cy;
    return a.cx - b.cx;
  });
  const resultado = infos.map(({ p }, i) => ({
    ...p,
    marca: `L${i + 1}`,
    ordemLeitura: i + 1,
  }));
  return { paineis: resultado, ignoradas };
}

/** Atalho para uma laje existente: mesma conta do contorno livre, com os furos e a espessura do tipo. */
export function dividirLajeExistente(
  p: Project,
  slab: Pick<Slab, 'boundary' | 'holes' | 'typeId' | 'levelId' | 'heightOffset'>,
  opcoes: OpcoesPaineisLaje = {},
): ResultadoPaineisLaje {
  return dividirLajePorVigas(p, {
    boundary: slab.boundary,
    holes: slab.holes,
    typeId: slab.typeId,
    levelId: slab.levelId,
    heightOffset: slab.heightOffset,
    ...opcoes,
  });
}

export const calcularPaineisLaje = dividirLajePorVigas;
export const paineisDaLaje = dividirLajePorVigas;
