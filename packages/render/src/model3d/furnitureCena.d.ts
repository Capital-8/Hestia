import * as THREE from 'three';
import type { Id, Project } from '@hestia/model';
import { type MoveisDoNivel, type OpcoesMoveis } from './furnitureSolids.ts';
import type { Materiais3D } from './materiais3d.ts';
/** Grupo three dos móveis do nível (instâncias compartilhando geometria), ou null se o nível não tem móveis. */
export declare function moveisParaCena(mats: Materiais3D, p: Project, levelId: Id, opt: OpcoesMoveis, sombras: boolean, aoCarregarTextura: () => void): MoveisDoNivel | null;
/**
 * Estado dos móveis de uma `ModelScene`: opções (qualidade padrão do projeto, meta da versão leve, modo síncrono), aviso ao
 * app quando uma versão leve ou uma textura chega depois da montagem, e a assinatura que renova a chave do nível.
 */
export declare class MoveisDaCena {
    /** Opções vivas: mude e chame `ModelScene.update` (a assinatura de qualidade entra na chave do nível). */
    opcoes: OpcoesMoveis;
    /** Chamado depois que a cena se refez sozinha (versão leve pronta, textura carregada): a interface pede um quadro. */
    aoAtualizar: (() => void) | null;
    /** A última montagem deixou móveis na caixa, esperando a versão leve. */
    private pendentes;
    private cancelar;
    private readonly recarregar;
    constructor(recarregar: () => void, opcoes?: OpcoesMoveis);
    private desassinar;
    private assinarSePreciso;
    /** Começo de uma atualização da cena. */
    inicio(): void;
    /** Acrescenta à chave de cada nível a qualidade pronta dos móveis dele (versão leve gerada = outra chave). */
    chaves(p: Project, chaves: Map<Id, string>, ocultos?: ReadonlySet<Id>): void;
    /** Monta os móveis do nível dentro de `grupo`. */
    montar(grupo: THREE.Object3D, mats: Materiais3D, p: Project, levelId: Id, sombras: boolean, ocultos?: ReadonlySet<Id>): void;
    dispose(): void;
}
