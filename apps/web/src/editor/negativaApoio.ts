/* eslint-disable max-lines -- consulta, índice espacial, edição em lote e ponte com a janela da armadura negativa no mesmo módulo puro. */
import { create } from 'zustand';
import { boxOf, pointInRing, type Vec2 } from '@hestia/geom';
import {
  ARMADURA_BALANCO_LAJE_INICIAL,
  PERNA_APOIO_LAJE_M,
  beamPolygon,
  bordaBalancoLaje,
  comArmaduraNoApoioLaje,
  findBeamType,
  isBeam,
  isSlab,
  itemArmaduraApoioLaje,
  semArmaduraNoApoioLaje,
  slabsOnLevel,
  validarArmaduraBalancoLaje,
  validarArmadurasApoioLaje,
  valoresIniciaisArmaduraApoioLaje,
  valoresIniciaisArmaduraBalancoLaje,
  vizinhosDoApoioLaje,
  type ApoioBordaLaje,
  type ArmaduraApoioLaje,
  type ArmaduraBalancoLaje,
  type Beam,
  type Id,
  type Project,
  type ProjectStore,
  type Slab,
} from '@hestia/model';
import { useUi } from './state.ts';
import { listaBaseDa } from './lajeArmaduras.ts';

export type EscopoNegativaApoio = 'viga' | 'selecionadas' | 'pavimento';

export interface NegativaApoioUiState {
  /** Ferramenta de escolha ativa: o próximo clique em viga escolhe o apoio (e o mouse realça só vigas válidas). */
  ativo: boolean;
  /** Viga escolhida (a janela fica aberta nela até Esc ou outra ferramenta). */
  beamId: Id | null;
  escopo: EscopoNegativaApoio;
  /** Vigas selecionadas para o alcance "Vigas selecionadas" (Shift+clique soma/tira). */
  selecionadas: Id[];
  manterAjustadas: boolean;
  /** Lajes ainda não divididas encontradas no clique (a janela oferece o comando existente). */
  naoDivididas: Id[];
}

export const useNegativaApoio = create<NegativaApoioUiState>(() => ({
  ativo: false,
  beamId: null,
  escopo: 'viga',
  selecionadas: [],
  manterAjustadas: true,
  naoDivididas: [],
}));

const estadoInicial = (): NegativaApoioUiState => ({
  ativo: false,
  beamId: null,
  escopo: 'viga',
  selecionadas: [],
  manterAjustadas: true,
  naoDivididas: [],
});

/** Liga a escolha de viga da armadura negativa (o botão da faixa chama isto). */
export function ativarNegativaApoio(): void {
  useNegativaApoio.setState({
    ativo: true,
    beamId: null,
    escopo: 'viga',
    selecionadas: [],
    manterAjustadas: true,
    naoDivididas: [],
  });
  useUi.setState({ status: { key: 'neg_msg_clique_viga' } });
}

/** Encerra a escolha e fecha a janela; `limparStatus` evita apagar um aviso mais novo. */
export function desativarNegativaApoio(limparStatus = true): void {
  const eraAtivo = useNegativaApoio.getState().ativo;
  useNegativaApoio.setState(estadoInicial());
  if (limparStatus && eraAtivo) {
    const s = useUi.getState().status;
    if (s && typeof s !== 'string' && String(s.key).startsWith('neg_')) useUi.setState({ status: '' });
  }
}

export function alternarNegativaApoio(): boolean {
  if (useNegativaApoio.getState().ativo) {
    desativarNegativaApoio();
    return false;
  }
  ativarNegativaApoio();
  return true;
}

export function definirEscopoNegativaApoio(escopo: EscopoNegativaApoio): void {
  useNegativaApoio.setState({ escopo });
}

export function definirManterAjustadasNegativaApoio(manterAjustadas: boolean): void {
  useNegativaApoio.setState({ manterAjustadas });
}

export type PapelLadoNegativa = 'a' | 'b' | 'balanco' | 'vizinho';

export interface LadoNegativaApoio {
  papel: PapelLadoNegativa;
  slabId: Id;
  nome: string;
  apoio: ApoioBordaLaje;
}

export interface ValoresNegativaApoio {
  bitolaMm: number;
  espacamentoCm: number;
  /** Comprimento dentro da laje do lado A; null quando o apoio não tem esse lado (balanço). */
  compA: number | null;
  /** Comprimento dentro da laje do lado B (ou entrada no vizinho, no balanço); null no apoio de face. */
  compB: number | null;
  /** Dobra: perna dentro da viga (apoio comum) ou dobra da ponta livre (balanço). */
  dobraM: number;
}

