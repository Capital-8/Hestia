/**
 * Operações puras sobre a lista de camadas de um tipo (parede, piso, laje, telhado, forro) e a configuração de colunas por
 * tipo de elemento. Ficam fora do componente para serem testadas sem DOM e para os cinco diálogos terem um só jeito de
 * mover, remover, inserir e arrastar camadas.
 */
import { coreRange, type Layer } from '@hestia/model';

/** Tipos de elemento que têm tabela de camadas. */
export type TipoCamadas = 'wall' | 'floor' | 'slab' | 'roof' | 'ceiling';

/** Colunas e comportamentos da tabela para cada tipo de elemento. */
export interface ColunasCamadas {
  /** Coluna "Envolve" (retorno nos vãos e nas extremidades): só paredes. */
  envolve: boolean;
  /** Selo da prioridade de junção (P1..P9) ao lado da função. */
  prioridade: boolean;
  /** Realça as camadas do núcleo estrutural. */
  nucleo: boolean;
  /** A linha avançada inclui "Término na junção" e as predefinições de término (pisos e lajes). */
  termino: boolean;
  /** Espessura mínima aceita para uma camada, por função. */
  espessuraMin: (funcao: Layer['function']) => number;
}

const MIN_PAREDE = (): number => 0;
const MIN_PADRAO = (f: Layer['function']): number => (f === 'membrane' ? 0 : 0.001);

/** Uma configuração por tipo de elemento; mexer aqui muda os cinco diálogos de uma vez. */
export const COLUNAS_CAMADAS: Record<TipoCamadas, ColunasCamadas> = {
  wall: { envolve: true, prioridade: true, nucleo: true, termino: false, espessuraMin: MIN_PAREDE },
  floor: { envolve: false, prioridade: true, nucleo: true, termino: true, espessuraMin: MIN_PADRAO },
  slab: { envolve: false, prioridade: true, nucleo: true, termino: true, espessuraMin: MIN_PADRAO },
  roof: { envolve: false, prioridade: false, nucleo: false, termino: false, espessuraMin: MIN_PADRAO },
  ceiling: { envolve: false, prioridade: false, nucleo: false, termino: false, espessuraMin: MIN_PADRAO },
};

/** A camada tem alguma opção avançada diferente do padrão (ponto sobre o botão "mais"). */
export function camadaAlterada(l: Layer, tipo: TipoCamadas): boolean {
  return l.priority !== undefined || (COLUNAS_CAMADAS[tipo].termino && l.termino !== undefined);
}

/** Troca a camada `i` pela mesma com `patch` aplicado. */
export function editarCamada(ls: readonly Layer[], i: number, patch: Partial<Layer>): Layer[] {
  return ls.map((l, k) => (k === i ? { ...l, ...patch } : l));
}

/** Troca a camada `i` por `next` inteira (a prioridade volta ao padrão tirando a chave). */
export function trocarCamada(ls: readonly Layer[], i: number, next: Layer): Layer[] {
  return ls.map((l, k) => (k === i ? next : l));
}

/** Leva a camada `de` para a posição `para` (as outras deslocam). Fora dos limites ou igual: devolve `null` (nada muda). */
export function reordenarCamada(ls: readonly Layer[], de: number, para: number): Layer[] | null {
  if (de === para || de < 0 || para < 0 || de >= ls.length || para >= ls.length) return null;
  const out = [...ls];
  const [m] = out.splice(de, 1);
  out.splice(para, 0, m!);
  return out;
}

/** Sobe (`-1`) ou desce (`1`) uma camada; no limite devolve `null`. Troca de vizinhas, igual ao botão de antes. */
export function moverCamada(ls: readonly Layer[], i: number, d: -1 | 1): Layer[] | null {
  const j = i + d;
  if (j < 0 || j >= ls.length) return null;
  const out = [...ls];
  [out[i], out[j]] = [out[j]!, out[i]!];
  return out;
}

/** Remove a camada `i`; o tipo nunca fica sem camadas (`null` com uma só). */
export function removerCamada(ls: readonly Layer[], i: number): Layer[] | null {
  if (ls.length <= 1 || i < 0 || i >= ls.length) return null;
  return ls.filter((_, k) => k !== i);
}

/**
 * Camada nova. Parede: reboco que envolve, logo depois do núcleo. Os outros tipos: argamassa de 2 cm no fim da lista
 * (primeiro material do projeto, ou `mat_argamassa`).
 */
export function inserirCamadaNova(tipo: TipoCamadas, ls: readonly Layer[], materialIds: readonly string[]): Layer[] {
  const out = [...ls];
  if (tipo === 'wall') {
    const at = Math.max(0, Math.min(ls.length, coreRange({ layers: ls }).first + 1));
    out.splice(at, 0, { function: 'substrate', materialId: 'mat_reboco', thickness: 0.01, wraps: true });
    return out;
  }
  out.push({ function: 'substrate', materialId: materialIds[0] ?? 'mat_argamassa', thickness: 0.02, wraps: false });
  return out;
}

/**
 * Posição de destino de um arrasto: a linha sob o cursor (a camada arrastada toma o lugar dela). `fundos` são as bordas
 * inferiores das linhas na ordem atual; acima da primeira vale 0 e abaixo da última vale a última.
 */
export function indiceAlvoArrasto(fundos: readonly number[], y: number): number {
  for (let k = 0; k < fundos.length; k++) if (y < fundos[k]!) return k;
  return Math.max(0, fundos.length - 1);
}

/** Menor largura (px) do contêiner em que a grade larga cabe sem aperto: com e sem a coluna "Envolve". */
export const LARGURA_MIN_TABELA = 480;
export const LARGURA_MIN_TABELA_ENVOLVE = 530;

/** Espaço (px) que a lista de função gasta além do texto: borda, recuo e seta (ver `select` em styles.css). */
export const FOLGA_LISTA_PX = 34;
/** Largura (px) do selo de prioridade ao lado da lista, com o vão entre os dois. */
export const FOLGA_SELO_PX = 36;

/**
 * Largura mínima (CSS) da coluna "Função": o maior rótulo (em `ch`) mais a folga da lista e, quando há, do selo de
 * prioridade. Calculada dos rótulos do idioma ativo, então nunca mostra "Acab" ou "Subs".
 */
export function larguraMinFuncao(rotulos: readonly string[], comSelo: boolean): string {
  const ch = rotulos.reduce((m, r) => Math.max(m, [...r].length), 0);
  return `calc(${ch}ch + ${FOLGA_LISTA_PX + (comSelo ? FOLGA_SELO_PX : 0)}px)`;
}

/** Layout da tabela para a largura medida; `0` (ainda sem medida) fica no layout largo. Abaixo do mínimo: cartões com rótulos. */
export function modoTabelaCamadas(largura: number, comEnvolve = false): 'largo' | 'estreito' {
  return largura > 0 && largura < (comEnvolve ? LARGURA_MIN_TABELA_ENVOLVE : LARGURA_MIN_TABELA) ? 'estreito' : 'largo';
}
