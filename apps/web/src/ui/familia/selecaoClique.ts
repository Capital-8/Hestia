import type { AlvoSelecao3D } from '@hestia/render';

/*
 * Ferramenta SELECIONAR: o que um clique seleciona. Funções puras: o 3D entrega o que há sob o clique (a "sonda": peça,
 * espaço, ponto da fachada) e aqui se decide o alvo.
 *
 * Comportamento escolhido (3 alvos, Tab alterna; Alt+clique é sempre Espaço):
 * - PEÇA (padrão): clica na peça e ela é selecionada. Se a peça é a frente de uma porta, a PARTE da fachada dela também fica
 *   selecionada. O fundo do móvel não conta: ele cobre todo o interior visto de frente, então clicar "no vazio de dentro"
 *   seleciona o ESPAÇO. Uma peça mais funda que a entrada do espaço (prateleira vista pela abertura) continua sendo a peça.
 * - ESPAÇO: ignora todas as peças (fundo, portas, tampo, laterais): sempre seleciona o espaço sob o clique. Clicar de novo
 *   no espaço já selecionado sobe para o espaço pai (até o móvel inteiro).
 * - FACHADA: clica na frente do móvel e seleciona aquela PARTE (porta, gavetas ou célula aberta), com ou sem porta.
 * - Esc sobe um nível: parte → nada; peça → espaço onde foi o clique; espaço → espaço pai; móvel inteiro → nada.
 */

export interface PecaSob {
  id: string;
  papel: string;
  /** `grupo` da peça (nas frentes, o id da área da fachada). */
  grupo?: string;
  distanciaM: number;
}

export interface EspacoSob {
  vaoId: string;
  distanciaM: number;
}

export interface EntradaSelecao {
  alvo: AlvoSelecao3D;
  peca: PecaSob | null;
  espaco: EspacoSob | null;
  /** Ponto (mm) no plano da frente do móvel. */
  fachada: { xMm: number; zMm: number } | null;
  alt: boolean;
  vaoSelecionado: string | null;
  /** Pai do espaço na árvore (`null` na raiz ou id desconhecido). */
  paiDoEspaco: (vaoId: string) => string | null;
  /** Parte da fachada no ponto (mm): id da frente ou da célula aberta; `null` fora da frente. */
  parteNoPonto: (xMm: number, zMm: number) => string | null;
}

export type DecisaoSelecao =
  | { tipo: 'peca'; id: string; parteId: string | null }
  | { tipo: 'espaco'; vaoId: string }
  | { tipo: 'parte'; id: string }
  | { tipo: 'nada' };

/** Papéis que o alvo Peça trata como "não é um clique na peça, é no espaço" quando o espaço está na frente deles. */
const PAPEIS_DO_FUNDO = new Set(['fundo']);
/** Folga (m) para comparar distâncias do raio sem ruído numérico. */
const EPS_M = 1e-4;

const ehFrente = (p: PecaSob): boolean => (p.papel === 'porta' || p.papel === 'frente_gaveta') && p.id.startsWith('cx_frente_');

function escolherEspaco(e: EntradaSelecao): DecisaoSelecao {
  if (e.espaco === null) return { tipo: 'nada' };
  const id = e.espaco.vaoId;
  if (id === e.vaoSelecionado) {
    const pai = e.paiDoEspaco(id);
    if (pai !== null) return { tipo: 'espaco', vaoId: pai };
  }
  return { tipo: 'espaco', vaoId: id };
}

function escolherParte(e: EntradaSelecao): DecisaoSelecao {
  if (e.fachada === null) return { tipo: 'nada' };
  const id = e.parteNoPonto(e.fachada.xMm, e.fachada.zMm);
  return id === null ? { tipo: 'nada' } : { tipo: 'parte', id };
}

/** Decide o que o clique seleciona. */
export function decidirSelecao(e: EntradaSelecao): DecisaoSelecao {
  if (e.alt || e.alvo === 'espaco') return escolherEspaco(e);
  if (e.alvo === 'fachada') return escolherParte(e);
  const peca = e.peca;
  if (peca !== null) {
    const espacoNaFrente = e.espaco !== null && e.espaco.distanciaM < peca.distanciaM - EPS_M;
    if (PAPEIS_DO_FUNDO.has(peca.papel) && espacoNaFrente) return escolherEspaco(e);
    return { tipo: 'peca', id: peca.id, parteId: ehFrente(peca) && peca.grupo !== undefined ? peca.grupo : null };
  }
  const espaco = escolherEspaco(e);
  return espaco.tipo !== 'nada' ? espaco : escolherParte(e);
}

/** Próximo alvo ao apertar Tab: Peça → Espaço → Fachada → Peça. */
export function proximoAlvoSelecao(alvo: AlvoSelecao3D): AlvoSelecao3D {
  return alvo === 'peca' ? 'espaco' : alvo === 'espaco' ? 'fachada' : 'peca';
}

export interface EstadoSelecao {
  sel: string | null;
  parteSel: string | null;
  vaoSel: string | null;
  /** Espaço sob o último clique: para onde a peça selecionada sobe com Esc. */
  vaoDoUltimoClique: string | null;
}

/** Esc sobe um nível da seleção. Devolve o novo estado, ou `null` quando já não há nada selecionado (Esc segue para outro uso). */
export function subirNivelSelecao(
  estado: EstadoSelecao,
  paiDoEspaco: (vaoId: string) => string | null,
): EstadoSelecao | null {
  if (estado.parteSel !== null) return { ...estado, parteSel: null, sel: null };
  if (estado.sel !== null) return { ...estado, sel: null, vaoSel: estado.vaoDoUltimoClique ?? estado.vaoSel };
  if (estado.vaoSel !== null) return { ...estado, vaoSel: paiDoEspaco(estado.vaoSel) };
  return null;
}
