import { ehFamiliaPreventivoComChamada, isComponent, type Component, type FiltroSistemasVista, type Id, type Project } from '@hestia/model';

/*
 * FILTRO DE SISTEMAS POR VISTA (ficha M60). Funções puras: dizem a que sistemas um componente pertence e como a vista
 * ativa o mostra (oculto, meio-tom, cor). Nada altera o projeto e nada lança. O filtro é lido da vista; sem filtro (ou
 * vazio) o resultado é "tudo normal", o comportamento de antes da 0.2.9.
 *
 * Chaves do filtro (ficha M00): o id do sistema (`Project.sistemasMep`), `dominio:<dominio>` e `circuito:<id>`.
 * Precedência: circuito > sistema > domínio, valendo para cada atributo separadamente: a visibilidade (oculto e tom) vem da
 * regra mais específica que DECIDE visibilidade; a cor vem da regra mais específica que traz cor. Oculto vence meio-tom.
 */

export interface EfeitoDoFiltro {
  oculto: boolean;
  tom: 'normal' | 'halftone';
  cor?: string;
}

/**
 * Contexto opcional da vista que lê o filtro. Na planta da disciplina preventivo, o equipamento do preventivo com chamada
 * (`ehFamiliaPreventivoComChamada`) não é escondido pelo filtro do DOMÍNIO: a tubulação e as conexões continuam escondidas,
 * e as chaves mais específicas (sistema e circuito) e a ocultação do próprio elemento/família continuam valendo. Projetos
 * antigos com o filtro do domínio gravado passam a mostrar o equipamento sem migração.
 */
export interface ContextoDoFiltro {
  plantaPreventivo?: boolean;
}

/** Regra única da exceção: na planta preventivo, o equipamento preventivo com chamada ignora o `oculto` do nível domínio. */
export function ignoraOcultacaoDeDominio(c: Pick<Component, 'familyId'>, contexto?: ContextoDoFiltro): boolean {
  return contexto?.plantaPreventivo === true && ehFamiliaPreventivoComChamada(c.familyId);
}

export const EFEITO_NORMAL: Readonly<EfeitoDoFiltro> = { oculto: false, tom: 'normal' };

/** Nível de especificidade da chave (maior vale primeiro). */
const NIVEL_CIRCUITO = 3;
const NIVEL_SISTEMA = 2;
const NIVEL_DOMINIO = 1;

export const chaveDeDominio = (dominio: string): string => `dominio:${dominio}`;
export const chaveDeCircuito = (circuitoId: Id): string => `circuito:${circuitoId}`;

function nivelDaChave(chave: string): number {
  if (chave.startsWith('circuito:')) return NIVEL_CIRCUITO;
  if (chave.startsWith('dominio:')) return NIVEL_DOMINIO;
  return NIVEL_SISTEMA;
}

/** Circuitos do projeto por componente (uma passada por projeto). */
const CIRCUITOS_POR_PROJETO = new WeakMap<object, Map<Id, Id[]>>();

function circuitosPorComponente(p: Project): Map<Id, Id[]> {
  const chave = p.circuitosEletricos ?? SEM_CIRCUITOS;
  let mapa = CIRCUITOS_POR_PROJETO.get(chave);
  if (mapa) return mapa;
  mapa = new Map();
  for (const c of Object.values(p.circuitosEletricos ?? {})) {
    for (const pt of c.pontos) {
      const lista = mapa.get(pt.componenteId) ?? [];
      if (!lista.includes(c.id)) lista.push(c.id);
      mapa.set(pt.componenteId, lista);
    }
  }
  CIRCUITOS_POR_PROJETO.set(chave, mapa);
  return mapa;
}

const SEM_CIRCUITOS = {};

/**
 * Chaves a que o componente pertence: id do sistema de cada conexão (`Component.ligacoes[].sistemaId`), `dominio:<dominio>`
 * de cada ligação da família e `circuito:<id>` de cada circuito que o tem como ponto. Sem repetição, na ordem sistema,
 * domínio, circuito.
 */
