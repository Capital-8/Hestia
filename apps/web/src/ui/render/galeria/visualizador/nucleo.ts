/**
 * Núcleo do visualizador de mídia em tela cheia (W35c): tipos, navegação e zoom com valores
 * literais, sem React e sem DOM. A tela (`VisualizadorTelaCheia`) e a loja (`loja.ts`) só chamam
 * estas funções; o teste roda em Node e confere os números à mão.
 *
 * Mídia é `imagem | vídeo` desde o contrato W35c: a imagem usa `<img>` (Blob URL do host) e o vídeo
 * o player HTML5. Nada aqui lê pixels nem conhece o formato do arquivo.
 */

import type { GaleriaHost } from '../host.ts';

/** Tipo de mídia do visualizador (W35c; vídeo entra pelo mesmo caminho). */
export type TipoMidia = 'imagem' | 'video';

/** Metadados do `.json` ao lado da captura (chaves livres do arquivo). */
export type InfoVisualizador = Readonly<Record<string, unknown>>;

/** Um item da lista do visualizador: a galeria (W35b) monta a partir das capturas. */
export interface ItemVisualizador {
  nome: string;
  tipo: TipoMidia;
  /** URL pronta para `<img>`/`<video>`; sem ela o host lê os bytes (só imagem). */
  url?: string;
  largura?: number;
  altura?: number;
  tamanhoBytes?: number;
  modificadoEpochMs?: number;
  /** Metadados já lidos do `.json` (o host tenta ler o arquivo ao lado quando não vier). */
  info?: InfoVisualizador | null;
}

/** Opções de abertura; todas opcionais para a API curta `abrirVisualizador(itens, indice)`. */
export interface OpcoesVisualizador {
  /** Porta do host da galeria (leitura por nome, exclusão e pasta). */
  host?: GaleriaHost;
  /** Confirmação destrutiva injetável (o padrão é o `confirm` da webview). */
  confirmar?: (mensagem: string) => boolean;
  /** Pasta de saída exibida nas informações e usada por "abrir pasta". */
  pasta?: string;
  /** Já abre comparando com a próxima imagem (teste/atalho). */
  comparando?: boolean;
  /** Já abre com o painel de informações visível. */
  informacoes?: boolean;
}

/** Estado observável da sessão aberta (Loja em `loja.ts`). */
export interface SessaoVisualizador {
  aberto: boolean;
  itens: readonly ItemVisualizador[];
  indice: number;
  comparando: boolean;
  informacoes: boolean;
  host: GaleriaHost | null;
  confirmar: ((mensagem: string) => boolean) | null;
  pasta: string | null;
  erro: string | null;
}

/** Zoom mínimo em relação ao "ajustar à tela" (10%). */
export const ZOOM_MINIMO = 0.1;
/** Zoom máximo em relação ao "ajustar à tela" (800%). */
export const ZOOM_MAXIMO = 8;
/** Passo de cada clique/tecla de zoom (25%). */
export const ZOOM_PASSO = 1.25;
/** Zoom neutro: a imagem inteira cabe na tela (`F`). */
export const ZOOM_PADRAO = 1;
/** Taxa assumida para "avançar/voltar um quadro" no player HTML5 (30 fps). */
export const QUADROS_POR_SEGUNDO = 30;
/** Divisor inicial da comparação lado a lado (meio). */
export const DIVISOR_PADRAO = 50;

/** Limita o zoom ao intervalo suportado; valor não finito volta ao neutro. */
export function limitarZoom(valor: number): number {
  if (!Number.isFinite(valor)) return ZOOM_PADRAO;
  return Math.min(ZOOM_MAXIMO, Math.max(ZOOM_MINIMO, valor));
}

/**
 * Escala de "ajustar à tela": quantos pixels CSS por pixel da mídia (`min(palco/mídia)`).
 * Medida ausente devolve `1` (nada a ajustar ainda).
 */
export function escalaDeAjuste(larguraMidia: number, alturaMidia: number, larguraPalco: number, alturaPalco: number): number {
  if (!(larguraMidia > 0) || !(alturaMidia > 0) || !(larguraPalco > 0) || !(alturaPalco > 0)) return 1;
  return Math.min(larguraPalco / larguraMidia, alturaPalco / alturaMidia);
}

/** Rótulo percentual do zoom, arredondado (`0,25` → `25`). */
export function percentualDeZoom(escala: number): number {
  if (!Number.isFinite(escala) || escala <= 0) return 0;
  return Math.round(escala * 100);
}

/** Aplica um passo de zoom (`1.25` amplia, `0.8` reduz) e limita nas pontas. */
export function aplicarPassoZoom(atual: number, fator: number): number {
  return limitarZoom(atual * fator);
}

/** Índice normalizado para `[0, n)`: negativo vira o primeiro e excesso vira o último. */
export function normalizarIndice(indice: number, total: number): number {
  if (!Number.isInteger(total) || total <= 0) return 0;
  if (!Number.isFinite(indice)) return 0;
  return Math.min(total - 1, Math.max(0, Math.trunc(indice)));
}

/** Próximo índice com volta ao começo (`2 de 3` → `0 de 3`). */
export function proximoIndice(indice: number, total: number): number {
  if (total <= 0) return 0;
  return (normalizarIndice(indice, total) + 1) % total;
}

/** Índice anterior com volta ao fim (`0 de 3` → `2 de 3`). */
export function anteriorIndice(indice: number, total: number): number {
  if (total <= 0) return 0;
  return (normalizarIndice(indice, total) + total - 1) % total;
}

/**
 * Segunda imagem da comparação: a próxima imagem depois da atual (pula vídeos e dá a volta).
 * `null` quando não há outra imagem ou o item atual não é imagem.
 */
