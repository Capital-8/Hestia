import { CONFIG_PLANO_PADRAO, nivelVizinho, type ConfigPlano3D, type ModoPlano3D } from '@hestia/tools';
import type { Id } from '@hestia/model';
import { editor } from './controller.ts';
import { useUi } from './state.ts';

/*
 * Plano de trabalho 3D na interface (0.2.9). A escolha vive em `useUi.options.plano3d` (o ambiente das ferramentas já lê as opções),
 * então qualquer ferramenta/inserção do 3D enxerga o mesmo plano. Padrão: nível ativo.
 */

export function configPlano3d(): ConfigPlano3D {
  return useUi.getState().options.plano3d ?? CONFIG_PLANO_PADRAO;
}

function gravar(cfg: ConfigPlano3D): void {
  useUi.setState((s) => ({ options: { ...s.options, plano3d: cfg }, previewTick: s.previewTick + 1 }));
}

/** Escolhe o modo; 'outroNivel' sem nível ainda parte do nível seguinte ao ativo. */
export function definirModoPlano3d(modo: ModoPlano3D): void {
  const atual = configPlano3d();
  if (modo === 'outroNivel') {
    const st = useUi.getState();
    const nivelId = atual.nivelId ?? nivelVizinho(editor.project, st.levelId, 1);
    gravar({ modo, nivelId });
    return;
  }
  gravar({ modo });
}

export function definirNivelDoPlano3d(nivelId: Id): void {
  gravar({ modo: 'outroNivel', nivelId });
}

const ORDEM: ModoPlano3D[] = ['nivel', 'face', 'outroNivel'];

/** Tecla que alterna o modo (nível ativo -> face -> outro nível). */
export function alternarModoPlano3d(): ModoPlano3D {
  const prox = ORDEM[(ORDEM.indexOf(configPlano3d().modo) + 1) % ORDEM.length]!;
  definirModoPlano3d(prox);
  return prox;
}
