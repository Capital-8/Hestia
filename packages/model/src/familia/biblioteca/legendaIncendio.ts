import type { Lang } from '../../i18n.ts';
import { isRamp, isRoom, isStair, type Component, type Id, type Project } from '../../types.ts';
import { FAMILIA_PISO_ANTIDERRAPANTE, ITEM_LEGENDA_PISO_ANTIDERRAPANTE, classePisoAntiderrapanteDe, elementosPisoAntiderrapante, idsPisoAntiderrapante, rotuloPisoAntiderrapante, temPisoAntiderrapante } from './pisoAntiderrapante.ts';
import { combinacoesPlaca, ehFamiliaPlacaDePlanta, rotuloLegendaPlaca, type CombinacaoPlaca } from './placaDesenho.ts';
import { nomeDoTipoPreventivo, PREFIXO_PLACA } from './nomeTipoPreventivo.ts';
export { nomeDoTipoPreventivo };

/*
 * Legenda dos símbolos de incêndio (ficha M99): extintores, hidrantes, chuveiro automático, detecção e alarme e sinalização.
 * Cada linha traz o id da família da biblioteca, o rótulo curto do quantitativo e o símbolo que aparece na prancha. A ordem
 * abaixo é a ordem da legenda e a ordem das linhas do quantitativo de incêndio. Símbolo é texto curto de desenho; sem norma.
 * As funções de itens numerados reunem esta legenda e as combinações de placas numa sequência única (1..N), usada pela
 * chamada da planta, pela legenda da prancha e pelo quantitativo.
 */

export interface ItemLegendaIncendio {
  familiaId: string;
  rotulo: string;
  simbolo: string;
}

/** Linhas da legenda de incêndio, na ordem de desenho (extintores, hidrantes, detecção, alarme e placas). */
export const LEGENDA_INCENDIO: readonly ItemLegendaIncendio[] = [
  { familiaId: 'fam_inc_extintor_pqs', rotulo: 'Extintor de pó químico', simbolo: 'PQS' },
  { familiaId: 'fam_inc_extintor_co2', rotulo: 'Extintor de CO2', simbolo: 'CO2' },
  { familiaId: 'fam_inc_extintor_agua', rotulo: 'Extintor de água', simbolo: 'AP' },
  { familiaId: 'fam_inc_hidrante_abrigo', rotulo: 'Abrigo de hidrante', simbolo: 'H' },
  { familiaId: 'fam_inc_hidrante_mangotinho', rotulo: 'Mangotinho', simbolo: 'M' },
  { familiaId: 'fam_inc_hidrante_recalque', rotulo: 'Registro de recalque', simbolo: 'RR' },
  { familiaId: 'fam_inc_sprinkler_pendente', rotulo: 'Chuveiro automático', simbolo: 'CH' },
  { familiaId: 'fam_inc_detector_fumaca', rotulo: 'Detector de fumaça', simbolo: 'DF' },
  { familiaId: 'fam_inc_detector_temperatura', rotulo: 'Detector de temperatura', simbolo: 'DT' },
  { familiaId: 'fam_inc_acionador_manual', rotulo: 'Acionador manual', simbolo: 'AM' },
  { familiaId: 'fam_inc_avisador_sonoro', rotulo: 'Avisador sonoro', simbolo: 'AV' },
  { familiaId: 'fam_inc_central_alarme', rotulo: 'Central de alarme', simbolo: 'CA' },
  { familiaId: 'fam_inc_bloco_emergencia', rotulo: 'Bloco de emergência', simbolo: 'BE' },
  { familiaId: 'fam_inc_abrigo_gas', rotulo: 'Abrigo de gás', simbolo: 'AG' },
  { familiaId: 'fam_inc_ventilacao_permanente', rotulo: 'Ventilação permanente', simbolo: 'VP' },
  { familiaId: 'fam_inc_suporte_extintor', rotulo: 'Suporte de extintor', simbolo: 'SE' },
  { familiaId: 'fam_inc_placa_saida', rotulo: 'Placa de saída', simbolo: 'SAÍDA' },
  { familiaId: 'fam_inc_placa_extintor', rotulo: 'Placa de extintor', simbolo: 'EXT' },
  { familiaId: 'fam_inc_placa_hidrante', rotulo: 'Placa de hidrante', simbolo: 'HID' },
  { familiaId: 'fam_inc_placa_alarme', rotulo: 'Placa de alarme', simbolo: 'ALM' },
  { familiaId: 'fam_inc_placa_seta', rotulo: 'Placa de seta', simbolo: '→' },
];

