import type { Vec2 } from '@hestia/geom';
import {
  dimensionLeaderBandMm,
  dimensionSettingsOf,
  dimensionStyleFor,
  dimensionFormatStyle,
  formatDimension,
  isWall,
  unitsOf,
  type Dimension,
  type DimensionElementRef,
  type DimensionRef,
  type Id,
  type Opening,
  type OpeningDimRef,
  type Project,
  type Wall,
  type WallDimRef,
} from '@hestia/model';
import { buildFrame, type WallFrame } from './frame.ts';
import { openingEdge, openingExtents } from './openingExtents.ts';
import { chamadasPrevistas } from './autoCotasTexto.ts';
import { wallPlanes } from './wallPlanes.ts';

export { chamadasPrevistas } from './autoCotasTexto.ts';

/**
 * Cotas automáticas de planta (inspirado no `generateAutoDimensions` do ArquiFácil). O gerador monta **camadas** de
 * coordenadas por lado da edificação, uma cota por trecho entre coordenadas vizinhas. As camadas são escolhidas pelo
 * usuário, de dentro para fora: **aberturas → paredes (estruturas) → contorno (geometria) → total (geral)**.
 *
 * Um lado só é cotado quando tem parede **paralela** a ele: sem parede vertical não nascem cotas verticais. As
 * aberturas entram só no lado da parede que as hospeda, e `somenteExternas` descarta as divisórias escondidas atrás do
 * contorno. As pontas de parede viram `refs` projetadas no eixo do lado, então a cota acompanha a parede e continua reta.
 */

/** Tolerância para considerar duas coordenadas iguais (m). */
const MESMA = 0.02;
/** Abaixo disto a cota não vale a pena (m). */
const MIN_TRECHO = 0.01;
/** Folga para reconhecer uma junção de parede (m). */
const TOL_JUNCAO = 0.05;
/** Folga do teste de sombra (m). */
const TOL_SOMBRA = 0.05;

export type LadoCota = 'sul' | 'norte' | 'oeste' | 'leste';
/** Como as cadeias de aberturas e paredes tratam a espessura da parede. */
export type EspessuraCota = 'vaoLivre' | 'eixo' | 'completa';
/** @deprecated Vocabulário antigo; use `WallDimRef` (`externa`→`finish`, `nucleo`→`coreFace`, `eixo`→`axis`). */
export type ReferenciaParede = 'externa' | 'nucleo' | 'eixo';

const REFERENCIA_PAREDE: Readonly<Record<ReferenciaParede, WallDimRef>> = { externa: 'finish', nucleo: 'coreFace', eixo: 'axis' };
const MODO_ABERTURA: Readonly<Record<'centro' | 'arestas', OpeningDimRef>> = { centro: 'center', arestas: 'frame' };

export interface AutoCotaOptions {
  /** Lados cotados: os quatro (padrão), um lado só ou o mais próximo do clique. */
  lados?: 'todos' | LadoCota | 'maisProximo';
  /** Ponto do clique na planta, usado por `lados: 'maisProximo'`. */
  clique?: Vec2;
  /** Distância fixa da primeira camada à face mais saliente do lado (m). Ausente: `offsetMm` na escala da vista. */
  offset?: number;
  /** Espaçamento fixo entre camadas (m). Ausente: `espacamentoMm` na escala da vista, mais a faixa das chamadas. */
  espacamento?: number;
  /** Escala da vista (denominador 1:N) que converte os mm de papel em metros. Padrão 100. */
  escala?: number;
  /** Distância da primeira linha de cota ao elemento mais saliente do lado, em mm de PAPEL. Padrão 10. */
  offsetMm?: number;
  /** Espaçamento entre linhas de cota, em mm de PAPEL. Padrão 7. */
  espacamentoMm?: number;
  /** Altura do texto do valor, em mm de papel, para prever as chamadas. Padrão: a do estilo de cotas do projeto. */
  textoMm?: number;
  /**
   * Espessura da parede nas cadeias de aberturas e paredes: `vaoLivre` (padrão) mede face a face, sem trechos de
   * espessura na cadeia principal; `eixo` mede de eixo a eixo; `completa` mede também cada espessura (trechos curtos).
   */
  espessura?: EspessuraCota;
  /** Cotagem geral: o total do lado. Padrão `true`. */
  geral?: boolean;
  /** Geometria exterior: degraus do contorno, uma face por parede. Padrão `true`. */
  geometria?: boolean;
  /** Estruturas: as duas faces de cada parede perpendicular (espessuras e vãos). Padrão `true`. */
  paredes?: boolean;
  /** Cotar as aberturas. Padrão `true`. */
  aberturas?: boolean;
  /** Referência das aberturas (centro, vão livre, vão externo, alizar). Padrão: a configuração de cotas do projeto. */
  openingRef?: OpeningDimRef;
  /** Referência das paredes (eixo, face acabada, eixo/face do núcleo). Padrão: a configuração de cotas do projeto. */
  wallRef?: WallDimRef;
  /** @deprecated Use `openingRef` (`centro`→`center`, `arestas`→`frame`). */
  modoAberturas?: 'centro' | 'arestas';
  /** @deprecated Use `wallRef`. */
  referencia?: ReferenciaParede;
  /** Só o contorno externo, ignorando divisórias internas. Padrão `true`. */
  somenteExternas?: boolean;
  /** Só estas paredes (padrão: todas as do nível). */
  apenasParedes?: readonly Id[];
}

