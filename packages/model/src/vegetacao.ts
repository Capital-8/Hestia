import type { Vec2 } from '@hestia/geom';
import { isPlanta, isTrepadeira, isEspalhamento, type Id, type Project } from './types.ts';
import {
  LIMITES_VEGETACAO,
  VENTO_PADRAO,
  type Espalhamento,
  type ItemMisturaVegetacao,
  type Planta,
  type PortePlanta,
  type Trepadeira,
  type VentoCena,
} from './vegetacaoTypes.ts';
import { tv, type VegLang } from './vegetacaoI18n.ts';

type PlantaInput = Pick<Planta, 'id' | 'levelId' | 'especieId' | 'at'> & Partial<Omit<Planta, 'kind' | 'order'>>;

/** Planta com os padrões do modelo; `order` é atribuído pelo comando addPlanta. */
export function makePlanta(p: PlantaInput): Omit<Planta, 'order'> {
  return { kind: 'planta', altura: 5, copa: 3, giro: 0, semente: 1, hospedeiro: 'terreno', cotaBase: 0, mark: '', comments: '', ...p };
}

type EspalhamentoInput = Pick<Espalhamento, 'id' | 'levelId' | 'forma' | 'tracado' | 'mistura'> & Partial<Omit<Espalhamento, 'kind' | 'order'>>;

/** Espalhamento com os padrões do pincel: densidade média, variação suave, sem plantar sobre construção. */
export function makeEspalhamento(p: EspalhamentoInput): Omit<Espalhamento, 'order'> {
  return {
    kind: 'espalhamento',
    raio: 2,
    densidade: 0.5,
    variacaoEscala: 0.2,
    variacaoGiro: 1,
    distanciaMinima: 0.4,
    semente: 1,
    permitirSobreConstrucao: false,
    borrachas: [],
    mark: '',
    comments: '',
    ...p,
  };
}

type TrepadeiraInput = Pick<Trepadeira, 'id' | 'levelId' | 'hostId' | 'especieId'> & Partial<Omit<Trepadeira, 'kind' | 'order'>>;

export function makeTrepadeira(p: TrepadeiraInput): Omit<Trepadeira, 'order'> {
  return {
    kind: 'trepadeira',
    face: 'a',
    cobertura: 0.8,
    espessura: 0.15,
    altura: 3,
    semente: 1,
    de: 0,
    ate: 1,
    folgaAberturas: 0.15,
    mark: '',
    comments: '',
    ...p,
  };
}

/** Porte pela altura da planta. Limites típicos de paisagismo (conferir com o projeto). */
export function portePorAltura(altura: number): PortePlanta {
  if (altura < 1.5) return 'pequeno';
  if (altura < 6) return 'medio';
  return 'grande';
}

/** Vento da cena; ausente em arquivo antigo = padrão (cada campo ausente cai no seu padrão). */
export function ventoDoProjeto(p: Pick<Project, 'vento'>): Required<VentoCena> {
  const v = p.vento;
  return {
    ativo: v?.ativo ?? VENTO_PADRAO.ativo,
    velocidadeKmh: v?.velocidadeKmh ?? VENTO_PADRAO.velocidadeKmh,
    direcaoGraus: v?.direcaoGraus ?? VENTO_PADRAO.direcaoGraus,
    seguirSol: v?.seguirSol ?? VENTO_PADRAO.seguirSol,
    rajadas: v?.rajadas ?? VENTO_PADRAO.rajadas,
    animarNaCaptura: v?.animarNaCaptura ?? VENTO_PADRAO.animarNaCaptura,
    periodoLacoSegundos: v?.periodoLacoSegundos ?? VENTO_PADRAO.periodoLacoSegundos,
    desfoqueDeMovimento: v?.desfoqueDeMovimento ?? VENTO_PADRAO.desfoqueDeMovimento,
    previaAoVivo: v?.previaAoVivo ?? VENTO_PADRAO.previaAoVivo,
  };
}

const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const opcaoValida = (v: unknown): boolean => v === undefined || typeof v === 'boolean';

function misturaIssue(m: ItemMisturaVegetacao[], lang: VegLang): string | null {
  if (m.length === 0) return tv(lang, 'veg_err_mistura_vazia');
  for (const i of m) {
    if (!i.especieId) return tv(lang, 'veg_err_especie');
    if (!finito(i.peso) || i.peso <= 0) return tv(lang, 'veg_err_peso');
    if (!finito(i.altura) || i.altura < LIMITES_VEGETACAO.alturaMin || i.altura > LIMITES_VEGETACAO.alturaMax) return tv(lang, 'veg_err_altura');
    if (!finito(i.copa) || i.copa < LIMITES_VEGETACAO.copaMin || i.copa > LIMITES_VEGETACAO.copaMax) return tv(lang, 'veg_err_copa');
  }
  return null;
}

