import * as THREE from 'three';
/** Campos do renderer que a sombra sob demanda usa (`WebGLRenderer.shadowMap` tem estes dois). */
export interface MapaDeSombraRenderer {
    shadowMap: {
        autoUpdate: boolean;
        needsUpdate: boolean;
        enabled?: boolean;
    };
}
/**
 * Sombra sob demanda: por padrão o renderer refaz o mapa de sombra a cada quadro. Aqui ele não refaz: a cena marca o mapa
 * como sujo quando o modelo ou o sol mudam (`ModelScene.update`), e `aplicar`, antes de desenhar, pede a nova geração só
 * nesse quadro. Girar, dar zoom ou realçar não sujam o mapa: a luz e a geometria são as mesmas.
 */
export declare class SombraSobDemanda {
    private suja;
    private adiada;
    /** Se o quadro corrente está num gesto de câmera (o último `aplicar` pediu para adiar). */
    get adiando(): boolean;
    /** Marca o mapa como sujo: o próximo `aplicar` pede a nova geração. */
    marcar(): void;
    /** Se o mapa está sujo, agora (sem alterar a marca). */
    get sujo(): boolean;
    /**
     * Desliga a regeneração automática do renderer e, se o mapa estiver sujo, pede uma neste quadro. Devolve se pediu.
     * `adiar` (gesto de câmera ativo): o mapa continua sujo e o quadro desenha com o mapa anterior; a nova geração fica para
     * o primeiro quadro depois do gesto, para a órbita não pagar o passe de sombra inteiro logo depois de uma edição.
     */
    aplicar(renderer: MapaDeSombraRenderer, adiar?: boolean): boolean;
}
/**
 * Teto padrão de triângulos do passe de sombra (Fase 2.7, orçamento de sombra). O passe de sombra desenha a cena uma
 * segunda vez; em 60 pavimentos × 256 paredes ele sozinho dobra os 1,7 M triângulos do quadro. Com o teto, só as faixas
 * mais próximas do alvo projetam sombra quando a cena inteira passaria do orçamento. Valor escolhido para o primeiro
 * quadro de 60 × 256 ficar abaixo de 3 M (1,70 M de cor + até 1,25 M de sombra).
 */
export declare const SOMBRA_MAX_TRIANGULOS = 1250000;
/** Uma faixa que pode projetar sombra: a caixa (mundo), os triângulos e os objetos que o orçamento liga/desliga. */
export interface FaixaDeSombra {
    caixa: THREE.Box3 | null;
    triangulos: number;
    alvos: readonly THREE.Mesh[];
}
/** Faixas escolhidas para o passe de sombra e o resultado do orçamento. */
export interface EscolhaDeSombra {
    /** Índices (na lista de faixas) que projetam sombra, na ordem de inclusão. */
    incluidas: readonly number[];
    /** Triângulos que o passe de sombra vai desenhar. */
    triangulos: number;
    /** Triângulos de todas as faixas (antes do orçamento). */
    triangulosDisponiveis: number;
    /** Caixa (mundo) das faixas incluídas; null sem geometria. */
    caixa: THREE.Box3 | null;
    /** Alguma faixa ficou de fora do passe de sombra. */
    limitada: boolean;
}
/**
 * Orçamento de sombra: inclui as faixas por ordem de distância ao alvo (o ponto de interesse da câmera) até o teto de
 * triângulos. A faixa mais próxima entra sempre, mesmo que sozinha passe do teto: uma cena sem nenhuma sombra mudaria
 * muito mais a imagem do que uma sombra sem a caixa distante.
 */
export declare function orcamentoDeSombra(faixas: readonly FaixaDeSombra[], alvo: THREE.Vector3, teto?: number): EscolhaDeSombra;
/** Liga `castShadow` só nas faixas escolhidas (as demais deixam de desenhar no passe de sombra). */
export declare function aplicarSombra(faixas: readonly FaixaDeSombra[], escolha: EscolhaDeSombra): void;
/** Retângulo no plano perpendicular à luz (eixos de `eixosDaLuz`, origem do mundo), em metros. */
export interface RecorteDaLuz {
    u0: number;
    u1: number;
    v0: number;
    v1: number;
}
/**
 * Parte do plano da luz que a câmera enxerga: a interseção do tronco de visão com as caixas que recebem sombra (o modelo e
 * a faixa do chão). Como a luz é direcional, quem projeta sombra num ponto visível tem a mesma posição lateral que ele:
 * cortar o mapa por este retângulo não tira sombra nenhuma da tela. Null quando nada é visível.
 */
