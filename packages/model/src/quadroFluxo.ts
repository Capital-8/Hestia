/* eslint-disable max-lines -- fluxo dos circuitos do quadro: entradas, borne, cabo, trajeto, cache e destaque. */
import type { Component, Id, Project } from './types.ts';
import type { Familia, Valor } from './familia/tipos.ts';
import type { ModuloQuadro } from './quadroModulos.ts';
import type { CircuitoEletrico } from './circuitosEletricos.ts';
import type { TrilhoQuadro } from './quadroTipos.ts';
import { dimensoesBasicasDoQuadro, trilhosDoQuadro } from './quadroTrilhos.ts';
import {
  layoutDosModulosDoQuadro,
  pontosDasEntradasDeEletroduto,
  type PontoDeEntradaQuadro,
} from './quadroGeometria.ts';
import { disporModulosQuadro, type PontoNomeadoQuadro } from './quadroModulosDisposicao.ts';
import { barramentosDoQuadro, infoDoBarramento } from './quadroBarramentos.ts';
import { matrizDoComponente } from './componentes.ts';
import { levelElevation } from './queries.ts';
import { ehPontoEletrico } from './circuitosEletricosConsulta.ts';
import {
  configuracaoFiacaoDoQuadro,
  corDoFioQuadro,
  diametroExternoDoFio,
  materialDoIsolamentoDoFio,
  secaoSugeridaDoFio,
  type ConfigFiacaoQuadroEfetiva,
  type CorFioQuadro,
  type FuncaoFioQuadro,
} from './quadroFiacao.ts';
import {
  rotearFiosNoPlano,
  type FioRoteavelFiacao,
  type PontoRoteavelFiacao,
  type RetanguloObstaculoFiacao,
} from './quadroFiacaoRoteador.ts';

/*
 * FLUXO dos circuitos do quadro (ficha elet-quadro-fluxo): para cada circuito com módulo atribuído, o borne inferior
 * nomeado do módulo, o cabo interno colorido por fase/neutro/terra até a entrada de eletroduto do quadro (escolhida
 * pelo lado do destino, com opção manual) e o trajeto externo da entrada até o primeiro ponto, pelas ligações e rotas
 * já existentes. Tudo puro, determinístico e em milímetros no sistema local da família do quadro; o trajeto externo
 * fica em metros no mundo. O cache é POR CIRCUITO, invalidado quando o módulo, os pontos do circuito ou a rede mudam.
 * Medidas típicas de mercado (conferir); sem marcas nem nomes de normas.
 */

export type LadoEntradaQuadro = 'topo' | 'base' | 'esquerda' | 'direita';
export type PapelCondutorFluxo = 'fase' | 'neutro' | 'terra';

export interface EntradaFluxoQuadro {
  /** Id da ligação de eletroduto da família (a…l). */
  id: string;
  /** Id do ponto de ligação interno (`eletroduto_<id>`). */
  pontoId: string;
  nome: string;
  lado: LadoEntradaQuadro;
  /** Posição no sistema local da família, em mm (já com o deslocamento de hInst e montagem). */
  posicao: [number, number, number];
  /** Posição no plano dos módulos (z de 0 a A, sem o deslocamento de hInst), em mm. */
  posicaoLayout: [number, number, number];
  direcao: [number, number, number];
  /** DN nominal da entrada, em mm (parâmetro DN da família). */
  dn: number;
  /** Há eletroduto ligado fisicamente nesta entrada (`Component.ligacoes[entry.id]`). */
  conectada: boolean;
  /** A entrada está ocupada por outro circuito (ou por uma ligação que não serve a este circuito). */
  ocupada: boolean;
  conexao?: { componenteId: Id; ligacaoId: string };
}

export interface CondutorFluxoQuadro {
  papel: PapelCondutorFluxo;
  funcao: FuncaoFioQuadro;
  cor: CorFioQuadro;
  material: string;
  secaoMm2: number;
  diametroMm: number;
  /** Polilinha do borne inferior do módulo até a entrada, em mm no sistema local da família. */
  pontosLocais: Array<[number, number, number]>;
}

export interface PortaCaminhoFluxo {
  componenteId: Id;
  /** Vazio quando a passagem é pelo vínculo lógico `caixaId` (dispositivo dentro da caixa). */
  ligacaoId: string;
}

export interface AvisoFluxoQuadro {
  codigo:
    | 'quadro-fluxo-sem-modulo'
    | 'quadro-fluxo-sem-entrada'
    | 'quadro-fluxo-entrada-invalida'
    | 'quadro-fluxo-entrada-ocupada'
    | 'quadro-fluxo-entrada-insuficiente'
    | 'quadro-fluxo-sem-caminho';
  severidade: 'erro' | 'aviso';
  circuitoId?: Id;
  moduloId?: Id;
  entradaId?: string;
  /** Diâmetro nominal necessário (DN, mm) para o feixe de condutores do circuito. */
  diametroNecessarioMm?: number;
  dnNecessario?: number;
  mensagem: string;
}

export interface FluxoCircuitoQuadro {
  circuitoId: Id;
  circuitoNome: string;
  quadroId: Id;
  moduloId?: Id;
  borneInferior?: PontoNomeadoQuadro & { circuitoId?: Id };
  entradaId?: string;
  entrada?: EntradaFluxoQuadro;
  entradaManual: boolean;
  ladoDestino: LadoEntradaQuadro;
  condutores: CondutorFluxoQuadro[];
  pontoInicialId?: Id;
  /** Portas visitadas, da entrada do quadro ao primeiro ponto (as ligações são as já gravadas no projeto). */
  caminho: PortaCaminhoFluxo[];
  /** Componentes de rede percorridos (eletroduto, conexão, caixa), sem o quadro e o ponto final. */
  componentesRede: Id[];
  /** Trajeto externo em metros no mundo: da entrada até o primeiro ponto. */
  trajetoExterno: Array<[number, number, number]>;
  semModulo: boolean;
  semCaminho: boolean;
  secaoSugeridaMm2: number;
  dnNecessario: number;
  diametroNecessarioMm: number;
  avisos: AvisoFluxoQuadro[];
  chave: string;
}

export interface ResultadoFluxoQuadro {
  quadroId: Id;
  circuitos: FluxoCircuitoQuadro[];
  porCircuito: Map<Id, FluxoCircuitoQuadro>;
  avisos: AvisoFluxoQuadro[];
}

export interface DiagnosticoFluxoQuadro {
  calculos: number;
  acertos: number;
  invalidacoes: number;
  reset(): void;
}

export const diagnosticoFluxoQuadro: DiagnosticoFluxoQuadro = {
  calculos: 0,
  acertos: 0,
  invalidacoes: 0,
  reset(): void {
    this.calculos = 0;
    this.acertos = 0;
    this.invalidacoes = 0;
  },
};