interface Trecho {
  /** Coordenada ao longo do lado (x para sul/norte, y para oeste/leste). */
  t: number;
  ref?: DimensionRef | DimensionElementRef;
  /** Face de uma parede perpendicular: duas faces da mesma parede delimitam o trecho de espessura (que o vão livre omite). */
  esp?: Id;
}

interface Lado {
  nome: LadoCota;
  horizontal: boolean;
  /** Coordenada perpendicular da linha de referência (face/eixo) do lado. */
  base: number;
}

interface Caixa {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

type FrameDe = (w: Wall) => WallFrame | null;

const igual = (a: number, b: number): boolean => Math.abs(a - b) <= MESMA;

/** Coordenadas ordenadas, sem duplicata; a referência da primeira ocorrência é mantida. */
function ordenar(trechos: readonly Trecho[]): Trecho[] {
  const out: Trecho[] = [];
  for (const t of [...trechos].sort((a, b) => a.t - b.t)) {
    if (out.length && igual(out[out.length - 1]!.t, t.t)) {
      const u = out[out.length - 1]!;
      const ref = u.ref ?? t.ref;
      const esp = u.esp ?? t.esp;
      out[out.length - 1] = { t: u.t, ...(ref ? { ref } : {}), ...(esp ? { esp } : {}) };
      continue;
    }
    out.push(t);
  }
  return out;
}

/** Trecho de espessura de parede (entre as duas faces da mesma parede) que o vão livre deixa de cotar. */
const ehEspessura = (a: Trecho, b: Trecho): boolean => a.esp !== undefined && a.esp === b.esp;

interface Segmento {
  /** Índice do primeiro trecho (compõe o id da cota). */
  i: number;
  t0: number;
  t1: number;
}

/** Segmentos medidos de uma cadeia: um por par de coordenadas vizinhas, sem os de espessura quando `pular`. */
function segmentos(trechos: readonly Trecho[], pular: boolean): Segmento[] {
  const out: Segmento[] = [];
  for (let i = 0; i + 1 < trechos.length; i++) {
    const t0 = trechos[i]!.t;
    const t1 = trechos[i + 1]!.t;
    if (t1 - t0 < MIN_TRECHO) continue;
    if (pular && ehEspessura(trechos[i]!, trechos[i + 1]!)) continue;
    out.push({ i, t0, t1 });
  }
  return out;
}

/** Duas cadeias medem exatamente os mesmos segmentos (a segunda é redundante)? */
const mesmosSegmentos = (a: readonly Segmento[], b: readonly Segmento[]): boolean =>
  a.length === b.length && a.every((x, i) => igual(x.t0, b[i]!.t0) && igual(x.t1, b[i]!.t1));

/**
 * Referência associativa de um plano da parede na normal `s` (o mesmo vocabulário da cota manual, `DimensionElementRef`):
 * face acabada ou do núcleo (`wall-face-lo|hi`, `plane: 'core'` no núcleo) e eixo (`wall-axis-a` com `key: 'line'`).
 * Cota que mede esta coordenada acompanha a parede e, ao editar o valor, a translada.
 */
function refPlano(w: Wall, f: WallFrame, ref: WallDimRef, s: number): DimensionElementRef {
  const pl = wallPlanes(f);
  const nucleo = ref === 'coreFace' || ref === 'coreCenter';
  if (ref === 'axis' || ref === 'coreCenter') return { elementId: w.id, feature: 'wall-axis-a', key: 'line', ...(nucleo ? { plane: 'core' as const } : {}) };
  const hi = ref === 'finish' ? pl.faceHi : pl.coreHi;
  return { elementId: w.id, feature: Math.abs(s - hi) < 1e-9 ? 'wall-face-hi' : 'wall-face-lo', index: 0, ...(nucleo ? { plane: 'core' as const } : {}) };
}

/** Uma cota por trecho entre coordenadas vizinhas, na linha de referência do lado. */
function cadeia(trechos: readonly Trecho[], segs: readonly Segmento[], lado: Lado, dist: number, pre: string): Dimension[] {
  const out: Dimension[] = [];
  for (const { i, t0, t1 } of segs) {
    const a: Vec2 = lado.horizontal ? { x: t0, y: lado.base } : { x: lado.base, y: t0 };
    const b: Vec2 = lado.horizontal ? { x: t1, y: lado.base } : { x: lado.base, y: t1 };
    // `dist` é medido na normal esquerda de a→b: +x pede −dist para descer, +y pede +dist para ir à esquerda.
    const sinal = lado.nome === 'sul' ? -1 : lado.nome === 'norte' ? 1 : lado.nome === 'oeste' ? 1 : -1;
    const refs: Dimension['refs'] = {};
    if (trechos[i]!.ref) refs.a = trechos[i]!.ref;
    if (trechos[i + 1]!.ref) refs.b = trechos[i + 1]!.ref;
    out.push({ id: `auto-${pre}-${i}`, a, b, offset: sinal * dist, ...(refs.a || refs.b ? { refs } : {}) });
  }
  return out;
}

const ehHorizontal = (w: Wall): boolean => Math.abs(w.a.y - w.b.y) <= MESMA;
const ehVertical = (w: Wall): boolean => Math.abs(w.a.x - w.b.x) <= MESMA;
const comprimento = (w: Wall): number => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);

