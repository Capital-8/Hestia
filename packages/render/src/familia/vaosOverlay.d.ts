import type { PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import type { CliqueVao3D, FaceExternaCaixa, HoverVao3D, ModoInteracao3DFamilia, VaoResolvido } from './tiposVisualizador.ts';
import { FachadaOverlay } from './fachadaOverlay.ts';
/**
 * Gerencia overlays 3D interativos para Caixaria por Vãos: caixas de picking de vãos, highlight de hover/seleção,
 * chapa fantasma ao vivo (prateleira/divisória), placas das 6 faces externas e indicador de frente no chão.
 */
export declare class VaosOverlay {
    readonly grupo: THREE.Group<THREE.Object3DEventMap>;
    private readonly geoCaixa;
    private readonly geoArestas;
    private readonly geoSeta;
    private readonly matPicking;
    private readonly matFaceBase;
    private readonly matArestasFaceBase;
    private readonly matSetaFrente;
    private readonly grupoPickingVaos;
    private readonly grupoFacesExternas;
    private readonly setaFrente;
    /** Realces e fantasma das marcas do modo Frente (só aparecem nesse modo). */
    private readonly marcas;
    private vaosMarcados;
    /** Linhas, fantasma, guia e parte selecionada da fachada (ferramentas Dividir e Desenhar porta; a parte aparece em Selecionar). */
    readonly fachada: FachadaOverlay;
    private readonly highlightHoverVao;
    private readonly highlightSelVao;
    private readonly chapaFantasma;
    private readonly highlightFaceHover;
    private vaos;
    private readonly vaoPorId;
    private readonly vaoDoMesh;
    private meshesVaos;
    private readonly faceDoMesh;
    private readonly facesVisuais;
    private limitesPecas;
    private modo;
    private alvoPorta;
    private espessuraPadraoMm;
    private gradeFrentes;
    private vaoSelecionadoId;
    private hoverVaoAtual;
    private hoverFaceAtual;
    private destruido;
    constructor();
    /** Atualiza a caixa envolvente de referência (faces externas + indicador de frente) com base nas peças resolvidas. */
    definirPecasLimites(pecas: readonly PecaResolvida[]): void;
    /** Substitui os vãos disponíveis para picking e revalida seleção/hover. */
    definirVaos(vaos: readonly VaoResolvido[]): void;
    /** Define se `porta` seleciona o módulo inteiro (`inteiro`) ou o sub-vão sob o cursor (`vao`). */
    definirAlvoPorta(alvo: 'inteiro' | 'vao'): void;
    /** Grade de frentes (mm) usada pelo fantasma do modo Frente; `null` desliga o fantasma. */
    definirGradeFrentes(grade: {
        xs: number[];
        zs: number[];
    } | null): void;
    /** Vãos marcados no modo Frente, na ordem da marcação: realça cada um e desenha a frente que os cobre. */
    definirVaosMarcados(ids: readonly string[]): void;
    /** Configura o modo de interação e a espessura padrão (mm) da chapa fantasma. */
    definirModo(modo: ModoInteracao3DFamilia, espessuraPadraoMm: number): void;
    /** Seleciona visualmente um vão por id (ou limpa quando `null`). */
    selecionarVao(vaoId: string | null): void;
    obterHoverVaoAtual(): HoverVao3D | null;
    /** Atualiza hover (vão, chapa fantasma ou face externa) a partir do raycaster preparado. */
    atualizarHover(raycaster: THREE.Raycaster, clientX: number, clientY: number, bloqueadoPorPecaNoModoSelecionar: boolean): {
        mudouHoverVao: boolean;
        hoverVao: HoverVao3D | null;
        mudouVisual: boolean;
    };
    /** Limpa qualquer estado de hover ativo. */
    limparHover(): {
        mudouHoverVao: boolean;
        mudouVisual: boolean;
    };
    /** Resolve o clique em vão no ponto atual do raycaster. */
    clicarVao(raycaster: THREE.Raycaster, clientX: number, clientY: number): CliqueVao3D | null;
    /** Resolve o clique em uma das 6 faces externas da caixa envolvente. */
    clicarFaceExterna(raycaster: THREE.Raycaster): FaceExternaCaixa | null;
    /** Espaço sob o clique em qualquer ferramenta (usado pela sonda do Selecionar); não depende do modo. */
    sondarVao(raycaster: THREE.Raycaster, clientX: number, clientY: number): CliqueVao3D | null;
    /** Libera geometrias, materiais e objetos internos. Idempotente. */
    destruir(): void;
    private obterLimitesEfetivos;
    /** Recalcula as marcas do modo Frente; fora desse modo o grupo fica escondido. */
    private atualizarMarcas;
    private atualizarFacesESeta;
    private aplicarVaoSelecionado;
    private limparHoverVaoVisual;
    private aplicarFaceHover;
    private posicionarBlocoEmCaixa;
    private escolherFaceSob;
    private resolverVaoSob;
}
