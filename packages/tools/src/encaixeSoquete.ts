import { ligacoesDoComponenteNoMundo, resolverComponente, type LigacaoNoMundo } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
import { ID_LAMPADA, isComponent, levelElevation, type Component, type Familia, type Id, type Project } from '@hestia/model';

/*
 * Encaixe da lâmpada avulsa no soquete de uma luminária: a ligação `soquete` da lâmpada (base no centro em z = 0, eixo −Z)
 * vai ao encontro da ligação `soquete` mais próxima no mesmo nível, com a base coincidindo com o soquete e o corpo da
 * lâmpada alinhado ao sentido para fora do soquete da luminária (o eixo local +Z da lâmpada segue essa direção). Sem alvo
 * dentro do alcance, a lâmpada fica solta: na altura apontada (superfície/ligação) ou na altura de instalação padrão do
 * tipo (A60 2,20 m, T8 2,40 m), nunca no piso. Soquete de outro tipo (ex.: GU10 num spot) não recebe a lâmpada e devolve o
 * tipo necessário para o aviso ao usuário. O tubular T8, preso pelas pontas, cresce para dentro da calha (sentido oposto
 * ao da boca externa do soquete horizontal).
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
  };
  CACHE.set(p, cache);
  return cache;
}

/** A família inserida é uma lâmpada avulsa (só a ligação de soquete, ou a família própria de lâmpada). */
function ehLampadaAvulsa(familia: Familia): boolean {
  if (familia.id === ID_LAMPADA) return true;
  const ligs = familia.ligacoes ?? [];
  return ligs.length > 0 && ligs.every((l) => l.id === 'soquete');
}

function valorBruto(familia: Familia, c: Component, id: string): unknown {
  const tipo = familia.tipos.find((t) => t.id === (c.typeId ?? familia.tipoPadrao)) ?? familia.tipos[0];
  return c.values?.[id] ?? tipo?.valores[id] ?? familia.parametros.find((p) => p.id === id)?.padrao;
}

/** Diâmetro da base (mm) do catálogo de lâmpada avulsa, para casar com o soquete da luminária; `null` sem base conhecida. */
function diametroBaseDaFamilia(familia: Familia, c: Component): number | null {
  const base = valorBruto(familia, c, 'base');
  if (typeof base === 'string') {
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
        && Math.abs(porta.diametro * 1000 - diametroBaseMm) > TOLERANCIA_BASE_MM + 1e-9;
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

/** Lâmpada solta: mantém a cota apontada quando há uma; sem cota, usa a altura de instalação padrão do tipo (nunca z = 0). */
function soltarLampada(familia: Familia, c: Component): Component {
  if (Math.abs(c.z) > 1e-9) return c;
  const z = Math.round((alturaPadraoLampadaMm(familia, c) / 1000) * 1e6) / 1e6;
  return z === c.z ? c : { ...c, z };
}

/**
 * Ajusta a pose de uma lâmpada avulsa para a base coincidir com o soquete mais próximo e o corpo seguir a direção do
 * soquete da luminária; sem soquete compatível no alcance, mantém a altura apontada ou aplica a altura padrão do tipo.
 * Devolve também a situação e o tipo exigido quando havia um soquete de outro tipo perto.
 */
export function ajustarLampadaAoSoqueteDetalhado(
  p: Project,
  familia: Familia,
  c: Component,
  opts?: { levelId?: Id; raioM?: number },
): ResultadoEncaixeLampada {
  if (!ehLampadaAvulsa(familia)) return { componente: c, situacao: 'nao_e_lampada' };
  const levelId = opts?.levelId ?? c.levelId;
  const baseMm = diametroBaseDaFamilia(familia, c);
  // Em planta o rascunho ainda não tem cota (z = 0): o clique é resolvido no plano XY. Com cota informada, a escolha usa 3D.
  const at = Math.abs(c.z) > 1e-9 ? { x: c.x, y: c.y, z: c.z + levelElevation(p, levelId) } : { x: c.x, y: c.y };
  const busca = buscarSoqueteMaisProximo(p, levelId, at, opts?.raioM ?? RAIO_SOQUETE_M, { id: c.id, familyId: familia.id }, baseMm);
  if (busca.compativel) {
    const porta = busca.compativel.porta;
    // Tubular T8 em soquete horizontal (ponta de calha): a base fica na ponta e o tubo cresce para dentro, contra a boca externa.
    const corpo = porta.direcaoMundo;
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
  const livre = soltarLampada(familia, c);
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