/** Família de item do preventivo que recebe chamada numerada na planta (tudo da legenda, menos as placas). */
export function ehFamiliaPreventivoComChamada(familiaId: string): boolean {
  return familiaId.startsWith('fam_inc_') && !familiaId.startsWith(PREFIXO_PLACA) && LEGENDA_INCENDIO.some((i) => i.familiaId === familiaId);
}

export interface ItemLegendaPreventivo {
  /** Número único da legenda, da chamada na planta e das placas (1..N). */
  numero: number;
  chave: string;
  familiaId: string;
  rotulo: string;
  simbolo?: string;
  quantidade: number;
  componentes: Id[];
  /** Tipo (ou classe do piso) desta linha: o quantitativo casa o número por família e tipo. */
  tipoId?: string;
  /** Presente nas placas: combinação que define número, rótulo e dados. */
  placa?: CombinacaoPlaca;
}

export interface OpcoesLegendaPreventivo {
  levelId?: Id;
  planId?: Id;
  lang?: Lang;
}

function componentesOrdenados(p: Project, levelId?: Id): Component[] {
  return Object.values(p.elements)
    .filter((e): e is Component => e.kind === 'component' && (levelId === undefined || e.levelId === levelId))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

interface EntradaLegendaCache {
  familias: unknown;
  itens: ItemLegendaPreventivo[];
  porComponente: Map<Id, number>;
}

interface QuantitativoCache { familias: unknown; linhas: LinhaQuantitativoPreventivo[]; }

interface ComponenteDoCatalogo { id: Id; levelId: Id | undefined; }

interface ItemCatalogoPreventivo {
  numero: number;
  chave: string;
  familiaId: string;
  rotulo: string;
  simbolo?: string;
  tipoId?: string;
  componentes: ComponenteDoCatalogo[];
  placa?: CombinacaoPlaca;
}

interface CatalogoPreventivo { itens: ItemCatalogoPreventivo[]; }

/** Cache por versão do projeto (referência imutável de `elements`) e opções: redesenhar/mover a vista não renumera. */
const CACHE_LEGENDA_PREVENTIVO = new WeakMap<object, Map<string, EntradaLegendaCache>>();
const CACHE_QUANTITATIVO_PREVENTIVO = new WeakMap<object, Map<string, QuantitativoCache>>();
const CACHE_LEGENDA_CONTEUDO = new Map<string, { fontes: readonly unknown[]; entrada: EntradaLegendaCache }>();
const CACHE_QUANTITATIVO_CONTEUDO = new Map<string, { fontes: readonly unknown[]; entrada: QuantitativoCache }>();
const CACHE_CATALOGO_PREVENTIVO = new Map<string, { fontes: readonly unknown[]; catalogo: CatalogoPreventivo }>();

function mesmasFontesPreventivo(a: readonly unknown[], b: readonly unknown[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Fontes das legendas e do quantitativo do preventivo: os campos do projeto que não são elementos e os componentes e
 * elementos de piso marcado do escopo pedido. A numeração é única no projeto inteiro; sem `levelId`, entram todos os
 * elementos relevantes (catálogo global). Editar parede, móvel de marcenaria ou outro elemento não ligado ao preventivo
 * não muda essas referências; a legenda e o quantitativo anteriores são reaproveitados.
 */
function fontesPreventivo(p: Project, levelId?: Id): readonly unknown[] {
  const fontes: unknown[] = [];
  for (const k of Object.keys(p).sort()) {
    if (k === 'elements' || k === 'name' || k === 'thumbnail' || k === 'nextOrder') continue;
    fontes.push((p as unknown as Record<string, unknown>)[k]);
  }
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id];
    if (!e) continue;
    const relevante = e.kind === 'component'
      || ((isRoom(e) || isStair(e) || isRamp(e)) && temPisoAntiderrapante(e));
    if (!relevante) continue;
    if (levelId !== undefined && (e as { levelId?: Id }).levelId !== levelId) continue;
    fontes.push(e);
  }
  return fontes;
}

const estatisticasPreventivo = { calculos: 0, acertos: 0, quantitativos: 0, acertosQuantitativo: 0 };

/** Contadores para os testes de fluidez: legendas e quantitativos efetivamente calculados. */
export function estatisticasLegendaPreventivo(): { calculos: number; acertos: number; quantitativos: number; acertosQuantitativo: number } {
  return { ...estatisticasPreventivo };
}

export function zerarEstatisticasLegendaPreventivo(): void {
  estatisticasPreventivo.calculos = 0;
  estatisticasPreventivo.acertos = 0;
  estatisticasPreventivo.quantitativos = 0;
  estatisticasPreventivo.acertosQuantitativo = 0;
}

/**
 * Catálogo numerado do projeto inteiro (1..N): a fonte única dos números das plantas, da legenda, do quantitativo e do
 * IFC. Depende só do conteúdo do projeto (não do pavimento) e fica em cache por idioma e assinatura de conteúdo.
 */
function catalogoPreventivo(p: Project, lang: Lang, fontes = fontesPreventivo(p)): CatalogoPreventivo {
  const chaveCatalogo = `${lang}|${p.lang ?? ''}`;
  const guardado = CACHE_CATALOGO_PREVENTIVO.get(chaveCatalogo);
  if (guardado && mesmasFontesPreventivo(guardado.fontes, fontes)) return guardado.catalogo;

  const componentes = componentesOrdenados(p);
  const porFamilia = new Map<string, Array<{ id: Id; levelId: Id | undefined; tipoId: string }>>();
  for (const c of componentes) {
    const lista = porFamilia.get(c.familyId);
    const entrada = { id: c.id, levelId: c.levelId, tipoId: tipoDaInstancia(p, c) };
    if (lista) lista.push(entrada);
    else porFamilia.set(c.familyId, [entrada]);
  }
  const itens: ItemCatalogoPreventivo[] = [];
  let numero = 0;
  for (const item of LEGENDA_INCENDIO) {
    if (item.familiaId.startsWith(PREFIXO_PLACA)) continue;
    const entradas = porFamilia.get(item.familiaId) ?? [];
    if (entradas.length === 0) continue;
    const porTipo = new Map<string, ComponenteDoCatalogo[]>();
    for (const e of entradas) {
      const lista = porTipo.get(e.tipoId);
      if (lista) lista.push({ id: e.id, levelId: e.levelId });
      else porTipo.set(e.tipoId, [{ id: e.id, levelId: e.levelId }]);
    }
    const tipos = [...porTipo.keys()].sort(compararTipoNatural);
    for (const tipoId of tipos) {
      const ids = porTipo.get(tipoId)!;
      const rotulo = tipos.length === 1 ? item.rotulo : `${item.rotulo} · ${nomeDoTipoPreventivo(p, item.familiaId, tipoId, lang)}`;
      itens.push({
        numero: ++numero,
        chave: `familia:${item.familiaId}${tipos.length === 1 ? '' : `:${tipoId}`}`,
        familiaId: item.familiaId,
        rotulo,
        simbolo: item.simbolo,
        tipoId,
        componentes: ids,
      });
    }
  }
  const elementosPiso = elementosPisoAntiderrapante(p);
  if (elementosPiso.length > 0) {
    const porClasse = new Map<string, ComponenteDoCatalogo[]>();
    for (const el of elementosPiso) {
      const classe = classePisoAntiderrapanteDe(el) ?? '';
      const lista = porClasse.get(classe);
      if (lista) lista.push({ id: el.id, levelId: el.levelId });
      else porClasse.set(classe, [{ id: el.id, levelId: el.levelId }]);
    }
    const classes = [...porClasse.keys()].sort(compararTipoNatural);
    const base = rotuloPisoAntiderrapante(lang);
    for (const classe of classes) {
      const ids = porClasse.get(classe)!;
      itens.push({
        numero: ++numero,
        chave: `piso:${FAMILIA_PISO_ANTIDERRAPANTE}${classes.length === 1 ? '' : `:${classe}`}`,
        familiaId: FAMILIA_PISO_ANTIDERRAPANTE,
        rotulo: classes.length === 1 ? base : `${base} · ${classe}`,
        simbolo: ITEM_LEGENDA_PISO_ANTIDERRAPANTE.simbolo,
        tipoId: classe,
        componentes: ids,
      });
    }
  }
  for (const comb of combinacoesPlaca(p)) {
    const ids: ComponenteDoCatalogo[] = comb.componentes.map((id) => ({
      id,
      levelId: (p.elements[id] as { levelId?: Id } | undefined)?.levelId,
    }));
    itens.push({
      numero: ++numero,
      chave: `placa:${comb.chave}`,
      familiaId: comb.dados.familiaId,
      rotulo: rotuloLegendaPlaca(comb, lang),
      componentes: ids,
      placa: comb,
    });
  }
  const catalogo = { itens };
  CACHE_CATALOGO_PREVENTIVO.set(chaveCatalogo, { fontes, catalogo });
  return catalogo;
}

function entradaLegendaPreventivo(p: Project, opcoes: OpcoesLegendaPreventivo): EntradaLegendaCache {
  const lang = opcoes.lang ?? p.lang ?? 'pt';
  const chave = `${opcoes.levelId ?? ''}|${opcoes.planId ?? ''}|${lang}|${p.lang ?? ''}`;
  let porChave = CACHE_LEGENDA_PREVENTIVO.get(p.elements);
  if (!porChave) {
    porChave = new Map();
    CACHE_LEGENDA_PREVENTIVO.set(p.elements, porChave);
  }
  const guardada = porChave.get(chave);
  if (guardada && guardada.familias === p.componentFamilies) {
    estatisticasPreventivo.acertos += 1;
    return guardada;
  }
  const fontes = fontesPreventivo(p);
  const hitConteudo = CACHE_LEGENDA_CONTEUDO.get(chave);
  if (hitConteudo && mesmasFontesPreventivo(hitConteudo.fontes, fontes)) {
    estatisticasPreventivo.acertos += 1;
    porChave.set(chave, hitConteudo.entrada);
    return hitConteudo.entrada;
  }
  estatisticasPreventivo.calculos += 1;
  const catalogo = catalogoPreventivo(p, lang, fontes);
  const levelId = opcoes.levelId;
  const linhas: ItemLegendaPreventivo[] = [];
  for (const item of catalogo.itens) {
    const todos = item.componentes;
    const presentes = levelId === undefined ? todos : todos.filter((x) => x.levelId === levelId);
    if (levelId !== undefined && presentes.length === 0) continue;
    const ids = presentes.map((x) => x.id);
    const linha: ItemLegendaPreventivo = {
      numero: item.numero,
      chave: item.chave,
      familiaId: item.familiaId,
      rotulo: item.rotulo,
      ...(item.simbolo === undefined ? {} : { simbolo: item.simbolo }),
      quantidade: ids.length,
      componentes: ids,
      ...(item.tipoId === undefined ? {} : { tipoId: item.tipoId }),
    };
    if (item.placa !== undefined) {
      linha.placa = { ...item.placa, numero: item.numero, quantidade: ids.length, componentes: ids };
    }
    linhas.push(linha);
  }
  const porComponente = new Map<Id, number>();
  for (const item of linhas) for (const id of item.componentes) porComponente.set(id, item.numero);
  const entrada: EntradaLegendaCache = { familias: p.componentFamilies, itens: linhas, porComponente };
  porChave.set(chave, entrada);
  CACHE_LEGENDA_CONTEUDO.set(chave, { fontes, entrada });
  return entrada;
}

/**
 * Legenda numerada única do preventivo: uma linha por família presente (na ordem de `LEGENDA_INCENDIO`, sem as placas) e
 * uma linha por combinação de placa, numeradas em sequência 1..N. Sem duplicar números entre itens e placas.
 */
export function itensLegendaPreventivo(p: Project, opcoes: OpcoesLegendaPreventivo = {}): ItemLegendaPreventivo[] {
  return entradaLegendaPreventivo(p, opcoes).itens;
}

/** Número único da chamada de uma placa no projeto inteiro (o mesmo da legenda e do quantitativo). */
export function numeroChamadaPlaca(p: Project, componenteId: Id, opcoes: OpcoesLegendaPreventivo = {}): number | null {
  const itens = itensLegendaPreventivo(p, { ...opcoes, lang: opcoes.lang ?? p.lang ?? 'pt' });
  for (const item of itens) {
    if (item.placa !== undefined && item.componentes.includes(componenteId)) return item.numero;
  }
  return null;
}

/** Mapa id do componente (ou elemento com piso) → número único da chamada, em cache por versão do projeto. */
export function numerosChamadaPreventivo(p: Project, opcoes: OpcoesLegendaPreventivo = {}): ReadonlyMap<Id, number> {
  return entradaLegendaPreventivo(p, opcoes).porComponente;
}

/** Legenda de incêndio da vista: a legenda fixa e, quando há piso antiderrapante marcado no nível, a linha PAI. */
export function legendaIncendioDaVista(p: Project, levelId?: Id): ItemLegendaIncendio[] {
  return idsPisoAntiderrapante(p, levelId).length > 0 ? [...LEGENDA_INCENDIO, ITEM_LEGENDA_PISO_ANTIDERRAPANTE] : [...LEGENDA_INCENDIO];
}

/** Há item de incêndio ou piso antiderrapante no nível (para oferecer a legenda de incêndio na prancha). */
export function temPreventivoIncendioNoNivel(p: Project, levelId?: Id): boolean {
  if (idsPisoAntiderrapante(p, levelId).length > 0) return true;
  return Object.values(p.elements).some((e) => {
    if (levelId !== undefined && (e as { levelId?: Id }).levelId !== levelId) return false;
    return e.kind === 'component' && (e.familyId.startsWith('fam_inc_') || e.familyId === 'fam_tubo_inc');
  });
}

/** Número único de chamada de um componente (o mesmo da legenda e das placas); `null` quando não é item do preventivo. */
export function numeroChamadaPreventivo(p: Project, componenteId: Id, opcoes: OpcoesLegendaPreventivo = {}): number | null {
  return entradaLegendaPreventivo(p, opcoes).porComponente.get(componenteId) ?? null;
}

/** Linha do quantitativo do preventivo (por família/tipo e por combinação de placa, mais o tubo por DN). */
export interface LinhaQuantitativoPreventivo {
  /** Número da legenda única; ausente no tubo e em peças fora da legenda. */
  numero?: number;
  familiaId: string;
  tipoId: string;
  rotulo: string;
  quantidade: number;
  unidade: 'un' | 'm' | 'm2';
  /** Quantidade de elementos (unidades) nas linhas de área (piso antiderrapante). */
  unidades?: number;
  /** Chave da combinação das placas (conteúdo + tecnologia + face + seta + tamanho). */
  chave?: string;
}

const ID_TUBO_INCENDIO = 'fam_tubo_inc';
const ORDEM_LEGENDA = new Map<string, number>(LEGENDA_INCENDIO.map((item, indice) => [item.familiaId, indice]));
const ROTULO_LEGENDA = new Map<string, string>(LEGENDA_INCENDIO.map((item) => [item.familiaId, item.rotulo]));

function compararTipoNatural(a: string, b: string): number {
  return a.localeCompare(b, 'pt', { numeric: true });
}

function tipoDaInstancia(p: Project, e: Component): string {
  if (e.typeId !== null && e.typeId !== '') return e.typeId;
  const familia = p.componentFamilies?.[e.familyId];
  return familia?.tipoPadrao ?? 'padrao';
}

function dnDoTubo(p: Project, e: Component): number | null {
  const direto = e.values?.DN;
  if (typeof direto === 'number' && Number.isFinite(direto)) return direto;
  const familia = p.componentFamilies?.[e.familyId];
  const tipoId = e.typeId ?? familia?.tipoPadrao;
  if (tipoId === undefined) return null;
  const doTipo = familia?.tipos.find((t) => t.id === tipoId)?.valores.DN;
  return typeof doTipo === 'number' && Number.isFinite(doTipo) ? doTipo : null;
}

/**
 * Quantitativo do preventivo para a tela e para a prancha: itens por família e tipo (com o número da legenda única),
 * placas por combinação (com a numeração continuada) e, ao final, o tubo somado por DN em metros (1 casa).
 */
export function linhasQuantitativoPreventivo(p: Project, lang: Lang = 'pt', opcoes: OpcoesLegendaPreventivo = {}): LinhaQuantitativoPreventivo[] {
  const chaveCache = `${opcoes.levelId ?? ''}|${lang}|${p.lang ?? ''}`;
  let porChave = CACHE_QUANTITATIVO_PREVENTIVO.get(p.elements);
  if (!porChave) {
    porChave = new Map();
    CACHE_QUANTITATIVO_PREVENTIVO.set(p.elements, porChave);
  }
  const guardado = porChave.get(chaveCache);
  if (guardado && guardado.familias === p.componentFamilies) {
    estatisticasPreventivo.acertosQuantitativo += 1;
    return guardado.linhas;
  }
  const fontes = fontesPreventivo(p);
  const hitConteudo = CACHE_QUANTITATIVO_CONTEUDO.get(chaveCache);
  if (hitConteudo && mesmasFontesPreventivo(hitConteudo.fontes, fontes)) {
    estatisticasPreventivo.acertosQuantitativo += 1;
    porChave.set(chaveCache, hitConteudo.entrada);
    return hitConteudo.entrada.linhas;
  }
  estatisticasPreventivo.quantitativos += 1;
  const opcoesLegenda: OpcoesLegendaPreventivo = { ...opcoes, lang };
  const legenda = itensLegendaPreventivo(p, opcoesLegenda);
  const numeroPorFamilia = new Map<string, number>();
  const numeroPorTipo = new Map<string, number>();
  for (const item of legenda) {
    if (item.placa !== undefined) continue;
    numeroPorTipo.set(`${item.familiaId}\u0000${item.tipoId ?? ''}`, item.numero);
    if (!numeroPorFamilia.has(item.familiaId)) numeroPorFamilia.set(item.familiaId, item.numero);
  }

  const porFamiliaETipo = new Map<string, LinhaQuantitativoPreventivo>();
  const tuboPorDn = new Map<number, number>();
  for (const e of Object.values(p.elements)) {
    if (e.kind !== 'component') continue;
    if (opcoes.levelId !== undefined && e.levelId !== opcoes.levelId) continue;
    if (e.familyId === ID_TUBO_INCENDIO) {
      const l = e.values?.L;
      if (typeof l !== 'number' || !Number.isFinite(l)) continue;
      const dn = dnDoTubo(p, e);
      if (dn === null) continue;
      tuboPorDn.set(dn, (tuboPorDn.get(dn) ?? 0) + l);
      continue;
    }
    if (!e.familyId.startsWith('fam_inc_') || e.familyId.startsWith(PREFIXO_PLACA)) continue;
    // Placa de outro tipo/estrutura (se houver) também entra pela combinação; famílias de placa ficam de fora desta conta.
    // Os marcadores do plano de emergência também entram como placa (combinação), com número próprio.
    if (ehFamiliaPlacaDePlanta(p.componentFamilies?.[e.familyId])) continue;
    const tipoId = tipoDaInstancia(p, e);
    const chave = `${e.familyId}\u0000${tipoId}`;
    const numero = numeroPorTipo.get(chave) ?? numeroPorFamilia.get(e.familyId);
    const linha = porFamiliaETipo.get(chave);
    if (linha) linha.quantidade += 1;
    else {
      porFamiliaETipo.set(chave, {
        ...(numero === undefined ? {} : { numero }),
        familiaId: e.familyId,
        tipoId,
        rotulo: ROTULO_LEGENDA.get(e.familyId) ?? p.componentFamilies?.[e.familyId]?.nome ?? e.familyId,
        quantidade: 1,
        unidade: 'un',
      });
    }
  }
  const itens = [...porFamiliaETipo.values()].sort((a, b) => {
    if (a.numero !== undefined || b.numero !== undefined) {
      const dif = (a.numero ?? Number.MAX_SAFE_INTEGER) - (b.numero ?? Number.MAX_SAFE_INTEGER);
      if (dif !== 0) return dif;
    }
    const oa = ORDEM_LEGENDA.get(a.familiaId);
    const ob = ORDEM_LEGENDA.get(b.familiaId);
    if (oa !== undefined || ob !== undefined) {
      const dif = (oa ?? Number.MAX_SAFE_INTEGER) - (ob ?? Number.MAX_SAFE_INTEGER);
      if (dif !== 0) return dif;
    }
    const porFamilia = a.familiaId.localeCompare(b.familiaId);
    return porFamilia !== 0 ? porFamilia : compararTipoNatural(a.tipoId, b.tipoId);
  });

  const placas: LinhaQuantitativoPreventivo[] = legenda
    .filter((item) => item.placa !== undefined)
    .map((item) => ({
      numero: item.numero,
      familiaId: item.familiaId,
      tipoId: 'combinacao',
      rotulo: item.rotulo,
      quantidade: item.quantidade,
      unidade: 'un',
      chave: item.placa!.chave,
    }));

  const tubos: LinhaQuantitativoPreventivo[] = [...tuboPorDn.entries()]
    .sort(([a], [b]) => a - b)
    .map(([dn, mm]) => ({
      familiaId: ID_TUBO_INCENDIO,
      tipoId: String(dn),
      rotulo: `Tubo de incêndio DN ${dn}`,
      quantidade: Math.round(mm / 100) / 10,
      unidade: 'm',
    }));

  const linhas = [...itens, ...placas, ...tubos];
  const entrada: QuantitativoCache = { familias: p.componentFamilies, linhas };
  porChave.set(chaveCache, entrada);
  CACHE_QUANTITATIVO_CONTEUDO.set(chaveCache, { fontes, entrada });
  return linhas;
}

/** Texto do quantitativo do preventivo (uma linha por item e o total de peças ao final); vazio sem linhas. */
export function textoQuantitativoPreventivo(linhas: readonly LinhaQuantitativoPreventivo[]): string {
  if (linhas.length === 0) return '';
  let pecas = 0;
  const corpo = linhas.map((l) => {
    const qtd = String(l.quantidade).replace('.', ','); // units-ok: texto montado só para testes e usos sem tela; nenhum chamador na interface
    const num = l.numero === undefined ? '' : `${l.numero}. `;
    if (l.unidade === 'm') return `${qtd} m × ${l.rotulo}`;
    if (l.unidade === 'm2') {
      const un = l.unidades === undefined ? '' : ` · ${l.unidades} un`;
      return `${qtd} m² × ${num}${l.rotulo} (${l.tipoId})${un}`; // units-ok: texto montado só para testes e usos sem tela; nenhum chamador na interface
    }
    pecas += l.quantidade;
    return `${l.quantidade} × ${num}${l.rotulo} (${l.tipoId})`;
  });
  return [...corpo, `Total de peças: ${pecas}`].join('\n');
}
