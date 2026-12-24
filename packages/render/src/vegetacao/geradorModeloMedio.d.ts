import { type ConstrutorNovas } from './geradorNovasBase.ts';
/**
 * O método das árvores-modelo para árvores de porte pequeno e médio: copa feita de massas de tamanhos diferentes,
 * galhos por colonização de espaço (ou por um ou vários fustes), grossura pela soma dos galhos, muitos raminhos miúdos
 * presos aos galhos finos e escuro no interior da copa. O perfil diz o que muda de uma espécie para outra.
 */
export interface PerfilModelo {
    /** Menor altura das folhas e altura do garfo, em fração da altura. */
    base: number;
    garfo: number;
    /** Troncos saindo do chão. */
    fustes: number;
    /** Tortuosidade dos troncos e das pernadas (1 = muito retorcido). */
    torto: number;
    /** Pernadas principais por fuste. */
    pernadas: number;
    massas: number;
    /** Raio das massas em fração do raio da copa (menor e maior) e achatamento. */
    massa: readonly [number, number];
    achata: number;
    /** Altura da borda e do alto da cúpula, em fração da altura. */
    borda: number;
    cume: number;
    /** Quantos raminhos no nível de perto. */
    raminhos: number;
    /** Multiplica a grossura do tronco do catálogo. */
    grossura?: number;
    /** Comprimento e largura do raminho (m e proporção). */
    tam: number;
    largura: number;
    /** Elevação média do raminho (rad); negativa = folhas pendentes. */
    elevacao: number;
    flor?: {
        cachos: number;
        tam: number;
        largura: number;
        /** `true` = cacho em pé, com duas cartelas cruzadas; `false` = flores deitadas sobre a superfície da copa. */
        emPe: boolean;
        /** Só na parte de cima (fração mínima da altura da massa, -1 a 1). */
        desde: number;
    };
    frutos?: {
        quantos: number;
        raio: number;
        alongado: number;
    };
    /** Frutos miúdos agarrados nos troncos (jabuticaba). */
    noTronco?: {
        quantos: number;
        raio: number;
    };
}
export declare function construirModelo(b: ConstrutorNovas, p: PerfilModelo, H: number, D: number, raio: number, floracao: number, rngDe: (chave: number) => () => number): void;
