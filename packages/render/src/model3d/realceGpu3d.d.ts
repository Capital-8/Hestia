import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { ElementRange } from './solids.ts';
/**
 * Realce por GPU (seleção, cursor e aviso): em vez de montar objetos three.js por intervalo do índice, cada malha do modelo
 * com `userData.ranges` ganha uma **sobreposição** que reusa o mesmo `position` e `index` (nada é copiado) e acrescenta um
 * atributo por vértice, `aElem`, com o código do elemento dono do vértice. Quais elementos estão realçados vai numa textura
 * de 1 byte por código (`MascaraDoRealce`); o vertex shader lê a máscara e some com os vértices dos elementos que não estão
 * nela. Trocar a seleção custa, portanto, escrever 1 byte por elemento selecionado e reenviar uma textura de poucos KB —
 * O(selecionados) em memória plana, sem alocar objeto three.js por elemento nem varrer triângulos.
 */
/**
 * Ordem de desenho do realce (`renderOrder`): SEMPRE depois de tudo que é do modelo (opacos 0, vidro 4, massa 6, linhas do
 * Reveal 8). O realce é translúcido e sem escrita de profundidade; se um objeto translúcido do modelo (a massa, que também
 * não escreve profundidade) fosse desenhado depois dele, misturaria a própria textura/cor por cima do azul da seleção e o
 * resultado dependeria da ordem de desenho. O aviso (amarelo) vem depois da seleção/cursor, para a mistura entre os dois
 * ser sempre a mesma; as arestas, por último.
 */
export declare const ORDEM_REALCE_PREENCHIMENTO = 10;
export declare const ORDEM_REALCE_AVISO = 11;
export declare const ORDEM_REALCE_ARESTAS = 12;
/** Código de elemento em uma geometria: índice (base 0) na tabela. */
export declare class TabelaDeCodigos {
    private porId;
    /** Código do id, registrando-o se for novo. Os códigos são estáveis: nunca se reaproveita um. */
    codigo(id: Id): number;
    /** Código já registrado, sem registrar. */
    codigoDe(id: Id): number | undefined;
    get tamanho(): number;
}
/** Valor de `aElem` nos vértices que nenhuma faixa reivindica. */
export declare const SEM_ELEMENTO = -1;
/**
 * Código do elemento por vértice: para cada faixa de `faixas`, os vértices que o `indice` aponta no intervalo da faixa
 * recebem o código do id. Vértices fora de qualquer faixa ficam com `SEM_ELEMENTO`. Se um vértice é compartilhado por
 * elementos, vale o da última faixa (as malhas do modelo não compartilham vértices entre elementos).
 */
export declare function codigosPorVertice(indice: ArrayLike<number>, vertices: number, faixas: readonly ElementRange[], codigoDe: (id: Id) => number): Float32Array;
/** Largura (texels) da textura da máscara: o código `c` fica na coluna `c % LARGURA`, linha `c / LARGURA`. */
export declare const LARGURA_DA_MASCARA = 1024;
/**
 * Máscara de realce: 1 byte por código de elemento (1 = realçado). Estrutura pura (sem three.js), para o teste e para a
 * textura da GPU lerem os mesmos bytes. `definir` troca o conjunto inteiro apagando só o que estava marcado.
 */
export declare class MascaraDoRealce {
    dados: Uint8Array<ArrayBuffer>;
    private marcados;
    get altura(): number;
    /** Cabe `codigos` códigos? Cresce (dobrando as linhas) quando não cabe; devolve true se a textura precisa ser refeita. */
    garantir(codigos: number): boolean;
    /** Marca exatamente `codigos` (desmarca os anteriores). Códigos fora da capacidade são ignorados. */
    definir(codigos: readonly number[]): void;
    estaMarcado(codigo: number): boolean;
    get quantidade(): number;
}
/**
 * Geometria da sobreposição de `mesh`: o mesmo `position` e `index` (mesmas instâncias de atributo, portanto o mesmo buffer
 * na GPU) e o `aElem`, montado uma vez por versão da geometria (`userData.versao`) e por lista de faixas. `null` quando a
 * malha não tem índice, posição ou faixas.
 */
export declare function geometriaDoRealce(mesh: THREE.Mesh, tabela: TabelaDeCodigos): THREE.BufferGeometry | null;
/**
 * Viés de profundidade da sobreposição, em coordenada de dispositivo normalizada (NDC, de −1 a 1): ~5 passos de um buffer
 * de 24 bits. A sobreposição tem a mesma geometria da face que cobre, mas sai de OUTRO shader (o do material do elemento
 * faz a conta da posição em outra ordem), e as duas profundidades diferem por 1 ou 2 passos do buffer: sem viés, a
 * sobreposição ora passa e ora perde o teste de profundidade conforme a câmera se mexe (z-fighting: a seleção alterna
 * entre o azul e a textura). Com o viés ela vence sempre as faces coplanares, e só adianta o equivalente a ~5 passos
 * (≈6 mm a 100 m; ≈0,07 mm a 10 m), menos que a espessura de uma camada de parede, então o que está de fato atrás não vaza.
 * Não usa `polygonOffset`: ele escala com a inclinação da face e fazia as camadas de baixo vazarem pelo topo.
 */
export declare const VIES_DE_PROFUNDIDADE = 6e-7;
/** Material de uma ranhura do realce: `color` e `opacity` são as do estilo (o shader lê os uniformes que as espelham). */
export type MaterialDoRealce = THREE.ShaderMaterial & {
    color: THREE.Color;
};
export declare function criarMaterialDoRealce(): MaterialDoRealce;
/** Aplica cor e opacidade do estilo ao material (a cor entra pelo `THREE.Color`, que já converte o hexadecimal). */
export declare function aplicarEstiloAoMaterial(m: MaterialDoRealce, cor: THREE.ColorRepresentation, opacidade: number): void;
/** Textura de 1 byte por texel (R8) com os bytes da máscara. */
export declare function texturaDaMascara(mascara: MascaraDoRealce): THREE.DataTexture;