const CACHE_FLUXO = new Map<string, { assinatura: string; fluxo: FluxoCircuitoQuadro }>();
const TETO_CACHE_FLUXO = 512;

/** Limpa o cache do fluxo (testes e troca de projeto). */
export function limparCacheFluxoQuadro(): void {
  CACHE_FLUXO.clear();
}

function valorDoParametro(p: Pick<Project, 'componentFamilies'>, c: Component, id: string, padrao: number): number {
  const f = p.componentFamilies?.[c.familyId];
  const tipo = f?.tipos.find((t) => t.id === (c.typeId ?? f.tipoPadrao));
  const bruto: Valor | undefined = c.values?.[id] ?? tipo?.valores?.[id] ?? f?.parametros.find((x) => x.id === id)?.padrao;
  const n = typeof bruto === 'number' ? bruto : typeof bruto === 'string' ? Number(bruto) : Number.NaN;
  return Number.isFinite(n) ? n : padrao;
}

function ehPassivo(tipo: string | undefined): boolean {
  return tipo === 'CEGO' || tipo === 'ESPACADOR' || tipo === 'TAMPA' || tipo === 'RESERVA' || tipo === 'BLOCO_CEGO';
}

function circuitosDoModulo(m: Pick<ModuloQuadro, 'circuitoId' | 'circuitosIds'>): Id[] {
  const out: Id[] = [];
  if (typeof m.circuitoId === 'string' && m.circuitoId.trim() !== '') out.push(m.circuitoId);
  for (const x of m.circuitosIds ?? []) if (typeof x === 'string' && x.trim() !== '' && !out.includes(x)) out.push(x);
  return out;
}

/** Circuitos atribuídos a um módulo do quadro (o principal e os agrupados, ex.: DR). */
export function circuitosDoModuloQuadro(m: Pick<ModuloQuadro, 'circuitoId' | 'circuitosIds'>): Id[] {
  return circuitosDoModulo(m);
}

/** Módulo do quadro que representa o circuito: primeiro com `circuitoId` igual; senão o primeiro que o agrupa. */
export function moduloDoCircuitoNoQuadro(c: Pick<Component, 'modulos'>, circuitoId: Id): ModuloQuadro | undefined {
  const mods = c.modulos ?? [];
  const direto = mods.find((m) => m.circuitoId === circuitoId);
  if (direto) return direto;
  return mods.find((m) => (m.circuitosIds ?? []).includes(circuitoId));
}

/** Circuito de um módulo (principal; senão o primeiro agrupado), ou `undefined`. */
export function circuitoDoModuloNoQuadro(m: Pick<ModuloQuadro, 'circuitoId' | 'circuitosIds'>): Id | undefined {
  return circuitosDoModulo(m)[0];
}

/** Diâmetro nominal de eletroduto típico: interno por DN (mm). Valores típicos de mercado (conferir). */
export const INTERNO_POR_DN_MM: ReadonlyArray<{ dn: number; internoMm: number }> = [
  { dn: 20, internoMm: 21 },
  { dn: 25, internoMm: 27.6 },
  { dn: 32, internoMm: 35 },
  { dn: 40, internoMm: 44.4 },
  { dn: 50, internoMm: 54 },
  { dn: 63, internoMm: 66 },
];

/** Taxa de ocupação considerada para o feixe de 3 condutores (fase, neutro e terra): 40 %, valor típico (conferir). */
export const OCUPACAO_FLUXO = 0.4;

/** Seção e diâmetro necessários para o circuito: a seção comercial sugerida pela corrente do módulo (ou 16 A). */
export function necessidadeDoCircuito(modulo?: Pick<ModuloQuadro, 'corrente' | 'tipo'> | null): {
  secaoMm2: number;
  diametroCondutorMm: number;
  diametroFeixeMm: number;
  diametroInternoNecessarioMm: number;
  dnNecessario: number;
  diametroNecessarioMm: number;
} {
  const corrente = typeof modulo?.corrente === 'number' && Number.isFinite(modulo.corrente) && modulo.corrente > 0 ? modulo.corrente : 16;
  const secaoMm2 = Math.max(1.5, secaoSugeridaDoFio(corrente));
  const diametroCondutorMm = diametroExternoDoFio(secaoMm2);
  const areaCondutores = 3 * Math.PI * (diametroCondutorMm / 2) ** 2;
  const diametroFeixeMm = Math.sqrt((4 * areaCondutores) / Math.PI);
  const diametroInternoNecessarioMm = Math.sqrt((4 * (areaCondutores / OCUPACAO_FLUXO)) / Math.PI);
  const escolhido = INTERNO_POR_DN_MM.find((x) => x.internoMm + 1e-9 >= diametroInternoNecessarioMm) ?? INTERNO_POR_DN_MM[INTERNO_POR_DN_MM.length - 1]!;
  return {
    secaoMm2,
    diametroCondutorMm,
    diametroFeixeMm,
    diametroInternoNecessarioMm,
    dnNecessario: escolhido.dn,
    diametroNecessarioMm: escolhido.dn,
  };
}

interface EntradaBase {
  id: string;
  pontoId: string;
  nome: string;
  lado: LadoEntradaQuadro;
  posicao: [number, number, number];
  posicaoLayout: [number, number, number];
  direcao: [number, number, number];
  dn: number;
  conectada: boolean;
  conexao?: { componenteId: Id; ligacaoId: string };
}

interface ContextoQuadro {
  L: number;
  A: number;
  P: number;
  hInst: number;
  baseY: number;
  baseZ: number;
  dim: ReturnType<typeof dimensoesBasicasDoQuadro>;
  trilhos: TrilhoQuadro[];
  layout: ReturnType<typeof layoutDosModulosDoQuadro>;
  modulosPorId: Map<Id, ModuloQuadro>;
  entradas: EntradaBase[];
  config: ConfigFiacaoQuadroEfetiva;
  chaveBase: string;
  geometria: string;
}

const CACHE_CONTEXTO = new WeakMap<Component, { familia: Familia | undefined; tipoId: Component['typeId']; values: Component['values']; modulos: Component['modulos']; ligacoes: Component['ligacoes']; ctx: ContextoQuadro }>();

function ladoPelaPosicao(pos: [number, number, number], dir: [number, number, number], L: number, A: number): LadoEntradaQuadro {
  if (Math.abs(dir[2]) >= Math.abs(dir[0]) && Math.abs(dir[2]) > 1e-6) return dir[2] > 0 ? 'topo' : 'base';
  if (Math.abs(dir[0]) > 1e-6) return dir[0] > 0 ? 'direita' : 'esquerda';
  if (pos[2] >= A * 0.75) return 'topo';
  if (pos[2] <= A * 0.25) return 'base';
  return pos[0] <= L / 2 ? 'esquerda' : 'direita';
}

