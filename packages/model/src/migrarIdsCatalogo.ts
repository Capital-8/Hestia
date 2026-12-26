/*
 * Ids neutros dos catálogos: tipos de rampa, perfis de norma do guarda-corpo, famílias de cota/norte e estilo da seta norte.
 * Projetos salvos com os ids antigos são reescritos na abertura (chaves e valores, em qualquer profundidade). Idempotente e
 * sem novo esquema.
 */

const EXATOS: Readonly<Record<string, string>> = {
  rmt_nbr9050: 'rmt_concreto_padrao',
  rmt_ada: 'rmt_concreto_acessivel',
  'nbr-br': 'perfil_br',
  'ibc-us': 'perfil_us',
  'uk-k': 'perfil_gb',
  spot_elev_nbr: 'spot_elev_padrao',
  north_nbr: 'north_minimal',
  'nbr-minimal': 'minimal',
};

/** Id novo para um id antigo de catálogo; o mesmo texto quando não é um id antigo. */
export function idCatalogoNeutro(id: string): string {
  return EXATOS[id] ?? id;
}

/** Mapa antigo → novo dos ids persistentes do catálogo. */
export const IDS_CATALOGO_LEGADOS: Readonly<Record<string, string>> = EXATOS;

/** Predefinições de cálculo da escada: ids antigos → neutros. */
export const PRESETS_ESCADA_LEGADOS: Readonly<Record<string, string>> = {
  nbr9050: 'faixa_63_65',
  nbr9077: 'faixa_63_64',
  ibc: 'faixa_60_65',
};

export function idPresetEscadaNeutro(id: string): string {
  return PRESETS_ESCADA_LEGADOS[id] ?? id;
}

/** Nomes antigos dos perfis de norma da rampa → valores neutros. */
export function perfilNormaRampaNeutro(profile: string): string {
  if (profile === 'nbr9050') return 'padrao';
  if (profile === 'ada') return 'acessivel';
  return profile;
}

const ehObjetoSimples = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

function reescrever(v: unknown): { valor: unknown; mudou: boolean } {
  if (typeof v === 'string') {
    const novo = idCatalogoNeutro(v);
    return { valor: novo, mudou: novo !== v };
  }
  if (Array.isArray(v)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < v.length; i++) {
      const r = reescrever(v[i]);
      if (r.mudou) {
        if (!out) out = v.slice();
        out[i] = r.valor;
      }
    }
    return { valor: out ?? v, mudou: out !== null };
  }
  if (ehObjetoSimples(v)) {
    const keys = Object.keys(v);
    let out: Record<string, unknown> | null = null;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      const x = v[k];
      const r = reescrever(x);
      const nk = idCatalogoNeutro(k);
      if (r.mudou || nk !== k) {
        if (!out) {
          out = {};
          for (let j = 0; j < i; j++) out[keys[j]!] = v[keys[j]!];
        }
        out[nk] = r.valor;
      } else if (out) {
        out[k] = x;
      }
    }
    return { valor: out ?? v, mudou: out !== null };
  }
  return { valor: v, mudou: false };
}

function reescreverPerfisDeRampa(projeto: Record<string, unknown>): Record<string, unknown> {
  const src = projeto.rampTypes;
  if (!src || typeof src !== 'object') return projeto;
  let mudou = false;
  const rampTypes: Record<string, unknown> = {};
  for (const [id, tipo] of Object.entries(src as Record<string, unknown>)) {
    if (!tipo || typeof tipo !== 'object') {
      rampTypes[id] = tipo;
      continue;
    }
    const t = tipo as Record<string, unknown>;
    const novoPerfil = typeof t.normProfile === 'string' ? perfilNormaRampaNeutro(t.normProfile) : t.normProfile;
    if (novoPerfil !== t.normProfile) mudou = true;
    rampTypes[id] = novoPerfil === t.normProfile ? t : { ...t, normProfile: novoPerfil };
  }
  return mudou ? { ...projeto, rampTypes } : projeto;
}

/** Projeto (JSON cru) com os ids antigos de catálogo trocados pelos ids neutros. */
export function migrarIdsCatalogo<T extends Record<string, unknown>>(projeto: T): T {
  const base = reescrever(projeto).valor as Record<string, unknown>;
  return reescreverPerfisDeRampa(base) as T;
}

/**
 * Aliases legados não enumeráveis em um mapa de catálogo: leitura pelo id antigo continua funcionando, mas chaves e
 * serialização só enxergam o id novo. Usado nos catálogos padrão em memória (projetos carregados já migram os ids).
 */
export function comAliasesLegados<T extends object>(catalogo: T, aliases: Readonly<Record<string, string>> = EXATOS): T {
  const out = catalogo as Record<string, unknown>;
  for (const [antigo, novo] of Object.entries(aliases)) {
    if (Object.prototype.hasOwnProperty.call(out, antigo)) continue;
    if (!Object.prototype.hasOwnProperty.call(out, novo)) continue;
    Object.defineProperty(out, antigo, {
      enumerable: false,
      configurable: true,
      get(): unknown {
        return (this as Record<string, unknown>)[novo];
      },
    });
  }
  return catalogo;
}

/**
 * Mesmo alias para listas de catálogo: `find(p => p.id === antigo)` continua achando o item novo. Não altera o tamanho
 * nem a iteração da lista.
 */
export function comAliasFindLegado<T extends { id: string }>(lista: T[], aliases: Readonly<Record<string, string>> = EXATOS): T[] {
  const findOriginal = Array.prototype.find;
  Object.defineProperty(lista, 'find', {
    enumerable: false,
    configurable: true,
    value: function findLegado(this: T[], predicate: (value: T, index: number, obj: T[]) => unknown, thisArg?: unknown): T | undefined {
      const achado = findOriginal.call(this, predicate, thisArg);
      if (achado !== undefined) return achado as T;
      for (const [antigo, novo] of Object.entries(aliases)) {
        const item = findOriginal.call(this, (x: T) => x.id === novo);
        if (!item) continue;
        const clone = { ...(item as T), id: antigo } as T;
        if (predicate.call(thisArg, clone, this.indexOf(item as T), this)) return item as T;
      }
      return undefined;
    },
  });
  return lista;
}
