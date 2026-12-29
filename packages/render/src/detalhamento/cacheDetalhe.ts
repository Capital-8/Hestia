/**
 * Cache dos detalhamentos por objeto do elemento: uma entrada por chave de opções, válida enquanto as dependências
 * (elemento, tipo, armadura gerada, níveis e o que mais o desenho lê) forem os mesmos objetos. Um elemento editado ou
 * uma dependência trocada refaz só aquele elemento.
 */
interface Entrada<T> {
  deps: readonly unknown[];
  resultado: T;
}

const CACHES = new WeakMap<object, Map<string, Entrada<unknown>>>();

const iguais = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

export function comCache<T>(elemento: object, chave: string, deps: readonly unknown[], montar: () => T): T {
  let porChave = CACHES.get(elemento);
  if (!porChave) {
    porChave = new Map();
    CACHES.set(elemento, porChave);
  }
  const e = porChave.get(chave);
  if (e && iguais(e.deps, deps)) return e.resultado as T;
  const resultado = montar();
  porChave.set(chave, { deps, resultado });
  return resultado;
}

export const chaveOpcoes = (o: { lang?: string; perfil?: string; escalaElevacao?: number; escalaCorte?: number; escalaForma?: number; escalaGanchos?: number; escalaPlanta?: number; marcasIguais?: string[]; perdaPct?: number; cortesDeLaje?: boolean; coresTraco?: Readonly<Partial<Record<string, string>>> }, p: { lang?: string }): string =>
  `${o.lang ?? p.lang ?? 'pt'}|${o.perfil ?? 'mono'}|${o.escalaElevacao ?? 0}|${o.escalaCorte ?? 0}|${o.escalaForma ?? 0}|${o.escalaGanchos ?? 0}|${o.escalaPlanta ?? 0}|${(o.marcasIguais ?? []).join('=')}|${o.perdaPct ?? 0}|${o.coresTraco?.barra ?? ''}|${o.coresTraco?.['barra-negativa'] ?? ''}|${o.cortesDeLaje ?? ''}`;
