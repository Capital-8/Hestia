/**
 * Comandos de `Project.render` (F1.16): `setRender`/`resetRender` atômicos.
 *
 * Um gesto = um comando = um passo de desfazer. Nada aqui muta `Project.render` fora do comando; a
 * escrita parte do bloco **cru** (ou da semeadura, quando ausente) e mescla o patch, para não apagar
 * campos desconhecidos desta versão (`SPEC-PROJETO-RENDER §5.4`). O candidato completo é validado e,
 * se houver qualquer valor fora de faixa, o comando **recusa** sem alterar o projeto.
 */

import { normalizeRenderBlock, renderBlockStatus, seedRender, type ProjectRender, type RenderDeepPartial } from './renderSettings.ts';
import type { Project } from './types.ts';

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Cópia sem referências (rascunhos do immer e objetos do chamador não entram no estado). */
const copy = <T>(x: T): T => {
  if (Array.isArray(x)) return x.map(copy) as T;
  if (x !== null && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, copy(v)])) as T;
  return x;
};

/**
 * Mescla o patch sobre a base: objetos entram em profundidade, arrays substituem e `undefined` remove
 * a chave opcional (ex.: limpar `output.dir`).
 */
function merge(base: unknown, patch: unknown): unknown {
  if (patch === undefined) return base;
  if (!isObject(base) || !isObject(patch)) return copy(patch);
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete out[k];
    else out[k] = merge(out[k], v);
  }
  return out;
}

/** Base do comando: o bloco cru (preserva desconhecidos) ou a semeadura quando ausente/inválido. */
function baseOf(p: Project): Record<string, unknown> {
  const status = renderBlockStatus(p);
  if (status === 'newer') {
    throw new Error('A configuração de render é de uma versão mais nova e não será sobrescrita; use "Redefinir configurações de render".');
  }
  if (status === 'ok') {
    // Normaliza só para completar/limpar os campos inválidos preexistentes; os desconhecidos viajam no spread.
    return normalizeRenderBlock(p.render as unknown as Record<string, unknown>, p).render as unknown as Record<string, unknown>;
  }
  return seedRender(p) as unknown as Record<string, unknown>;
}

function refuse(paths: readonly string[]): void {
  if (paths.length === 0) return;
  const list = paths.map((path) => `"${path}"`).join(', ');
  throw new Error(`Configuração de render inválida em ${list}; nada foi alterado.`);
}

/**
 * Aplica um patch em `Project.render`. Cria o bloco completo na primeira escrita (a semeadura vira
 * arquivo) e recusa um candidato com valor fora de faixa. Um comando = um passo de desfazer.
 */
export function applyRender(p: Project, patch: RenderDeepPartial<ProjectRender>): void {
  const merged = merge(baseOf(p), patch);
  const normalized = normalizeRenderBlock(merged as Record<string, unknown>, p);
  refuse(normalized.invalid);
  p.render = normalized.render;
}

/** Remove o bloco, voltando ao estado "ausente" (semeadura só em memória). */
export function resetRender(p: Project): void {
  delete p.render;
}
