import { type Lang } from './i18n.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isFooting,
  isPile,
  isSlab,
  isWall,
  type Element,
  type Floor,
  type Id,
  type Project,
  type Slab,
  type Wall,
} from './types.ts';
import { ARMADURA_LIMITS, validarArmadura, type ArmaduraDef } from './armadura.ts';
import { validarCamposArmaduraApoioLaje } from './lajeArmaduraApoio.ts';
import { type Column } from './column.ts';
import { type Beam } from './beam.ts';
import { footingTypeMap, type Footing, type Pile } from './footing.ts';

export type ElementoEstrutural = Column | Beam | Footing | Pile | Wall | Floor | Slab;
export type TipoElementoEstrutural = ElementoEstrutural['kind'];

/** Prefixos das marcas estruturais por tipo de elemento (bloco sob estaca usa B; estaca usa E). */
export const PREFIXOS_MARCA_ESTRUTURAL = {
  column: 'P',
  beam: 'V',
  footing: 'S',
  footingBloco: 'B',
  wall: 'PA',
  floor: 'PI',
  slab: 'LJ',
  pile: 'E',
} as const;

export interface MarcaEstruturalAtribuicao { id: Id; marca: string }

export function isElementoEstrutural(e: Element | null | undefined): e is ElementoEstrutural {
  return !!e && (isColumn(e) || isBeam(e) || isFooting(e) || isPile(e) || isWall(e) || isSlab(e) || isFloor(e));
}

/** Prefixo da marca estrutural do elemento (P pilar, V viga, S sapata, B bloco sob estaca, PA parede, PI piso, LJ laje). */
export function prefixoMarcaEstrutural(elemento: ElementoEstrutural, project?: Project | null): string {
  switch (elemento.kind) {
    case 'column': return PREFIXOS_MARCA_ESTRUTURAL.column;
    case 'beam': return PREFIXOS_MARCA_ESTRUTURAL.beam;
    case 'footing': {
      const ft = project ? footingTypeMap(project)[elemento.typeId] : undefined;
      return ft?.shape === 'blocoEstaca' ? PREFIXOS_MARCA_ESTRUTURAL.footingBloco : PREFIXOS_MARCA_ESTRUTURAL.footing;
    }
    case 'pile': return PREFIXOS_MARCA_ESTRUTURAL.pile;
    case 'wall': return PREFIXOS_MARCA_ESTRUTURAL.wall;
    case 'floor': return PREFIXOS_MARCA_ESTRUTURAL.floor;
    case 'slab': return PREFIXOS_MARCA_ESTRUTURAL.slab;
  }
}

const chaveCategoriaMarca = (elemento: ElementoEstrutural, project: Project): string =>
  `${elemento.kind}:${prefixoMarcaEstrutural(elemento, project)}`;