export declare function recorteVisivel(camera: THREE.Camera, receptores: readonly THREE.Box3[], direcao: THREE.Vector3): RecorteDaLuz | null;
/** Recorte a usar no mapa (com folga), ou null quando o volume inteiro é a melhor escolha. */
export declare function recorteParaOMapa(visivel: RecorteDaLuz | null, inteiro: RecorteDaLuz): RecorteDaLuz | null;
/**
 * Se o mapa atual (`atual`, null = volume inteiro) deixou de servir para o que a câmera vê: parte visível fora dele (perderia
 * sombra) ou recorte novo com menos da metade do lado (dá para ganhar nitidez). Entre os dois, o mapa fica.
 */
export declare function recorteVencido(atual: RecorteDaLuz | null, visivel: RecorteDaLuz | null, inteiro: RecorteDaLuz): boolean;
/** Retângulo que o volume inteiro ocupa no plano da luz. */
export declare function recorteDoVolume(caixaProjetores: THREE.Box3, direcao: THREE.Vector3): RecorteDaLuz;
/**
 * Viés da sombra proporcional ao texel. Com valores fixos, o deslocamento ao longo da normal (milímetros) engolia peças
 * mais finas que ele de perto e não cobria o degrau de um texel de longe (manchas onduladas nas paredes).
 */
export declare function viesDaSombra(texelM: number, faixaProfundidadeM: number): {
    bias: number;
    normalBias: number;
};
/**
 * Força da sombra do sol (1 = sol totalmente cortado). A luz ambiente só varia com a inclinação vertical da face; em sombra
 * total, um fio vertical e a parede atrás dele recebem a mesma luz e o fio some. A parcela de sol que passa devolve o volume.
 */
export declare const SOMBRA_INTENSIDADE = 0.7;
/** Opacidade do chão de sombra, compensada para a sombra no chão continuar com o mesmo tom (0,22). */
export declare const SOMBRA_OPACIDADE_CHAO: number;
/** Medidas do enquadramento da câmera do sol (para o relatório e os testes). */
export interface EnquadramentoSombra {
    largura: number;
    altura: number;
    /** Tamanho (m) de um texel do mapa de sombra no chão: a medida da nitidez da sombra. */
    texelM: number;
    /** Lado do mapa de sombra usado neste enquadramento (potência de 2). */
    mapa: number;
    near: number;
    far: number;
}
/**
 * Lado do mapa de sombra (potência de 2) para a região enquadrada: um texel por pixel de tela na distância do alvo.
 * Um mapa maior que a tela não melhora nada e paga fill rate em dobro (o mapa de 2048² com a caixa justa do prédio
 * custava ~8 ms no primeiro quadro da RX 580). Um mapa menor que a tela serrilha a sombra.
 */
export declare function tamanhoDoMapaDeSombra(regiaoM: number, metrosPorPixel: number, min?: number, max?: number): number;
/**
 * Volume que o mapa de sombra precisa cobrir: a caixa dos projetores **mais onde a sombra deles cai no chão**. Sem essa
 * segunda parte, o receptor (chão) fica além do plano distante da câmera do sol e nenhuma sombra aparece nele — era o
 * defeito do primeiro enquadramento "justo" desta frente. A luz vem de `direcao` (do alvo para a luz), então o ponto
 * `p` projeta no chão em `p − direcao·(p.z/direcao.z)`.
 */
export declare function volumeDeSombra(caixa: THREE.Box3, direcao: THREE.Vector3): THREE.Box3;
/**
 * Enquadra a câmera ortográfica do sol (Fase 2.7). O enquadramento antigo usava um cubo de lado igual à diagonal do
 * modelo (≈ 380 m em 60 pavimentos), o que dava ~19 cm por texel num mapa de 2048²; este usa o volume de sombra
 * (`volumeDeSombra`: projetores + onde a sombra cai) nos eixos da luz e devolve a nitidez possível. Com o orçamento de
 * sombra o volume encolhe quando a câmera se aproxima.
 */
export declare function enquadrarSombra(sol: THREE.DirectionalLight, caixaProjetores: THREE.Box3, direcao: THREE.Vector3, recorte?: RecorteDaLuz | null): EnquadramentoSombra | null;
/**
 * Prepara o passe de sombra do quadro a partir do renderer (gancho `scene.onBeforeRender`): o orçamento por faixa, o
 * enquadramento do sol e o LOD do mapa pela densidade da tela. Fica aqui, e não na cena, para a cena só chamar uma linha.
 */
