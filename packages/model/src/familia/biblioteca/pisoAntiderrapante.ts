import type { Lang } from '../../i18n.ts';
import { isRamp, isRoom, isStair, type Id, type Project, type Ramp, type Room, type Stair } from '../../types.ts';

/*
 * Piso antiderrapante do preventivo (0.3.0): classe editável como texto marcada em ambientes, rampas e escadas.
 * O símbolo da planta é o círculo com "PAI"; a linha entra na legenda numerada única e o quantitativo mostra a área
 * em m² e a quantidade de elementos. Sem cálculo de carga de incêndio nem conferência. // units-ok: comentário do código, não é texto de interface
 */

export const FAMILIA_PISO_ANTIDERRAPANTE = 'piso_antiderrapante';

/** Linha do piso antiderrapante na legenda de incêndio (símbolo PAI). */
export const ITEM_LEGENDA_PISO_ANTIDERRAPANTE = {
  familiaId: FAMILIA_PISO_ANTIDERRAPANTE,
  rotulo: 'Piso antiderrapante',
  simbolo: 'PAI',
};

/** Classe usada ao marcar um piso sem escolher outra. CONFERIR: valor típico de mercado (conferir). */
export const CLASSE_PISO_ANTIDERRAPANTE_PADRAO = 'Classe 2';

const ROTULOS: Record<Lang, string> = {
  pt: 'Piso antiderrapante',
  en: 'Anti-slip floor',
  es: 'Suelo antideslizante',
  de: 'Rutschhemmender Boden',
  fr: 'Sol antidérapant',
  it: 'Pavimento antiscivolo',
  pl: 'Podłoga antypoślizgowa',
};

const UNIDADES: Record<Lang, string> = {
  pt: '{n} un',
  en: '{n} pcs',
  es: '{n} ud',
  de: '{n} St.',
  fr: '{n} u',
  it: '{n} pz',
  pl: '{n} szt.',
};

const LINGUA = (lang: Lang): Lang => (lang in ROTULOS ? lang : 'pt');

/** Rótulo do piso antiderrapante no idioma pedido. */
export function rotuloPisoAntiderrapante(lang: Lang = 'pt'): string {
  return ROTULOS[LINGUA(lang)];
}

/** Texto das unidades do piso antiderrapante no idioma pedido. */
export function unidadesPisoAntiderrapante(n: number, lang: Lang = 'pt'): string {
  return UNIDADES[LINGUA(lang)].replace('{n}', String(n));
}

/** Classe marcada no elemento (texto não vazio, sem espaços nas pontas); `undefined` quando não marcado. */
export function classePisoAntiderrapanteDe(elemento: { pisoAntiderrapante?: string } | undefined): string | undefined {
  const v = elemento?.pisoAntiderrapante;
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined;
}

/** O elemento está marcado como piso antiderrapante? */
export function temPisoAntiderrapante(elemento: { pisoAntiderrapante?: string } | undefined): boolean {
  return classePisoAntiderrapanteDe(elemento) !== undefined;
}

/** Elementos marcados (ambiente, rampa ou escada) do nível ou do projeto, na ordem de criação. */
export function elementosPisoAntiderrapante(p: Project, levelId?: Id): Array<Room | Ramp | Stair> {
  return Object.values(p.elements)
    .filter((e): e is Room | Ramp | Stair => (isRoom(e) || isRamp(e) || isStair(e)) && (levelId === undefined || e.levelId === levelId) && temPisoAntiderrapante(e))
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Ids marcados no nível (ou no projeto), na ordem de criação. */
export function idsPisoAntiderrapante(p: Project, levelId?: Id): Id[] {
  return elementosPisoAntiderrapante(p, levelId).map((e) => e.id);
}