const numeroNaMarca = (marca: string, prefixo: string): number | null => {
  const m = new RegExp(`^${prefixo}(\\d+)$`).exec(marca.trim().replace(/\s+/g, ''));
  return m ? Number(m[1]) : null;
};
const ordenarEstruturais = (a: ElementoEstrutural, b: ElementoEstrutural): number =>
  (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Clona regras de armadura (inclusive zonas) para a cópia não compartilhar arrays com o original. */
export function clonarRegrasArmadura(regras: readonly ArmaduraDef[]): ArmaduraDef[] {
  return regras.map((r) => ({ ...r, ...(r.zonas ? { zonas: r.zonas.map((z) => ({ ...z })) } : {}) }));
}

/**
 * Atribuições de "Numerar marcas": preenche só as marcas vazias, respeitando as já preenchidas e mantendo unicidade
 * por tipo de elemento (P1, P2…; V1…; S1…; B1 em bloco; PA1; PI1; LJ1). Determinística (ordem de criação/id).
 */
export function atribuicoesDeMarcasEstruturais(
  project: Project,
  opts: { ids?: ReadonlySet<Id>; tipos?: readonly TipoElementoEstrutural[] } = {},
): MarcaEstruturalAtribuicao[] {
  const elementos = Object.values(project.elements)
    .filter(isElementoEstrutural)
    .sort(ordenarEstruturais);
  const usados = new Map<string, Set<string>>();
  const maximos = new Map<string, number>();
  const chavePref = (cat: string, pref: string): string => `${cat}|${pref}`;
  for (const e of elementos) {
    const cat = chaveCategoriaMarca(e, project);
    const pref = prefixoMarcaEstrutural(e, project);
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (!marca) continue;
    const set = usados.get(cat) ?? new Set<string>();
    set.add(marca);
    usados.set(cat, set);
    const n = numeroNaMarca(marca, pref);
    if (n !== null) {
      const k = chavePref(cat, pref);
      maximos.set(k, Math.max(maximos.get(k) ?? 0, n));
    }
  }
  // Lances alinhados na mesma prumada (mesmo x, y) são um pilar só: recebem a mesma marca automática; o lance se
  // distingue pelo nível. As marcas digitadas pela pessoa continuam intactas.
  const chavePilha = (c: Column): string => `${Math.round(c.at.x * 1e4)}|${Math.round(c.at.y * 1e4)}`;
  const marcaDaPilha = new Map<string, string>();
  for (const e of elementos) {
    if (!isColumn(e)) continue;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (!marca) continue;
    const k = chavePilha(e);
    if (!marcaDaPilha.has(k)) marcaDaPilha.set(k, marca);
  }
  const out: MarcaEstruturalAtribuicao[] = [];
  for (const e of elementos) {
    if (opts.ids && !opts.ids.has(e.id)) continue;
    if (opts.tipos && !opts.tipos.includes(e.kind)) continue;
    const marcaAtual = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (marcaAtual !== '') continue;
    const cat = chaveCategoriaMarca(e, project);
    const pref = prefixoMarcaEstrutural(e, project);
    const set = usados.get(cat) ?? new Set<string>();
    usados.set(cat, set);
    const k = chavePref(cat, pref);
    if (isColumn(e)) {
      const pilha = chavePilha(e);
      let marca = marcaDaPilha.get(pilha);
      if (!marca) {
        let next = (maximos.get(k) ?? 0) + 1;
        marca = `${pref}${next}`;
        while (set.has(marca)) { next += 1; marca = `${pref}${next}`; }
        marcaDaPilha.set(pilha, marca);
        maximos.set(k, next);
      }
      set.add(marca);
      out.push({ id: e.id, marca });
      continue;
    }
    let next = (maximos.get(k) ?? 0) + 1;
    let marca = `${pref}${next}`;
    while (set.has(marca)) { next += 1; marca = `${pref}${next}`; }
    set.add(marca);
    maximos.set(k, next);
    out.push({ id: e.id, marca });
  }
  return out;
}

/**
 * Sugere uma marca nova e única para um elemento (usada ao copiar para uma nova instância). Usa o mesmo prefixo e a
 * mesma sequência de "Numerar marcas", evitando as marcas já em uso no projeto (inclusive as das cópias do lote).
 */
export function sugerirMarcaEstrutural(project: Project, elemento: ElementoEstrutural, ignorar: ReadonlySet<Id> = new Set()): string {
  const cat = chaveCategoriaMarca(elemento, project);
  const pref = prefixoMarcaEstrutural(elemento, project);
  const usados = new Set<string>();
  let maxN = 0;
  for (const e of Object.values(project.elements)) {
    if (!isElementoEstrutural(e) || ignorar.has(e.id)) continue;
    if (chaveCategoriaMarca(e, project) !== cat) continue;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (!marca) continue;
    usados.add(marca);
    const n = numeroNaMarca(marca, pref);
    if (n !== null) maxN = Math.max(maxN, n);
  }
  let next = maxN + 1;
  let marca = `${pref}${next}`;
  while (usados.has(marca)) { next += 1; marca = `${pref}${next}`; }
  return marca;
}

/**
 * No lote de cópia (`transform` com `copy.idMap`): clona a armadura própria e sugere uma marca nova (sequencial e
 * única) para cada cópia cujo original tenha marca preenchida. As chaves são levantadas uma vez só (O(n) no lote).
 */
export function aplicarMarcaEArmaduraDeCopia(p: Project, pares: ReadonlyArray<{ originalId: Id; copiaId: Id }>): void {
  if (pares.length === 0) return;
  const temAlguma = pares.some(({ originalId, copiaId }) => {
    const o = p.elements[originalId];
    const c = p.elements[copiaId];
    return !!c && isElementoEstrutural(c) && (isElementoEstrutural(o) || Array.isArray((c as ElementoEstrutural).armadura));
  });
  if (!temAlguma) return;
  const copiasIds = new Set(pares.map((x) => x.copiaId));
  const usados = new Map<string, Set<string>>();
  const maximos = new Map<string, number>();
  for (const e of Object.values(p.elements)) {
    if (!isElementoEstrutural(e) || copiasIds.has(e.id)) continue;
    const cat = chaveCategoriaMarca(e, p);
    const pref = prefixoMarcaEstrutural(e, p);
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (!marca) continue;
    const set = usados.get(cat) ?? new Set<string>();
    set.add(marca);
    usados.set(cat, set);
    const n = numeroNaMarca(marca, pref);
    if (n !== null) maximos.set(`${cat}|${pref}`, Math.max(maximos.get(`${cat}|${pref}`) ?? 0, n));
  }
  for (const { originalId, copiaId } of pares) {
    const copia = p.elements[copiaId];
    if (!copia || !isElementoEstrutural(copia)) continue;
    const original = p.elements[originalId];
    const patch: Partial<Record<string, unknown>> = {};
    if (Array.isArray(copia.armadura)) patch.armadura = clonarRegrasArmadura(copia.armadura);
    if (copia.armaduraPosicoes && typeof copia.armaduraPosicoes === 'object' && !Array.isArray(copia.armaduraPosicoes)) {
      patch.armaduraPosicoes = { ...copia.armaduraPosicoes };
    }
    // Negativas da viga copiada: o apoio da cópia é achado pela posição (o id do pilar de origem não vale para ela).
    const negativas = (copia as { negativasApoio?: unknown }).negativasApoio;
    if (Array.isArray(negativas)) patch.negativasApoio = negativas.map((n) => { const { apoioId: _a, ...resto } = n as Record<string, unknown>; return resto; });
    const apoiosArmadura = (copia as { armadurasApoio?: unknown }).armadurasApoio;
    if (Array.isArray(apoiosArmadura)) {
      patch.armadurasApoio = apoiosArmadura.map((a) => ({ ...(a as Record<string, unknown>) }));
    }
    const balancoArmadura = (copia as { armaduraBalanco?: unknown }).armaduraBalanco;
    if (balancoArmadura && typeof balancoArmadura === 'object') patch.armaduraBalanco = { ...(balancoArmadura as Record<string, unknown>) };
    const marcaOriginal = isElementoEstrutural(original) && typeof original.marca === 'string' ? original.marca.trim() : '';
    if (marcaOriginal !== '') {
      const cat = chaveCategoriaMarca(copia, p);
      const pref = prefixoMarcaEstrutural(copia, p);
      const set = usados.get(cat) ?? new Set<string>();
      usados.set(cat, set);
      const k = `${cat}|${pref}`;
      let next = (maximos.get(k) ?? 0) + 1;
      let marca = `${pref}${next}`;
      while (set.has(marca)) { next += 1; marca = `${pref}${next}`; }
      set.add(marca);
      maximos.set(k, next);
      patch.marca = marca;
    }
    if (Object.keys(patch).length > 0) p.elements[copiaId] = { ...copia, ...patch } as Element;
  }
}

/** Valida os campos aditivos de instância (marca, armadura própria, recobrimento próprio). */
export function validarCamposInstancia(
  o: { marca?: unknown; marcaFixa?: unknown; armadura?: unknown; recobrimentoMm?: unknown; armaduraPosicoes?: unknown },
  what: string,
  lang: Lang = 'pt',
): void {
  if (o.marca !== undefined && typeof o.marca !== 'string') {
    throw new Error(lang === 'pt' ? `Marca de ${what} deve ser texto.` : `Mark of ${what} must be text.`);
  }
  if (o.marcaFixa !== undefined && typeof o.marcaFixa !== 'boolean') {
    throw new Error(lang === 'pt' ? `Marca fixa de ${what} deve ser booleana.` : `Fixed mark of ${what} must be boolean.`);
  }
  if (o.armadura !== undefined) {
    const issues = validarArmadura(o.armadura, `Armadura de ${what}`);
    if (issues.length > 0) throw new Error(issues[0]);
  }
  if (o.recobrimentoMm !== undefined) {
    const v = o.recobrimentoMm;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < ARMADURA_LIMITS.recobrimentoMinMm || v > ARMADURA_LIMITS.recobrimentoMaxMm) {
      throw new Error(
        lang === 'pt'
          ? `Recobrimento de ${what} deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`
          : `Cover of ${what} must be between ${ARMADURA_LIMITS.recobrimentoMinMm} and ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`,
      );
    }
  }
  issueArmaduraPosicoes(o.armaduraPosicoes, what, lang);
}

