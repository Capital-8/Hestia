import { ligacoesDoComponenteNoMundo, resolverComponente, type LigacaoNoMundo } from '@hestia/engine';
import { pointInPolygon, type Vec2 } from '@hestia/geom';
import {
  ceilingPolygon,
  ceilingTypeThickness,
  ceilingsOnLevel,
  ID_LAMPADA,
  isComponent,
  levelElevation,
  type Command,
  type Component,
  type Familia,
  type Id,
  type Project,
} from '@hestia/model';

/*
 * Encaixe da lâmpada avulsa no soquete de uma luminária: a ligação `soquete` da lâmpada (base no centro em z = 0, eixo −Z)
 * vai ao encontro da ligação `soquete` mais próxima no mesmo nível, com a base coincidindo com o soquete e o corpo da
 * lâmpada alinhado ao sentido para fora do soquete da luminária (o eixo local +Z da lâmpada segue essa direção). Sem alvo
 * dentro do alcance, a lâmpada fica apoiada no forro (face inferior, corpo para baixo) ou na superfície apontada (base na
 * superfície, corpo para cima), nunca flutuando nem atravessando o forro: o tubular T8 fica deitado na horizontal, centrado
 * no clique. Soquete de outro tipo (ex.: GU10 num spot) não recebe a lâmpada, devolve o tipo necessário para o aviso e a
 * lâmpada fica apoiada na superfície. O tubular T8, preso pelas pontas, cresce para dentro da calha (sentido oposto ao da
 * boca externa do soquete horizontal).
 *
 * Consulta em índice por projeto/nível, montado uma vez. O índice guarda só as famílias hospedeiras que declaram `soquete`
 * e outra ligação (luminária, não lâmpada); a filtragem barata pelo alcance local evita resolver as luminárias distantes:
 * o cursor só resolve (uma vez, em cache) as que podem alcançar o ponto. Nenhum componente do projeto é alterado.
 */

const RAIO_SOQUETE_M = 0.4;
const TOLERANCIA_BASE_MM = 0.6;
/** Altura de instalação padrão (mm) da lâmpada solta, sem soquete por perto: A60 e T8 (valores típicos, conferir). */
export const ALTURA_PADRAO_LAMPADA_MM = { a60: 2200, t8: 2400 } as const;
/** Tolerância (m) para considerar a direção do soquete horizontal (calha/trilho linear). */
const HORIZONTAL_EPS = 1e-6;

interface PortasDoComponente {
  componente: Component;
  familyId: string;
  typeId: Component['typeId'];
  x: number;
  y: number;
  z: number;
  rotation: number;
  inc0: number | undefined;
  inc1: number | undefined;
  mirrored: boolean;
  valores: Component['values'];
  portas: LigacaoNoMundo[];
}
interface CacheProjeto {
  elementos: Project['elements'];
  familias: Project['componentFamilies'];
  total: number;
  familiasComSoquete: Set<string>;
  porNivel: Map<Id, Id[]>;
  portais: Map<Id, PortasDoComponente>;
  alcances: Map<Id, { componente: Component; alcance: number }>;
  ceusPorNivel: Map<Id, Array<{ poligono: ReturnType<typeof ceilingPolygon>; base: number; topo: number }>>;
}
/** Cache por projeto, validado contra os elementos/famílias/tamanho atuais: nunca serve índice velho de um Project mutado. */
const CACHE = new WeakMap<Project, CacheProjeto>();

function contarElementos(elementos: Project['elements']): number {
  let n = 0;
  for (const _ in elementos) n += 1;
  return n;
}

/** Ligação de soquete da luminária: id `soquete` ou sistema `Soquete` (calha T8 tem também as pontas com outros ids). */
function ehLigacaoSoquete(l: { id: string; sistema?: string | null }): boolean {
  return l.id === 'soquete' || l.sistema === 'Soquete';
}

