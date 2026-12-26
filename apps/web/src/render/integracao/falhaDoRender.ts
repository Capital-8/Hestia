/** Falha ao abrir ou atualizar o render: registra no diagnóstico e deixa o erro visível na aba (com "tentar de novo"). */

import { useRenderView } from '../../editor/renderView.ts';
import { diag } from './diagRender.ts';

export function mostrarFalhaDoRender(erro: unknown): void {
  const motivo = erro instanceof Error ? erro.message : String(erro);
  diag(`render: falha ao montar a cena (${motivo})`);
  useRenderView.setState({ state: 'error', backend: 'absent', message: motivo, prepareStep: null, captureError: null });
}