function montarContexto(p: Pick<Project, 'componentFamilies'>, c: Component): ContextoQuadro {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const layout = layoutDosModulosDoQuadro(c.modulos ?? [], dim, trilhos);
  const hInst = valorDoParametro(p, c, 'hInst', 1500);
  const montagem = valorDoParametroTexto(p, c, 'montagem', 'embutir');
  const baseY = montagem === 'sobrepor' ? -dim.P : 0;
  const baseZ = hInst - dim.A / 2;
  const dn = Math.max(1, Math.round(valorDoParametro(p, c, 'DN', 20)));
  const entradas: EntradaBase[] = pontosDasEntradasDeEletroduto(p, c, dim).map((e: PontoDeEntradaQuadro) => {
    const ligId = e.id.startsWith('eletroduto_') ? e.id.slice('eletroduto_'.length) : e.id;
    const posLayout: [number, number, number] = [e.posicao[0], e.posicao[1], e.posicao[2] - baseZ];
    const posFamilia: [number, number, number] = [e.posicao[0], e.posicao[1] + baseY, e.posicao[2]];
    const dir: [number, number, number] = [e.direcao[0], e.direcao[1], e.direcao[2]];
    const lig = c.ligacoes?.[ligId];
    return {
      id: ligId,
      pontoId: e.id,
      nome: e.nome,
      lado: ladoPelaPosicao(posLayout, dir, dim.L, dim.A),
      posicao: posFamilia,
      posicaoLayout: posLayout,
      direcao: dir,
      dn,
      conectada: lig !== undefined,
      ...(lig !== undefined ? { conexao: { componenteId: lig.componenteId, ligacaoId: lig.ligacaoId } } : {}),
    };
  });
  const modulosPorId = new Map((c.modulos ?? []).map((m) => [m.id, m] as const));
  const config = configuracaoFiacaoDoQuadro(c);
  const geometria = JSON.stringify({
    L: dim.L, A: dim.A, P: dim.P, hInst, montagem, baseY, baseZ, dn,
    entradas: entradas.map((e) => [e.id, e.lado, e.posicao, e.direcao, e.dn, e.conectada, e.conexao?.componenteId ?? '', e.conexao?.ligacaoId ?? '']),
    ligacoes: c.ligacoes ?? null,
    cores: [config.cores.faseR, config.cores.faseS, config.cores.faseT, config.cores.neutro, config.cores.terra],
  });
  return {
    L: dim.L, A: dim.A, P: dim.P, hInst, baseY, baseZ, dim, trilhos, layout, modulosPorId, entradas, config,
    chaveBase: `${c.id}|${c.familyId}|${c.typeId ?? ''}|${c.levelId}|${c.x},${c.y},${c.z},${c.rotation},${c.mirrored ? 1 : 0}|${geometria}`,
    geometria,
  };
}

function valorDoParametroTexto(p: Pick<Project, 'componentFamilies'>, c: Component, id: string, padrao: string): string {
  const f = p.componentFamilies?.[c.familyId];
  const tipo = f?.tipos.find((t) => t.id === (c.typeId ?? f.tipoPadrao));
  const bruto: Valor | undefined = c.values?.[id] ?? tipo?.valores?.[id] ?? f?.parametros.find((x) => x.id === id)?.padrao;
  return typeof bruto === 'string' ? bruto : padrao;
}

function contextoDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component): ContextoQuadro {
  const f = p.componentFamilies?.[c.familyId];
  const guardado = CACHE_CONTEXTO.get(c);
  if (guardado && guardado.familia === f && guardado.tipoId === c.typeId && guardado.values === c.values && guardado.modulos === c.modulos && guardado.ligacoes === c.ligacoes) {
    return guardado.ctx;
  }
  const ctx = montarContexto(p, c);
  CACHE_CONTEXTO.set(c, { familia: f, tipoId: c.typeId, values: c.values, modulos: c.modulos, ligacoes: c.ligacoes, ctx });
  return ctx;
}

function alturaDoComponenteM(p: Project, c: Component): number {
  const elevacao = levelElevation(p, c.levelId);
  const f = p.componentFamilies?.[c.familyId];
  const temHInst = f?.parametros.some((x) => x.id === 'hInst') || f?.tipos.some((t) => Object.prototype.hasOwnProperty.call(t.valores, 'hInst'));
  const hInst = temHInst ? valorDoParametro(p, c, 'hInst', 0) : 0;
  return elevacao + c.z + hInst / 1000;
}

function posicaoMundoDoPonto(p: Project, c: Component): [number, number, number] {
  return [c.x, c.y, alturaDoComponenteM(p, c)];
}

function localXDoDestino(c: Pick<Component, 'x' | 'y' | 'rotation' | 'mirrored'>, destino: [number, number, number]): number {
  const dx = destino[0] - c.x;
  const dy = destino[1] - c.y;
  const cos = Math.cos(c.rotation);
  const sen = Math.sin(c.rotation);
  const lx = dx * cos + dy * sen;
  return c.mirrored ? -lx : lx;
}

function matrizDoQuadro(c: Component): number[] {
  return matrizDoComponente(c);
}

function pontoLocalFamiliaNoMundo(p: Project, c: Component, localMm: [number, number, number]): [number, number, number] {
  const m = matrizDoQuadro(c);
  const x = localMm[0] / 1000;
  const y = localMm[1] / 1000;
  const z = localMm[2] / 1000;
  const g = (i: number): number => m[i] ?? 0;
  return [
    g(0) * x + g(4) * y + g(8) * z + g(12),
    g(1) * x + g(5) * y + g(9) * z + g(13),
    g(2) * x + g(6) * y + g(10) * z + g(14) + levelElevation(p, c.levelId),
  ];
}

function origemMundoDoComponente(p: Project, c: Component): [number, number, number] {
  // Posição do centro da instância sem a geometria da família: suficiente para custo e fallback; o motor refina pelas ligações.
  return [c.x, c.y, levelElevation(p, c.levelId) + c.z];
}

