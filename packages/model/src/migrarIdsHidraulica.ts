/*
 * Identificadores genéricos da linha hidráulica (água fria e esgoto): projetos salvos com os identificadores antigos
 * são reescritos na abertura (chaves e valores de texto, em qualquer profundidade). Idempotente e sem novo esquema.
 */

const PREFIXOS: ReadonlyArray<readonly [string, string]> = [
  ['fam_krona_esgoto_', 'fam_pvc_esgoto_'],
  ['fam_krona_soldavel_', 'fam_pvc_soldavel_'],
];

const EXATOS: Readonly<Record<string, string>> = {
  krona_esgoto: 'pvc_esgoto',
  krona_soldavel: 'pvc_soldavel',
  catalogo_krona_esgoto: 'catalogo_pvc_esgoto',
  catalogo_krona_soldavel: 'catalogo_pvc_soldavel',
  catalogo_tigre_esgoto_normal: 'catalogo_esgoto_serie_normal',
  catalogo_tigre_esgoto_reforcada: 'catalogo_esgoto_serie_reforcada',
  catalogo_tigre_soldavel: 'catalogo_agua_fria_soldavel',
  catalogo_tigre_roscavel: 'catalogo_agua_fria_roscavel',
};

/** Novo identificador genérico para um identificador hidráulico legado; devolve o mesmo texto nos demais casos. */
export function idHidraulicaGenerico(id: string): string {
  const exato = EXATOS[id];
  if (exato !== undefined) return exato;
  for (const [de, para] of PREFIXOS) if (id.startsWith(de)) return para + id.slice(de.length);
  return id;
}

const ehObjetoSimples = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype;

function reescrever(v: unknown): { valor: unknown; mudou: boolean } {
  if (typeof v === 'string') {
    const novo = idHidraulicaGenerico(v);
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
      const nk = idHidraulicaGenerico(k);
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

/** Projeto (JSON cru) com os identificadores legados da linha hidráulica substituídos pelos genéricos. */
export function migrarIdsHidraulica<T extends Record<string, unknown>>(projeto: T): T {
  return reescrever(projeto).valor as T;
}
