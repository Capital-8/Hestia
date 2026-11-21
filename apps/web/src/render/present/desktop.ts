/**
 * Apresentação desktop (F1.14): canal `shm` com polling pelo supervisor (F1.8) e fallback `ws`.
 *
 * O nome do segmento (`HESTIA_PREVIEW_SHM`) vem da sessão/`welcome`, nunca é inventado aqui. Sem
 * nome/fonte, o `CanalPreviaWebview` anuncia `shm_indisponivel` e cai para `ws` — não há fallback
 * silencioso. Os quadros binários do `ws` chegam por `assinarBinario`, ligado por padrão ao
 * `supervisor.aoBinario` da view (F1.8); um ouvinte injetado substitui o do supervisor.
 */

import { supervisorDaView } from '../supervisor.ts';
import type { OpcoesControladorApresentacao } from './controlador.ts';
import { ControladorApresentacao } from './controlador.ts';

export interface OpcoesApresentacaoDesktop extends Omit<OpcoesControladorApresentacao, 'quadroPrevia'> {
  /** View dona do supervisor/segmento; default `render` (singleton). */
  viewId?: string;
  /** Injetável em teste/web; default `supervisorDaView(viewId).quadroPrevia`. */
  quadroPrevia?: (nome: string) => Promise<Uint8Array | null>;
}

/** Cria o controlador desktop; a fonte `shm` e o fallback binário são os do supervisor da view. */
export function criarApresentacaoDesktop(opcoes: OpcoesApresentacaoDesktop): ControladorApresentacao {
  const { viewId = 'render', quadroPrevia, assinarBinario, ...resto } = opcoes;
  const supervisor = supervisorDaView(viewId);
  const fonte = quadroPrevia ?? ((nome: string) => supervisor.quadroPrevia(nome));
  const binario = assinarBinario ?? ((ouvinte: (bytes: Uint8Array) => void) => supervisor.aoBinario(ouvinte));
  return new ControladorApresentacao({ ...resto, quadroPrevia: fonte, assinarBinario: binario });
}