/** Referência de parede efetiva: a nova opção, o apelido antigo ou a configuração do projeto. */
function refParede(p: Project, opts: AutoCotaOptions): WallDimRef {
  return opts.wallRef ?? (opts.referencia ? REFERENCIA_PAREDE[opts.referencia] : dimensionSettingsOf(p).wallRef);
}

/** Referência de abertura efetiva: a nova opção, o apelido antigo ou a configuração do projeto. */
function refAbertura(p: Project, opts: AutoCotaOptions): OpeningDimRef {
  return opts.openingRef ?? (opts.modoAberturas ? MODO_ABERTURA[opts.modoAberturas] : dimensionSettingsOf(p).openingRef);
}

/**
 * Os dois planos da parede na referência escolhida (da face externa para a interna); eixo e eixo do núcleo colapsam
 * num só. Uma regra só com as cotas dinâmicas: `wallPlanes`.
 */
function facesS(f: WallFrame, ref: WallDimRef): [number, number] {
  const pl = wallPlanes(f);
  switch (ref) {
    case 'axis':
      return [pl.axis, pl.axis];
    case 'coreCenter':
      return [pl.coreCenter, pl.coreCenter];
    case 'finish':
      return f.sign > 0 ? [pl.faceHi, pl.faceLo] : [pl.faceLo, pl.faceHi];
    case 'coreFace':
      return f.sign > 0 ? [pl.coreHi, pl.coreLo] : [pl.coreLo, pl.coreHi];
  }
}

function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** A ponta encosta em outra parede (junção em L ou T)? */
function temJuncao(ponto: Vec2, id: Id, paredes: readonly Wall[], frame: FrameDe): boolean {
  return paredes.some((o) => {
    if (o.id === id) return false;
    const raio = (frame(o)?.thickness ?? 0.2) / 2 + TOL_JUNCAO;
    return distToSegment(ponto, o.a, o.b) < raio;
  });
}

/** Uma parede perpendicular encosta numa paralela do lado (para o filtro de contorno externo). */
function toca(a: Wall, b: Wall, frame: FrameDe): boolean {
  const raio = Math.max(frame(a)?.thickness ?? 0.2, frame(b)?.thickness ?? 0.2) / 2 + 0.3;
  return (
    distToSegment(a.a, b.a, b.b) < raio ||
    distToSegment(a.b, b.a, b.b) < raio ||
    distToSegment(b.a, a.a, a.b) < raio ||
    distToSegment(b.b, a.a, a.b) < raio
  );
}

