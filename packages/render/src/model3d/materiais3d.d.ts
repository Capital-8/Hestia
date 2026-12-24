import * as THREE from 'three';
import { type Apresentacao, type GraphicsCategory, type Material, type View3DSettings } from '@hestia/model';
import { type TexturasProvedor3D } from './texturas3d.ts';
/**
 * Injeta projeção box/triplanar no vertex shader usando `transformed` e `objectNormal` (em metros),
 * permitindo usar `map` e `bumpMap` em geometrias sem atributo `uv` (ex.: `SolidBatch`). A escala e a rotação vêm do
 * mapeamento do material (metros reais, como no render): o mesmo bitmap é compartilhado entre peças.
 */
export declare function aplicarMapeamentoTriplanar<T extends THREE.Material>(mat: T, textura?: {
    escalaMetros?: number;
    rotacao?: number;
} | null): T;
/** O que define o tipo dos materiais: a vista 3D, o tema e a apresentação por categoria (tom, clareamento e opacidade). */
export interface MarcoMateriais {
    view: View3DSettings;
    dark: boolean;
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
}
export declare class Materiais3D {
    private mats;
    private pendentes;
    private aguardandoDownload;
    private pendentesChaves;
    /** Chaves usadas desde o começo da atualização corrente. */
    used: Set<string>;
    /** Chaves usadas na montagem do nível em curso (null fora da montagem). */
    noNivel: Set<string> | null;
    marco: MarcoMateriais;
    /** Texturas por imagem (só no estilo realista). Sem provedor ou com a textura ainda carregando, o material é o de sempre. */
    texturas: TexturasProvedor3D | null;
    /** Modo progressivo (opt-in para a vista interativa): cria materiais com cor base no 1º quadro e anexa texturas aos poucos. */
    texturasProgressivas: boolean;
    get temTexturasPendentes(): boolean;
    /** Move itens que aguardavam download de volta à fila ativa (chamado quando o provedor baixa novos mapas). */
    acordarTexturas(): boolean;
    /**
     * Processa até `maxPorQuadro` texturas pendentes, aplicando mapas no lugar (sem remontar geometria) e
     * pré-enviando para a GPU quando `renderer.initTexture` existir. Devolve `true` se ainda restam pendentes.
     */
    avancarTexturas(maxPorQuadro?: number, renderer?: {
        initTexture?: (tex: THREE.Texture) => void;
    }): boolean;
    /** Material em cache com a chave dada; marca a chave como usada nesta atualização (e no nível em montagem). */
    cached<T extends THREE.Material>(key: string, make: () => T): T;
    /**
     * Material de uma face. Estilo realista: luz solar e brilho. Sombreado: cor do material com luz simples. Cores
     * consistentes: cor do material sem luz. Linhas ocultas: papel, com polygonOffset para as arestas não vazarem.
     * A substituição da categoria (cor, transparência, meio-tom) entra na chave: cada categoria tem seu material.
     */
    face(m: Material | undefined, cat: GraphicsCategory, fallback?: string): THREE.Material;
    /** Material das arestas (claro: quase preto; escuro: quase branco), meio transparente. */
    edge(): THREE.LineBasicMaterial;
    /** Libera (dispose) e tira do cache os materiais que a atualização não usou. */
    descartarNaoUsados(): void;
    /** Libera todos os materiais (ao descartar a cena). */
    dispose(): void;
}