export interface TrechoNegativaApoio {
  chave: string;
  vigaId: Id;
  levelId: Id;
  tipo: 'par' | 'face' | 'balanco';
  lados: {
    a?: LadoNegativaApoio;
    b?: LadoNegativaApoio;
    balanco?: LadoNegativaApoio;
    vizinho?: LadoNegativaApoio;
  };
  valores: ValoresNegativaApoio;
  /** A viga tem valor próprio (diferente do ponto de partida) neste trecho. */
  ajustado: boolean;
  /** Posição ao longo da viga (m), para ordenar os trechos. */
  posicao: number;
}

export interface EstatisticasNegativaApoio {
  indicesConstruidos: number;
  consultasViga: number;
}

const estatisticas: EstatisticasNegativaApoio = { indicesConstruidos: 0, consultasViga: 0 };

export function estatisticasNegativaApoio(): EstatisticasNegativaApoio {
  return { ...estatisticas };
}

export function zerarEstatisticasNegativaApoio(): void {
  estatisticas.indicesConstruidos = 0;
  estatisticas.consultasViga = 0;
}

/** Nome exibido da laje (marca, marca estrutural ou id). */
export function nomeLajeNegativa(slab: Pick<Slab, 'id' | 'marca' | 'mark'>): string {
  return slab.marca?.trim() || slab.mark?.trim() || slab.id;
}

export function nomeVigaNegativa(beam: Pick<Beam, 'id' | 'marca' | 'mark'>): string {
  return beam.marca?.trim() || beam.mark?.trim() || beam.id;
}

const chaveApoio = (slabId: Id, apoio: ApoioBordaLaje): string => `${slabId}:${apoio.borda}:${apoio.vigaId ?? ''}`;

function mesmoApoioBase(item: { borda?: number; vigaId?: Id }, apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>): boolean {
  if (item.vigaId !== undefined && apoio.vigaId !== undefined) return item.vigaId === apoio.vigaId;
  return item.borda === apoio.borda;
}

function temItemNoApoio(slab: Slab, apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>): boolean {
  return !!slab.armadurasApoio?.some((x) => mesmoApoioBase(x, apoio));
}

function itemInicialDeApoio(apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>): ArmaduraApoioLaje {
  return {
    ...valoresIniciaisArmaduraApoioLaje(apoio.tipo === 'face' ? 'face' : 'eixo'),
    borda: apoio.borda,
    ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
  };
}

function itemEfetivoDeApoio(
  slab: Slab,
  apoio: ApoioBordaLaje,
  vizinhoId?: Id,
): { item: ArmaduraApoioLaje; explicito: boolean } {
  return itemArmaduraApoioLaje(slab, apoio, vizinhoId);
}

function itemAjustado(item: ArmaduraApoioLaje, apoio: ApoioBordaLaje): boolean {
  const ini = valoresIniciaisArmaduraApoioLaje(apoio.tipo === 'face' ? 'face' : 'eixo');
  const dif = (a: number, b: number): boolean => Math.abs(a - b) > 1e-9;
  if (dif(item.bitolaMm, ini.bitolaMm) || dif(item.espacamentoCm, ini.espacamentoCm) || dif(item.esquerdaM, ini.esquerdaM)) return true;
  if (apoio.tipo !== 'face' && dif(item.direitaM, ini.direitaM)) return true;
  if (item.pernaM !== undefined && dif(item.pernaM, PERNA_APOIO_LAJE_M)) return true;
  if (item.camada !== undefined) return true;
  return false;
}

function balancoAjustado(b: ArmaduraBalancoLaje | undefined): boolean {
  if (!b) return false;
  const ini = ARMADURA_BALANCO_LAJE_INICIAL;
  const dif = (a: number, c: number): boolean => Math.abs(a - c) > 1e-9;
  return (
    dif(b.bitolaMm, ini.bitolaMm) ||
    dif(b.espacamentoCm, ini.espacamentoCm) ||
    dif(b.dentroPainelM, ini.dentroPainelM) ||
    dif(b.dobraPontaM, ini.dobraPontaM) ||
    dif(b.distBitolaMm, ini.distBitolaMm) ||
    dif(b.distEspacamentoCm, ini.distEspacamentoCm) ||
    (b.pernaM !== undefined && dif(b.pernaM, PERNA_APOIO_LAJE_M))
  );
}