/** Famílias de luminária que expõem o soquete: ligação de soquete e pelo menos outra (força/eletroduto); a lâmpada tem só o soquete. */
function ehHospedeiraDeSoquete(f: Familia): boolean {
  const ligs = f.ligacoes ?? [];
  return ligs.some(ehLigacaoSoquete) && ligs.some((l) => !ehLigacaoSoquete(l));
}

function cacheDoProjeto(p: Project): CacheProjeto {
  const total = contarElementos(p.elements);
  const guardado = CACHE.get(p);
  if (guardado && guardado.elementos === p.elements && guardado.familias === p.componentFamilies && guardado.total === total) {
    return guardado;
  }
  const familias = new Set<string>();
  for (const f of Object.values(p.componentFamilies ?? {})) {
    if (ehHospedeiraDeSoquete(f)) familias.add(f.id);
  }
  const cache: CacheProjeto = {
    elementos: p.elements,
    familias: p.componentFamilies,
    total,
    familiasComSoquete: familias,
    porNivel: new Map(),
    portais: new Map(),
    alcances: new Map(),
    ceusPorNivel: new Map(),
  };
  CACHE.set(p, cache);
  return cache;
}

/** A família inserida é uma lâmpada avulsa (só a ligação de soquete, ou a família própria de lâmpada). */
export function ehLampadaAvulsa(familia: Familia): boolean {
  if (familia.id === ID_LAMPADA) return true;
  const ligs = familia.ligacoes ?? [];
  return ligs.length > 0 && ligs.every((l) => l.id === 'soquete');
}

function valorBruto(familia: Familia, c: Component, id: string): unknown {
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao)) ?? familia.tipos[0];
  return c.values?.[id] ?? tipo?.valores[id] ?? familia.parametros.find((p) => p.id === id)?.padrao;
}

/** Base elétrica (mm) do catálogo de lâmpada avulsa, para casar com o soquete da luminária; `null` sem base conhecida. */
function baseLampadaDaFamilia(familia: Familia, c: Component): string | null {
  const base = valorBruto(familia, c, 'base');
  return typeof base === 'string' ? base : null;
}

/** Diâmetro da base (mm) do catálogo de lâmpada avulsa, para casar com o soquete da luminária; `null` sem base conhecida. */
function diametroBaseDaFamilia(familia: Familia, c: Component): number | null {
  const base = baseLampadaDaFamilia(familia, c);
  if (base !== null) {
    switch (base) {
      case 'E27': return 27;
      case 'E14': return 14;
      case 'GU10': return 28;
      case 'GU5.3': return 35;
      case 'G13': return 30;
      default: break;
    }
  }
  const db = valorBruto(familia, c, 'DB');
  return typeof db === 'number' && Number.isFinite(db) && db > 0 ? db : null;
}

/**
 * O soquete da luminária recebe a base da lâmpada? Diâmetros do catálogo: 27 = E27, 28 = GU10/MR16 (GU10 e GU5.3
 * compartilham o mesmo soquete de pinos no catálogo `lampada`), 30 = G13, 14 = E14 e 35 = GU5.3. Sem base declarada na
 * lâmpada, vale a comparação de diâmetro de sempre.
 */
function baseCompativelComSoquete(diametroSoqueteM: number, baseLampada: string | null, diametroLampadaMm: number | null): boolean {
  const mm = diametroSoqueteM * 1000;
  if (baseLampada !== null) {
    if (Math.abs(mm - 27) <= TOLERANCIA_BASE_MM) return baseLampada === 'E27';
    if (Math.abs(mm - 28) <= TOLERANCIA_BASE_MM) return baseLampada === 'GU10' || baseLampada === 'GU5.3';
    if (Math.abs(mm - 30) <= TOLERANCIA_BASE_MM) return baseLampada === 'G13';
    if (Math.abs(mm - 14) <= TOLERANCIA_BASE_MM) return baseLampada === 'E14';
    if (Math.abs(mm - 35) <= TOLERANCIA_BASE_MM) return baseLampada === 'GU5.3' || baseLampada === 'GU10';
  }
  return diametroLampadaMm !== null && Math.abs(mm - diametroLampadaMm) <= TOLERANCIA_BASE_MM + 1e-9;
}

