import type { FaceExternaCaixa, FacePeca, VaoResolvido } from '@hestia/model';
export type ModoInteracao3DFamilia = 'selecionar' | 'prateleira' | 'divisoria' | 'frente' | 'fachada_dividir' | 'fachada_porta' | 'fachada_gaveta' | 'porta' | 'gavetas' | 'gaveta_interna' | 'cabideiro' | 'ripado' | 'sapateira' | 'tampo' | 'tamponamento' | 'recorte' | 'material_conta_gotas' | 'fita_borda';
export interface HoverVao3D {
    vaoId: string;
    /** Fração normalizada [0..1] ao longo do eixo relevante dentro do vão. */
    posicaoNormalizada: number;
    /** Distância (mm) do início interno do vão até o plano fantasma. */
    medidaInicioMm: number;
    /** Distância (mm) do plano fantasma até o fim interno do vão. */
    medidaFimMm: number;
    eixo: 'x' | 'z';
    /** Coordenada aproximada em tela para posicionar etiqueta/popover se necessário. */
    clientX: number;
    clientY: number;
}
export interface CliqueVao3D extends HoverVao3D {
    /** Lado aproximado onde clicou dentro do vão (útil para lado da dobradiça na porta de 1 folha). */
    ladoHorizontal: 'esquerda' | 'direita';
    /** Alt pressionado no clique (modo Frente: cria a linha horizontal em vez de marcar o vão). */
    alt?: boolean;
    /** Distância (m) da câmera até a entrada do raio no espaço; compara com a da peça sob o clique. */
    distancia?: number;
}
/** Alvo do clique na ferramenta Selecionar: peça, espaço (ignora peças) ou parte da fachada (plano da frente). */
export type AlvoSelecao3D = 'peca' | 'espaco' | 'fachada';
/** Tudo o que há sob o clique na ferramenta Selecionar; quem decide o alvo é a web (função pura, testada). */
export interface SondaClique3D {
    /** Índice da primeira peça visível sob o clique (qualquer papel) e a distância (m) até ela; `null` sem peça. */
    indicePeca: number | null;
    distanciaPeca: number | null;
    /** Todas as peças sob o clique, da mais próxima para a mais distante (Tab percorre as escondidas). */
    indicesPeca?: number[];
    /** Face da peça sob o clique (0.2.9; `frente`, `fundo`, `topo`, `base`, `esq`, `dir`), `null` sem peça. */
    facePeca?: FacePeca | null;
    /** Índice do corpo (lista de `definirCorpos`) visível sob o clique e a distância (m) até ele; `null` sem corpo. */
    indiceCorpo?: number | null;
    distanciaCorpo?: number | null;
    /** Espaço (folha) sob o clique, atravessando todas as peças. */
    espaco: CliqueVao3D | null;
    /** Ponto (mm) no plano da fachada: x da esquerda, z do início da grade; `null` se o raio não cruza o plano. */
    fachada: {
        xMm: number;
        zMm: number;
    } | null;
    somar: boolean;
    alt: boolean;
    clientX: number;
    clientY: number;
}
export interface CliqueFace3D {
    face: FaceExternaCaixa;
    clientX: number;
    clientY: number;
}
export type { VaoResolvido, FaceExternaCaixa };
/** O que o mouse está sobrevoando na ferramenta Selecionar: o corpo ou a peça mais próximos (índices das listas de `definirCorpos` e `definirPecas`). */
export interface SobrevooParte3D {
    indiceCorpo: number | null;
    indicePeca: number | null;
    clientX: number;
    clientY: number;
}
