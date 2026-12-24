import { type EtiquetasMep, type Lang, type Project } from '@hestia/model';
import { type NoSemPeca } from '@hestia/engine';
import { type Polygon, type Vec2 } from '@hestia/geom';
import type { LabelOp } from './types.ts';
import { type CaixaRotulo } from './roofsRotulos.ts';
/** Campo de origem de uma etiqueta de ponto elétrico (usado para fundir potência e altura do mesmo ponto). */
export type CampoEtiquetaMep = 'circuito' | 'potencia' | 'altura' | 'letraComando' | 'quadro';
/** Posicionamento próprio de uma etiqueta de ponto (polígono do ambiente e passos locais em mm de papel). */
export interface PosicionamentoEtiqueta {
    poligono?: Polygon;
    passos?: readonly (readonly [number, number])[];
    /** Ocupado só para esta etiqueta (paredes e tubos, no caso das etiquetas de tubo). */
    obstaculos?: readonly CaixaRotulo[];
    /** O texto não fica sobre linha de chamada, e a chamada dele não atravessa outro texto. */
    semCruzar?: boolean;
}
/** Uma etiqueta candidata: a de maior prioridade fica; a que colide com uma já aceita some (ordem estável). */
export interface EtiquetaMep {
    label: LabelOp;
    prioridade: number;
    /** Ponto elétrico de origem (permite posicionar a etiqueta do lado do ambiente). */
    componenteId?: string;
    campo?: CampoEtiquetaMep;
    /** Restrições calculadas pelo compositor da planta; ausentes nas demais etiquetas. */
    posicionamento?: PosicionamentoEtiqueta;
}
/** Prioridades: conexão faltante > quadro > circuito > tubo > conexão. Empate mantém a ordem de criação. */
export declare const PRIORIDADE_ETIQUETA: {
    readonly faltante: 5;
    readonly quadro: 4;
    readonly circuito: 3;
    readonly tubo: 2;
    readonly conexao: 1;
    readonly potencia: 3;
    readonly letraComando: 3;
    readonly altura: 2;
};
/** Altura do texto de etiqueta em mm de papel, e folga entre a etiqueta e a linha (mm de papel). */
export declare const FONTE_ETIQUETA_MM = 2.5;
export declare const FOLGA_ETIQUETA_MM = 1.5;
/** Vermelho da etiqueta de conexão faltante (a peça que a série não vende). */
export declare const COR_ETIQUETA_FALTANTE = "#c62828";
/** Dados de um tubo para o texto: DN, z do eixo (início e fim), e o nome do sistema, se houver. */
export interface DadosEtiquetaTubo {
    dn?: number;
    zInicio: number;
    zFim: number;
    /** Tubo vertical (prumada): sem declividade; a cota vira 'sobe/desce a z'. */
    vertical: boolean;
    /** Inclinação do tubo (|Δz| / comprimento), 0 se horizontal. */
    declividade: number;
    sistema?: string;
}
/** Texto do tubo conforme as categorias ligadas; vazio = nada a escrever. */
export declare function textoEtiquetaTubo(d: DadosEtiquetaTubo, e: EtiquetasMep): string;
/**
 * Etiqueta (opcional) de conexão faltante na planta (ficha catálogo): no ponto do encontro, em vermelho, com o nome da peça que
 * a série não vende. O texto é o nome de catálogo (dado), não uma frase de interface.
 */