/** Formato tubular T8 (base G13): lâmpada de duas pontas. */
function ehTubularT8(familia: Familia, c: Component): boolean {
  const formato = valorBruto(familia, c, 'formato');
  if (formato === 't8') return true;
  return valorBruto(familia, c, 'base') === 'G13';
}

/** Altura de instalação padrão (mm) da lâmpada avulsa solta: T8 em 2,40 m; A60 e demais bulbos em 2,20 m. */
export function alturaPadraoLampadaMm(familia: Familia, c: Component): number {
  return ehTubularT8(familia, c) ? ALTURA_PADRAO_LAMPADA_MM.t8 : ALTURA_PADRAO_LAMPADA_MM.a60;
}

/** Base exigida pelo diâmetro do soquete da luminária (mm): E27/A60, GU10 ou G13/T8. */
function baseDoSoquete(diametroM: number): 'E27' | 'GU10' | 'G13' | null {
  const mm = diametroM * 1000;
  if (Math.abs(mm - 27) <= TOLERANCIA_BASE_MM) return 'E27';
  if (Math.abs(mm - 28) <= TOLERANCIA_BASE_MM) return 'GU10';
  if (Math.abs(mm - 30) <= TOLERANCIA_BASE_MM) return 'G13';
  return null;
}

/** Texto do tipo de lâmpada que o soquete recebe (usado no aviso ao usuário). */
function tipoNecessarioDoSoquete(diametroM: number): string {
  const base = baseDoSoquete(diametroM);
  if (base === 'E27') return 'A60 (E27)';
  if (base === 'GU10') return 'GU10';
  if (base === 'G13') return 'T8 (G13)';
  return `${Math.round(diametroM * 1000)} mm`;
}

/** Forros do nível com o polígono e as cotas absolutas (face inferior `base`, topo `topo`), em cache por projeto. */
function ceusDoNivel(p: Project, cache: CacheProjeto, levelId: Id): Array<{ poligono: ReturnType<typeof ceilingPolygon>; base: number; topo: number }> {
  const existente = cache.ceusPorNivel.get(levelId);
  if (existente) return existente;
  const elevacao = levelElevation(p, levelId);
  const lista = ceilingsOnLevel(p, levelId).map((ce) => {
    const topo = elevacao + ce.heightOffset;
    const tipo = p.ceilingTypes?.[ce.typeId];
    const base = topo - (tipo ? ceilingTypeThickness(tipo) : 0);
    return { poligono: ceilingPolygon(ce), base, topo };
  });
  cache.ceusPorNivel.set(levelId, lista);
  return lista;
}

interface SuperficieDeApoio {
  /** Cota relativa ao nível da superfície de apoio. */
  zRel: number;
  /** Verdadeiro quando a superfície é a face inferior de um forro (o corpo da lâmpada cresce para baixo). */
  teto: boolean;
}

/**
 * Superfície de apoio da lâmpada solta: a face inferior do forro sob o ponto (planta) ou a cota apontada no 3D
 * (`c.z`); sem forro nem cota, o piso do nível. Com `usarAponada = false` ignora uma pose já ajustada (troca de tipo).
 */
function superficieDeApoio(p: Project, cache: CacheProjeto, levelId: Id, c: Component, usarAponada: boolean): SuperficieDeApoio {
  const elevacao = levelElevation(p, levelId);
  const ceus = ceusDoNivel(p, cache, levelId);
  const ceu = ceus.find((x) => pointInPolygon({ x: c.x, y: c.y }, x.poligono));
  if (usarAponada && Math.abs(c.z) > 1e-9) {
    const absoluta = elevacao + c.z;
    if (ceu && absoluta >= ceu.base - 0.02 && absoluta <= ceu.topo + 0.02) return { zRel: ceu.base - elevacao, teto: true };
    return { zRel: c.z, teto: false };
  }
  if (ceu) return { zRel: ceu.base - elevacao, teto: true };
  return { zRel: 0, teto: false };
}