function chavePrioridadeLado(slab: Slab, explicito: boolean): [number, number, string] {
  return [explicito ? 0 : 1, slab.order ?? 0, slab.id];
}

function menorChave(a: [number, number, string], b: [number, number, string]): boolean {
  if (a[0] !== b[0]) return a[0] < b[0];
  if (a[1] !== b[1]) return a[1] < b[1];
  return a[2] < b[2];
}

function valoresDoTrechoNormal(project: Project, lados: { a: LadoNegativaApoio; b?: LadoNegativaApoio }): { valores: ValoresNegativaApoio; ajustado: boolean } {
  const a = project.elements[lados.a.slabId] as Slab;
  const b = lados.b ? (project.elements[lados.b.slabId] as Slab) : undefined;
  const ia = itemEfetivoDeApoio(a, lados.a.apoio, lados.b?.slabId);
  const ib = b && lados.b ? itemEfetivoDeApoio(b, lados.b.apoio, lados.a.slabId) : null;
  const ca = { lado: lados.a, slab: a, ...ia };
  const cb = lados.b && b && ib ? { lado: lados.b, slab: b, ...ib } : null;
  const dono = !cb || menorChave(chavePrioridadeLado(ca.slab, ca.explicito), chavePrioridadeLado(cb.slab, cb.explicito)) ? ca : cb;
  let compA: number;
  let compB: number | null = null;
  if (dono === ca) {
    compA = dono.item.esquerdaM;
    compB = lados.b ? dono.item.direitaM : null;
  } else {
    compB = dono.item.esquerdaM;
    compA = dono.item.direitaM;
  }
  const ajustado = [ca, cb].some((x) => !!x && x.explicito && itemAjustado(x.item, x.lado.apoio));
  return {
    valores: {
      bitolaMm: dono.item.bitolaMm,
      espacamentoCm: dono.item.espacamentoCm,
      compA,
      compB,
      dobraM: dono.item.pernaM ?? PERNA_APOIO_LAJE_M,
    },
    ajustado,
  };
}

function valoresDoTrechoBalanco(project: Project, balanco: LadoNegativaApoio): { valores: ValoresNegativaApoio; ajustado: boolean } {
  const slab = project.elements[balanco.slabId] as Slab;
  const b = slab.balanco === true ? (slab.armaduraBalanco ?? valoresIniciaisArmaduraBalancoLaje()) : valoresIniciaisArmaduraBalancoLaje();
  return {
    valores: {
      bitolaMm: b.bitolaMm,
      espacamentoCm: b.espacamentoCm,
      compA: null,
      compB: b.dentroPainelM,
      dobraM: b.dobraPontaM,
    },
    ajustado: balancoAjustado(slab.armaduraBalanco),
  };
}

function posicaoNaViga(beam: Pick<Beam, 'a' | 'b'>, slab: Slab, apoio: ApoioBordaLaje): number {
  const dx = beam.b.x - beam.a.x;
  const dy = beam.b.y - beam.a.y;
  const len = Math.hypot(dx, dy);
  if (!(len > 1e-9)) return 0;
  const ux = dx / len;
  const uy = dy / len;
  const n = slab.boundary.length;
  const p = slab.boundary[apoio.borda];
  const q = slab.boundary[(apoio.borda + 1) % n];
  if (!p || !q) return 0;
  const t1 = (p.x - beam.a.x) * ux + (p.y - beam.a.y) * uy;
  const t2 = (q.x - beam.a.x) * ux + (q.y - beam.a.y) * uy;
  return (t1 + t2) / 2;
}

function ehBalancoNoApoio(slab: Slab, apoio: ApoioBordaLaje): boolean {
  return slab.balanco === true && bordaBalancoLaje(slab) === apoio.borda;
}

interface EntradaVigaGrid {
  id: Id;
  beam: Beam;
  poly: Vec2[];
  box: { minX: number; minY: number; maxX: number; maxY: number };
  order: number;
}

interface IndiceNivelNegativa {
  trechosPorViga: Map<Id, TrechoNegativaApoio[]>;
  elegiveis: Set<Id>;
  vigas: EntradaVigaGrid[];
  grid: Map<number, number[]>;
  origin: Vec2;
  cell: number;
  nx: number;
  ny: number;
}