function assinaturaDaRede(p: Project): string {
  return memoRede(p, () => {
    const partes: string[] = [];
    for (const id of Object.keys(p.elements).sort()) {
      const e = p.elements[id];
      if (e?.kind !== 'component') continue;
      const comp = e as Component;
      if (ehPontoEletrico(p, comp as unknown)) continue;
      const ligs = comp.ligacoes ? Object.entries(comp.ligacoes).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}>${v.componenteId}:${v.ligacaoId}`).join(',') : '';
      partes.push(`${comp.id}|${comp.familyId}|${comp.typeId ?? ''}|${comp.levelId}|${comp.x},${comp.y},${comp.z},${comp.rotation},${comp.mirrored ? 1 : 0}|${comp.caixaId ?? ''}|${ligs}`);
    }
    return partes.sort().join(';');
  });
}

const MEMO_REDE = new WeakMap<Project, string>();
function memoRede(p: Project, calcular: () => string): string {
  const g = MEMO_REDE.get(p);
  if (g !== undefined) return g;
  const v = calcular();
  MEMO_REDE.set(p, v);
  return v;
}

interface ArestaRede {
  para: Id;
  ligSaida: string;
  ligChegada: string;
  custo: number;
}

interface GrafoRede {
  adj: Map<Id, ArestaRede[]>;
}

const CACHE_GRAFO = new WeakMap<Project, { rede: string; grafo: GrafoRede }>();

function grafoDaRede(p: Project, rede: string): GrafoRede {
  const guardado = CACHE_GRAFO.get(p);
  if (guardado && guardado.rede === rede) return guardado.grafo;
  const adj = new Map<Id, ArestaRede[]>();
  const poe = (de: Id, para: Id, ligSaida: string, ligChegada: string): void => {
    let lista = adj.get(de);
    if (!lista) { lista = []; adj.set(de, lista); }
    if (lista.some((x) => x.para === para && x.ligSaida === ligSaida && x.ligChegada === ligChegada)) return;
    const a = origemMundoDoComponente(p, p.elements[de] as Component);
    const b = origemMundoDoComponente(p, p.elements[para] as Component);
    const custo = 1 + Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    lista.push({ para, ligSaida, ligChegada, custo });
  };
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id];
    if (!e || e.kind !== 'component') continue;
    for (const [ligId, cx] of Object.entries(e.ligacoes ?? {})) {
      const outro = p.elements[cx.componenteId];
      if (!outro || outro.kind !== 'component') continue;
      poe(id, cx.componenteId, ligId, cx.ligacaoId);
      poe(cx.componenteId, id, cx.ligacaoId, ligId);
    }
    if (e.caixaId !== undefined && p.elements[e.caixaId]?.kind === 'component') {
      poe(id, e.caixaId, '', '');
      poe(e.caixaId, id, '', '');
    }
  }
  const grafo = { adj };
  CACHE_GRAFO.set(p, { rede, grafo });
  return grafo;
}

function caminhoEntre(grafo: GrafoRede, inicio: Id, alvo: Id, ligacaoInicial: string): { portas: PortaCaminhoFluxo[]; componentes: Id[]; custo: number } | null {
  if (inicio === alvo) return { portas: [{ componenteId: inicio, ligacaoId: ligacaoInicial }], componentes: [], custo: 0 };
  const dist = new Map<Id, number>([[inicio, 0]]);
  const anterior = new Map<Id, { de: Id; ligSaida: string; ligChegada: string }>();
  const abertos = new Set<Id>([inicio]);
  // A primeira aresta precisa sair pelo id de entrada escolhido do quadro.
  const vizinhosIniciais = (grafo.adj.get(inicio) ?? []).filter((a) => a.ligSaida === ligacaoInicial);
  if (vizinhosIniciais.length === 0) return null;
  for (const a of vizinhosIniciais) {
    dist.set(a.para, a.custo);
    anterior.set(a.para, { de: inicio, ligSaida: ligacaoInicial, ligChegada: a.ligChegada });
    abertos.add(a.para);
  }
  const visitados = new Set<Id>();
  while (abertos.size > 0) {
    let atual: Id | undefined;
    for (const id of abertos) {
      if (visitados.has(id)) continue;
      if (atual === undefined || (dist.get(id) ?? Infinity) < (dist.get(atual) ?? Infinity)) atual = id;
    }
    if (atual === undefined) break;
    abertos.delete(atual);
    visitados.add(atual);
    if (atual === alvo) break;
    for (const a of grafo.adj.get(atual) ?? []) {
      if (a.ligSaida === '') {
        // Vínculo de caixa (dispositivo dentro da caixa): só depois de chegar ao componente, sem consumir porta.
      }
      const d = (dist.get(atual) ?? 0) + a.custo;
      if (d < (dist.get(a.para) ?? Infinity) - 1e-12) {
        dist.set(a.para, d);
        anterior.set(a.para, { de: atual, ligSaida: a.ligSaida, ligChegada: a.ligChegada });
        abertos.add(a.para);
      }
    }
  }
  if (!dist.has(alvo)) return null;
  const hops: Array<{ de: Id; para: Id; ligSaida: string; ligChegada: string }> = [];
  for (let no = alvo; no !== inicio;) {
    const ant = anterior.get(no);
    if (!ant) return null;
    hops.push({ de: ant.de, para: no, ligSaida: ant.ligSaida, ligChegada: ant.ligChegada });
    no = ant.de;
  }
  hops.reverse();
  const portas: PortaCaminhoFluxo[] = [{ componenteId: inicio, ligacaoId: ligacaoInicial }];
  const componentes: Id[] = [];
  for (let i = 0; i < hops.length; i++) {
    const h = hops[i]!;
    if (h.ligChegada !== '') portas.push({ componenteId: h.para, ligacaoId: h.ligChegada });
    else portas.push({ componenteId: h.para, ligacaoId: '' });
    if (h.para !== alvo) componentes.push(h.para);
    const prox = hops[i + 1];
    if (prox && prox.ligSaida !== '' && prox.ligSaida !== h.ligChegada) portas.push({ componenteId: h.para, ligacaoId: prox.ligSaida });
  }
  return { portas, componentes, custo: dist.get(alvo) ?? 0 };
}

function polilinhaDasPortas(p: Project, quadro: Component, fluxo: { entrada: EntradaBase; portas: PortaCaminhoFluxo[]; pontoInicialId?: Id }): { pontos: Array<[number, number, number]>; componentes: Id[] } {
  const pontos: Array<[number, number, number]> = [];
  const componentes = new Set<Id>();
  for (const porta of fluxo.portas) {
    if (porta.componenteId === quadro.id) {
      pontos.push(pontoLocalFamiliaNoMundo(p, quadro, fluxo.entrada.posicao));
      continue;
    }
    const e = p.elements[porta.componenteId];
    if (!e || e.kind !== 'component') continue;
    if (porta.componenteId !== fluxo.pontoInicialId) componentes.add(porta.componenteId);
    // Fallback: origem da instância (o motor 3D refina pelas ligações resolvidas de cada peça).
    pontos.push(origemMundoDoComponente(p, e));
  }
  const alvo = fluxo.pontoInicialId ? p.elements[fluxo.pontoInicialId] : undefined;
  if (alvo?.kind === 'component') pontos.push(posicaoMundoDoPonto(p, alvo));
  return { pontos: limparPontos3(pontos), componentes: [...componentes].sort() };
}

function limparPontos3(pontos: Array<[number, number, number]>): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (const q of pontos) {
    const u = out[out.length - 1];
    if (u && Math.hypot(q[0] - u[0], q[1] - u[1], q[2] - u[2]) < 1e-7) continue;
    out.push(q);
  }
  return out;
}

function funcaoDaFase(m: ModuloQuadro | undefined): FuncaoFioQuadro {
  return m?.fase === 'S' ? 'faseS' : m?.fase === 'T' ? 'faseT' : 'faseR';
}

function diametroDoPapel(papel: PapelCondutorFluxo, config: ConfigFiacaoQuadroEfetiva, m: ModuloQuadro | undefined, secao: number): { funcao: FuncaoFioQuadro; cor: CorFioQuadro; material: string; diametroMm: number } {
  const funcao: FuncaoFioQuadro = papel === 'fase' ? funcaoDaFase(m) : papel;
  const cor = corDoFioQuadro(funcao, config);
  return { funcao, cor, material: materialDoIsolamentoDoFio(cor), diametroMm: diametroExternoDoFio(secao) };
}

function pontosInternos(
  p: Pick<Project, 'componentFamilies'>,
  c: Component,
  ctx: ContextoQuadro,
  modulo: ModuloQuadro,
  borneLayout: [number, number, number],
  borneFamilia: [number, number, number],
  entrada: EntradaBase,
  secao: number,
  config: ConfigFiacaoQuadroEfetiva,
): CondutorFluxoQuadro[] {
  const papeis: PapelCondutorFluxo[] = ['fase', 'neutro', 'terra'];
  const borneId = `borne_saida_${modulo.id}`;
  const mapa = new Map<string, PontoRoteavelFiacao>();
  mapa.set(borneId, { id: borneId, posicao: borneLayout, fuga: { dx: 0, dz: -12 } });
  const fugaEntrada = { dx: -entrada.direcao[0] * 12, dz: -entrada.direcao[2] * 12 };
  mapa.set(entrada.pontoId, { id: entrada.pontoId, posicao: entrada.posicaoLayout, fuga: fugaEntrada });
  const obstaculos: RetanguloObstaculoFiacao[] = [];
  for (const d of ctx.layout) {
    obstaculos.push({ x: d.xInicioMm, z: d.zCentroMm - d.alturaMm / 2, largura: d.larguraMm, altura: d.alturaMm, tipo: 'modulo' });
  }
  for (const b of barramentosDoQuadro(c)) {
    if (!b || typeof b !== 'object') continue;
    const info = infoDoBarramento(p as Project, c, b, ctx.trilhos);
    obstaculos.push({ ...info.retangulo, tipo: 'barramento' });
  }
  const fios: FioRoteavelFiacao[] = papeis.map((papel, i) => ({
    id: papel,
    de: borneId,
    para: entrada.pontoId,
    diametroMm: diametroExternoDoFio(secao),
    grupo: papel,
    ordem: i,
  }));
  const fileiras = new Map<number, { indice: number; zMin: number; zMax: number }>();
  for (const d of ctx.layout) {
    if (!(d.trilho >= 1)) continue;
    const r = { zMin: d.zCentroMm - d.alturaMm / 2, zMax: d.zCentroMm + d.alturaMm / 2 };
    const atual = fileiras.get(d.trilho);
    if (!atual) fileiras.set(d.trilho, { indice: d.trilho, ...r });
    else { atual.zMin = Math.min(atual.zMin, r.zMin); atual.zMax = Math.max(atual.zMax, r.zMax); }
  }
  let rotas: Map<string, { pontos2d: Array<[number, number]>; semRota: boolean }>;
  try {
    const res = rotearFiosNoPlano({
      L: ctx.L, A: ctx.A, P: ctx.P,
      obstaculos,
      pontos: mapa,
      fios,
      margemObstaculoMm: 2,
      margemBordaMm: Math.min(4, Math.min(ctx.L, ctx.A) / 4),
      folgaMm: 0.5,
      fatorRaioCurva: 3,
      fileiras: [...fileiras.values()].sort((a, b) => a.indice - b.indice),
    });
    rotas = res.rotas;
  } catch {
    rotas = new Map();
  }
  return papeis.map((papel) => {
    const meta = diametroDoPapel(papel, config, modulo, secao);
    const rota = rotas.get(papel);
    let pontosLayout: Array<[number, number]> = rota && !rota.semRota && rota.pontos2d.length >= 2 ? rota.pontos2d : [];
    if (pontosLayout.length < 2) {
      // Reserva ortogonal simples: sai do borne, corre no canal do fundo/base e sobe/desce até a entrada.
      const zCanal = borneLayout[2] < ctx.A / 2 ? Math.max(4, borneLayout[2] - 12) : Math.min(ctx.A - 4, borneLayout[2] + 12);
      pontosLayout = [
        [borneLayout[0], borneLayout[2]],
        [borneLayout[0], zCanal],
        [entrada.posicaoLayout[0], zCanal],
        [entrada.posicaoLayout[0], entrada.posicaoLayout[2]],
      ];
    }
    const pontosLocais: Array<[number, number, number]> = pontosLayout.map(([x, z]) => [x, borneLayout[1] + ctx.baseY, z + ctx.baseZ]);
    // Pontas exatas no borne e na entrada.
    pontosLocais[0] = [...borneFamilia];
    pontosLocais[pontosLocais.length - 1] = [...entrada.posicao];
    return {
      papel,
      funcao: meta.funcao,
      cor: meta.cor,
      material: meta.material,
      secaoMm2: secao,
      diametroMm: meta.diametroMm,
      pontosLocais,
    };
  });
}

function assinaturaDoCircuito(
  p: Project,
  ctx: ContextoQuadro,
  circuito: CircuitoEletrico,
  modulo: ModuloQuadro | undefined,
  alocacao: ReadonlyMap<string, Id>,
  rede: string,
): string {
  const disp = modulo ? ctx.layout.find((d) => d.moduloId === modulo.id) : undefined;
  const moduloDados = modulo && disp ? {
    m: [modulo.id, modulo.tipo, modulo.polos, modulo.corrente, modulo.fase ?? '', modulo.circuitoId ?? '', modulo.circuitosIds ?? [], modulo.rotulo ?? '', modulo.ligado ?? true],
    d: [disp.xInicioMm, disp.xCentroMm, disp.zCentroMm, disp.alturaMm, disp.larguraMm, disp.yFrontalMm, disp.profundidadeMm, disp.trilho, disp.slot],
  } : null;
  const pontos = circuito.pontos.map((pt) => {
    const e = p.elements[pt.componenteId];
    if (!e || e.kind !== 'component') return [pt.componenteId, null];
    const ligs = e.ligacoes ? Object.entries(e.ligacoes).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}>${v.componenteId}:${v.ligacaoId}`).join(',') : '';
    return [pt.componenteId, e.familyId, e.levelId, e.x, e.y, e.z, e.rotation, e.mirrored ? 1 : 0, e.caixaId ?? '', ligs];
  });
  const ocupadas = [...alocacao.entries()].sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify({
    quadro: ctx.chaveBase,
    rede,
    circuito: [circuito.id, circuito.nome, circuito.tipo, circuito.tensao, circuito.quadroId ?? '', circuito.entradaQuadroId ?? '', pontos],
    modulo: moduloDados,
    alocacao: ocupadas,
  });
}

