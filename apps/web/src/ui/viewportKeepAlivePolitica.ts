/**
 * Política pura de retenção (keep-alive) da vista 3D por painel.
 *
 * Mantém no máximo um `ViewportCanvas` montado e pausado quando o usuário sai do 3D para
 * prancha, detalhamento ou editor de face, evitando desmontar/remontar a cena e o contexto WebGL.
 * Nunca abre o 3D sozinho para quem ainda não o abriu no projeto corrente.
 */

export type ViewKindPainel = 'plan' | '3d' | 'section' | 'sheet' | 'detalhe' | 'face';

/**
 * Limites padrão de memória para reter a cena 3D escondida em segundo plano.
 *
 * Racional (medido na base 890d44233):
 * - `casa-vitrine` / `casa-vitrine-estrutural` usam ~900–2.000 buffers GL e ~70–150 texturas.
 * - `media` (6 pavimentos, 2.983 elementos) usa poucos milhares de geometrias Three.js e centenas de texturas.
 * - 1 GiB de heap JS (ou 75% de `jsHeapSizeLimit`), 25.000 geometrias GPU ou 2.500 texturas GPU
 *   dão folga confortável ao modelo `media` e ao mesmo tempo descartam a cena escondida em modelos
 *   muito grandes ou sob pressão de memória. Em máquinas com <= 4 GiB (`deviceMemory`), os limites caem pela metade.
 */
export const LIMITE_MEMORIA_JS_BYTES = 1024 * 1024 * 1024;
export const FRACAO_LIMITE_HEAP_JS = 0.75;
export const LIMITE_GEOMETRIAS_GPU = 25_000;
export const LIMITE_TEXTURAS_GPU = 2_500;

export interface LeituraMemoria3d {
  usedJSHeapSize?: number;
  jsHeapSizeLimit?: number;
  geometries?: number;
  textures?: number;
  deviceMemoryGb?: number;
}

export interface AvaliacaoMemoria3d {
  excedeu: boolean;
  motivo: 'js-heap-abs' | 'js-heap-ratio' | 'gpu-geometries' | 'gpu-textures' | null;
}

export function avaliarPressaoMemoria3d(leitura: LeituraMemoria3d): AvaliacaoMemoria3d {
  const fator = typeof leitura.deviceMemoryGb === 'number' && leitura.deviceMemoryGb > 0 && leitura.deviceMemoryGb <= 4 ? 0.5 : 1;
  const limJs = LIMITE_MEMORIA_JS_BYTES * fator;
  const limGeom = Math.round(LIMITE_GEOMETRIAS_GPU * fator);
  const limTex = Math.round(LIMITE_TEXTURAS_GPU * fator);

  if (typeof leitura.usedJSHeapSize === 'number' && Number.isFinite(leitura.usedJSHeapSize)) {
    if (leitura.usedJSHeapSize >= limJs) return { excedeu: true, motivo: 'js-heap-abs' };
    if (
      typeof leitura.jsHeapSizeLimit === 'number'
      && Number.isFinite(leitura.jsHeapSizeLimit)
      && leitura.jsHeapSizeLimit > 0
      && leitura.usedJSHeapSize / leitura.jsHeapSizeLimit >= FRACAO_LIMITE_HEAP_JS
    ) {
      return { excedeu: true, motivo: 'js-heap-ratio' };
    }
  }
  if (typeof leitura.geometries === 'number' && Number.isFinite(leitura.geometries) && leitura.geometries >= limGeom) {
    return { excedeu: true, motivo: 'gpu-geometries' };
  }
  if (typeof leitura.textures === 'number' && Number.isFinite(leitura.textures) && leitura.textures >= limTex) {
    return { excedeu: true, motivo: 'gpu-textures' };
  }
  return { excedeu: false, motivo: null };
}

/** Lê a memória JS/GPU disponível no navegador sem falhar quando a API não existe (ex.: WebKit/Node). */
export function lerMemoriaJsAtual(): Pick<LeituraMemoria3d, 'usedJSHeapSize' | 'jsHeapSizeLimit' | 'deviceMemoryGb'> {
  const mem = typeof performance !== 'undefined'
    ? (performance as unknown as { memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number } }).memory
    : undefined;
  const nav = typeof navigator !== 'undefined'
    ? (navigator as unknown as { deviceMemory?: number })
    : undefined;
  return {
    ...(typeof mem?.usedJSHeapSize === 'number' ? { usedJSHeapSize: mem.usedJSHeapSize } : {}),
    ...(typeof mem?.jsHeapSizeLimit === 'number' ? { jsHeapSizeLimit: mem.jsHeapSizeLimit } : {}),
    ...(typeof nav?.deviceMemory === 'number' ? { deviceMemoryGb: nav.deviceMemory } : {}),
  };
}

export interface EstadoKeepAliveViewport {
  geracao: number;
  /** Verdadeiro depois que este painel abriu a vista 3D pelo menos uma vez na geração atual do projeto. */
  montado3d: boolean;
  /** Verdadeiro quando a cena 3D escondida foi descartada por perda de contexto WebGL ou pressão de memória. */
  despejado: boolean;
}

export interface EntradaKeepAliveViewport {
  viewKind: ViewKindPainel;
  geracao: number;
  oculto: boolean;
  memoriaExcedida?: boolean;
}

export interface DecisaoKeepAliveViewport {
  estado: EstadoKeepAliveViewport;
  /** Mantém o `<ViewportCanvas />` montado na árvore do painel. */
  renderizar: boolean;
  /** Passa `visible={visivel}` ao `<ViewportCanvas />` (falso = escondido e pausado). */
  visivel: boolean;
}

export const ehVistaDeCanvas = (viewKind: ViewKindPainel): boolean =>
  viewKind === 'plan' || viewKind === '3d' || viewKind === 'section';

/**
 * Calcula o próximo estado e se o `ViewportCanvas` deste painel deve estar montado e visível.
 *
 * - Troca/recarga de projeto (`geracao` mudou): limpa `montado3d` e `despejado` (descarta cena 3D antiga se oculta).
 * - Vista de canvas (`plan`, `3d`, `section`): renderiza e só marca `montado3d` quando `viewKind === '3d'`.
 * - Vista não-canvas (`sheet`, `detalhe`, `face`): mantém montado e pausado apenas se já abriu 3D neste projeto,
 *   não foi despejado e não ultrapassou o limite de memória.
 */
export function atualizarKeepAliveViewport(
  estado: EstadoKeepAliveViewport,
  entrada: EntradaKeepAliveViewport,
): DecisaoKeepAliveViewport {
  const base: EstadoKeepAliveViewport = estado.geracao === entrada.geracao
    ? estado
    : { geracao: entrada.geracao, montado3d: false, despejado: false };

  if (ehVistaDeCanvas(entrada.viewKind)) {
    const proximo: EstadoKeepAliveViewport = {
      geracao: base.geracao,
      montado3d: base.montado3d || entrada.viewKind === '3d',
      despejado: false,
    };
    return { estado: proximo, renderizar: true, visivel: !entrada.oculto };
  }

  if (base.montado3d && !base.despejado && !entrada.memoriaExcedida) {
    return { estado: base, renderizar: true, visivel: false };
  }
  const despejado = base.montado3d && (base.despejado || Boolean(entrada.memoriaExcedida));
  return { estado: { ...base, despejado }, renderizar: false, visivel: false };
}
