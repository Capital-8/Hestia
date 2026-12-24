import * as THREE from 'three';
import { type FurnitureTexture } from '@hestia/model';
/** Textura embutida só entra na versão leve quando a imagem tem até este lado (px). Acima: só a cor. */
export declare const LADO_MAX_TEXTURA_LEVE = 1024;
/** Orientação da imagem no 3D: `'top-left'` = bitmap como veio; `'legado'` = bitmap espelhado (`flipY`). */
export type OrientacaoDaTextura = 'top-left' | 'legado';
/** A textura cabe na versão leve? Precisa de dimensões conhecidas e lado até `LADO_MAX_TEXTURA_LEVE`. */
export declare function texturaServeNaLeve(t: FurnitureTexture): boolean;
/**
 * Orientação da imagem conforme o marcador do asset: `'top-left'` (W9f) ou `'legado'` quando o campo
 * `uvConvention` está ausente (asset salvo antes da W9f, com UV cru do leitor compensado por espelho no 3D).
 */
export declare function orientacaoDaTextura(uvConvention: 'top-left' | undefined): OrientacaoDaTextura;
/**
 * Textura THREE da imagem embutida (PNG/JPEG), repetida. A decodificação é assíncrona (Blob + createImageBitmap): devolve
 * já o objeto, e `aoCarregar` roda quando a imagem chega (o material troca a cor pela textura). Em ambiente sem
 * `createImageBitmap` (testes em node) devolve null: a vista fica só com a cor. Uma textura por SHA-256 + orientação,
 * compartilhada.
 *
 * UV/V: asset NOVO (`uvConvention: 'top-left'`) usa a convenção do contrato (origem no canto superior esquerdo, v para
 * baixo): a imagem é decodificada SEM espelho e `v = 0` amostra a primeira linha do PNG. Asset LEGADO (sem o campo) foi
 * importado com UV cru do leitor: para manter o pixel antigo, o bitmap é decodificado com `imageOrientation: 'flipY'`
 * (a base do PNG passa a ser `v = 0`), exatamente como antes da W9f. Para `ImageBitmap` o `texture.flipY` do three não
 * tem efeito (documentado em `Texture.flipY`); ele fica `false` só para o caso de uma fonte `HTMLImageElement`.
 */
export declare function texturaDoMovel(t: FurnitureTexture, aoCarregar?: () => void, orientacao?: OrientacaoDaTextura): THREE.Texture | null;
/** Libera as texturas guardadas (ao descartar a cena ou nos testes). */
export declare function liberarTexturasDeMoveis(): void;
