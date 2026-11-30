/**
 * Luzes artificiais das instâncias de família na cena do render (`LUMINARIA §3`, contrato `render-scene/1.3`).
 *
 * A família guarda o bloco `luz` (lm, K, cones em graus, mm) e a instância pode sobrescrever fluxo, cor, cone e sombra
 * // units-ok: comentario tecnico sobre conversao para o contrato de cena
 * em `Component.values` (`luz.*`). A conversão para o contrato (`cd`/`cd/m²`, cor `#rrggbb`, metros) é
 * `luzParaCena.ts` no modelo; aqui só se decide QUAIS instâncias entram (visibilidade da vista, A5), o id estável do
 * contrato e a validação `validateSceneLight` (1.3). Uma luz que não passa é descartada com aviso estruturado uma vez
 * por sessão — montar a cena nunca lança.
 *
 * O delta (`diffLuzes`) compara as luzes por id e devolve `light.add|update|remove`; `diffCenaComLuzes` compõe com o
 * `diffScene` genérico de entidades/materiais/texturas. O sidecar ainda só ACEITA a luz (`feature_parsed_not_rendered`);
 * a luz no quadro é a frente de shaders, separada.
 */

import type { SceneLight, SceneOp, SceneSnapshot } from '@hestia/plugin-api';
import { diffScene, validateSceneLight } from '@hestia/plugin-api';
import { familiaDoComponente, isComponent, luzDaInstancia, type Component, type Project } from '@hestia/model';
import { blocoVisivel, type EstadoDaVista } from '../render/integracao/sceneVisibilidade.ts';

/** Motivo pelo qual uma luz de instância não chega ao contrato (o restante da cena continua). */
export type CodigoAvisoDeLuz = 'luz_invalida';

/** Aviso estruturado de luz descartada (log/UI): diz qual luz, qual campo e por quê. */
export interface AvisoDeLuz {
  codigo: CodigoAvisoDeLuz;
  /** Id que a luz teria no contrato (`luz:<componentId>`). */
  lightId?: string;
  /** Campo recusado (`lights.outerConeDeg`, `lights.position`…), quando a validação aponta um. */
  campo?: string;
  /** Texto curto, pronto para log. */
  detalhe: string;
}

/** Avisos já emitidos nesta sessão, por `codigo|lightId|campo` (a cena é remontada a cada edição). */
const avisados = new Set<string>();

/** Esquece os avisos já emitidos (troca de projeto/teste). */
export function esquecerAvisosDeLuz(): void {
  avisados.clear();
}

/** Emite o aviso no máximo uma vez por chave na sessão; saída com defeito nunca derruba a montagem. */
function avisarUmaVez(aviso: AvisoDeLuz, saida: (a: AvisoDeLuz) => void): void {
  const chave = `${aviso.codigo}|${aviso.lightId ?? ''}|${aviso.campo ?? ''}`;
  if (avisados.has(chave)) return;
  avisados.add(chave);
  try {
    saida(aviso);
  } catch {
    // aviso nunca derruba a sessão
  }
}

/** Aviso padrão: uma linha no console. O chamador pode injetar outro coletor. */
function avisoPadrao(a: AvisoDeLuz): void {
  globalThis.console?.warn?.(`[render] luz ${a.lightId ?? '?'} descartada (${a.campo ?? a.codigo}): ${a.detalhe}`);
}

/**
 * Id estável da luz no contrato: `luz:<componentId>` para o primeiro emissor da instância e `luz:<componentId>:<n>`
 * para os seguintes (`n` a partir de 1). Hoje a família tem UM bloco `luz`, então só o primeiro existe; o sufixo é a
 * forma reservada para famílias com mais de um emissor.
 */
export function idDaLuz(componentId: string, indice = 0): string {
  return indice === 0 ? `luz:${componentId}` : `luz:${componentId}:${indice}`;
}

/** Instâncias de família, na ordem estável por id do componente (a saída não depende da ordem de inserção). */
function componentesOrdenados(project: Project): Component[] {
  return Object.values(project.elements)
    .filter(isComponent)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * `SceneLight` de cada instância de família com `luz` visível na vista, em ordem determinística por id.
 * `visibilidade` é a MESMA regra da A5 usada nas entidades (`blocoVisivel`): oculta por id, categoria genérica
 * desligada ou nível fora da vista não exporta luz. Ausente = tudo visível.
 */
export function luzesDaCena(
  project: Project,
  visibilidade?: EstadoDaVista,
  aviso: (a: AvisoDeLuz) => void = avisoPadrao,
): SceneLight[] {
  const luzes: SceneLight[] = [];
  for (const componente of componentesOrdenados(project)) {
    if (!blocoVisivel(componente, visibilidade)) continue;
    const familia = familiaDoComponente(project, componente);
    if (!familia?.luz) continue;
    let convertida: SceneLight | null;
    try {
      convertida = luzDaInstancia(componente, familia);
    } catch {
      // A conversão é do modelo e não deve lançar; se lançar, a instância fica sem luz em vez de derrubar a cena.
      convertida = null;
    }
    if (!convertida) continue;
    const candidata: SceneLight = { ...convertida, id: idDaLuz(componente.id) };
    const problemas = validateSceneLight(candidata);
    if (problemas.length > 0) {
      const primeiro = problemas[0]!;
      avisarUmaVez(
        {
          codigo: 'luz_invalida',
          lightId: candidata.id,
          campo: primeiro.field,
          detalhe: `${primeiro.code}: ${primeiro.message}`,
        },
        aviso,
      );
      continue;
    }
    luzes.push(candidata);
  }
  return luzes;
}

/** Luzes iguais? Compara o conteúdo do contrato (mesmo critério do `diffScene`). */
function mesmaLuz(a: SceneLight, b: SceneLight): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Operações que levam as luzes de `prev` às de `next`: `light.add`, `light.update` e `light.remove`, na ordem das
 * listas recebidas (determinística: `luzesDaCena` ordena por id). Vazio = nenhuma luz mudou.
 */
export function diffLuzes(prev: readonly SceneLight[] | undefined, next: readonly SceneLight[] | undefined): SceneOp[] {
  const ops: SceneOp[] = [];
  const antes = new Map((prev ?? []).map((l) => [l.id, l]));
  const depois = new Map((next ?? []).map((l) => [l.id, l]));
  for (const [id, luz] of depois) {
    const velha = antes.get(id);
    if (!velha) ops.push({ op: 'light.add', light: luz });
    else if (!mesmaLuz(velha, luz)) ops.push({ op: 'light.update', light: luz });
  }
  for (const id of antes.keys()) if (!depois.has(id)) ops.push({ op: 'light.remove', id });
  return ops;
}

/** Conteúdo comparável da cena, com ou sem luzes (`SceneContent` e `SceneSnapshot` cabem neste formato). */
export type CenaComparavel = Pick<SceneSnapshot, 'entities' | 'materials' | 'textures'> & { lights?: SceneLight[] };

/**
 * Delta de cena completo: entidades/materiais/texturas pelo `diffScene` e luzes por `diffLuzes`. Mover, copiar,
 * apagar ou editar a Fotometria de uma luminária gera só as operações `light.*` correspondentes.
 */
export function diffCenaComLuzes(prev: CenaComparavel, next: CenaComparavel): SceneOp[] {
  return [...diffScene(prev, next), ...diffLuzes(prev.lights, next.lights)];
}