function candidatosDoNivel(p: Project, cache: CacheProjeto, levelId: Id): Id[] {
  const existente = cache.porNivel.get(levelId);
  if (existente) return existente;
  const lista: Id[] = [];
  if (cache.familiasComSoquete.size > 0) {
    for (const e of Object.values(p.elements)) {
      if (isComponent(e) && e.levelId === levelId && cache.familiasComSoquete.has(e.familyId)) lista.push(e.id);
    }
  }
  cache.porNivel.set(levelId, lista);
  return lista;
}

function mesmasPortas(e: PortasDoComponente, c: Component): boolean {
  return e.componente === c
    && e.familyId === c.familyId
    && e.typeId === c.typeId
    && e.x === c.x
    && e.y === c.y
    && e.z === c.z
    && e.rotation === c.rotation
    && e.inc0 === c.inclinacao?.[0]
    && e.inc1 === c.inclinacao?.[1]
    && e.mirrored === c.mirrored
    && e.valores === c.values;
}

/** Alcance local aproximado (m) do componente: a diagonal dos parâmetros L × P cobre qualquer soquete da família. */
function alcanceDoComponente(p: Project, cache: CacheProjeto, c: Component): number {
  const guardado = cache.alcances.get(c.id);
  if (guardado && guardado.componente === c) return guardado.alcance;
  const familia = p.componentFamilies?.[c.familyId];
  const L = familia ? valorBruto(familia, c, 'L') : undefined;
  const P = familia ? valorBruto(familia, c, 'P') : undefined;
  const alcance = typeof L === 'number' && Number.isFinite(L) && typeof P === 'number' && Number.isFinite(P)
    ? Math.hypot(Math.abs(L), Math.abs(P)) / 1000 + 0.02
    : 50;
  cache.alcances.set(c.id, { componente: c, alcance });
  return alcance;
}

function portasDoComponente(p: Project, cache: CacheProjeto, c: Component): LigacaoNoMundo[] {
  const existente = cache.portais.get(c.id);
  if (existente && mesmasPortas(existente, c)) return existente.portas;
  const res = resolverComponente(p, c);
  const portas = ligacoesDoComponenteNoMundo(res, { ...c }).filter((l) => ehLigacaoSoquete(l));
  cache.portais.set(c.id, {
    componente: c,
    familyId: c.familyId,
    typeId: c.typeId,
    x: c.x,
    y: c.y,
    z: c.z,
    rotation: c.rotation,
    inc0: c.inclinacao?.[0],
    inc1: c.inclinacao?.[1],
    mirrored: c.mirrored,
    valores: c.values,
    portas,
  });
  return portas;
}

interface DadosSoquete {
  porta: LigacaoNoMundo;
  distancia: number;
}

interface BuscaSoquete {
  compativel: DadosSoquete | null;
  incompativel: DadosSoquete | null;
}

function buscarSoqueteMaisProximo(
  p: Project,
  levelId: Id,
  at: Vec2 & { z?: number },
  raioM: number,
  excluir?: { id?: Id; familyId?: string },
  diametroBaseMm: number | null = null,
  baseLampada: string | null = null,
): BuscaSoquete {
  const cache = cacheDoProjeto(p);
  const temZ = typeof at.z === 'number' && Number.isFinite(at.z);
  let compativel: DadosSoquete | null = null;
  let incompativel: DadosSoquete | null = null;
  for (const id of candidatosDoNivel(p, cache, levelId)) {
    const c = p.elements[id];
    if (!isComponent(c) || c.levelId !== levelId || !cache.familiasComSoquete.has(c.familyId)) continue;
    if (c.id === excluir?.id || (excluir?.familyId !== undefined && c.familyId === excluir.familyId)) continue;
    // Filtro barato pela posição do componente + alcance local: não resolve geometria de luminárias distantes do cursor.
    const alcance = raioM + alcanceDoComponente(p, cache, c);
    if (Math.abs(c.x - at.x) > alcance || Math.abs(c.y - at.y) > alcance) continue;
    for (const porta of portasDoComponente(p, cache, c)) {
      // Com cota informada (abajur, bancada, laje apontada) considera também a altura: não pega soquete de outro pé-direito.
      const dz = temZ ? porta.posicaoMundo[2] - at.z! : 0;
      const d = Math.hypot(porta.posicaoMundo[0] - at.x, porta.posicaoMundo[1] - at.y, dz);
      if (d > raioM) continue;
      const incompativelBase = diametroBaseMm !== null
        && porta.sistema === 'Soquete'
        && !baseCompativelComSoquete(porta.diametro, baseLampada, diametroBaseMm);
      if (incompativelBase) {
        if (!incompativel || d < incompativel.distancia) incompativel = { porta, distancia: d };
      } else if (!compativel || d < compativel.distancia) {
        compativel = { porta, distancia: d };
      }
    }
  }
  return { compativel, incompativel };
}