/** Valida o mapa opcional de sobrescrita manual de posições (`chave → N` positivo e inteiro). Devolve a mensagem ou null. */
export function issueArmaduraPosicoes(v: unknown, what = 'elemento', lang: Lang = 'pt'): string | null {
  if (v === undefined) return null;
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return lang === 'pt'
      ? `Numeração manual de posições de ${what} deve ser um objeto chave → número.`
      : `Manual rebar numbering of ${what} must be a key → number object.`;
  }
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
    if (k.trim() === '') {
      return lang === 'pt'
        ? `Numeração manual de posições de ${what} tem chave vazia.`
        : `Manual rebar numbering of ${what} has an empty key.`;
    }
    if (typeof n !== 'number' || !Number.isFinite(n) || !Number.isInteger(n) || n < 1 || n > 9999) {
      return lang === 'pt'
        ? `Posição manual "${k}" de ${what} deve ser um inteiro entre 1 e 9999.`
        : `Manual position "${k}" of ${what} must be an integer between 1 and 9999.`;
    }
  }
  return null;
}

/** Lança a mensagem de `issueArmaduraPosicoes` quando o mapa for inválido. */
export function validarArmaduraPosicoes(v: unknown, what = 'elemento', lang: Lang = 'pt'): void {
  const issue = issueArmaduraPosicoes(v, what, lang);
  if (issue) throw new Error(issue);
}