const CACHE_NEGATIVA = new WeakMap<object, Map<Id, IndiceNivelNegativa>>();

function cellX(ix: Pick<IndiceNivelNegativa, 'origin' | 'cell' | 'nx'>, x: number): number {
  return Math.min(ix.nx - 1, Math.max(0, Math.floor((x - ix.origin.x) / ix.cell)));
}
function cellY(ix: Pick<IndiceNivelNegativa, 'origin' | 'cell' | 'ny'>, y: number): number {
  return Math.min(ix.ny - 1, Math.max(0, Math.floor((y - ix.origin.y) / ix.cell)));
}

function montarIndiceNivel(project: Project, levelId: Id): IndiceNivelNegativa {
  const porViga = new Map<Id, Array<{ slab: Slab; apoio: ApoioBordaLaje }>>();
  for (const s of slabsOnLevel(project, levelId)) {
    for (const apoio of s.apoiosBorda ?? []) {
      if (apoio.tipo === 'livre' || !apoio.vigaId) continue;
      const viga = project.elements[apoio.vigaId];
      if (!isBeam(viga) || viga.levelId !== levelId) continue;
      const lista = porViga.get(viga.id) ?? [];
      lista.push({ slab: s, apoio });
      porViga.set(viga.id, lista);
    }
  }

  const trechosPorViga = new Map<Id, TrechoNegativaApoio[]>();
  for (const [vigaId, entradas] of porViga) {
    const beam = project.elements[vigaId];
    if (!isBeam(beam)) continue;
    const normais = entradas.filter((e) => !ehBalancoNoApoio(e.slab, e.apoio));
    const balancos = entradas.filter((e) => ehBalancoNoApoio(e.slab, e.apoio));
    const trechos: TrechoNegativaApoio[] = [];
    const vistosPar = new Set<string>();

    for (const e of normais) {
      const vizinhos = vizinhosDoApoioLaje(project, e.slab, e.apoio).filter(
        (v) => v.slab.levelId === levelId && !ehBalancoNoApoio(v.slab, v.apoio),
      );
      for (const v of vizinhos) {
        const k1 = chaveApoio(e.slab.id, e.apoio);
        const k2 = chaveApoio(v.slab.id, v.apoio);
        const parKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
        if (vistosPar.has(parKey)) continue;
        vistosPar.add(parKey);
        const ladoE: LadoNegativaApoio = { papel: 'a', slabId: e.slab.id, nome: nomeLajeNegativa(e.slab), apoio: e.apoio };
        const ladoV: LadoNegativaApoio = { papel: 'b', slabId: v.slab.id, nome: nomeLajeNegativa(v.slab), apoio: v.apoio };
        const [a, b] = [ladoE, ladoV].sort((x, y) => {
          const sx = project.elements[x.slabId] as Slab;
          const sy = project.elements[y.slabId] as Slab;
          if ((sx.order ?? 0) !== (sy.order ?? 0)) return (sx.order ?? 0) - (sy.order ?? 0);
          return x.slabId.localeCompare(y.slabId);
        });
        const ladoA: LadoNegativaApoio = { ...a!, papel: 'a' };
        const ladoB: LadoNegativaApoio = { ...b!, papel: 'b' };
        const { valores, ajustado } = valoresDoTrechoNormal(project, { a: ladoA, b: ladoB });
        const pos = (posicaoNaViga(beam, e.slab, e.apoio) + posicaoNaViga(beam, v.slab, v.apoio)) / 2;
        trechos.push({ chave: parKey, vigaId, levelId, tipo: 'par', lados: { a: ladoA, b: ladoB }, valores, ajustado, posicao: pos });
      }
    }

    for (const e of balancos) {
      const vizinhos = vizinhosDoApoioLaje(project, e.slab, e.apoio).filter((v) => !ehBalancoNoApoio(v.slab, v.apoio));
      const viz = vizinhos.sort((a, b) => b.sobreposicao - a.sobreposicao)[0];
      const balanco: LadoNegativaApoio = { papel: 'balanco', slabId: e.slab.id, nome: nomeLajeNegativa(e.slab), apoio: e.apoio };
      const vizinho: LadoNegativaApoio | undefined = viz
        ? { papel: 'vizinho', slabId: viz.slab.id, nome: nomeLajeNegativa(viz.slab), apoio: viz.apoio }
        : undefined;
      const { valores, ajustado } = valoresDoTrechoBalanco(project, balanco);
      trechos.push({
        chave: `bal:${chaveApoio(e.slab.id, e.apoio)}`,
        vigaId,
        levelId,
        tipo: 'balanco',
        lados: { balanco, ...(vizinho ? { vizinho } : {}) },
        valores,
        ajustado,
        posicao: posicaoNaViga(beam, e.slab, e.apoio),
      });
    }

    if (trechos.length === 0) continue;
    trechos.sort((x, y) => x.posicao - y.posicao || x.chave.localeCompare(y.chave));
    trechosPorViga.set(vigaId, trechos);
  }

  const vigas: EntradaVigaGrid[] = [];
  for (const vigaId of trechosPorViga.keys()) {
    const beam = project.elements[vigaId];
    if (!isBeam(beam)) continue;
    const poly = beamPolygon(beam, findBeamType(project, beam.typeId));
    if (poly.length < 3) continue;
    const box = boxOf(poly);
    vigas.push({ id: vigaId, beam, poly, box, order: beam.order ?? 0 });
  }
  // Ordem decrescente de criação: a viga mais recente vence no empate, como no pickBeamAt.
  vigas.sort((a, b) => b.order - a.order);
  const ixBase: Pick<IndiceNivelNegativa, 'origin' | 'cell' | 'nx' | 'ny' | 'grid'> = {
    grid: new Map(),
    origin: { x: 0, y: 0 },
    cell: 1,
    nx: 1,
    ny: 1,
  };
  if (vigas.length > 0) {
    const minX = Math.min(...vigas.map((v) => v.box.minX));
    const minY = Math.min(...vigas.map((v) => v.box.minY));
    const maxX = Math.max(...vigas.map((v) => v.box.maxX));
    const maxY = Math.max(...vigas.map((v) => v.box.maxY));
    const extent = Math.max(maxX - minX, maxY - minY, 1e-6);
    const cell = Math.max(extent / 64, 0.25);
    const nx = Math.max(1, Math.min(64, Math.floor((maxX - minX) / cell) + 1));
    const ny = Math.max(1, Math.min(64, Math.floor((maxY - minY) / cell) + 1));
    ixBase.origin = { x: minX, y: minY };
    ixBase.cell = cell;
    ixBase.nx = nx;
    ixBase.ny = ny;
    vigas.forEach((v, i) => {
      const c0 = cellX(ixBase, v.box.minX);
      const c1 = cellX(ixBase, v.box.maxX);
      const r0 = cellY(ixBase, v.box.minY);
      const r1 = cellY(ixBase, v.box.maxY);
      for (let cx = c0; cx <= c1; cx++) {
        for (let cy = r0; cy <= r1; cy++) {
          const key = cy * nx + cx;
          const lista = ixBase.grid.get(key);
          if (lista) lista.push(i);
          else ixBase.grid.set(key, [i]);
        }
      }
    });
  }
  estatisticas.indicesConstruidos += 1;
  return {
    trechosPorViga,
    elegiveis: new Set(trechosPorViga.keys()),
    vigas,
    grid: ixBase.grid,
    origin: ixBase.origin,
    cell: ixBase.cell,
    nx: ixBase.nx,
    ny: ixBase.ny,
  };
}

