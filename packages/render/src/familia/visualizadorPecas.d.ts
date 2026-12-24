import { type FacePeca, type Material } from '@hestia/model';
import type { Malha, PecaResolvida } from '@hestia/engine';
import * as THREE from 'three';
import { type TexturasProvedor3D } from '../model3d/texturas3d.ts';
import { type NivelDetalhe3d } from './logica.ts';
import { type FitaVisual } from './fitasVisual.ts';
/**
 * Aparência completa do editor de famílias (0.2.9): o mesmo `Material` do catálogo único que o 3D normal e o render usam.
 * O provedor de texturas é opcional; sem ele o material fica na cor, rugosidade e metal (nunca lança).
 */
export interface ContextoAparenciaPecas {
    materiaisVisuais?: Readonly<Record<string, Material>>;
    texturas?: TexturasProvedor3D | null;
    /** Ids de materiais do projeto (vencem o catálogo na resolução visual, como no 3D do projeto). */
    materiaisProjeto?: ReadonlySet<string>;
}
/** Id de material de uma face, na precedência face → peça. */
export declare function idMaterialDaFace(peca: PecaResolvida, face?: FacePeca): string | null;
export interface AparenciaResolvidaPeca {
    /** Id visual resolvido (mesmo critério de `componentSolids`: material do projeto ou `resolverMaterialVisualPeca`). */
    id: string | null;
    /** Aparência do catálogo com a escala/rotação da peça aplicada (o bitmap continua compartilhado). */
    visual: Material | undefined;
    /** Id da variante de mapeamento (quando a peça gira/escala a textura). */
    idVariante: string | null;
}
/**
 * Resolve a aparência de uma face/peça pelo MESMO caminho do 3D do projeto (`resolverMaterialVisualPeca`), preservando
 * materiais próprios do projeto. A escala/rotação da peça entra como cópia leve do `Material` (mesmo bitmap).
 */
export declare function resolverAparenciaPeca(peca: PecaResolvida, face: FacePeca | undefined, contexto: ContextoAparenciaPecas | undefined): AparenciaResolvidaPeca;
/** Aplica a aparência do catálogo (cor, rugosidade, metal, opacidade e textura planar em metros) ao material do editor. */
export declare function aplicarAparenciaEditor(mat: THREE.MeshStandardMaterial, visual: Material | undefined, opacidade: number, contexto: ContextoAparenciaPecas | undefined): THREE.MeshStandardMaterial;
export interface PecaNaCena {
    peca: PecaResolvida;
    mesh: THREE.Mesh;
    /** Material principal da peça (primeira face); para operar em todas as faces, use `materiaisDaPeca`. */
    material: THREE.MeshStandardMaterial;
    /** Um material por face (ordem de `ORDEM_FACES`) quando a peça tem grupos; ausente = só `material`. */
    materiais?: THREE.MeshStandardMaterial[];
    geometria: THREE.BufferGeometry;
    arestas: THREE.LineSegments;
    materialArestas: THREE.LineBasicMaterial;
    marcadores: THREE.Mesh[];
    /** Faixas de fita de borda (filhas do mesh da peça, com material compartilhado por cor). */
    fitas?: THREE.Mesh[];
}
/** Materiais de uma peça sempre como lista (uma peça sem UV/faces tem um único material). */
export declare function materiaisDaPeca(visual: Pick<PecaNaCena, 'material' | 'materiais'>): readonly THREE.MeshStandardMaterial[];
export declare const DIRECOES_DE_VISTA: Readonly<Record<'iso' | 'frente' | 'lateral' | 'planta', THREE.Vector3>>;
export declare function malhaDaPeca(m: Malha, indice: number): Malha;
export declare function montarMarcadoresPeca(peca: PecaResolvida, geoDisco: THREE.CylinderGeometry, geoCaixa: THREE.BoxGeometry, matMarcador: THREE.MeshBasicMaterial): THREE.Mesh[];
/** Monta as faixas de fita da peça com a caixa unitária; `materialDaCor` reaproveita o material por cor. */
export declare function montarFitasPeca(peca: PecaResolvida, fitas: Readonly<Record<string, FitaVisual>>, geoCaixa: THREE.BoxGeometry, materialDaCor: (cor: number) => THREE.Material): THREE.Mesh[];
export declare function criarMaterialPeca(peca: PecaResolvida, materiais: Readonly<Record<string, string>>, opacidadePadrao: number, raioX?: boolean, contexto?: ContextoAparenciaPecas): THREE.MeshStandardMaterial;
/** Opacidade efetiva da peça: o raio-X deixa as frentes (portas e gavetas) translúcidas para ver o interior. */
export declare function opacidadeDaPeca(peca: Pick<PecaResolvida, 'papel' | 'vazio'>, opacidade: number, raioX: boolean): number;
/**
 * Assinatura da GEOMETRIA de uma peça resolvida (tudo o que muda a malha ou os marcadores). Material, fita e cor ficam de
 * fora: quando só a aparência muda, o visualizador reaproveita a malha em vez de reconstruir todas as peças.
 */