function resolverCircuito(
  p: Project,
  quadro: Component,
  ctx: ContextoQuadro,
  circuito: CircuitoEletrico,
  modulo: ModuloQuadro | undefined,
  alocacao: ReadonlyMap<string, Id>,
): FluxoCircuitoQuadro {
  const avisos: AvisoFluxoQuadro[] = [];
  const disp = modulo ? ctx.layout.find((d) => d.moduloId === modulo.id) : undefined;
  const ativo = modulo && !ehPassivo(modulo.tipo);
  const borneLayout: [number, number, number] | undefined = disp ? [disp.borneSaida.posicao[0], disp.borneSaida.posicao[1], disp.borneSaida.posicao[2]] : undefined;
  const borneFamilia: [number, number, number] | undefined = borneLayout ? [borneLayout[0], borneLayout[1] + ctx.baseY, borneLayout[2] + ctx.baseZ] : undefined;
  const borneInferior: (PontoNomeadoQuadro & { circuitoId?: Id }) | undefined = disp
    ? { ...disp.borneSaida, circuitoId: modulo?.circuitoId ?? circuito.id, ...(borneFamilia ? { posicao: borneFamilia } : {}) }
    : undefined;
  if (modulo && !ativo) {
    // Blocos passivos (reserva, espaçador, tampa) não alimentam circuito.
    avisos.push({ codigo: 'quadro-fluxo-sem-modulo', severidade: 'aviso', circuitoId: circuito.id, moduloId: modulo.id, mensagem: `O módulo "${modulo.id}" do circuito ${circuito.nome} é passivo e não tem borne de saída ativo.` });
  } else if (!modulo) {
    avisos.push({ codigo: 'quadro-fluxo-sem-modulo', severidade: 'aviso', circuitoId: circuito.id, mensagem: `O circuito ${circuito.nome} ainda não tem módulo atribuído no quadro.` });
  }
  const pontosValidos = circuito.pontos.map((pt) => pt.componenteId).filter((id) => p.elements[id]?.kind === 'component');
  const pontoInicialId = pontosValidos[0];
  const alvoComp = pontoInicialId ? p.elements[pontoInicialId] as Component : undefined;
  // O diferencial que agrupa o circuito não é o disjuntor dele: a corrente dele não dimensiona o eletroduto de um só circuito.
  const necessidade = necessidadeDoCircuito(modulo?.tipo === 'DR2P' || modulo?.tipo === 'DR4P' ? undefined : modulo);
  let ladoDestino: LadoEntradaQuadro = 'topo';
  let destinoMundo: [number, number, number] | null = null;
  if (alvoComp) {
    destinoMundo = posicaoMundoDoPonto(p, alvoComp);
    const centroQuadroZ = levelElevation(p, quadro.levelId) + quadro.z + ctx.hInst / 1000;
    ladoDestino = destinoMundo[2] >= centroQuadroZ ? 'topo' : 'base';
  }
  const destinoLocalX = destinoMundo ? localXDoDestino(quadro, destinoMundo) : ctx.L / 2;
  const rede = assinaturaDaRede(p);
  const grafo = grafoDaRede(p, rede);

  const caminhoParaEntrada = (entrada: EntradaBase): { portas: PortaCaminhoFluxo[]; componentes: Id[]; custo: number } | null => {
    if (!pontoInicialId) return null;
    if (!entrada.conexao) return null;
    return caminhoEntre(grafo, quadro.id, pontoInicialId, entrada.id);
  };

  const manual = typeof circuito.entradaQuadroId === 'string' && circuito.entradaQuadroId.trim() !== '';
  const manualId = manual ? circuito.entradaQuadroId!.trim() : '';
  const ladoDoDestino = ladoDestino === 'topo' ? 'topo' : ladoDestino === 'base' ? 'base' : ladoDestino;
  const candidatasDoLado = ctx.entradas.filter((e) => e.lado === ladoDoDestino);
  type Candidata = { entrada: EntradaBase; tier: number; caminho: { portas: PortaCaminhoFluxo[]; componentes: Id[]; custo: number } | null; ocupadaPorOutro: boolean; fisicaEstrangeira: boolean; dist: number };
  const avaliar = (e: EntradaBase): Candidata => {
    const ocupante = alocacao.get(e.id);
    const ocupadaPorOutro = ocupante !== undefined && ocupante !== circuito.id;
    const caminho = e.conectada ? caminhoParaEntrada(e) : null;
    const fisicaEstrangeira = e.conectada && caminho === null;
    const tier = ocupadaPorOutro || fisicaEstrangeira ? 2 : e.conectada && caminho !== null ? 0 : 1;
    const dist = Math.abs(e.posicaoLayout[0] - destinoLocalX) + Math.abs(e.posicaoLayout[0] - destinoLocalX) * 0.001;
    return { entrada: e, tier, caminho, ocupadaPorOutro, fisicaEstrangeira, dist };
  };

  let escolhida: EntradaBase | undefined;
  let caminhoEscolhido: { portas: PortaCaminhoFluxo[]; componentes: Id[]; custo: number } | null = null;
  let ocupada = false;
  if (manual) {
    const cand = ctx.entradas.find((e) => e.id === manualId);
    if (!cand) {
      avisos.push({
        codigo: 'quadro-fluxo-entrada-invalida', severidade: 'aviso', circuitoId: circuito.id,
        ...(modulo ? { moduloId: modulo.id } : {}), entradaId: manualId,
        diametroNecessarioMm: necessidade.diametroNecessarioMm, dnNecessario: necessidade.dnNecessario,
        mensagem: `A entrada manual "${manualId}" do circuito ${circuito.nome} não existe no quadro; diâmetro necessário: DN ${necessidade.dnNecessario} mm.`,
      });
    } else {
      const av = avaliar(cand);
      escolhida = cand;
      caminhoEscolhido = av.caminho;
      ocupada = av.ocupadaPorOutro || av.fisicaEstrangeira;
    }
  }
  if (!escolhida) {
    const avaliadas = candidatasDoLado.map(avaliar).sort((a, b) => a.tier - b.tier || a.dist - b.dist || a.entrada.id.localeCompare(b.entrada.id));
    const primeira = avaliadas[0] ?? [...ctx.entradas].map(avaliar).sort((a, b) => a.tier - b.tier || a.dist - b.dist || a.entrada.id.localeCompare(b.entrada.id))[0];
    if (primeira) {
      escolhida = primeira.entrada;
      caminhoEscolhido = primeira.caminho;
      ocupada = primeira.ocupadaPorOutro || primeira.fisicaEstrangeira;
    }
  }
  let entradaFinal: EntradaFluxoQuadro | undefined;
  if (!escolhida) {
    avisos.push({
      codigo: 'quadro-fluxo-sem-entrada', severidade: 'erro', circuitoId: circuito.id,
      ...(modulo ? { moduloId: modulo.id } : {}),
      diametroNecessarioMm: necessidade.diametroNecessarioMm, dnNecessario: necessidade.dnNecessario,
      mensagem: `O quadro não tem entrada de eletroduto disponível para o circuito ${circuito.nome}; diâmetro necessário: DN ${necessidade.dnNecessario} mm.`,
    });
  } else {
    entradaFinal = { ...escolhida, ocupada };
    if (ocupada) {
      avisos.push({
        codigo: 'quadro-fluxo-entrada-ocupada', severidade: 'aviso', circuitoId: circuito.id,
        ...(modulo ? { moduloId: modulo.id } : {}), entradaId: escolhida.id,
        diametroNecessarioMm: necessidade.diametroNecessarioMm, dnNecessario: necessidade.dnNecessario,
        mensagem: `A entrada "${escolhida.id}" do circuito ${circuito.nome} está ocupada; use outra entrada. Diâmetro necessário: DN ${necessidade.dnNecessario} mm.`,
      });
    }
    if (escolhida.dn < necessidade.dnNecessario - 1e-9) {
      avisos.push({
        codigo: 'quadro-fluxo-entrada-insuficiente', severidade: 'aviso', circuitoId: circuito.id,
        ...(modulo ? { moduloId: modulo.id } : {}), entradaId: escolhida.id,
        diametroNecessarioMm: necessidade.diametroNecessarioMm, dnNecessario: necessidade.dnNecessario,
        mensagem: `A entrada "${escolhida.id}" tem DN ${escolhida.dn} mm e é insuficiente para o circuito ${circuito.nome}; diâmetro necessário: DN ${necessidade.dnNecessario} mm.`,
      });
    }
  }
  const caminho = escolhida ? (caminhoEscolhido ?? (escolhida.conectada ? caminhoParaEntrada(escolhida) : null)) : null;
  const portas = caminho?.portas ?? [];
  const traj = escolhida ? polilinhaDasPortas(p, quadro, { entrada: escolhida, portas, ...(pontoInicialId ? { pontoInicialId } : {}) }) : { pontos: [] as Array<[number, number, number]>, componentes: [] as Id[] };
  const semCaminho = !pontoInicialId || portas.length < 2;
  if (escolhida && semCaminho) {
    avisos.push({
      codigo: 'quadro-fluxo-sem-caminho', severidade: 'aviso', circuitoId: circuito.id,
      ...(modulo ? { moduloId: modulo.id } : {}), entradaId: escolhida.id,
      diametroNecessarioMm: necessidade.diametroNecessarioMm, dnNecessario: necessidade.dnNecessario,
      mensagem: `O circuito ${circuito.nome} não chega à entrada "${escolhida.id}" pelas ligações existentes.`,
    });
  }
  const condutores = ativo && borneLayout && borneFamilia && escolhida
    ? pontosInternos(p, quadro, ctx, modulo, borneLayout, borneFamilia, escolhida, necessidade.secaoMm2, ctx.config)
    : [];
  const fluxo: FluxoCircuitoQuadro = {
    circuitoId: circuito.id,
    circuitoNome: circuito.nome,
    quadroId: quadro.id,
    ...(modulo ? { moduloId: modulo.id } : {}),
    ...(borneInferior ? { borneInferior } : {}),
    ...(escolhida ? { entradaId: escolhida.id, entrada: entradaFinal } : {}),
    entradaManual: manual,
    ladoDestino,
    condutores,
    ...(pontoInicialId ? { pontoInicialId } : {}),
    caminho: portas,
    componentesRede: traj.componentes,
    trajetoExterno: traj.pontos,
    semModulo: !modulo || !ativo,
    semCaminho,
    secaoSugeridaMm2: necessidade.secaoMm2,
    dnNecessario: necessidade.dnNecessario,
    diametroNecessarioMm: necessidade.diametroNecessarioMm,
    avisos,
    chave: '',
  };
  if (escolhida && !alocacao.has(escolhida.id)) (alocacao as Map<string, Id>).set(escolhida.id, circuito.id);
  return fluxo;
}