function indiceDoNivel(project: Project, levelId: Id): IndiceNivelNegativa {
  const chave = project as object;
  let porNivel = CACHE_NEGATIVA.get(chave);
  if (!porNivel) {
    porNivel = new Map();
    CACHE_NEGATIVA.set(chave, porNivel);
  }
  let ix = porNivel.get(levelId);
  if (!ix) {
    ix = montarIndiceNivel(project, levelId);
    porNivel.set(levelId, ix);
  }
  return ix;
}


/** Escolhe a viga clicada na ferramenta: clique simples fecha na viga; Shift soma/tira do alcance selecionado. */
export function selecionarVigaNegativaApoio(project: Project, beamId: Id, shift: boolean): boolean {
  const beam = project.elements[beamId];
  if (!isBeam(beam)) return false;
  const elegivel = vigaElegivelNegativa(project, beamId);
  const naoDivididas = elegivel ? [] : lajesNaoDivididasParaViga(project, beamId);
  if (!elegivel && naoDivididas.length === 0) {
    useUi.setState({ status: { key: 'neg_msg_sem_alvo' } });
    return false;
  }
  const s = useNegativaApoio.getState();
  if (shift) {
    const base = s.selecionadas.length > 0 ? s.selecionadas : s.beamId ? [s.beamId] : [];
    const selecionadas = base.includes(beamId) ? base.filter((id) => id !== beamId) : [...base, beamId];
    useNegativaApoio.setState({ beamId: s.beamId ?? beamId, selecionadas, escopo: 'selecionadas', naoDivididas });
  } else {
    useNegativaApoio.setState({ beamId, selecionadas: [beamId], naoDivididas });
  }
  useUi.setState({ status: { key: 'neg_msg_clique_outra' } });
  return true;
}

