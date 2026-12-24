import * as THREE from 'three';
/** Dimensão (px) das texturas procedurais de marcenaria/pedra/metal (potência de 2 para mipmaps e repeat). */
export declare const TAMANHO_TEXTURA_ACABAMENTO = 128;
/**
 * Versão do gerador das texturas de acabamento (B3.5): entra na chave do armazém de texturas do render. Mudar os pixels
 * (ou a ordem deles) invalida o cache; a versão sobe junto com qualquer mudança visual aqui.
 */
export declare const VERSAO_GERADOR_ACABAMENTO = 3;
/** RGBA dos pixels de um acabamento, pronto para virar PNG no render (sem `THREE`, sem canvas). */
export interface RgbaAcabamento {
    largura: number;
    altura: number;
    /** `largura × altura × 4` bytes, linha a linha, sem filtro. */
    rgba: Uint8Array;
}
export interface TexturasAcabamento {
    map?: THREE.DataTexture;
    bumpMap?: THREE.DataTexture;
    roughness: number;
    metalness: number;
    opacity?: number;
}
/** Acabamentos com geração procedural (as chaves de `SPECS`); o render os materializa em PNG (B3.5). */
export declare const ACABAMENTOS_PROCEDURAIS: ReadonlySet<string>;
/** O acabamento tem gerador procedural? (sem construir a textura: só a tabela) */
export declare function temAcabamentoProcedural(materialId: string): boolean;
/**
 * Pixels RGBA do acabamento, sem `THREE` e sem canvas: a MESMA geração que o 3D usa (`gerarPixelsAcabamento`).
 * `null` para um id sem receita (o render mantém a cor chapada do material).
 */
export declare function gerarRgbaAcabamento(materialId: string): RgbaAcabamento | null;
/**
 * Texturas procedurais determinísticas em cache por `materialId` de acabamento de mobiliário.
 * Retorna `null` para materiais que não pertencem ao catálogo de componentes/acabamentos.
 */
export declare function obterTexturasAcabamento(materialId: string): TexturasAcabamento | null;
/** Libera da GPU/memória todas as texturas procedurais em cache. */
export declare function descartarTexturasMobiliario(): void;
