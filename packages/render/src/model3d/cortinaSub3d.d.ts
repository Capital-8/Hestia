import * as THREE from 'three';
import { type Project, type SubelementoCortina } from '@hestia/model';
import type { GrupoDeRealceCortina } from './realceCortina3d.ts';
/**
 * Realce do subelemento de uma parede cortina na 3D (ADR 0056, fase 2).
 * - Linha e trecho de montante: traço sobre o plano central do sistema (sem teste de profundidade, pois a linha fica dentro do vidro).
 * - Célula: os painéis que estão dentro dela, com o mesmo realce da geometria real (preenchimento e arestas levadas pelas matrizes das
 *   instâncias). Sem caixa: a caixa da célula é só a região em que se procuram os painéis, e nunca é desenhada.
 * A geometria vem da grade do kernel (`segmentosDoSubelemento3d`); sem kernel ou sem o subelemento, a camada fica vazia.
 * A esquadria da célula (`kind: 'opening'`) é realçada pelo contorno das peças dela (folha, batente, vidro e ferragens, as mesmas do desenho), sem caixa.
 */
export declare class RealceSubelementoCortina {
    readonly camada: THREE.Group<THREE.Object3DEventMap>;
    private projeto;
    private grupos;
    private chave;
    private atual;
    /**
     * Mostra o subelemento `sub` (ou tira, com `null`). `grupos` são os níveis com cortina da cena (para os painéis da célula). Só refaz a
     * geometria quando o projeto, o subelemento ou os grupos mudam.
     */
    definir(p: Project, sub: SubelementoCortina | null, cor: string, grupos?: readonly GrupoDeRealceCortina[]): void;
    /** Contorno das peças da esquadria virtual da célula: caixas pela matriz e prismas pela geometria, o mesmo que o Reveal faz com as esquadrias comuns. */
    private esquadria;
    /** Solta a geometria do realce atual. */
    dispose(): void;
    private traco;
    /**
     * Os painéis (papéis 1 e 2) cujo centro cai dentro da célula, desta parede: preenchimento por instância e arestas vivas levadas pelas
     * matrizes. Os montantes ficam de fora (papel 0), e a célula é só o critério de seleção, nunca um desenho.
     */
    private celula;
    private limpar;
}