function ordenarCircuitosDoQuadro(p: Project, quadroId: Id, modulos: readonly ModuloQuadro[] | undefined): CircuitoEletrico[] {
  const cs = Object.values(p.circuitosEletricos ?? {}).filter((c) => c.quadroId === quadroId);
  const ordemModulo = new Map<Id, number>();
  (modulos ?? []).forEach((m, i) => {
    for (const id of circuitosDoModulo(m)) if (!ordemModulo.has(id)) ordemModulo.set(id, i);
  });
  return cs.sort((a, b) => {
    const oa = ordemModulo.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const ob = ordemModulo.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return oa - ob || a.id.localeCompare(b.id);
  });
}

/** Resolve o fluxo de todos os circuitos de um quadro, com cache por circuito. */
export function resolverFluxoDoQuadro(p: Project, quadroId: Id): ResultadoFluxoQuadro {
  const quadroEl = p.elements[quadroId];
  if (!quadroEl || quadroEl.kind !== 'component') {
    return { quadroId, circuitos: [], porCircuito: new Map(), avisos: [] };
  }
  const quadro = quadroEl;
  const ctx = contextoDoQuadro(p, quadro);
  const circuitos = ordenarCircuitosDoQuadro(p, quadroId, quadro.modulos);
  const rede = assinaturaDaRede(p);
  const alocacao = new Map<string, Id>();
  const saida: FluxoCircuitoQuadro[] = [];
  for (const circuito of circuitos) {
    const modulo = moduloDoCircuitoNoQuadro(quadro, circuito.id);
    const assinatura = assinaturaDoCircuito(p, ctx, circuito, modulo, alocacao, rede);
    const chave = `${quadroId}|${circuito.id}`;
    let fluxo: FluxoCircuitoQuadro;
    const guardado = CACHE_FLUXO.get(chave);
    if (guardado && guardado.assinatura === assinatura) {
      diagnosticoFluxoQuadro.acertos += 1;
      fluxo = guardado.fluxo;
    } else {
      if (guardado) diagnosticoFluxoQuadro.invalidacoes += 1;
      diagnosticoFluxoQuadro.calculos += 1;
      fluxo = resolverCircuito(p, quadro, ctx, circuito, modulo, alocacao);
      const chaveFinal = assinatura;
      // A assinatura final inclui a alocação resultante (a do circuito atual não muda as anteriores).
      const registro: FluxoCircuitoQuadro = { ...fluxo, chave: chaveFinal };
      CACHE_FLUXO.set(chave, { assinatura: assinatura, fluxo: registro });
      if (CACHE_FLUXO.size > TETO_CACHE_FLUXO) {
        const primeiro = CACHE_FLUXO.keys().next().value;
        if (primeiro !== undefined) CACHE_FLUXO.delete(primeiro);
      }
      fluxo = registro;
    }
    if (fluxo.entradaId && !alocacao.has(fluxo.entradaId)) alocacao.set(fluxo.entradaId, circuito.id);
    saida.push(fluxo);
  }
  const porCircuito = new Map(saida.map((f) => [f.circuitoId, f] as const));
  const avisos = saida.flatMap((f) => f.avisos);
  return { quadroId, circuitos: saida, porCircuito, avisos };
}

