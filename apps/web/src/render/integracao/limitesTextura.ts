/**
 * Limites de textura do render, em um só lugar (MATERIAL-UNICO §3).
 *
 * O catálogo (`texturasLocais`), os blocos (`texturasBlocos`) e o armazém único usam estes números. Os nomes antigos
 * (`TEXTURA_BLOCO_*`) continuam exportados como apelidos para `sceneBlocos.ts` e os testes atuais: a troca das constantes
 * naquele arquivo é a B3.6.
 */

/** Teto de uma textura (download e gravação no cache do app): 32 MiB, o mesmo de `render_gravar_textura`. */
export const TEXTURA_LIMITE_BYTES = 33_554_432;
/** Lado máximo de uma textura no contrato de cena (acima disso o sidecar recusa a cena, CONTRATO-CENA §7.1.1). */
export const TEXTURA_LADO_MAX = 8192;
/** Orçamento total de texturas de uma cena, em bytes decodificados (espelha o orçamento de CPU do sidecar). */
export const TEXTURA_ORCAMENTO_BYTES = 268_435_456;
/** Timeout de cada download do catálogo: a cena não pode ficar esperando rede indefinidamente. */
export const TEXTURA_TIMEOUT_MS = 20_000;

/** Apelidos dos nomes de `sceneBlocos.ts` (mesmos valores): reexportados até a B3.6 trocar as constantes de lá. */
export const TEXTURA_BLOCO_LIMITE_BYTES = TEXTURA_LIMITE_BYTES;
export const TEXTURA_BLOCO_LADO_MAX = TEXTURA_LADO_MAX;
export const TEXTURA_BLOCOS_ORCAMENTO_BYTES = TEXTURA_ORCAMENTO_BYTES;

/** Sem largura/altura no asset, estima-se o custo decodificado como este múltiplo do arquivo (PNG/JPEG comprimidos). */
const FATOR_DECODIFICADO_SEM_DIMENSAO = 8;

/** Dimensões conhecidas de uma textura (opcionais: o arquivo pode não trazer no asset). */
export interface DimensoesDeTextura {
  width?: number;
  height?: number;
  byteLength: number;
}

/** Custo estimado da textura decodificada na GPU/CPU do sidecar (RGBA + mips). */
export function custoDecodificadoDeTextura(t: DimensoesDeTextura): number {
  if (t.width && t.height && t.width > 0 && t.height > 0) return Math.ceil((t.width * t.height * 4 * 4) / 3);
  return t.byteLength * FATOR_DECODIFICADO_SEM_DIMENSAO;
}