/** Valida uma planta; devolve a mensagem do primeiro problema ou null. */
export function plantaIssue(pl: Pick<Planta, 'especieId' | 'at' | 'altura' | 'copa' | 'giro' | 'semente' | 'cotaBase' | 'ocultaAtras'>, lang: VegLang = 'pt'): string | null {
  if (!pl.especieId) return tv(lang, 'veg_err_especie');
  if (!finito(pl.at.x) || !finito(pl.at.y)) return tv(lang, 'veg_err_posicao');
  if (!finito(pl.altura) || pl.altura < LIMITES_VEGETACAO.alturaMin || pl.altura > LIMITES_VEGETACAO.alturaMax) return tv(lang, 'veg_err_altura');
  if (!finito(pl.copa) || pl.copa < LIMITES_VEGETACAO.copaMin || pl.copa > LIMITES_VEGETACAO.copaMax) return tv(lang, 'veg_err_copa');
  if (!finito(pl.giro) || !finito(pl.semente) || !finito(pl.cotaBase)) return tv(lang, 'veg_err_numero');
  if (!opcaoValida(pl.ocultaAtras)) return tv(lang, 'veg_err_ocultar');
  return null;
}

export function espalhamentoIssue(e: Omit<Espalhamento, 'order' | 'id' | 'levelId' | 'kind'>, lang: VegLang = 'pt'): string | null {
  const min = e.forma === 'regiao' ? 3 : e.forma === 'cerca' ? 2 : 1;
  if (e.tracado.length < min || e.tracado.some((v: Vec2) => !finito(v.x) || !finito(v.y))) return tv(lang, 'veg_err_tracado');
  if (!finito(e.densidade) || e.densidade <= 0 || e.densidade > LIMITES_VEGETACAO.densidadeMax) return tv(lang, 'veg_err_densidade');
  if (!finito(e.raio) || e.raio <= 0 || e.raio > LIMITES_VEGETACAO.raioMax) return tv(lang, 'veg_err_raio');
  if (!finito(e.distanciaMinima) || e.distanciaMinima < LIMITES_VEGETACAO.distanciaMinimaMin) return tv(lang, 'veg_err_distancia');
  if (!finito(e.variacaoEscala) || e.variacaoEscala < 0 || e.variacaoEscala > 0.6) return tv(lang, 'veg_err_variacao');
  if (!finito(e.semente)) return tv(lang, 'veg_err_numero');
  if (!opcaoValida(e.ocultaAtras)) return tv(lang, 'veg_err_ocultar');
  return misturaIssue(e.mistura, lang);
}

export function trepadeiraIssue(t: Pick<Trepadeira, 'especieId' | 'cobertura' | 'espessura' | 'altura' | 'de' | 'ate'>, lang: VegLang = 'pt'): string | null {
  if (!t.especieId) return tv(lang, 'veg_err_especie');
  if (!finito(t.cobertura) || t.cobertura < LIMITES_VEGETACAO.coberturaMin || t.cobertura > 1) return tv(lang, 'veg_err_cobertura');
  if (!finito(t.espessura) || t.espessura <= 0 || t.espessura > LIMITES_VEGETACAO.espessuraMax) return tv(lang, 'veg_err_espessura');
  if (!finito(t.altura) || t.altura <= 0 || t.altura > LIMITES_VEGETACAO.alturaMax) return tv(lang, 'veg_err_altura');
  if (!finito(t.de) || !finito(t.ate) || t.de < 0 || t.ate > 1 || t.ate - t.de < 0.01) return tv(lang, 'veg_err_faixa');
  return null;
}

export function ventoIssue(v: VentoCena, lang: VegLang = 'pt'): string | null {
  if (!finito(v.velocidadeKmh) || v.velocidadeKmh < 0 || v.velocidadeKmh > LIMITES_VEGETACAO.ventoMaxKmh) return tv(lang, 'veg_err_vento');
  if (!finito(v.direcaoGraus)) return tv(lang, 'veg_err_numero');
  if (v.rajadas !== undefined && (!finito(v.rajadas) || v.rajadas < LIMITES_VEGETACAO.ventoRajadasMin || v.rajadas > LIMITES_VEGETACAO.ventoRajadasMax)) {
    return tv(lang, 'veg_err_vento_rajadas');
  }
  if (v.periodoLacoSegundos !== undefined && (!finito(v.periodoLacoSegundos) || v.periodoLacoSegundos < LIMITES_VEGETACAO.ventoPeriodoLacoMin)) {
    return tv(lang, 'veg_err_vento_laco');
  }
  const opcoes: unknown[] = [v.animarNaCaptura, v.desfoqueDeMovimento, v.previaAoVivo];
  for (const opcao of opcoes) {
    if (opcao !== undefined && typeof opcao !== 'boolean') return tv(lang, 'veg_err_vento_opcao');
  }
  return null;
}

/** Elementos de vegetação do projeto, em ordem de criação. */
export function elementosDeVegetacao(p: Pick<Project, 'elements'>): { plantas: Planta[]; espalhamentos: Espalhamento[]; trepadeiras: Trepadeira[] } {
  const all = Object.values(p.elements);
  return {
    plantas: all.filter(isPlanta).sort((a, b) => a.order - b.order),
    espalhamentos: all.filter(isEspalhamento).sort((a, b) => a.order - b.order),
    trepadeiras: all.filter(isTrepadeira).sort((a, b) => a.order - b.order),
  };
}

/** Existe laje, piso ou vaso com este id? Usado para validar o hospedeiro. */
export function hospedeiroExiste(p: Pick<Project, 'elements'>, id: Id): boolean {
  const e = p.elements[id];
  return !!e && (e.kind === 'slab' || e.kind === 'floor' || e.kind === 'component' || e.kind === 'furniture');
}