export function sistemaDoComponente(p: Project, c: Component): string[] {
  const out: string[] = [];
  const poe = (k: string): void => {
    if (!out.includes(k)) out.push(k);
  };
  for (const cx of Object.values(c.ligacoes ?? {})) if (cx.sistemaId !== undefined) poe(cx.sistemaId);
  for (const l of p.componentFamilies?.[c.familyId]?.ligacoes ?? []) poe(chaveDeDominio(l.dominio));
  for (const id of circuitosPorComponente(p).get(c.id) ?? []) poe(chaveDeCircuito(id));
  return out;
}

const decideVisibilidade = (f: { oculto?: boolean; tom?: string } | undefined): boolean => f !== undefined && (f.oculto !== undefined || f.tom !== undefined);

/**
 * Efeito do filtro sobre o componente. Um componente em vários sistemas (aparelho com água fria e esgoto) só fica oculto
 * quando TODAS as chaves dele, no nível que decide, estão ocultas; fica em meio-tom quando alguma está em meio-tom e
 * nenhuma está em "normal" explícito.
 */
export function efeitoDoFiltro(
  p: Project,
  c: Component,
  filtro: FiltroSistemasVista | undefined,
  contexto?: ContextoDoFiltro,
): EfeitoDoFiltro {
  if (filtro === undefined) return EFEITO_NORMAL;
  const chaves = sistemaDoComponente(p, c);
  return efeitoDasChaves(chaves, filtro, ignoraOcultacaoDeDominio(c, contexto));
}

/** Mesma regra de `efeitoDoFiltro` a partir das chaves já calculadas (o cache da vista reaproveita). */
export function efeitoDasChaves(
  chaves: readonly string[],
  filtro: FiltroSistemasVista,
  ignorarOcultoDeDominio = false,
): EfeitoDoFiltro {
  if (chaves.length === 0) return EFEITO_NORMAL;
  // Regra de visibilidade efetiva: o `oculto` do domínio não esconde o equipamento preventivo com chamada na planta do
  // preventivo; o meio-tom, a cor e as chaves de sistema/circuito não mudam.
  const regraVisivel = (k: string): { oculto?: boolean; tom?: string } | undefined => {
    const f = filtro[k];
    if (f === undefined) return undefined;
    if (ignorarOcultoDeDominio && nivelDaChave(k) === NIVEL_DOMINIO && f.oculto === true) {
      const { oculto: _oculto, ...semOculto } = f;
      return semOculto;
    }
    return f;
  };
  // Visibilidade: o nível mais específico em que alguma chave do componente decide.
  let nivelDecisivo = 0;
  for (const k of chaves) if (decideVisibilidade(regraVisivel(k))) nivelDecisivo = Math.max(nivelDecisivo, nivelDaChave(k));
  let oculto = false;
  let tom: EfeitoDoFiltro['tom'] = 'normal';
  if (nivelDecisivo > 0) {
    const doNivel = chaves.filter((k) => nivelDaChave(k) === nivelDecisivo);
    oculto = doNivel.every((k) => regraVisivel(k)?.oculto === true);
    if (!oculto) {
      const algumMeioTom = doNivel.some((k) => regraVisivel(k)?.oculto !== true && regraVisivel(k)?.tom === 'halftone');
      const algumNormalForcado = doNivel.some((k) => regraVisivel(k)?.oculto !== true && regraVisivel(k)?.tom === 'normal');
      tom = algumMeioTom && !algumNormalForcado ? 'halftone' : 'normal';
    }
  }
  // Cor: a regra mais específica que traz cor.
  let cor: string | undefined;
  let nivelCor = 0;
  for (const k of chaves) {
    const c = filtro[k]?.cor;
    if (c !== undefined && nivelDaChave(k) > nivelCor) {
      cor = c;
      nivelCor = nivelDaChave(k);
    }
  }
  const out: EfeitoDoFiltro = { oculto, tom: oculto ? 'normal' : tom };
  if (cor !== undefined) out.cor = cor;
  return out;
}