/** Posição do soquete mais próximo do ponto, dentro de `raioM` (em 3D quando `at.z` é informado); `null` sem alvo. */
export function soqueteMaisProximo(
  p: Project,
  levelId: Id,
  at: Vec2 & { z?: number },
  raioM = RAIO_SOQUETE_M,
  excluir?: { id?: Id; familyId?: string },
): [number, number, number] | null {
  const melhor = buscarSoqueteMaisProximo(p, levelId, at, raioM, excluir).compativel;
  return melhor ? [melhor.porta.posicaoMundo[0], melhor.porta.posicaoMundo[1], melhor.porta.posicaoMundo[2]] : null;
}

/**
 * Orientação do componente para o eixo local +Z seguir `u` (direção para fora do soquete da luminária): a base da lâmpada
 * fica no soquete e o corpo (bulbo/tubo) se estende nesse sentido. Usa a mesma decomposição `Rz(rotation)·E·Ry(inclinacao)`
 * de `matrizDoComponente`, com `inclinacao = [inc, 0]`. Vetor nulo mantém a pose atual.
 */
function orientacaoParaDirecao(c: Component, u: readonly [number, number, number]): { rotation: number; inclinacao: [number, number] } | null {
  const comprimento = Math.hypot(u[0], u[1], u[2]);
  if (!(comprimento > 1e-12)) return null;
  const dx = u[0] / comprimento;
  const dy = u[1] / comprimento;
  const dz = u[2] / comprimento;
  const inc = Math.acos(Math.max(-1, Math.min(1, dz)));
  const sen = Math.hypot(dx, dy);
  const e = c.mirrored ? -1 : 1;
  const rotation = sen > 1e-9 ? Math.atan2(dy, e * dx) : 0;
  return { rotation, inclinacao: [inc, 0] };
}

/** Situação do ajuste da lâmpada avulsa: encaixada no soquete, solta ou com soquete próximo de outro tipo. */
export type SituacaoEncaixeLampada = 'nao_e_lampada' | 'encaixada' | 'solta' | 'soquete_incompativel';

export interface ResultadoEncaixeLampada {
  componente: Component;
  situacao: SituacaoEncaixeLampada;
  /** Tipo de lâmpada que o soquete próximo recebe (ex.: GU10, A60 (E27), T8 (G13)), quando incompatível. */
  tipoNecessario?: string;
  /** Base exigida pelo soquete próximo (E27, GU10 ou G13), quando incompatível. */
  baseNecessaria?: string;
}

function inclinacaoIgual(a: readonly [number, number] | undefined, b: readonly [number, number] | undefined): boolean {
  const x = a ?? [0, 0];
  const y = b ?? [0, 0];
  return Math.abs(x[0] - y[0]) < 1e-12 && Math.abs(x[1] - y[1]) < 1e-12;
}