/** Grava (ou remove, com `null`) as posições manuais de barra dos elementos estruturais `ids`; lança se o mapa for inválido. */
export function aplicarArmaduraPosicoes(p: Project, ids: readonly Id[], posicoes: Record<string, number> | null): boolean {
  if (posicoes !== null) validarArmaduraPosicoes(posicoes, 'elemento');
  for (const id of ids) {
    const e = p.elements[id];
    if (!isElementoEstrutural(e)) continue;
    if (posicoes === null) delete e.armaduraPosicoes;
    else e.armaduraPosicoes = { ...posicoes };
  }
  return true;
}

/** Campos estruturais aditivos (`estrutural`, `armadura`, `recobrimentoMm`, `marca`) aceitos por plugins: JSON puro e válidos. */
export function checkStructuralFields(o: Record<string, unknown>, what: string): void {
  if (o.estrutural !== undefined && typeof o.estrutural !== 'boolean') {
    throw new Error(`Campo "estrutural" de ${what} deve ser booleano.`);
  }
  if (o.armadura !== undefined) {
    if (!Array.isArray(o.armadura)) throw new Error(`Campo "armadura" de ${what} deve ser uma lista de regras.`);
    const issues = validarArmadura(o.armadura, `Armadura de ${what}`);
    if (issues.length > 0) throw new Error(issues[0]);
  }
  if (o.recobrimentoMm !== undefined) {
    const v = o.recobrimentoMm;
    if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < ARMADURA_LIMITS.recobrimentoMinMm ||
      v > ARMADURA_LIMITS.recobrimentoMaxMm
    ) {
      throw new Error(
        `Campo "recobrimentoMm" de ${what} deve estar entre ${ARMADURA_LIMITS.recobrimentoMinMm} e ${ARMADURA_LIMITS.recobrimentoMaxMm} mm.`,
      );
    }
  }
  if (o.marca !== undefined && typeof o.marca !== 'string') {
    throw new Error(`Campo "marca" de ${what} deve ser texto.`);
  }
  if (o.marcaFixa !== undefined && typeof o.marcaFixa !== 'boolean') {
    throw new Error(`Campo "marcaFixa" de ${what} deve ser booleano.`);
  }
  if (o.armaduraPosicoes !== undefined) {
    const issue = issueArmaduraPosicoes(o.armaduraPosicoes, what, 'pt');
    if (issue) throw new Error(issue);
  }
  const issueApoio = validarCamposArmaduraApoioLaje(o as { armadurasApoio?: unknown; armaduraBalanco?: unknown });
  if (issueApoio) throw new Error(issueApoio);
}
