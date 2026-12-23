import type { Project } from '@hestia/model';
import { FORA_DA_RESOLUCAO } from '../resolveLevels.ts';
import { geracaoDosTiposDeTubulacao } from './tiposTubulacao.ts';

/**
 * Chave de cache para cálculos sobre um componente que dependem do projeto fora de `elements` (tipos, famílias,
 * níveis, elevações, geração global dos tipos de tubulação). Duas versões imutáveis com as mesmas referências e a mesma
 * geração compartilham o objeto; qualquer outra edição invalida sozinha.
 */
export interface ContextoDoProjeto {
  readonly refs: Readonly<Record<string, unknown>>;
}

/** Chaves do projeto que não entram nos cálculos de componentes/rede (fora a lista `elements`). */
const FORA_DO_CONTEXTO = new Set<string>([...FORA_DA_RESOLUCAO, 'name', 'schemaVersion']);

let ultimo: ContextoDoProjeto | null = null;

export function contextoDoProjeto(p: Project): ContextoDoProjeto {
  const refs: Record<string, unknown> = { geracao: geracaoDosTiposDeTubulacao() };
  for (const k of Object.keys(p)) {
    if (FORA_DO_CONTEXTO.has(k)) continue;
    refs[k] = (p as unknown as Record<string, unknown>)[k];
  }
  if (ultimo) {
    const a = ultimo.refs;
    const ka = Object.keys(a);
    const kb = Object.keys(refs);
    if (ka.length === kb.length && ka.every((k) => a[k] === refs[k])) return ultimo;
  }
  ultimo = { refs };
  return ultimo;
}