function semMudanca(a: Component, b: Component): boolean {
  return Math.abs(a.x - b.x) < 1e-12
    && Math.abs(a.y - b.y) < 1e-12
    && Math.abs(a.z - b.z) < 1e-12
    && Math.abs(a.rotation - b.rotation) < 1e-12
    && a.mirrored === b.mirrored
    && inclinacaoIgual(a.inclinacao, b.inclinacao);
}

/**
 * Lâmpada solta: apoia a base no forro (face inferior, corpo para baixo) ou na superfície apontada/piso (base na
 * superfície, corpo para cima); o tubular T8 fica deitado na horizontal, centrado no clique, com o topo/base tangente
 * à superfície. Nunca fica flutuando na altura padrão nem atravessa o forro.
 */
function soltarLampada(p: Project, cache: CacheProjeto, levelId: Id, familia: Familia, c: Component, usarAponada: boolean): Component {
  const superficie = superficieDeApoio(p, cache, levelId, c, usarAponada);
  if (ehTubularT8(familia, c)) {
    const comprimento = valorBruto(familia, c, 'A');
    const comprimentoM = typeof comprimento === 'number' && Number.isFinite(comprimento) && comprimento > 0 ? comprimento / 1000 : 0;
    // Deitada ao longo da orientação atual em planta (giro 0 = +X), centrada no ponto clicado.
    const ux = Math.cos(c.rotation);
    const uy = Math.sin(c.rotation);
    const orientacao = orientacaoParaDirecao(c, [ux, uy, 0]);
    const raioM = 0.015; // bocal Ø 30 mm: metade da altura transversal apoiada na superfície
    const z = superficie.teto ? superficie.zRel - raioM : superficie.zRel + raioM;
    const next: Component = {
      ...c,
      x: c.x - ux * (comprimentoM / 2),
      y: c.y - uy * (comprimentoM / 2),
      z,
      ...(orientacao ? { rotation: orientacao.rotation, inclinacao: orientacao.inclinacao } : {}),
    };
    return semMudanca(c, next) ? c : next;
  }
  const orientacao = orientacaoParaDirecao(c, superficie.teto ? [0, 0, -1] : [0, 0, 1]);
  const next: Component = {
    ...c,
    z: superficie.zRel,
    ...(orientacao ? { rotation: orientacao.rotation, inclinacao: orientacao.inclinacao } : {}),
  };
  return semMudanca(c, next) ? c : next;
}

/**
 * Ajusta a pose de uma lâmpada avulsa para a base coincidir com o soquete mais próximo e o corpo seguir a direção do
 * soquete da luminária; sem soquete compatível no alcance, apoia a lâmpada no forro/superfície apontada (T8 deitada).
 * Devolve também a situação e o tipo exigido quando havia um soquete de outro tipo perto.
 */