export declare function prepararSombraDoQuadro(op: {
    renderer: MapaDeSombraRenderer & {
        getSize?(alvo: THREE.Vector2): THREE.Vector2;
    };
    sombras: SombrasDaCena;
    faixas: readonly FaixaDeSombra[];
    sol: THREE.DirectionalLight;
    alvo: THREE.Vector3;
    direcao: THREE.Vector3;
    camera: THREE.Camera;
    /** Distância da câmera ao alvo (m): entra na densidade da tela. */
    distancia: number;
    teto: number;
    /** Vetor de reuso do tamanho da tela (evita alocar por quadro). */
    tamanhoTela: THREE.Vector2;
    /** Caixa (mundo) do que recebe sombra, além do chão: com ela o mapa acompanha o que a câmera vê. */
    receptores?: THREE.Box3;
}): void;
/**
 * Metros por pixel de tela na distância do alvo: a densidade que a sombra pode mostrar. O mapa não precisa de mais
 * texels que isso (e o dobro de texels custa o dobro de fill rate no passe de sombra).
 */
export declare function metrosPorPixelDaTela(renderer: {
    getSize?(alvo: THREE.Vector2): THREE.Vector2;
}, camera: THREE.Camera, distancia: number, tamanhoTela: THREE.Vector2): number | null;
/** O que a câmera do quadro enxerga: ela e a caixa dos receptores. */
export interface VistaDaSombra {
    camera: THREE.Camera;
    receptores: THREE.Box3;
}
/**
 * Política de sombra da cena: mantém a sombra sob demanda e, quando o mapa vai mesmo ser refeito, aplica o orçamento de
 * triângulos por faixa e enquadra o sol no volume de sombra. É usada pelo gancho `scene.onBeforeRender` (via
 * `prepararSombraDoQuadro`), que o three chama antes da lista de desenho e antes do passe de sombra.
 */
export declare class SombrasDaCena {
    readonly sobDemanda: SombraSobDemanda;
    /** Recorte do mapa atual (null = volume inteiro). */
    private _recorte;
    private _ultima;
    private _enquadramento;
    /** Último orçamento aplicado (null enquanto não houve passe de sombra). */
    get ultima(): EscolhaDeSombra | null;
    /** Último enquadramento da câmera do sol. */
    get enquadramento(): EnquadramentoSombra | null;
    /** Marca o mapa como sujo (o modelo ou o sol mudaram). */
    marcar(): void;
    /**
     * Lado do mapa que a densidade da tela pede hoje, ou null quando o mapa atual já está na faixa certa (ou ainda não há
     * escolha). Serve de LOD de sombra por distância: ao aproximar, o mapa cresce (sombra nítida); ao afastar, encolhe.
     */
    resolucaoIdeal(sol: THREE.DirectionalLight, metrosPorPixel: number | null): number | null;
    /** Se o mapa atual cobre só um recorte do volume. */
    get recortado(): boolean;
    /** Se a câmera passou a ver algo que o mapa atual não cobre bem (ver `recorteVencido`). */
    vistaSaiuDoMapa(vista: VistaDaSombra): boolean;
    /** Direção do sol da última preparação (para dimensionar o mapa fora do passe de sombra). */
    private _direcao;
    /** Sombra sob demanda: chamado pela vista antes de desenhar. */
    aplicar(renderer: MapaDeSombraRenderer): boolean;
    /**
     * Prepara o passe de sombra do quadro: se o renderer vai refazer o mapa, escolhe as faixas dentro do orçamento e
     * enquadra o sol. Sem refazer o mapa, não faz nada (a câmera do sol não pode mudar com o mapa velho).
     *
     * `metrosPorPixel` (opcional) é a densidade da tela na distância do alvo: o mapa de sombra é redimensionado para um
     * texel por pixel, em potência de 2. Sem ele o mapa fica no tamanho configurado (`mapSize`).
     */
    preparar(renderer: MapaDeSombraRenderer, faixas: readonly FaixaDeSombra[], sol: THREE.DirectionalLight, alvo: THREE.Vector3, direcao: THREE.Vector3, teto?: number, metrosPorPixel?: number | null, vista?: VistaDaSombra | null): EscolhaDeSombra | null;
    /** Ajusta o lado do mapa ao volume de sombra e à tela; só troca a textura quando o tamanho muda (e libera a antiga). */
    private redimensionarMapa;
}