/** Outra parede paralela está entre este ponto e o lado de fora? */
function bloqueia(o: Wall, px: number, py: number, lado: LadoCota): boolean {
  const horizontal = lado === 'sul' || lado === 'norte';
  if (horizontal) {
    const minX = Math.min(o.a.x, o.b.x);
    const maxX = Math.max(o.a.x, o.b.x);
    if (px < minX - 0.001 || px > maxX + 0.001) return false;
    const dx = o.b.x - o.a.x;
    const oy = Math.abs(dx) < 0.001
      ? (lado === 'norte' ? Math.max(o.a.y, o.b.y) : Math.min(o.a.y, o.b.y))
      : o.a.y + ((px - o.a.x) * (o.b.y - o.a.y)) / dx;
    return lado === 'norte' ? oy > py + TOL_SOMBRA : oy < py - TOL_SOMBRA;
  }
  const minY = Math.min(o.a.y, o.b.y);
  const maxY = Math.max(o.a.y, o.b.y);
  if (py < minY - 0.001 || py > maxY + 0.001) return false;
  const dy = o.b.y - o.a.y;
  const ox = Math.abs(dy) < 0.001
    ? (lado === 'leste' ? Math.max(o.a.x, o.b.x) : Math.min(o.a.x, o.b.x))
    : o.a.x + ((py - o.a.y) * (o.b.x - o.a.x)) / dy;
  return lado === 'leste' ? ox > px + TOL_SOMBRA : ox < px - TOL_SOMBRA;
}

/** Parede inteiramente escondida atrás de outra paralela (não é contorno daquele lado). */
function sombreada(w: Wall, paralelas: readonly Wall[], lado: LadoCota): boolean {
  const amostras = 5;
  let escondidas = 0;
  for (let i = 0; i <= amostras; i++) {
    const t = i / amostras;
    const px = w.a.x + (w.b.x - w.a.x) * t;
    const py = w.a.y + (w.b.y - w.a.y) * t;
    if (paralelas.some((o) => o.id !== w.id && bloqueia(o, px, py, lado))) escondidas++;
  }
  return escondidas / (amostras + 1) >= 0.99;
}

