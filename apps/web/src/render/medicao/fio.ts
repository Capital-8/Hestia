/**
 * Sufixo opcional do quadro `ws` (espelho de `render-service/src/medida_quadro.rs`): só durações
 * medidas pelo motor. Motor antigo não manda o sufixo e o quadro segue igual.
 */

export const BYTES_SUFIXO = 20;

export interface TemposMotor {
  /** Chegada da câmera ao laço do motor → início do desenho (ms). */
  esperaMs: number;
  /** Início do desenho → leitura de volta pronta (ms). */
  desenhoMs: number;
  /** Leitura pronta → quadro codificado (ms). */
  publicaMs: number;
  /** Nível de economia do orçamento de quadro (0 = cheio). */
  nivel: number;
  /** Escala interna de desenho (%). */
  escalaPct: number;
}

/** Acrescenta `cameraRev` e `motor` ao quadro lido; `fimPixels` é onde o payload termina. */
export function anexarMedida(quadro: { cameraRev?: number; motor?: TemposMotor }, bytes: Uint8Array, fimPixels: number): void {
  if (bytes.byteLength < 32) return;
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rev = vista.getUint32(28, true);
  if (rev === 0) return;
  quadro.cameraRev = rev;
  if (bytes.byteLength < fimPixels + BYTES_SUFIXO) return;
  // "HMD1"
  if (vista.getUint32(fimPixels, false) !== 0x484d4431) return;
  quadro.motor = {
    esperaMs: vista.getUint32(fimPixels + 4, true) / 1000,
    desenhoMs: vista.getUint32(fimPixels + 8, true) / 1000,
    publicaMs: vista.getUint32(fimPixels + 12, true) / 1000,
    nivel: vista.getUint8(fimPixels + 16),
    escalaPct: vista.getUint8(fimPixels + 17),
  };
}
