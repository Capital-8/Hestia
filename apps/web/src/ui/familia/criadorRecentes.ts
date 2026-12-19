import { FAMILIA_FORMATO, FAMILIA_VERSAO, importarFamilias, type Familia } from '@hestia/model';
import { armazenamentoDoNavegador, type Armazenamento } from './meusModelos.ts';

/*
 * "Recentes" da tela "Novo componente": os últimos móveis abertos no editor, guardados no navegador. O armazenamento é
 * injetado (getItem/setItem) para os testes; no app use as funções *DoNavegador. Cada item guarda a família inteira,
 * então reabrir não depende da biblioteca nem de "Meus modelos".
 */

export interface RecenteCriador {
  tipo: string | null;
  familia: Familia;
  /** Instante em que foi aberto (para ordenar; a lista já fica da mais nova para a mais antiga). */
  abertoEm: number;
}

export const CHAVE_RECENTES = 'hestia.familia.criador.recentes';
export const LIMITE_RECENTES = 12;
const FORMATO_RECENTES = 'hestia-criador-recentes';

interface ItemGuardado {
  tipo?: unknown;
  abertoEm?: unknown;
  familia?: unknown;
}

interface ArquivoRecentes {
  formato?: unknown;
  versao?: unknown;
  itens?: unknown;
}

const objeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Lê e valida os recentes; texto corrompido, item estranho ou família inválida são descartados em silêncio. */
export function lerRecentes(storage: Armazenamento): RecenteCriador[] {
  let texto: string | null;
  try {
    texto = storage.getItem(CHAVE_RECENTES);
  } catch {
    return [];
  }
  if (texto === null || texto.trim() === '') return [];
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    return [];
  }
  if (!objeto(dados)) return [];
  const arquivo = dados as ArquivoRecentes;
  if (!Array.isArray(arquivo.itens)) return [];
  const itens: RecenteCriador[] = [];
  for (const bruto of arquivo.itens) {
    if (!objeto(bruto)) continue;
    const item = bruto as ItemGuardado;
    if (!objeto(item.familia)) continue;
    try {
      const resultado = importarFamilias({ formato: FAMILIA_FORMATO, versao: FAMILIA_VERSAO, familias: [item.familia] });
      const familia = resultado.familias[0];
      if (familia === undefined) continue;
      itens.push({
        familia,
        tipo: typeof item.tipo === 'string' ? item.tipo : null,
        abertoEm: typeof item.abertoEm === 'number' && Number.isFinite(item.abertoEm) ? item.abertoEm : 0,
      });
    } catch {
      // Família hostil ou fora do contrato: fica de fora, como as ignoradas do arquivo de famílias.
    }
  }
  return itens.slice(0, LIMITE_RECENTES);
}

function gravar(storage: Armazenamento, itens: readonly RecenteCriador[]): void {
  const arquivo = {
    formato: FORMATO_RECENTES,
    versao: 1,
    itens: itens.map((i) => ({ tipo: i.tipo, abertoEm: i.abertoEm, familia: i.familia })),
  };
  try {
    storage.setItem(CHAVE_RECENTES, JSON.stringify(arquivo));
  } catch {
    // Sem espaço ou armazenamento bloqueado: a sessão continua com a lista em memória.
  }
}

/** Põe a família na frente dos recentes (substitui a mesma id) e devolve a lista atualizada. */
export function registrarRecente(
  storage: Armazenamento,
  familia: Familia,
  tipo: string | null = familia.criadorTipo ?? null,
  abertoEm: number = Date.now(),
): RecenteCriador[] {
  const atuais = lerRecentes(storage).filter((r) => r.familia.id !== familia.id);
  const lista = [{ tipo, familia: structuredClone(familia), abertoEm }, ...atuais].slice(0, LIMITE_RECENTES);
  gravar(storage, lista);
  return lista;
}

/** Remove um recente pelo id da família. */
export function removerRecente(storage: Armazenamento, familiaId: string): RecenteCriador[] {
  const lista = lerRecentes(storage).filter((r) => r.familia.id !== familiaId);
  gravar(storage, lista);
  return lista;
}

/** Lista dos recentes para exibir: o mais novo de cada tipo, sem repetir o mesmo tipo várias vezes. */
export function recentesSemRepetirTipo(lista: readonly RecenteCriador[]): RecenteCriador[] {
  const vistos = new Set<string>();
  const saida: RecenteCriador[] = [];
  for (const recente of lista) {
    const chave = recente.tipo !== null ? `tipo:${recente.tipo}` : `id:${recente.familia.id}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(recente);
  }
  return saida;
}

/** Recentes do navegador (vazios quando não há armazenamento). */
export function lerRecentesDoNavegador(): RecenteCriador[] {
  const storage = armazenamentoDoNavegador();
  return storage === null ? [] : lerRecentes(storage);
}

/** Guarda no navegador e devolve a lista (vazia quando não há armazenamento). */
export function registrarRecenteNoNavegador(familia: Familia, tipo: string | null = familia.criadorTipo ?? null): RecenteCriador[] {
  const storage = armazenamentoDoNavegador();
  return storage === null ? [] : registrarRecente(storage, familia, tipo);
}

/** Remove do navegador e devolve a lista (vazia quando não há armazenamento). */
export function removerRecenteDoNavegador(familiaId: string): RecenteCriador[] {
  const storage = armazenamentoDoNavegador();
  return storage === null ? [] : removerRecente(storage, familiaId);
}
