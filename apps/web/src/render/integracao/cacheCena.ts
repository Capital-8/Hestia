/**
 * Cache da cena enviada ao render (W10).
 *
 * Montar a `ModelScene` headless + `buildSceneContent` é o trecho mais caro da abertura (~340 ms num projeto real), e o
 * resultado só depende do **projeto** (identidade do objeto no histórico: cada edição cria um novo; W72: o bloco
 * `render` fica de fora da comparação, porque o painel não muda a cena) e do **estado de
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

/**
 * W72: duas versões do projeto com o **mesmo conteúdo de cena** (tudo igual exceto `render`).
 *
 * O projeto é imutável (Immer): o que não mudou mantém a identidade, então a comparação é por
 * referência e custa O(chaves). Mexer num controle do painel (hora, exposição, bloom…) cria um
 * projeto novo mas não muda geometria/materiais/luzes — a cena cacheada continua válida.
 *
 * Exige ao menos uma referência de conteúdo compartilhada além de `render`: um projeto que apenas
 * "parece igual" (objeto reconstruído por outro caminho) não reativa a cena cacheada.
 */
export function projetoIgualSemRender(antes: object | null, agora: object, ignorar: readonly string[] = ['render']): boolean {
  if (antes === null) return false;
  if (antes === agora) return true;
  const a = antes as Record<string, unknown>;
  const b = agora as Record<string, unknown>;
  let referenciaCompartilhada = false;
  for (const chave of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (ignorar.includes(chave)) continue;
    if (a[chave] !== b[chave]) return false;
    if (typeof a[chave] === 'object' && a[chave] !== null) referenciaCompartilhada = true;
  }
  return referenciaCompartilhada;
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

  /** A cena guardada, ou `null` quando o conteúdo do projeto/visibilidade/origem mudou. */
  obter(projeto: object, chave: string): SceneSnapshot | null {
    const entrada = this.entrada;
    if (!entrada || !projetoIgualSemRender(entrada.projeto, projeto) || entrada.chave !== chave) return null;
    return entrada.cena;
  }

  /**
   * Guarda a cena sob o projeto corrente. `render` fica de fora da comparação (`obter`): o mesmo
   * conteúdo de cena continua reaproveitável depois de mexer no painel.
   */
  guardar(projeto: object, chave: string, cena: SceneSnapshot): void {
    this.entrada = { projeto, chave, cena };
  }

  invalidar(): void {
    this.entrada = null;
  }
}
