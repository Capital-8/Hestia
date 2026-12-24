import { type MalhaMassaProjeto } from '@hestia/engine';
import { type Id, type Mass, type PerfilMassa, type Project } from '@hestia/model';
import type { ElementRange } from './solids.ts';
/**
 * Peça de uma massa: os triângulos de todas as cópias dela (o arranjo), em coordenadas de mundo e com a normal de cada face repetida nos três
 * vértices (sombreamento chapado: a malha do kernel compartilha vértices entre faces). `n` é o número de vértices (três por triângulo).
 */
export interface PecaDeMassa {
    massaId: Id;
    /** Assinatura de geometria da massa (`entradaMassaDoProjeto().assinaturas`) com que a peça foi montada. */
    assinatura: string;
    positions: Float32Array;
    normals: Float32Array;
    n: number;
}
/** Peça de uma massa a partir da malha do nível: grupos da massa (uma faixa por cópia e papel). Triângulo degenerado não entra. */
export declare function pecaDaMassa(malha: MalhaMassaProjeto, massaId: Id, assinatura: string): PecaDeMassa;
/**
 * Cache de peças por massa, pela assinatura de geometria. Editar UMA massa refaz só a peça dela; as outras vêm do cache (mesmo nível ou não).
 * `construidas` conta as peças montadas desde o começo: é o diagnóstico (e o que o teste confere) de que editar uma massa não reconstrói as demais,
 * e de que mudar só a cor não reconstrói nenhuma.
 */
export declare class CacheDeMassas3d {
    private readonly mapa;
    construidas: number;
    /** Peça de cada massa dada: a memorizada se a assinatura é a mesma; senão monta de novo a partir de `malha`. */
    pecas(malha: MalhaMassaProjeto, massas: ReadonlyArray<{
        id: Id;
        assinatura: string;
    }>): PecaDeMassa[];
    /** Tira do cache as massas que não existem mais no projeto. */
    podar(vivas: ReadonlySet<Id>): void;
    limpar(): void;
}
/** Lote de um nível: uma geometria com as peças das massas em sequência e uma faixa por massa. */
export interface LoteDeMassas {
    positions: Float32Array;
    normals: Float32Array;
    indices: Uint32Array;
    /** Uma faixa por massa com peça (`ElementRange`, decisão 0016); a posição na lista é o índice do material do grupo. */
    faixas: ElementRange[];
}
/** Junta as peças num lote: copia as posições e as normais e escreve os índices em sequência (a peça é uma faixa). Peça vazia não entra. */
export declare function montarLoteDeMassas(pecas: readonly PecaDeMassa[]): LoteDeMassas;
/** Pontos do perfil de uma seção, em coordenadas locais (origem no centro). Círculo e elipse viram polígono de `PONTOS_DA_RESERVA` pontos. */
export declare function pontosDoPerfil(perfil: PerfilMassa): Array<{
    x: number;
    y: number;
}>;
/**
 * Contorno da BASE da massa para a reserva (sem kernel, A.5 "Kernel desligado"): só a primeira seção, com escala, rotação e deslocamento do perfil,
 * na cota `cota + baseOffset`. Não é a geometria da massa: é o desenho mínimo que mostra onde ela está. Devolve pares de pontos (segmentos).
 */
export declare function contornoDaBase(m: Mass, cota: number): Float32Array;
/** Massas do nível, na ordem de criação. */
export declare function massasDoNivel(p: Project, levelId: Id): Mass[];
/** Há alguma massa no projeto? (sem isso a camada não faz nada: nenhum custo para quem não usa massa). */
export declare const temMassa: (p: Project) => boolean;
