import {
  isElementoEstrutural,
  isStair,
  projetoComRampas,
  prefixoMarcaEstrutural,
  type ElementoEstrutural,
  type Id,
  type Project,
} from '@hestia/model';

/** Prefixo de exibição da laje no detalhamento (a numeração automática da tabela usa LJ; no desenho a laje sai L1, L2…). */
const PREFIXO_LAJE_EXIBICAO = 'L';

const CACHE = new WeakMap<Project['elements'], Map<Id, string>>();

const ordenar = (a: { order?: number; id: Id }, b: { order?: number; id: Id }): number =>
  (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const prefixoDeExibicao = (project: Project, e: ElementoEstrutural): string =>
  e.kind === 'slab' ? PREFIXO_LAJE_EXIBICAO : prefixoMarcaEstrutural(e, project);

const numeroDaMarca = (marca: string, prefixo: string): number | null => {
  const m = new RegExp(`^${prefixo}(\\d+)$`).exec(marca.trim().replace(/\s+/g, ''));
  return m ? Number(m[1]) : null;
};

/**
 * Marcas exibidas nos detalhamentos e no navegador: a marca estrutural da peça (ou `mark` antigo) e, para quem não tem,
 * a marca automática por categoria na ordem da peça (L1, L2… nas lajes; P1, V1… nas demais). Nunca expõe o id interno.
 * Uma varredura por versão do projeto, em cache.
 */
export function marcasDeExibicao(project: Project): ReadonlyMap<Id, string> {
  // As rampas retas entram como escadas, com a marca delas.
  project = projetoComRampas(project);
  const salvo = CACHE.get(project.elements);
  if (salvo) return salvo;
  const elementos = Object.values(project.elements)
    .filter((e): e is ElementoEstrutural => isElementoEstrutural(e))
    .sort(ordenar);
  const escadas = Object.values(project.elements).filter(isStair).sort(ordenar);
  const mapa = new Map<Id, string>();
  const usados = new Map<string, Set<string>>();
  const maximos = new Map<string, number>();
  const chavePref = (cat: string, pref: string): string => `${cat}|${pref}`;
  for (const e of elementos) {
    const explicita = (typeof e.marca === 'string' ? e.marca.trim() : '') || (typeof (e as { mark?: unknown }).mark === 'string' ? (e as { mark: string }).mark.trim() : '');
    if (!explicita) continue;
    mapa.set(e.id, explicita);
    const pref = prefixoDeExibicao(project, e);
    const cat = `${e.kind}:${pref}`;
    const set = usados.get(cat) ?? new Set<string>();
    set.add(explicita);
    usados.set(cat, set);
    const n = numeroDaMarca(explicita, pref);
    if (n !== null) {
      const k = chavePref(cat, pref);
      maximos.set(k, Math.max(maximos.get(k) ?? 0, n));
    }
  }
  for (const e of escadas) {
    const explicita = typeof (e as unknown as { marca?: unknown }).marca === 'string' ? ((e as unknown as { marca: string }).marca).trim() : (typeof e.mark === 'string' ? e.mark.trim() : '');
    if (explicita) mapa.set(e.id, explicita);
  }
  // Lances alinhados na mesma prumada compartilham a marca automática (o lance se distingue pelo nível).
  const pilhaDaColuna = (c: { at: { x: number; y: number } }): string => `${Math.round(c.at.x * 1e4)}|${Math.round(c.at.y * 1e4)}`;
  const marcaDaPilha = new Map<string, string>();
  for (const e of elementos) {
    if (e.kind !== 'column' || !mapa.has(e.id)) continue;
    const k = pilhaDaColuna(e as { at: { x: number; y: number } });
    if (!marcaDaPilha.has(k)) marcaDaPilha.set(k, mapa.get(e.id)!);
  }
  for (const e of elementos) {
    if (mapa.has(e.id)) continue;
    const pref = prefixoDeExibicao(project, e);
    const cat = `${e.kind}:${pref}`;
    const set = usados.get(cat) ?? new Set<string>();
    usados.set(cat, set);
    const k = chavePref(cat, pref);
    if (e.kind === 'column') {
      const pilha = pilhaDaColuna(e as { at: { x: number; y: number } });
      let marca = marcaDaPilha.get(pilha);
      if (!marca) {
        let n = (maximos.get(k) ?? 0) + 1;
        marca = `${pref}${n}`;
        while (set.has(marca)) {
          n += 1;
          marca = `${pref}${n}`;
        }
        marcaDaPilha.set(pilha, marca);
        maximos.set(k, n);
      }
      set.add(marca);
      mapa.set(e.id, marca);
      continue;
    }
    let n = (maximos.get(k) ?? 0) + 1;
    let marca = `${pref}${n}`;
    while (set.has(marca)) {
      n += 1;
      marca = `${pref}${n}`;
    }
    set.add(marca);
    maximos.set(k, n);
    mapa.set(e.id, marca);
  }
  // Escada sem marca própria: E1, E2…, pulando as marcas já dadas a outras peças (a estaca também usa E).
  const tomadas = new Set(mapa.values());
  let numeroEscada = 0;
  for (const e of escadas) {
    if (mapa.has(e.id)) continue;
    do numeroEscada += 1;
    while (tomadas.has(`E${numeroEscada}`));
    mapa.set(e.id, `E${numeroEscada}`);
  }
  CACHE.set(project.elements, mapa);
  return mapa;
}

/** Marca exibida da peça no projeto (automática quando não tem marca); sem projeto cai no id para compatibilidade. */
export function marcaExibida(project: Project, e: ElementoEstrutural): string {
  const auto = marcasDeExibicao(project).get(e.id);
  if (auto) return auto;
  const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
  if (marca !== '') return marca;
  const mark = typeof (e as { mark?: unknown }).mark === 'string' ? (e as { mark: string }).mark.trim() : '';
  return mark || e.id;
}
