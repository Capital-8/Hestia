import { type ViewContext } from '@hestia/engine';
import { type Id, type Project } from '@hestia/model';
/**
 * Cotas que a classificação da vista de um nível usa. Sem parede anexada, a faixa das paredes não lê piso, laje nem
 * telhado (ver `wallZRange`), e a faixa de um telhado do próprio nível lê só os telhados do nível: então basta resolver
 * o nível. Com parede anexada (piso, laje ou telhado), a faixa pode depender de elementos de outros níveis, e aí vale o
 * projeto inteiro, como antes. `viewContextOf` resolvia todos os níveis a cada abertura da planta, mesmo sem anexo.
 */
export declare function contextoDaVista(p: Project, levelId: Id): ViewContext;
/**
 * Projeto para a junção da vista de um nível. A junção só recebe cortadores de outro nível que tocam a faixa de cota do
 * nível (`levelCutterSet`), então os outros níveis são calculados à toa. Ficam:
 *  - o próprio nível e os vizinhos (a resolução de lajes lê os vizinhos);
 *  - os níveis cuja faixa de elementos (paredes, pisos e lajes, com a espessura dos tipos) toca a faixa do nível. Para
 *    parede anexada ao telhado, a faixa é a cota exata que o motor calcula (`wallZRange`);
 *  - os níveis que as paredes anexadas desses níveis leem: piso de base ou de topo (com os vizinhos) e, para telhado,
 *    todos os níveis com telhado. O conjunto fecha sobre si mesmo, porque cada nível novo traz as próprias dependências.
 * Assim a junção do nível sai igual à do projeto inteiro: nível fora do conjunto não tem peça que alcance a faixa do nível.
 */
export declare function projetoDaJuncao(p: Project, levelId: Id): Project;