export declare function assinaturaGeometriaPeca(peca: PecaResolvida): string;
/** Assinatura da geometria da lista inteira, na ordem em que o visualizador desenha. */
export declare function assinaturaGeometriaPecas(pecas: readonly PecaResolvida[]): string;
/**
 * Um material por face (0.2.9), na ordem de `ORDEM_FACES` para casar com os grupos da geometria. Cada face usa a
 * aparência dela (`Peca.faces`), senão a da peça. Peças vazias seguem azuis e translúcidas.
 */
export declare function criarMateriaisPeca(peca: PecaResolvida, materiais: Readonly<Record<string, string>>, opacidadePadrao: number, raioX?: boolean, contexto?: ContextoAparenciaPecas): THREE.MeshStandardMaterial[];
/**
 * Prévia do arrasto de uma face: escala o mesh da peça no `eixo` para a faixa [`minM`, `maxM`] (m), mantendo a face oposta.
 * A malha tem as posições absolutas da família, então a escala é em torno da origem do mundo: x' = s·x + t, com t levando a
 * face mínima de `min0` para `minM`. `base` é o deslocamento de explosão do mesh.
 */
export declare function previewFaceDaPeca(mesh: THREE.Object3D, peca: Pick<PecaResolvida, 'origem' | 'extensao'>, eixo: 0 | 1 | 2, minM: number, maxM: number, base: readonly number[]): void;
/** Visibilidade final da peça: esconde tudo o que não é a peça isolada (todas as instâncias do id). */
export declare function visivelComIsolamento(visivel: boolean, id: string, isolada: string | null): boolean;
/**
 * Visibilidade final com o Hide do editor de famílias: além do isolamento, some toda instância de um id oculto. As duas
 * coisas são só de visualização; a lista de peças e o plano de corte não mudam.
 */
export declare function visivelComOcultas(visivel: boolean, id: string, isolada: string | null, ocultas: ReadonlySet<string>): boolean;
/** Opacidade das peças sólidas (as vazias não mudam); com raio-X, as frentes ficam translúcidas. */
export declare function aplicarOpacidadeNasPecas(visuais: readonly Pick<PecaNaCena, 'peca' | 'material' | 'materiais'>[], opacidade: number, raioX?: boolean): void;
/** Plano de corte do editor (fica visível o lado de MENOR coordenada); sem corte ativo, nenhum plano. */
export declare function planosDeCorte(corte: {
    ativo: boolean;
    eixo: 'x' | 'y' | 'z';
    posicao: number;
}): THREE.Plane[];
/** Posiciona a câmera numa vista rápida enquadrando a esfera das peças; devolve o centro (alvo da órbita). */
export declare function posicionarVista(camera: THREE.PerspectiveCamera, esfera: {
    centro: readonly [number, number, number];
    raio: number;
}, nome: keyof typeof DIRECOES_DE_VISTA): THREE.Vector3;
/**
 * Brilho da seleção no 3D: azul para a peça selecionada e as do grupo, vermelho para as peças com alerta de geometria
 * (fora do móvel ou atravessando outra). Arestas aparecem em qualquer das duas.
 */
export declare function aplicarSelecaoNasVisuais(visuais: readonly PecaNaCena[], opcoes: {
    selecionada: number | null;
    selecionadas?: ReadonlySet<number>;
    grupo: ReadonlySet<number>;
    alerta: ReadonlySet<number>;
    detalhe: NivelDetalhe3d;
}): void;
