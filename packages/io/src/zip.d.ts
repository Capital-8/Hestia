/**
 * Escritor ZIP mínimo para o lote de DXF: método "store" (sem compressão), nomes em UTF-8 e datas DOS.
 *
 * Sem dependência nova: o pacote do Hestia não tem biblioteca de ZIP e o lote precisa entregar uma pasta de arquivos num
 * download só (o navegador não deixa escrever pasta). Um ZIP sem compressão é suficiente: os DXF são texto e o ganho de
 * deflate não paga o custo de manter a implementação. Arquivos acima de 4 GB ou 65.535 entradas não são suportados (ZIP64).
 */
import { type Lang } from './i18n.ts';
/** Um arquivo do ZIP: caminho com `/` (pastas inclusive) e conteúdo em texto (UTF-8) ou bytes. */
export interface ZipFile {
    path: string;
    data: string | Uint8Array;
}
/**
 * Monta um ZIP com os arquivos dados, na ordem recebida. `date` (opcional) fixa a data DOS para testes e para o pacote
 * sair determinístico. Nomes em UTF-8 (flag 11 do cabeçalho) e CRC-32 por arquivo.
 */
export declare function createZip(files: readonly ZipFile[], date?: Date, lang?: Lang): Uint8Array;
