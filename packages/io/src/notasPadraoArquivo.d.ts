import { type Project, type TabelasDimensionamento } from '@hestia/model';
export declare const FORMATO_NOTAS = "hestia-notas";
export declare const VERSAO_NOTAS = 1;
export declare const NOME_ARQUIVO_NOTAS = "notas-hestia.json";
export interface NotasLidas {
    /** Chave de nota conhecida → valor (finito, não negativo). */
    notas: Record<string, number>;
    /** Só os campos de tabela que passaram na forma e na validação. */
    tabelas?: Partial<TabelasDimensionamento>;
    /** Mensagens em português do que foi ignorado. */
    avisos: string[];
}
/** O arquivo não pode ser usado: não é JSON, é de outro formato ou de uma versão mais nova. A mensagem é para a pessoa. */
export declare class ErroArquivoNotas extends Error {
}
/** Texto do arquivo com as notas do projeto que diferem do padrão e as tabelas editadas. */
export declare function serializarNotas(p: Pick<Project, 'notasProjeto' | 'dimensionamentoEletrico'>): string;
/** Lê o texto de um arquivo de notas. Lança `ErroArquivoNotas` se o arquivo não serve; o que só está errado em parte vira aviso. */
export declare function lerNotas(texto: string): NotasLidas;
