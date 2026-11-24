/**
 * Cache da cena enviada ao render (W10).
 *
 * Montar a `ModelScene` headless + `buildSceneContent` é o trecho mais caro da abertura (~340 ms num projeto real), e o
 * resultado só depende do **projeto** (identidade do objeto no histórico: cada edição cria um novo) e do **estado de
 * visibilidade** da vista 3D (ocultos/categorias) mais a origem (cena viva do 3D ou headless). A câmera, a revisão e o
 * `projectId` mudam a cada abertura e são aplicados por cima (`reutilizarCena`), sem invalidar o conteúdo.
 *
 * Uma entrada só: o projeto aberto é um. `obter` devolve `null` quando qualquer chave mudou, o que é a invalidação
 * exigida (projeto editado, visibilidade alterada, vista 3D apareceu/saiu). Nunca guarda dado de sessão nem textura
 * resolvida do sidecar — a cena é a mesma `SceneSnapshot` do contrato, e `cenaEnviavel` continua sendo aplicado por quem
 * envia.
 */

import type { RenderCamera, SceneSnapshot } from '@hestia/plugin-api';

export interface EntradaDeCena {
  projeto: object;
  chave: string;
  cena: SceneSnapshot;
}

/** Chave estável do conteúdo: visibilidade + origem viva/headless (listas já vêm ordenadas de `sceneVisibilidade`). */
export function chaveDaCena(visibilidade: string, viva: boolean): string {
  return `${visibilidade}|${viva ? 'viva' : 'headless'}`;
}

/** A cena cacheada com os dados que mudam a cada abertura (conteúdo intocado). */
export function reutilizarCena(
  cena: SceneSnapshot,
  opcoes: { camera: RenderCamera; revision: number; projectId: string },
): SceneSnapshot {
  return { ...cena, revision: opcoes.revision, camera: opcoes.camera, projectId: opcoes.projectId };
}

export class CacheDeCena {
  private entrada: EntradaDeCena | null = null;

  /** A cena guardada, ou `null` quando o projeto/visibilidade/origem mudou. */
  obter(projeto: object, chave: string): SceneSnapshot | null {
    const entrada = this.entrada;
    if (!entrada || entrada.projeto !== projeto || entrada.chave !== chave) return null;
    return entrada.cena;
  }

  guardar(projeto: object, chave: string, cena: SceneSnapshot): void {
    this.entrada = { projeto, chave, cena };
  }

  invalidar(): void {
    this.entrada = null;
  }
}