/** Fluxo de um circuito do quadro (o mesmo cálculo cacheado de `resolverFluxoDoQuadro`). */
export function resolverFluxoDoCircuito(p: Project, quadroId: Id, circuitoId: Id): FluxoCircuitoQuadro | null {
  const res = resolverFluxoDoQuadro(p, quadroId);
  return res.porCircuito.get(circuitoId) ?? null;
}

/** Lista de entradas de eletroduto do quadro (com lado, DN, posição local e ligação física). */
export function entradasDeEletrodutoDoQuadro(p: Pick<Project, 'componentFamilies'>, c: Component): EntradaFluxoQuadro[] {
  const ctx = contextoDoQuadro(p, c);
  return ctx.entradas.map((e) => ({
    id: e.id,
    pontoId: e.pontoId,
    nome: e.nome,
    lado: e.lado,
    posicao: e.posicao,
    posicaoLayout: e.posicaoLayout,
    direcao: e.direcao,
    dn: e.dn,
    conectada: e.conectada,
    ocupada: false,
    ...(e.conexao ? { conexao: e.conexao } : {}),
  }));
}

/** Bornes inferiores nomeados dos módulos com circuito atribuído (um por módulo). */
export function bornesInferioresComCircuito(p: Pick<Project, 'componentFamilies'>, c: Component): Array<PontoNomeadoQuadro & { circuitoId: Id }> {
  const dim = dimensoesBasicasDoQuadro(p, c);
  const trilhos = trilhosDoQuadro(p, c);
  const disp = disporModulosQuadro(c.modulos ?? [], {
    L: dim.L, A: dim.A, P: dim.P,
    trilhos: Math.max(1, trilhos.length),
    posicoesPorTrilho: Math.max(1, ...trilhos.map((t) => Math.max(0, Math.round(t.comprimentoModulos))), dim.posicoesPorTrilho),
    trilhosConfig: trilhos,
  });
  const ctx = contextoDoQuadro(p, c);
  const out: Array<PontoNomeadoQuadro & { circuitoId: Id }> = [];
  for (const d of disp) {
    const m = ctx.modulosPorId.get(d.moduloId);
    if (!m) continue;
    const circuitoId = circuitoDoModuloNoQuadro(m);
    if (!circuitoId) continue;
    out.push({
      ...d.borneSaida,
      circuitoId,
      posicao: [d.borneSaida.posicao[0], d.borneSaida.posicao[1] + ctx.baseY, d.borneSaida.posicao[2] + ctx.baseZ],
    });
  }
  return out;
}