export interface EfeitosDaVista {
  ocultos: ReadonlySet<Id>;
  meioTom: ReadonlySet<Id>;
  /** Cor de destaque por componente (a regra mais específica). */
  cores: ReadonlyMap<Id, string>;
}

const SEM_EFEITOS: EfeitosDaVista = { ocultos: new Set(), meioTom: new Set(), cores: new Map() };

const filtroVazio = (f: FiltroSistemasVista | undefined): f is undefined => f === undefined || Object.keys(f).length === 0;

/** Cache por projeto e por filtro (separado para planta preventivo e demais vistas): uma vez por render, não por consulta. */
const CACHE = new WeakMap<Project, WeakMap<FiltroSistemasVista, EfeitosDaVista>>();
const CACHE_PREVENTIVO = new WeakMap<Project, WeakMap<FiltroSistemasVista, EfeitosDaVista>>();

/**
 * Efeitos do filtro sobre todos os componentes do projeto. Sem filtro devolve o conjunto vazio compartilhado (custo zero
 * para quem não usa). Só componentes entram: outros elementos nunca têm sistema. `contexto.plantaPreventivo` aplica a
 * regra única do equipamento preventivo com chamada (ignora o oculto do DOMÍNIO; sistema/circuito continuam valendo).
 */
export function efeitosDoFiltro(
  p: Project,
  filtro: FiltroSistemasVista | undefined,
  contexto?: ContextoDoFiltro,
): EfeitosDaVista {
  if (filtroVazio(filtro)) return SEM_EFEITOS;
  const cache = contexto?.plantaPreventivo === true ? CACHE_PREVENTIVO : CACHE;
  let porFiltro = cache.get(p);
  if (!porFiltro) cache.set(p, (porFiltro = new WeakMap()));
  const guardado = porFiltro.get(filtro);
  if (guardado) return guardado;
  const ocultos = new Set<Id>();
  const meioTom = new Set<Id>();
  const cores = new Map<Id, string>();
  for (const e of Object.values(p.elements)) {
    if (!isComponent(e)) continue;
    const ef = efeitoDoFiltro(p, e, filtro, contexto);
    if (ef.oculto) ocultos.add(e.id);
    else if (ef.tom === 'halftone') meioTom.add(e.id);
    if (ef.cor !== undefined && !ef.oculto) cores.set(e.id, ef.cor);
  }
  const resultado: EfeitosDaVista = { ocultos, meioTom, cores };
  porFiltro.set(filtro, resultado);
  return resultado;
}

/** Vista de onde o filtro é lido. */
export type VistaDoFiltro =
  | { tipo: 'planta'; nivelId: Id; plantaId?: Id | null }
  | { tipo: 'corte'; id: Id }
  | { tipo: '3d'; id?: Id | null };

/**
 * Filtro gravado na vista: planta adicional (`PlanView.sistemas`) ou planta padrão do nível (`Level.sistemas`), corte ou
 * elevação (`SectionView.sistemas`), vista 3D salva ou 3D padrão (`View3DSettings.sistemas`). Ausente = sem filtro.
 */
export function filtroDaVista(p: Project, v: VistaDoFiltro): FiltroSistemasVista | undefined {
  switch (v.tipo) {
    case 'planta': {
      const adicional = v.plantaId ? p.planViews?.find((x) => x.id === v.plantaId && x.levelId === v.nivelId) : undefined;
      if (adicional) return adicional.sistemas;
      return p.levels.find((l) => l.id === v.nivelId)?.sistemas;
    }
    case 'corte':
      return p.views.find((x) => x.id === v.id)?.sistemas;
    case '3d': {
      const salva = v.id ? p.view3dViews?.find((x) => x.id === v.id) : undefined;
      return salva ? salva.settings.sistemas : p.view3d?.sistemas;
    }
  }
}