export function indiceDeComparacao(itens: readonly ItemVisualizador[], indice: number): number | null {
  if (itens.length < 2) return null;
  const atual = normalizarIndice(indice, itens.length);
  if (itens[atual]?.tipo !== 'imagem') return null;
  for (let passo = 1; passo < itens.length; passo += 1) {
    const candidato = (atual + passo) % itens.length;
    if (itens[candidato]?.tipo === 'imagem') return candidato;
  }
  return null;
}

/** Posição do cursor em pixels relativos ao centro do palco. */
export interface Ponto {
  x: number;
  y: number;
}

/**
 * Pan que mantém sob o cursor o mesmo ponto da imagem ao trocar de zoom.
 *
 * Com o palco centrado na origem, o ponto da imagem sob o cursor é `p`; o deslocamento novo é
 * `p - (novo/atual) · (p - pan)`. Em `pan = 0`, cursor em `x = 100` e zoom `1 → 2`, o pan vira
 * `-100` (a imagem cresce para os dois lados e o ponto não escapa do cursor).
 */
export function deslocamentoNoZoom(pan: Ponto, cursor: Ponto, zoomAtual: number, zoomNovo: number): Ponto {
  if (!Number.isFinite(zoomAtual) || zoomAtual === 0 || !Number.isFinite(zoomNovo)) return pan;
  const razao = zoomNovo / zoomAtual;
  return {
    x: cursor.x - razao * (cursor.x - pan.x),
    y: cursor.y - razao * (cursor.y - pan.y),
  };
}

/** Ações de teclado do visualizador (a tela decide zoom; a loja decide navegação/estado). */
export type AcaoVisualizador =
  | 'fechar'
  | 'anterior'
  | 'proximo'
  | 'ajustar'
  | 'real'
  | 'informacoes'
  | 'comparar'
  | 'zoom-mais'
  | 'zoom-menos'
  | 'reproduzir'
  | 'quadro-anterior'
  | 'quadro-proximo';

/** Mapa tecla → ação: `Esc`, setas, `F`, `1`, `I`, `C`, `+`/`-`, espaço e vírgula/ponto. */
export function acaoDaTecla(tecla: string): AcaoVisualizador | null {
  switch (tecla) {
    case 'Escape':
      return 'fechar';
    case 'ArrowLeft':
      return 'anterior';
    case 'ArrowRight':
      return 'proximo';
    case 'f':
    case 'F':
      return 'ajustar';
    case '1':
      return 'real';
    case 'i':
    case 'I':
      return 'informacoes';
    case 'c':
    case 'C':
      return 'comparar';
    case '+':
    case '=':
      return 'zoom-mais';
    case '-':
    case '_':
      return 'zoom-menos';
    case ' ':
    case 'Spacebar':
      return 'reproduzir';
    case ',':
      return 'quadro-anterior';
    case '.':
      return 'quadro-proximo';
    default:
      return null;
  }
}

/** Sessão inicial aberta no índice pedido (normalizado) com as opções aplicadas. */
export function criarSessao(
  itens: readonly ItemVisualizador[],
  indice: number,
  opcoes: OpcoesVisualizador = {},
): SessaoVisualizador {
  const total = itens.length;
  return {
    aberto: total > 0,
    itens: [...itens],
    indice: normalizarIndice(indice, total),
    comparando: total > 1 && opcoes.comparando === true,
    informacoes: opcoes.informacoes === true,
    host: opcoes.host ?? null,
    confirmar: opcoes.confirmar ?? null,
    pasta: opcoes.pasta ?? null,
    erro: null,
  };
}

/** Estado depois de uma ação sem zoom; puro para o teste conferir `Esc` e as setas. */
export function aplicarAcao(sessao: SessaoVisualizador, acao: AcaoVisualizador): SessaoVisualizador {
  switch (acao) {
    case 'fechar':
      return { ...sessao, aberto: false, erro: null };
    case 'anterior':
      return { ...sessao, indice: anteriorIndice(sessao.indice, sessao.itens.length), erro: null };
    case 'proximo':
      return { ...sessao, indice: proximoIndice(sessao.indice, sessao.itens.length), erro: null };
    case 'informacoes':
      return { ...sessao, informacoes: !sessao.informacoes };
    case 'comparar':
      if (indiceDeComparacao(sessao.itens, sessao.indice) === null) return sessao;
      return { ...sessao, comparando: !sessao.comparando };
    default:
      return sessao;
  }
}

/** Remove o item pelo índice e mantém a sessão válida (fecha quando não sobra mídia). */
export function removerItemDaSessao(sessao: SessaoVisualizador, indice: number): SessaoVisualizador {
  if (indice < 0 || indice >= sessao.itens.length) return sessao;
  const itens = sessao.itens.filter((_, atual) => atual !== indice);
  if (itens.length === 0) return { ...sessao, itens, indice: 0, aberto: false, comparando: false, informacoes: false };
  return {
    ...sessao,
    itens,
    indice: Math.min(indice, itens.length - 1),
    comparando: sessao.comparando && indiceDeComparacao(itens, Math.min(indice, itens.length - 1)) !== null,
  };
}

/** Converte uma `Captura` da galeria em item de imagem do visualizador (atalho para a W35b). */
export function itemDeCaptura(captura: { nome: string; tamanhoBytes?: number; modificadoEpochMs?: number }, largura?: number, altura?: number): ItemVisualizador {
  return {
    nome: captura.nome,
    tipo: 'imagem',
    tamanhoBytes: captura.tamanhoBytes,
    modificadoEpochMs: captura.modificadoEpochMs,
    largura,
    altura,
  };
}