/** Módulo do quadro que representa o circuito (atalho público). */
export function moduloDoCircuito(quadro: Pick<Component, 'modulos'>, circuitoId: Id): ModuloQuadro | undefined {
  return moduloDoCircuitoNoQuadro(quadro, circuitoId);
}

export interface DestaqueFluxo {
  circuitoIds: Id[];
  quadroId?: Id;
  moduloIds: Id[];
  idsPontos: Id[];
  idsRede: Id[];
  idsElementos: Id[];
}

/** Destaque do circuito inteiro (pontos, eletrodutos/caixas do trajeto e o módulo/disjuntor no quadro). */
export function destaqueDoCircuito(p: Project, circuitoId: Id, quadroId?: Id): DestaqueFluxo {
  const circuito = p.circuitosEletricos?.[circuitoId];
  if (!circuito) return { circuitoIds: [], moduloIds: [], idsPontos: [], idsRede: [], idsElementos: [] };
  const qid = quadroId ?? circuito.quadroId;
  const idsPontos = circuito.pontos.map((pt) => pt.componenteId).filter((id) => p.elements[id]?.kind === 'component');
  const moduloIds: Id[] = [];
  const idsRede = new Set<Id>();
  if (qid) {
    const q = p.elements[qid];
    if (q?.kind === 'component') {
      const modulo = moduloDoCircuitoNoQuadro(q, circuitoId);
      if (modulo) moduloIds.push(modulo.id);
      const fluxo = resolverFluxoDoCircuito(p, qid, circuitoId);
      for (const cid of fluxo?.componentesRede ?? []) idsRede.add(cid);
    }
  }
  const idsElementos = [...new Set([...idsPontos, ...idsRede])];
  return {
    circuitoIds: [circuitoId],
    ...(qid ? { quadroId: qid } : {}),
    moduloIds,
    idsPontos,
    idsRede: [...idsRede],
    idsElementos,
  };
}

/** Destaque a partir de um disjuntor/módulo selecionado no quadro: o circuito inteiro que ele protege. */
export function destaqueDoDisjuntor(p: Project, quadroId: Id, moduloId: Id): DestaqueFluxo {
  const q = p.elements[quadroId];
  if (!q || q.kind !== 'component') return { circuitoIds: [], moduloIds: [moduloId], idsPontos: [], idsRede: [], idsElementos: [] };
  const m = (q.modulos ?? []).find((x) => x.id === moduloId);
  const circuitos = m ? circuitosDoModulo(m) : [];
  if (circuitos.length === 0) return { circuitoIds: [], quadroId, moduloIds: [moduloId], idsPontos: [], idsRede: [], idsElementos: [] };
  const pontos = new Set<Id>();
  const rede = new Set<Id>();
  for (const cid of circuitos) {
    const d = destaqueDoCircuito(p, cid, quadroId);
    for (const id of d.idsPontos) pontos.add(id);
    for (const id of d.idsRede) rede.add(id);
  }
  return {
    circuitoIds: circuitos,
    quadroId,
    moduloIds: [moduloId],
    idsPontos: [...pontos],
    idsRede: [...rede],
    idsElementos: [...new Set([...pontos, ...rede])],
  };
}

/** Destaque do disjuntor/módulo no quadro para um circuito (seleção de circuito no painel). */
export function destaqueDoModuloDoCircuito(p: Project, quadroId: Id, circuitoId: Id): DestaqueFluxo {
  return destaqueDoCircuito(p, circuitoId, quadroId);
}

/** Avisos de entrada ocupada/insuficiente resumidos (para painel): lista única dos circuitos do quadro. */
export function avisosDoFluxoDoQuadro(p: Project, quadroId: Id): AvisoFluxoQuadro[] {
  return resolverFluxoDoQuadro(p, quadroId).avisos;
}
