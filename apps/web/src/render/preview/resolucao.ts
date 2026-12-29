/**
 * Resolução adaptativa da prévia (W33a) — decisões puras, sem DOM, sem GPU.
 *
 * O renderizador decide a escala efetiva (ela é estado de sessão, `PROTOCOLO §3.13`: não viaja no
 * fio). O webview precisa das mesmas réguas para:
 * - dimensionar o canvas pela área real do palco × `devicePixelRatio`, limitada a 1920×1080;
 * - reconhecer um quadro em meia resolução no fallback WS (o cabeçalho `HSR1` não carrega
 *   `width`/`height`; o `payloadLen` + geometria base identificam a escala, `§6.5`);
 * - manter a mesma histerese de 250 ms na apresentação/diagnóstico.
 *
 * Valores literais da ficha W33a: 0,5 por eixo durante a interação (¼ dos pixels), 1,0 em repouso.
 */

/** Fração por eixo durante a interação (ficha W33a). */
export const ESCALA_INTERACAO = 0.5;
/** Resolução cheia em repouso (ficha W33a). */
export const ESCALA_CHEIA = 1;
/** Histerese para voltar a 1,0 depois da última interação (ficha W33a). */
export const HISTERESE_MS = 250;
/** Teto da prévia (`ARQUITETURA-RUST §3.8`). */
export const PREVIA_MAX_LARGURA = 1920;
export const PREVIA_MAX_ALTURA = 1080;
/** Porcentagens por eixo aceitas no canal WS: a cheia e as do ajuste "Resolução de render em movimento" (50–100 %). */
const PCT_MIN = 50;
const PCT_CHEIA = 100;

export interface Dimensoes {
  largura: number;
  altura: number;
}

function positivoInteiro(valor: number): boolean {
  return Number.isFinite(valor) && valor > 0 && Math.floor(valor) === valor;
}

/**
 * Tamanho do buffer de exibição: área do elemento × DPR, preservando a proporção e limitado a
 * 1920×1080. Entradas inválidas (elemento medindo 0, DPR inválido) devolvem `null` para o chamador
 * manter o buffer anterior em vez de zerar o canvas.
 */
export function tamanhoDaExibicao(largura: number, altura: number, dpr: number): Dimensoes | null {
  if (!Number.isFinite(largura) || !Number.isFinite(altura) || largura <= 0 || altura <= 0) return null;
  const razao = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const larguraFisica = largura * razao;
  const alturaFisica = altura * razao;
  const fator = Math.min(1, PREVIA_MAX_LARGURA / larguraFisica, PREVIA_MAX_ALTURA / alturaFisica);
  return {
    largura: Math.max(1, Math.round(larguraFisica * fator)),
    altura: Math.max(1, Math.round(alturaFisica * fator)),
  };
}

/**
 * Escala efetiva: 0,5 enquanto interage ou até 250 ms depois do último gesto; 1,0 em repouso.
 * `msSemInteracao` é `agora - últimaInteração` (nunca negativo por construção do chamador).
 */
export function escalaDaInteracao(interagindo: boolean, msSemInteracao: number): number {
  if (interagindo) return ESCALA_INTERACAO;
  const decorrido = Number.isFinite(msSemInteracao) ? Math.max(0, msSemInteracao) : 0;
  return decorrido >= HISTERESE_MS ? ESCALA_CHEIA : ESCALA_INTERACAO;
}

/** Lado arredondado para cima e nunca zero: 1920→960, 1365→683, 1→1. */
export function ladoEscalado(lado: number, escala: number): number {
  return Math.max(1, Math.round(lado * escala));
}

/** Geometria de uma escala sobre a base (mesma conta do Rust). */
export function geometriaDaEscala(base: Dimensoes, escala: number): Dimensoes {
  return { largura: ladoEscalado(base.largura, escala), altura: ladoEscalado(base.altura, escala) };
}

/**
 * Identifica a geometria de um quadro do fallback WS pelo `payloadLen` (bytes compactos RGBA) e
 * pela geometria base anunciada no `hello`. Aceita só porcentagens inteiras de 50 a 100; qualquer outro
 * tamanho é recusado (não se "conserta" um quadro desconhecido).
 */
export function geometriaDoPayload(payloadLen: number, base: Dimensoes): Dimensoes | null {
  if (!positivoInteiro(payloadLen) || !positivoInteiro(base.largura) || !positivoInteiro(base.altura)) return null;
  for (let pct = PCT_CHEIA; pct >= PCT_MIN; pct -= 1) {
    const candidata = geometriaDaEscala(base, pct / 100);
    if (candidata.largura * candidata.altura * 4 === payloadLen) return candidata;
  }
  return null;
}
