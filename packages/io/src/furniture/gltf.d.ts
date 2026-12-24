/**
 * Leitor de glTF 2.0 (.glb e .gltf) com parser proprio (sem three no Node).
 *
 * - glTF e Y para cima em metros: tudo sai convertido para Z para cima.
 * - UV: `TEXCOORD_0` copiado como esta; o glTF ja usa a convencao do asset/contrato (origem no canto superior
 *   esquerdo, V para baixo). Ver `docs/render/UV-CONVENCAO.md`.
 * - Uma definicao por malha (`mesh`); cada no que aponta para a malha vira uma instancia com a matriz mundial.
 * - Materiais PBR: baseColor (fator), metallic/roughness (fatores), textura difusa PNG/JPEG. O ORM (metallicRoughness
 *   empacotado) e a oclusao viram mapas do material (ORM: rugosidade = G, metal = B; oclusao = R quando e o mesmo ORM) e
 *   o `emissiveFactor` vira emissivo. Normal continua so em aviso: o leitor nao extrai esse mapa.
 * - Draco e meshopt: erro claro em portugues (nao descomprimimos aqui).
 * - Esqueleto, animacao e morph targets: ignorados (com aviso); a malha sai na pose de repouso.
 */
import { type ReaderContext } from './fmtCommon.ts';
import type { ImportedModel, ImportFn, ImportOptions } from './types.ts';
/** Le um glTF/GLB com um contexto de arquivos vizinhos (ZIP usa isso). */
export declare function readGltf(file: {
    name: string;
    bytes: Uint8Array;
}, opts: ImportOptions | undefined, reader: ReaderContext): Promise<ImportedModel>;
/** `ImportFn` do glTF/GLB sem arquivos vizinhos (GLB ou .gltf com dados embutidos). */
export declare const importGltf: ImportFn;