export declare function etiquetaConexaoFaltante(no: NoSemPeca, escala: number): EtiquetaMep;
/** Ângulo do texto em graus, normalizado para (-90, 90]: o texto fica sempre para cima, em qualquer rotação. */
export declare function anguloLegivel(dxModelo: number, dyModelo: number): number;
/** Separador decimal do idioma (mesma regra das demais anotações do programa: inglês usa ponto; os demais, vírgula). */
export declare const separadorDecimalDoIdioma: (lang: Lang) => "," | ".";
/** Texto da altura instalada em metros, com duas casas e o separador decimal do idioma. */
export declare function textoEtiquetaAltura(hInstMm: number, lang: Lang): string;
/** Contadores para os testes de fluidez: decisões de etiqueta de altura calculadas e reaproveitadas do cache. */
export declare function estatisticasEtiquetasAltura(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasEtiquetasAltura(): void;
/**
 * Etiquetas de altura dos pontos de parede do nível: só nas tomadas cuja altura instalada difere da altura padrão da
 * variante do símbolo (baixa, média ou alta). Ponto oculto não etiqueta; o texto usa mm de papel e a colisão das demais.
 */
export declare function etiquetasDeAltura(p: Project, levelId: string, hidden: ReadonlySet<string> | undefined, escala: number, lang: Lang): EtiquetaMep[];
/** Junta potência e altura de um mesmo ponto numa linha só ("100 VA · h=1,20") quando as duas existirem. */
export declare function mesclarEtiquetasMep(itens: readonly EtiquetaMep[]): EtiquetaMep[];
/**
 * Âncora de uma etiqueta de tubo: no meio do trecho, deslocada perpendicular ao eixo pelo raio do tubo mais a folga, para não
 * cobrir a linha. Prumada (`b` ausente): ao lado do círculo, à direita. `raioM` e coordenadas em metros do modelo.
 */
export declare function ancoraEtiquetaTubo(a: Vec2, b: Vec2 | undefined, raioM: number, escala: number): Pick<LabelOp, 'at' | 'rotation' | 'papel'>;
/**
 * Caixa ocupada pela etiqueta em metros do modelo (centrada, com a rotação): o retângulo envolvente do texto girado.
 * Sem medidas em papel a etiqueta não colide (fica de fora do teste).
 */
export declare function caixaDaEtiqueta(l: LabelOp): CaixaRotulo | null;
/**
 * Regra de colisão, determinística: por prioridade (maior primeiro; empate pela ordem de criação), cada etiqueta fica se
 * não cobre uma já aceita; senão some. Etiqueta sem medidas em papel passa sem teste.
 */
export declare function resolverColisoesEtiquetas(itens: readonly EtiquetaMep[]): LabelOp[];
/** Linha de chamada de uma etiqueta deslocada: do ponto original até a borda do texto (ponto mais próximo), no modelo. */
export interface LinhaDeChamada {
    from: Vec2;
    to: Vec2;
}
/** Resultado do posicionamento: as etiquetas que ficaram e as linhas de chamada das que se deslocaram. */
export interface EtiquetasPosicionadas {
    labels: LabelOp[];
    leaders: LinhaDeChamada[];
}
/** Passos do deslocamento automático, em mm de papel (direita, cima, esquerda, baixo e diagonais). */
export declare const PASSOS_ETIQUETA_MM: readonly (readonly [number, number])[];
/** O segmento `a`–`b` passa por dentro da caixa? */
export declare function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: CaixaRotulo): boolean;
/**
 * Ponto da BORDA do texto mais próximo da origem: a linha de chamada termina aí e nunca atravessa o retângulo do próprio
 * texto. Com a origem fora dele, é o ponto da borda mais perto (projeção na aresta ou canto); girado junto com o texto.
 */
export declare function pontoNaBordaDoTexto(l: LabelOp, origem: Vec2, naLetra?: boolean): Vec2;
/** Caixa inteiramente dentro do polígono do ambiente (quatro cantos e centro). */
export declare function caixaDentroDoPoligono(c: CaixaRotulo, poligono: Polygon): boolean;
/** Opções de posicionamento: obstáculos físicos (símbolos) e passos próprios das etiquetas de ponto. */
export interface OpcoesPosicionamentoMep {
    obstaculos?: readonly CaixaRotulo[];
    /** Textos e chamadas já postos por quem chamou (só para as etiquetas `semCruzar`). */
    textos?: readonly CaixaRotulo[];
    linhas?: readonly LinhaDeChamada[];
}
/**
 * Posiciona as etiquetas MEP sem sobreposição: por prioridade, a que caberia no lugar fica nele; a que colidir é
 * deslocada em passos de papel (direita, cima, esquerda, baixo e diagonais) até achar um lugar livre e ganha uma linha
 * de chamada do ponto de origem até o texto. Sem lugar livre depois dos passos, a etiqueta sai (a mais prioritária fica).
 * Etiqueta com `posicionamento.poligono` só é aceita se a caixa inteira couber no ambiente; `passos` do item valem no
 * lugar dos passos padrão. Determinístico e na ordem original do desenho.
 */
export declare function posicionarEtiquetasMep(itens: readonly EtiquetaMep[], passos?: readonly (readonly [number, number])[], opcoes?: OpcoesPosicionamentoMep): EtiquetasPosicionadas;
