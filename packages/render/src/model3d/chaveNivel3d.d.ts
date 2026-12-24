import { type Id, type Project } from '@hestia/model';
export { assinaturasDoProjeto, hashTexto, type AssinaturasProjeto } from '@hestia/engine';
/**
 * Chave de conteúdo por nível da vista 3D. A malha de um nível fica válida enquanto a chave dele não muda. A chave junta:
 *   - a marca da vista (tema, arestas, sombras), que muda a cor e o tipo dos materiais e das arestas;
 *   - o resto do projeto (tipos, materiais, cotas, vista 3D, gráficos), que vale para todos os níveis;
 *   - o conteúdo do próprio nível e o dos vizinhos imediatos por cota (o de cima e o de baixo). Os vizinhos entram porque o
 *     corte e a junção de paredes, e a chegada de escada à laje de cima, dependem deles.
 * Elemento sem nível (que não é nem da própria camada de nível nem esquadria de parede de nível) entra no bloco global:
 * mudar um deles refaz tudo (conservador). Assim a dependência não precisa ser provada elemento a elemento.
 */
/**
 * Chave de cada nível do projeto. `marca` é a marca da vista (tema, arestas, sombras): entra em todas as chaves.
 * Duas chaves iguais garantem a mesma malha; uma chave diferente refaz o nível. Nível com parede anexada ao telhado lê
 * os telhados de TODOS os níveis (`axisRoofs`): a chave deles entra na chave dele, senão editar um telhado de outro
 * nível deixaria a malha antiga na tela.
 */
export declare function chavesDeNivel(p: Project, marca: string, visibilidade?: VisibilidadeDaChave, opcoes?: {
    semGuardaCorpo?: boolean;
    semMassa?: boolean;
    semPlacas?: boolean;
}): Map<Id, string>;
/**
 * Chave de cada nível para o LOTE 3D DOS GUARDA-CORPOS (só dele): a marca da vista, o bloco global (tipos, materiais, cotas), os guarda-corpos do
 * nível, as escadas e rampas (os hospedeiros) e a visibilidade dos próprios guarda-corpos. Editar paredes, lajes ou o resto do nível não a
 * muda; a chave do nível sem guarda-corpo (`chavesDeNivel` com `semGuardaCorpo`) também não muda ao editar o guarda-corpo. Só há chave para níveis com guarda-corpo.
 */
export declare function chavesDeGuardaCorpo(p: Project, marca: string, visibilidade?: VisibilidadeDaChave): Map<Id, string>;
/**
 * Chave de cada nível para o LOTE 3D DAS PAREDES CORTINA (só dele; ADR 0056 §9): a marca da vista, os materiais e a vista 3D, o HASH das
 * cortinas do nível (`assinaturasDasCortinasPorNivel`, nunca a serialização da grade) e a visibilidade das cortinas dele. O tamanho da chave não cresce com o
 * número de células, e editar uma cortina só muda a chave do nível dela. Só há chave para níveis com cortina.
 */
export declare function chavesDeCortina(p: Project, marca: string, visibilidade?: VisibilidadeDaChave): Map<Id, string>;
/** Elementos ocultos (Hide in View + temporário) e revelados (Reveal): entram na chave do nível que os contém. */
export interface VisibilidadeDaChave {
    ocultos: ReadonlySet<Id>;
    revelados: ReadonlySet<Id>;
}
/**
 * Chave de cada nível para o LOTE 3D DAS MASSAS (geometria; ficha V1): a marca do kernel (`m0`/`m1`), a assinatura de cada massa do nível (a mesma de
 * `entradaMassaDoProjeto`: origem, cota, seções, arranjo; cor e nome não entram) e as massas ocultas. Editar uma massa muda só a chave do nível dela,
 * e a dos níveis vizinhos fica igual. Só há chave para níveis com massa.
 */
export declare function chavesDeMassaGeometria(p: Project, pronto: string, visibilidade?: VisibilidadeDaChave): Map<Id, string>;
/**
 * Chave de cada nível para a COR e o material das massas: a marca da vista (tema, estilo, vista da categoria `mass`) e a cor de cada massa do nível.
 * Mudar só a cor muda esta chave e não a de geometria: o lote refaz só os materiais (`atualizarMassa`, em `scene3d.ts`).
 */
export declare function chavesDeMassaCor(p: Project, marca: string): Map<Id, string>;