const caixaDe = (paredes: readonly Wall[]): Caixa => {
  const xs = paredes.flatMap((w) => [w.a.x, w.b.x]);
  const ys = paredes.flatMap((w) => [w.a.y, w.b.y]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

const maisProximo = (caixa: Caixa, q: Vec2): LadoCota => {
  const d: Array<[LadoCota, number]> = [
    ['sul', Math.abs(q.y - caixa.y0)],
    ['norte', Math.abs(q.y - caixa.y1)],
    ['oeste', Math.abs(q.x - caixa.x0)],
    ['leste', Math.abs(q.x - caixa.x1)],
  ];
  return d.reduce((melhor, atual) => (atual[1] < melhor[1] ? atual : melhor))[0];
};

function ladosDe(opts: AutoCotaOptions, caixa: Caixa): LadoCota[] {
  const escolha = opts.lados ?? 'todos';
  if (escolha === 'maisProximo' && opts.clique) return [maisProximo(caixa, opts.clique)];
  if (escolha !== 'todos' && escolha !== 'maisProximo') return [escolha];
  return ['sul', 'norte', 'oeste', 'leste'];
}

/** Paredes do lado: as da metade voltada para ele; só o contorno externo quando pedido. */
function paredesDoLado(
  paredes: readonly Wall[],
  lado: LadoCota,
  caixa: Caixa,
  somenteExternas: boolean,
  frame: FrameDe,
): { paralelas: Wall[]; perpendiculares: Wall[] } {
  const horizontal = lado === 'sul' || lado === 'norte';
  const midX = (caixa.x0 + caixa.x1) / 2;
  const midY = (caixa.y0 + caixa.y1) / 2;
  const perto = paredes.filter((w) => {
    const c0 = horizontal ? Math.min(w.a.y, w.b.y) : Math.min(w.a.x, w.b.x);
    const c1 = horizontal ? Math.max(w.a.y, w.b.y) : Math.max(w.a.x, w.b.x);
    if (horizontal) return lado === 'sul' ? c0 <= midY + MESMA : c1 >= midY - MESMA;
    return lado === 'oeste' ? c0 <= midX + MESMA : c1 >= midX - MESMA;
  });
  const paralelas = perto.filter((w) => (horizontal ? ehHorizontal(w) : ehVertical(w)));
  const perpendiculares = perto.filter((w) => (horizontal ? ehVertical(w) : ehHorizontal(w)));
  if (!somenteExternas) return { paralelas, perpendiculares };
  const visiveis = paralelas.filter((w) => !sombreada(w, paralelas, lado));
  const mantidas = visiveis.length > 0 ? visiveis : paralelas;
  return { paralelas: mantidas, perpendiculares: perpendiculares.filter((w) => mantidas.some((par) => toca(w, par, frame))) };
}

/**
 * Coordenada perpendicular do elemento MAIS SALIENTE do lado: a face acabada mais externa das paredes paralelas e a ponta
 * (eixo) das perpendiculares que avançam além delas. A primeira linha de cota parte daqui, qualquer que seja a referência
 * de medida das camadas (independente do `flipped`).
 */
function baseDoLado(paralelas: readonly Wall[], perpendiculares: readonly Wall[], lado: LadoCota, frame: FrameDe): number {
  const horizontal = lado === 'sul' || lado === 'norte';
  const paraFora = lado === 'norte' || lado === 'leste';
  let base = paraFora ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  const acumula = (c: number): void => {
    base = paraFora ? Math.max(base, c) : Math.min(base, c);
  };
  for (const w of paralelas) {
    const f = frame(w);
    if (!f) continue;
    const [s1, s2] = facesS(f, 'finish');
    const normal = horizontal ? f.n.y : f.n.x;
    acumula((horizontal ? w.a.y : w.a.x) + normal * s1);
    acumula((horizontal ? w.a.y : w.a.x) + normal * s2);
  }
  if (!Number.isFinite(base)) return base;
  for (const w of perpendiculares) {
    acumula(horizontal ? w.a.y : w.a.x);
    acumula(horizontal ? w.b.y : w.b.x);
  }
  return base;
}

/** Camadas de um lado, na ordem de afastamento, já sem repetição de coordenadas. */
function camadasDoLado(
  p: Project,
  lado: Lado,
  mid: number,
  paralelas: readonly Wall[],
  perpendiculares: readonly Wall[],
  aberturas: readonly Opening[],
  opts: AutoCotaOptions,
  frame: FrameDe,
): Camada[] {
  const espessura = opts.espessura ?? 'vaoLivre';
  const ref: WallDimRef = espessura === 'eixo' ? 'axis' : espessura === 'vaoLivre' && refParede(p, opts) === 'axis' ? 'finish' : refParede(p, opts);
  const refVao = refAbertura(p, opts);
  const coord = (v: Vec2): number => (lado.horizontal ? v.x : v.y);
  const ponta = (w: Wall, fim: 'a' | 'b'): Trecho => ({
    t: coord(fim === 'a' ? w.a : w.b),
    ref: { wallId: w.id, end: fim, axis: lado.horizontal ? 'x' : 'y' },
  });
  const todas = [...paralelas, ...perpendiculares];

  // Contorno: pontas livres das paralelas + a face externa de cada perpendicular (um degrau por parede).
  const livres: Trecho[] = [];
  for (const w of paralelas) {
    if (!temJuncao(w.a, w.id, todas, frame)) livres.push(ponta(w, 'a'));
    if (!temJuncao(w.b, w.id, todas, frame)) livres.push(ponta(w, 'b'));
  }
  const contornoPerp: Trecho[] = [];
  const facesPerp: Trecho[] = [];
  for (const w of perpendiculares) {
    const f = frame(w);
    if (!f) continue;
    const [s1, s2] = facesS(f, ref);
    const normal = lado.horizontal ? f.n.x : f.n.y;
    const c1 = coord(w.a) + normal * s1;
    const c2 = coord(w.a) + normal * s2;
    // A face do contorno é a que fica mais longe do centro da planta (o canto externo do degrau).
    const t1: Trecho = { t: c1, ref: refPlano(w, f, ref, s1), esp: w.id };
    const t2: Trecho = { t: c2, ref: refPlano(w, f, ref, s2), esp: w.id };
    contornoPerp.push(Math.abs(c1 - mid) >= Math.abs(c2 - mid) ? t1 : t2);
    facesPerp.push(t1, t2);
  }
  const contorno = [...livres, ...contornoPerp];

  // Aberturas: a corrente vai de ponta a ponta da fachada e acrescenta o centro ou as arestas de cada vão.
  const vaos: Trecho[] = [];
  for (const o of aberturas) {
    const host = paralelas.find((w) => w.id === o.hostId);
    const fh = host ? frame(host) : null;
    if (!host || !fh) continue;
    const comp = comprimento(host);
    if (comp <= 0) continue;
    const ux = (host.b.x - host.a.x) / comp;
    const uy = (host.b.y - host.a.y) / comp;
    // O alizar conta o da face de fora do lado cotado (a normal da parede contra o sentido do lado).
    const fora = lado.horizontal ? (lado.nome === 'norte' ? fh.n.y : -fh.n.y) : lado.nome === 'leste' ? fh.n.x : -fh.n.x;
    const borda = openingEdge(openingExtents(p, o, fh, fora >= 0 ? 1 : -1), refVao);
    const pos = refVao === 'center' ? [o.offset] : [o.offset - borda, o.offset + borda];
    for (const d of pos) vaos.push({ t: coord({ x: host.a.x + ux * d, y: host.a.y + uy * d }) });
  }

  // Vão livre: as cadeias de aberturas e paredes medem face a face, com as duas faces de cada parede perpendicular, e o
  // trecho de espessura (entre as duas faces da mesma parede) não entra na cadeia principal.
  const livre = espessura === 'vaoLivre';
  const camadas: Array<{ trechos: Trecho[]; ativa: boolean; pular: boolean }> = [
    { trechos: livre ? [...livres, ...facesPerp, ...vaos] : [...contorno, ...vaos], ativa: opts.aberturas !== false && vaos.length > 0, pular: livre },
    { trechos: [...livres, ...facesPerp], ativa: opts.paredes !== false, pular: livre },
    { trechos: contorno, ativa: opts.geometria !== false, pular: false },
    {
      trechos: contorno.length >= 2
        ? [
            contorno.reduce((m, x) => (x.t < m.t ? x : m)),
            contorno.reduce((m, x) => (x.t > m.t ? x : m)),
          ].map((x) => ({ ...x }))
        : [],
      ativa: opts.geral !== false,
      pular: false,
    },
  ];
  const ativas: Camada[] = camadas
    .filter((c) => c.ativa)
    .map((c) => {
      const trechos = ordenar(c.trechos);
      return { trechos, pular: c.pular, segs: segmentos(trechos, c.pular) };
    })
    .filter((c) => c.segs.length >= 1);
  return ativas.filter((c, i) => !ativas.slice(0, i).some((prev) => mesmosSegmentos(prev.segs, c.segs)));
}

/** Camada de cotas de um lado: as coordenadas, o que cotar delas e se os trechos de espessura ficam de fora. */
interface Camada {
  trechos: Trecho[];
  pular: boolean;
  segs: Segmento[];
}

/**
 * Cotas automáticas do nível. Devolve as cotas prontas para entrarem no modelo (mesmo formato do desenho manual), em
 * camadas por lado, sem repetir camada de coordenadas iguais.
 */
export function cotasAutomaticas(p: Project, levelId: Id, opts: AutoCotaOptions = {}): Dimension[] {
  // Medidas em mm de PAPEL na escala da vista (padrão 1:100): 10 mm até o elemento mais saliente e 7 mm entre linhas. Os
  // metros fixos (`offset`/`espacamento`) continuam valendo quando dados, e nesse caso não há faixa de chamadas.
  const escala = Number.isFinite(opts.escala) && (opts.escala ?? 0) > 0 ? opts.escala! : 100;
  const mPorMm = escala / 1000;
  const fixo = opts.offset !== undefined || opts.espacamento !== undefined;
  const offset = opts.offset ?? (opts.offsetMm ?? 10) * mPorMm;
  const espacamento = opts.espacamento ?? (opts.espacamentoMm ?? 7) * mPorMm;
  const estilo = dimensionStyleFor(p.settings, {});
  const textoMm = opts.textoMm ?? (estilo.textHeight > 0 ? estilo.textHeight : 2.5);
  const unidades = unitsOf(p);
  const formato = dimensionFormatStyle(estilo);
  // Faixa das chamadas: da linha de cota ao topo do texto afastado da última pista, mais a folga e a altura do texto da
  // cota seguinte (que pode ficar do lado da faixa) e 1 mm de respiro.
  const faixa = (pistas: number): number => (dimensionLeaderBandMm(textoMm, estilo.stackSpacing, pistas) + estilo.textGap + textoMm * 1.25 + 1) * mPorMm;
  const largura = (t0: number, t1: number): number =>
    Math.max(1, formatDimension({ id: 'auto', a: { x: 0, y: 0 }, b: { x: 1, y: 0 }, offset: 0 }, Math.round((t1 - t0) * 1000) / 1000, unidades, formato).length) * textoMm * 0.6 * mPorMm;
  const somenteExternas = opts.somenteExternas ?? true;
  const so = opts.apenasParedes ? new Set(opts.apenasParedes) : null;
  const frames = new Map<Id, WallFrame | null>();
  const frame: FrameDe = (w) => {
    if (!frames.has(w.id)) {
      const tipo = p.wallTypes[w.typeId];
      frames.set(w.id, tipo ? buildFrame(w, tipo) : null);
    }
    return frames.get(w.id) ?? null;
  };

  const paredes = Object.values(p.elements)
    .filter(isWall)
    .filter((w) => w.levelId === levelId && (!so || so.has(w.id)))
    .filter((w) => w.sag === 0 && comprimento(w) > MIN_TRECHO && (ehHorizontal(w) || ehVertical(w)));
  if (paredes.length === 0) return [];
  const aberturas = Object.values(p.elements).filter((e): e is Opening => e.kind === 'door' || e.kind === 'window');
  const caixa = caixaDe(paredes);

  const out: Dimension[] = [];
  for (const nome of ladosDe(opts, caixa)) {
    const { paralelas, perpendiculares } = paredesDoLado(paredes, nome, caixa, somenteExternas, frame);
    if (paralelas.length === 0) continue;
    const base = baseDoLado(paralelas, perpendiculares, nome, frame);
    if (!Number.isFinite(base)) continue;
    const lado: Lado = { nome, horizontal: nome === 'sul' || nome === 'norte', base };
    const mid = lado.horizontal ? (caixa.x0 + caixa.x1) / 2 : (caixa.y0 + caixa.y1) / 2;
    const camadas = camadasDoLado(p, lado, mid, paralelas, perpendiculares, aberturas, opts, frame);
    // A cadeia seguinte parte da faixa de texto da anterior quando esta tem valores com chamada (e não da linha dela),
    // para que nenhuma chamada cruze a cota vizinha.
    let dist = offset;
    camadas.forEach((c, i) => {
      out.push(...cadeia(c.trechos, c.segs, lado, dist, `${levelId}-${nome}-${i}`));
      const chamadas = fixo ? 0 : chamadasPrevistas(c.segs, largura, estilo.textGap * mPorMm, 0.4 * mPorMm);
      // Uma pista leva até dois valores (um de cada lado); mais chamadas pedem mais pistas, todas dentro da faixa.
      dist += chamadas > 0 ? Math.max(espacamento, faixa(Math.ceil(chamadas / 2))) : espacamento;
    });
  }
  return out;
}

const LADOS: readonly LadoCota[] = ['sul', 'norte', 'oeste', 'leste'];

/**
 * Cotas automáticas antigas que uma nova geração substitui (ids `auto-<nível>-<lado>-…`): as dos lados regenerados. Lado
 * pedido explicitamente conta mesmo sem cota nova; `todos` conta os quatro; `maisProximo` conta os lados das novas cotas.
 * Cota manual (id sem o prefixo) nunca entra. Sem cota nova, nada é substituído (o usuário não perde o que tinha).
 */
export function cotasAutomaticasSubstituidas(
  existentes: readonly Dimension[],
  levelId: Id,
  novas: readonly Dimension[],
  opts: Pick<AutoCotaOptions, 'lados'> = {},
): Id[] {
  if (novas.length === 0) return [];
  const escolha = opts.lados ?? 'todos';
  const lados = new Set<LadoCota>(escolha === 'todos' ? LADOS : escolha === 'maisProximo' ? [] : [escolha]);
  for (const n of novas) {
    for (const l of LADOS) if (n.id.startsWith(`auto-${levelId}-${l}-`)) lados.add(l);
  }
  return existentes.filter((d) => [...lados].some((l) => d.id.startsWith(`auto-${levelId}-${l}-`))).map((d) => d.id);
}
