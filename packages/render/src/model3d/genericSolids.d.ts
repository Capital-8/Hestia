import { type Generic, type Id, type Project } from '@hestia/model';
import type { LoteSolido } from './solids.ts';
/**
 * Malha dos objetos importados (viga, pilar, mobiliário, MEP...) de um nível. Cada elemento entra com a própria malha
 * indexada e soldada (sem desdobrar o triângulo em 3 vértices): o sombreamento chapado vem das derivadas no shader
 * (`flatShading` da categoria `generic`, ver `materiais3d.ts`), então o lote não tem normais. Os vetores são tipados e
 * do tamanho exato (contagem numa primeira passada), sem arrays JS intermediários: num IFC de milhões de triângulos isso
 * é a diferença entre centenas de MB de heap e nenhum. A faixa de índices do elemento (`ids`) segue como nas paredes,
 * para o picking do 3D. A cor do IFC vira um lote por material (`im_<hex>`, criado na importação).
 *
 * `visivel` (opcional): filtro por ELEMENTO, para a vista decidir com a regra do modelo (`categoriaDoElemento`, que no
 * importado vem da classe de origem — adendo 3 do ADR 0060). O lote continua na categoria `generic`: é ela que dá o
 * sombreamento chapado da malha soldada e a chave do lote na GPU; o que muda é só quem entra no lote.
 */
export declare function buildGenericSolids(p: Project, levelId: Id, visivel?: (e: Generic) => boolean): LoteSolido[];