/** Ids das vigas com apoio de armadura negativa (par de lajes ou borda engastada de balanço) no nível. */
export function vigasElegiveisNegativaNoNivel(project: Project, levelId: Id): Id[] {
  return [...indiceDoNivel(project, levelId).elegiveis];
}

export function vigaElegivelNegativa(project: Project, beamId: Id): boolean {
  const beam = project.elements[beamId];
  if (!isBeam(beam)) return false;
  return indiceDoNivel(project, beam.levelId).elegiveis.has(beamId);
}

export function obterTrechosNegativaApoio(project: Project, beamId: Id): TrechoNegativaApoio[] {
  const beam = project.elements[beamId];
  if (!isBeam(beam)) return [];
  return indiceDoNivel(project, beam.levelId).trechosPorViga.get(beamId) ?? [];
}

function distPontoSegmentoXY(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 < 1e-18 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function pontoNaViga(entry: EntradaVigaGrid, at: Vec2, tol: number): boolean {
  if (at.x < entry.box.minX - tol || at.x > entry.box.maxX + tol || at.y < entry.box.minY - tol || at.y > entry.box.maxY + tol) return false;
  if (pointInRing(at, entry.poly)) return true;
  for (let i = 0; i < entry.poly.length; i++) {
    if (distPontoSegmentoXY(at, entry.poly[i]!, entry.poly[(i + 1) % entry.poly.length]!) <= tol) return true;
  }
  return false;
}

/** Viga elegível sob o ponto (planta): consulta só a célula da grade em volta do cursor; null se não há. */
export function vigaNegativaNoPonto(project: Project, levelId: Id, at: Vec2, mpp: number): Id | null {
  estatisticas.consultasViga += 1;
  const ix = indiceDoNivel(project, levelId);
  if (ix.vigas.length === 0) return null;
  const tol = Math.max(4 * mpp, 0.005);
  const c0 = cellX(ix, at.x - tol);
  const c1 = cellX(ix, at.x + tol);
  const r0 = cellY(ix, at.y - tol);
  const r1 = cellY(ix, at.y + tol);
  const vistos = new Set<number>();
  const cands: number[] = [];
  for (let cx = c0; cx <= c1; cx++) {
    for (let cy = r0; cy <= r1; cy++) {
      for (const i of ix.grid.get(cy * ix.nx + cx) ?? []) {
        if (vistos.has(i)) continue;
        vistos.add(i);
        cands.push(i);
      }
    }
  }
  cands.sort((a, b) => ix.vigas[a]!.order - ix.vigas[b]!.order);
  for (const i of cands) {
    const v = ix.vigas[i]!;
    if (pontoNaViga(v, at, tol)) return v.id;
  }
  return null;
}

/** Lajes ainda não divididas pelas vigas que a viga atravessa (para a janela oferecer "Dividir pelas vigas"). */
export function lajesNaoDivididasParaViga(project: Project, beamId: Id): Id[] {
  const beam = project.elements[beamId];
  if (!isBeam(beam)) return [];
  const out: Id[] = [];
  for (const slab of slabsOnLevel(project, beam.levelId)) {
    if (slab.apoiosBorda !== undefined) continue;
    let toca = false;
    for (let i = 0; i <= 10 && !toca; i++) {
      const t = i / 10;
      const pt = { x: beam.a.x + (beam.b.x - beam.a.x) * t, y: beam.a.y + (beam.b.y - beam.a.y) * t };
      if (pointInRing(pt, slab.boundary)) toca = true;
    }
    if (toca) out.push(slab.id);
  }
  return out;
}

export interface AlvosNegativaApoio {
  trechos: TrechoNegativaApoio[];
  vigasAlvo: Id[];
  /** Vigas ajustadas preservadas pelo alcance "Todas do pavimento" com "Manter as que já foram ajustadas". */
  vigasMantidas: Id[];
}

export function alvosNegativaApoio(
  project: Project,
  opts: { beamId: Id | null; escopo: EscopoNegativaApoio; selecionadas: readonly Id[]; manterAjustadas: boolean },
): AlvosNegativaApoio {
  const beam = opts.beamId ? project.elements[opts.beamId] : undefined;
  if (!beam || !isBeam(beam)) return { trechos: [], vigasAlvo: [], vigasMantidas: [] };
  let vigas: Id[] = [];
  if (opts.escopo === 'viga') vigas = [beam.id];
  else if (opts.escopo === 'selecionadas') vigas = opts.selecionadas.filter((id) => {
    const b = project.elements[id];
    return isBeam(b) && b.levelId === beam.levelId;
  });
  else vigas = vigasElegiveisNegativaNoNivel(project, beam.levelId);

  const mantidas: Id[] = [];
  if (opts.escopo === 'pavimento' && opts.manterAjustadas) {
    vigas = vigas.filter((id) => {
      const trechos = obterTrechosNegativaApoio(project, id);
      if (trechos.some((t) => t.ajustado)) {
        mantidas.push(id);
        return false;
      }
      return true;
    });
  }
  const unicas = [...new Set(vigas)];
  const trechos = unicas.flatMap((id) => obterTrechosNegativaApoio(project, id));
  return { trechos, vigasAlvo: unicas, vigasMantidas: mantidas };
}

type PatchSlab = { armadurasApoio?: ArmaduraApoioLaje[]; armaduraBalanco?: ArmaduraBalancoLaje };

function aplicarValoresNoPatch(
  project: Project,
  updates: ReadonlyArray<{ trecho: TrechoNegativaApoio; valores: ValoresNegativaApoio }>,
): Map<Id, PatchSlab> {
  const patches = new Map<Id, PatchSlab>();
  const listas = new Map<Id, ArmaduraApoioLaje[]>();
  const listaDe = (slabId: Id): ArmaduraApoioLaje[] => {
    let l = listas.get(slabId);
    if (!l) {
      const slab = project.elements[slabId];
      l = slab && isSlab(slab) ? listaBaseDa(project, slab) : [];
      listas.set(slabId, l);
    }
    return l;
  };
  const gravarLado = (
    lado: LadoNegativaApoio,
    patchItem: Partial<ArmaduraApoioLaje>,
    apoio: ApoioBordaLaje,
    vizinhoId?: Id,
  ): void => {
    const slab = project.elements[lado.slabId];
    if (!slab || !isSlab(slab)) return;
    const base = listaDe(slab.id);
    const doApoio = base.filter((x) => mesmoApoioBase(x, apoio));
    const existente =
      (vizinhoId !== undefined ? doApoio.find((x) => x.vizinhoId === vizinhoId) : undefined) ??
      doApoio.find((x) => x.vizinhoId === undefined) ??
      itemInicialDeApoio(apoio);
    const nova: ArmaduraApoioLaje = {
      ...existente,
      ...patchItem,
      borda: apoio.borda,
      ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
    };
    if (vizinhoId !== undefined) nova.vizinhoId = vizinhoId;
    else delete nova.vizinhoId;
    const apoioAlvo = { ...apoio, ...(vizinhoId !== undefined ? { vizinhoId } : {}) };
    const lista = comArmaduraNoApoioLaje(base, apoioAlvo, nova);
    listas.set(slab.id, lista);
    const erro = validarArmadurasApoioLaje(lista);
    if (erro) return;
    const p = patches.get(slab.id) ?? {};
    p.armadurasApoio = lista;
    patches.set(slab.id, p);
  };

  for (const { trecho, valores } of updates) {
    if (trecho.tipo === 'balanco') {
      const lado = trecho.lados.balanco;
      if (!lado) continue;
      const slab = project.elements[lado.slabId];
      if (!slab || !isSlab(slab) || slab.balanco !== true) continue;
      const base = slab.armaduraBalanco ?? valoresIniciaisArmaduraBalancoLaje();
      const nova: ArmaduraBalancoLaje = {
        ...base,
        bitolaMm: valores.bitolaMm,
        espacamentoCm: valores.espacamentoCm,
        dentroPainelM: valores.compB ?? base.dentroPainelM,
        dobraPontaM: valores.dobraM,
      };
      if (validarArmaduraBalancoLaje(nova)) continue;
      const p = patches.get(slab.id) ?? {};
      p.armaduraBalanco = nova;
      patches.set(slab.id, p);
      continue;
    }
    const a = trecho.lados.a;
    if (!a) continue;
    if (trecho.tipo === 'par' && trecho.lados.b) {
      const b = trecho.lados.b;
      const compA = valores.compA ?? 0;
      const compB = valores.compB ?? 0;
      gravarLado(
        a,
        { bitolaMm: valores.bitolaMm, espacamentoCm: valores.espacamentoCm, esquerdaM: compA, direitaM: compB, pernaM: valores.dobraM },
        a.apoio,
        b.slabId,
      );
      gravarLado(
        b,
        { bitolaMm: valores.bitolaMm, espacamentoCm: valores.espacamentoCm, esquerdaM: compB, direitaM: compA, pernaM: valores.dobraM },
        b.apoio,
        a.slabId,
      );
    } else {
      const existente = listas.get(a.slabId)?.find((x) => x.vizinhoId === undefined && mesmoApoioBase(x, a.apoio));
      gravarLado(a, {
        bitolaMm: valores.bitolaMm,
        espacamentoCm: valores.espacamentoCm,
        esquerdaM: valores.compA ?? 0,
        ...(existente ? {} : { direitaM: 0 }),
        pernaM: valores.dobraM,
      }, a.apoio);
    }
  }
  return patches;
}

/** Aplica os valores nos trechos dados num ÚNICO passo de desfazer; grava coerente nas duas lajes de cada apoio. */
export function aplicarNegativaApoio(
  store: ProjectStore,
  updates: ReadonlyArray<{ trecho: TrechoNegativaApoio; valores: ValoresNegativaApoio }>,
  rotulo: string,
): boolean {
  if (updates.length === 0) return false;
  const patches = aplicarValoresNoPatch(store.project, updates);
  if (patches.size === 0) return false;
  store.transaction(rotulo, () => {
    for (const [id, patch] of patches) {
      store.exec({ type: 'updateElements', ids: [id], patch: patch as never }, rotulo);
    }
  });
  return true;
}

/** Remove a armadura negativa dos trechos dados num ÚNICO passo de desfazer. */
export function removerNegativaApoio(store: ProjectStore, trechos: readonly TrechoNegativaApoio[], rotulo: string): boolean {
  const project = store.project;
  const patches = new Map<Id, PatchSlab>();
  const listas = new Map<Id, ArmaduraApoioLaje[]>();
  const removerDoLado = (lado: LadoNegativaApoio): void => {
    const slab = project.elements[lado.slabId];
    if (!slab || !isSlab(slab)) return;
    let lista = listas.get(slab.id);
    if (!lista) {
      lista = listaBaseDa(project, slab);
      listas.set(slab.id, lista);
    }
    const temItemExplicito = temItemNoApoio(slab, lado.apoio);
    const temPadrao = slab.armadurasApoio === undefined && (slab.apoiosBorda ?? []).some((a) => mesmoApoioBase(a, lado.apoio) && a.tipo !== 'livre');
    if (!temItemExplicito && !temPadrao) return;
    const nova = semArmaduraNoApoioLaje(lista, lado.apoio);
    listas.set(slab.id, nova);
    if (validarArmadurasApoioLaje(nova)) return;
    const p = patches.get(slab.id) ?? {};
    p.armadurasApoio = nova;
    patches.set(slab.id, p);
  };
  for (const t of trechos) {
    if (t.tipo === 'balanco') continue;
    if (t.lados.a) removerDoLado(t.lados.a);
    if (t.lados.b) removerDoLado(t.lados.b);
  }
  if (patches.size === 0) return false;
  store.transaction(rotulo, () => {
    for (const [id, patch] of patches) {
      store.exec({ type: 'updateElements', ids: [id], patch: patch as never }, rotulo);
    }
  });
  return true;
}

/** Divide as lajes ainda não divididas pelas vigas num passo de desfazer (o mesmo comando do botão existente). */
export function dividirLajesParaNegativa(store: ProjectStore, slabIds: readonly Id[], rotulo: string): boolean {
  if (slabIds.length === 0) return false;
  store.transaction(rotulo, () => {
    for (const id of slabIds) {
      const slab = store.project.elements[id];
      if (!slab || !isSlab(slab)) continue;
      store.exec({ type: 'splitSlabByBeams', id }, rotulo);
    }
  });
  return true;
}