export function ajustarLampadaAoSoqueteDetalhado(
  p: Project,
  familia: Familia,
  c: Component,
  opts?: { levelId?: Id; raioM?: number; ignorarCota?: boolean },
): ResultadoEncaixeLampada {
  if (!ehLampadaAvulsa(familia)) return { componente: c, situacao: 'nao_e_lampada' };
  const levelId = opts?.levelId ?? c.levelId;
  const baseMm = diametroBaseDaFamilia(familia, c);
  const baseLampada = baseLampadaDaFamilia(familia, c);
  // Em planta o rascunho ainda não tem cota (z = 0): o clique é resolvido no plano XY. Com cota informada, a escolha usa 3D.
  const at = !opts?.ignorarCota && Math.abs(c.z) > 1e-9
    ? { x: c.x, y: c.y, z: c.z + levelElevation(p, levelId) }
    : { x: c.x, y: c.y };
  const busca = buscarSoqueteMaisProximo(p, levelId, at, opts?.raioM ?? RAIO_SOQUETE_M, { id: c.id, familyId: familia.id }, baseMm, baseLampada);
  if (busca.compativel) {
    const porta = busca.compativel.porta;
    const corpo: [number, number, number] = porta.direcaoMundo;
    // Tubular T8 em soquete horizontal (ponta de calha): a base fica na ponta e o tubo cresce para dentro, contra a boca externa.
    const horizontal = Math.abs(corpo[2]) < HORIZONTAL_EPS;
    const direcaoCorpo: [number, number, number] = ehTubularT8(familia, c) && horizontal ? [-corpo[0], -corpo[1], -corpo[2]] : corpo;
    const orientacao = orientacaoParaDirecao(c, direcaoCorpo);
    const componente: Component = {
      ...c,
      x: porta.posicaoMundo[0],
      y: porta.posicaoMundo[1],
      z: porta.posicaoMundo[2] - levelElevation(p, levelId),
      ...(orientacao ? { rotation: orientacao.rotation, inclinacao: orientacao.inclinacao } : {}),
    };
    return { componente, situacao: 'encaixada' };
  }
  const cache = cacheDoProjeto(p);
  const livre = soltarLampada(p, cache, levelId, familia, c, !opts?.ignorarCota);
  if (busca.incompativel && baseMm !== null) {
    const base = baseDoSoquete(busca.incompativel.porta.diametro);
    if (base !== null) {
      return {
        componente: livre,
        situacao: 'soquete_incompativel',
        tipoNecessario: tipoNecessarioDoSoquete(busca.incompativel.porta.diametro),
        baseNecessaria: base,
      };
    }
  }
  return { componente: livre, situacao: 'solta' };
}

/**
 * Ajusta a pose de uma lâmpada avulsa para a base coincidir com o soquete mais próximo e o corpo seguir a direção do
 * soquete da luminária. Devolve o próprio componente quando não há soquete no alcance ou quando a família não é de lâmpada.
 */
export function ajustarLampadaAoSoquete(p: Project, familia: Familia, c: Component, opts?: { levelId?: Id; raioM?: number }): Component {
  return ajustarLampadaAoSoqueteDetalhado(p, familia, c, opts).componente;
}

/**
 * Derivação para troca de tipo de uma lâmpada já inserida (ex.: card Lâmpada entra como A60 e o usuário muda para T8
 * na calha): reavalia o encaixe no soquete compatível ou o apoio no forro/superfície e devolve só os `updateComponent`
 * necessários. Roda no mesmo passo de desfazer da troca e não olha os outros componentes (sem varredura do projeto).
 */
export function reencaixarLampadasPorTrocaDeTipo(
  before: Project,
  after: Project,
  patches: readonly { path: readonly (string | number)[] }[],
): Command[] {
  const ids = new Set<Id>();
  for (const patch of patches) {
    if (patch.path[0] !== 'elements' || typeof patch.path[1] !== 'string') continue;
    ids.add(patch.path[1]);
  }
  if (ids.size === 0) return [];
  const out: Command[] = [];
  for (const id of ids) {
    const antes = before.elements[id];
    const c = after.elements[id];
    if (!isComponent(antes) || !isComponent(c) || antes.typeId === c.typeId) continue;
    const familia = after.componentFamilies?.[c.familyId];
    if (!familia || !ehLampadaAvulsa(familia)) continue;
    const n = ajustarLampadaAoSoqueteDetalhado(after, familia, c, { levelId: c.levelId, ignorarCota: true }).componente;
    if (n === c) continue;
    const patch: { x?: number; y?: number; z?: number; rotation?: number; inclinacao?: [number, number] } = {};
    if (Math.abs(n.x - c.x) > 1e-12) patch.x = n.x;
    if (Math.abs(n.y - c.y) > 1e-12) patch.y = n.y;
    if (Math.abs(n.z - c.z) > 1e-12) patch.z = n.z;
    if (Math.abs(n.rotation - c.rotation) > 1e-12) patch.rotation = n.rotation;
    if (!inclinacaoIgual(n.inclinacao, c.inclinacao) && n.inclinacao !== undefined) patch.inclinacao = [n.inclinacao[0], n.inclinacao[1]];
    if (Object.keys(patch).length > 0) out.push({ type: 'updateComponent', id, patch });
  }
  return out;
}
