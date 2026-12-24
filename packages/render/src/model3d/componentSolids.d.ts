import { type Id, type Project } from '@hestia/model';
import type { ElementRange, LoteSolido } from './solids.ts';
export { MATERIAIS_DE_COMPONENTE, TETO_CACHE_COMPONENTES_BYTES, CUSTO_REGISTRO_COMPONENTE_BYTES, estatisticasCacheComponentes, limparCacheComponentes, definirTetoCacheComponentes, } from './componentSolidsBase.ts';
export { planejarLodDoNivel, type CameraLod, type PlanoLodNivel } from './componentSolidsLod.ts';
/** Lote de componentes: mesmos campos de `LoteSolido`, com buffers compactos e normais sempre presentes. */
export interface LoteDeComponente extends LoteSolido {
    positions: Float32Array;
    normals: Float32Array;
    indices: Uint32Array;
    uvs?: Float32Array;
    ids: ElementRange[];
}
export interface OpcoesComponentSolids {
    /** Ids que devem sair na versão simples (LOD): caixa/cilindro com a mesma caixa e cor principal. Ausente = detalhado. */
    lodSimples?: ReadonlySet<Id>;
}
/**
 * Sólidos dos componentes do nível `levelId`, em lotes por categoria e material (`SolidBatch`). A categoria vem de
 * `categoriaDoElemento` (adendos 1 e 2 do ADR 0060): arquitetura/estrutura = `component`, hidrossanitário =
 * `plumbingFixture`, elétrico = `electricalFixture`, HVAC = `mechanicalEquipment`; assim "Ocultar categoria" atinge só os
 * componentes daquela disciplina. Para cada elemento `component` do nível: `malhaDoComponente(p, c)` de `@hestia/engine`
 * (só `solidas`; peças vazias não aparecem no projeto) e, para cada peça, `resolverMaterialVisualPeca(c, peca.papel,
 * peca.material ?? undefined)` resolve o acabamento visual. Os triângulos de cada elemento ficam numa faixa de `indices`
 * registrada com o id do elemento (como `ofElement` faz em `genericSolids.ts`), para o picking e o realce funcionarem.
 * Lotes ordenados por categoria e material; sem componente, `[]`. Elementos ocultos NÃO são tratados aqui (a cena já
 * filtra). Com `lodSimples`, os ids indicados trocam a malha detalhada pelo proxy simples.
 */
export declare function buildComponentSolids(p: Project, levelId: Id, opcoes?: OpcoesComponentSolids): LoteDeComponente[];
