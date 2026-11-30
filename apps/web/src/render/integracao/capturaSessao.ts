/**
 * W35b: lado da sessão das capturas — pasta do projeto, `.json` ao lado da imagem e "Refazer".
 *
 * A sessão só sabe o instante em que o still termina (`done`); este módulo traduz o job/saída para
 * o arquivo de metadados que o host grava e reconstrói a vista/configurações a partir dele. Fica
 * fora de `sessaoView.ts` só para manter o arquivo dentro do limite de linhas.
 */

import type { RenderCamera } from '@hestia/plugin-api';
import { renderBlockStatus, renderOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useRenderView } from '../../editor/renderView.ts';
import {
  cameraDeMetadados,
  criarMetadadosCaptura,
  patchDeRefazer,
  slotDeVistaDaCamera,
  type MetadadosCaptura,
} from '../captura/metadados.ts';
import { gravarMetadadosDaCaptura, portaRenderDoDesktop } from '../portaTauri.ts';
import type { RenderSessionSnapshot } from '../session/types.ts';
import { montarSettingsDoProjeto } from './cenaHost.ts';

/** W35b: `<projeto>/Renders` (o host cria/canonicaliza); fallback de Documentos sem projeto. */
export async function resolverPastaCapturas(): Promise<string | null> {
  const porta = portaRenderDoDesktop();
  try {
    const pasta = await porta.pastaCapturas?.(editor.pastaDoProjetoParaRender());
    if (pasta) return pasta;
  } catch {
    // Sem a pasta do projeto, cai no padrão do app (o comportamento anterior).
  }
  return porta.pastaSaidaPadrao();
}

/** Nome de arquivo e pasta de um caminho absoluto (Windows ou POSIX), sem depender de `path`. */
function partesDoCaminho(caminho: string): { pasta: string; arquivo: string } {
  const corte = Math.max(caminho.lastIndexOf('/'), caminho.lastIndexOf('\\'));
  return corte > 0
    ? { pasta: caminho.slice(0, corte), arquivo: caminho.slice(corte + 1) }
    : { pasta: '', arquivo: caminho.slice(corte + 1) };
}

/**
 * W35b: no terminal `done`, escreve `<imagem>.json` ao lado de cada captura com pose, sol,
 * nuvens, qualidade/amostras e resolução. A imagem já está no disco; qualquer falha é silenciosa
 * e a galeria continua listando a captura (sem o "Refazer").
 */
export async function gravarMetadadosDoResultado(snap: RenderSessionSnapshot): Promise<void> {
  const job = snap.job;
  const resultado = snap.result;
  if (!job || !resultado) return;
  let settings;
  try {
    settings = montarSettingsDoProjeto(editor.project, useRenderView.getState().panelSession);
  } catch {
    return;
  }
  const views = renderOf(editor.project).views;
  const slot = slotDeVistaDaCamera(views, job.camera);
  for (const saida of resultado.outputs) {
    if (saida.kind === 'thumbnail') continue;
    const arquivo = saida.path ? partesDoCaminho(saida.path).arquivo : '';
    if (!/\.(png|exr)$/i.test(arquivo)) continue;
    const formato = arquivo.slice(arquivo.lastIndexOf('.') + 1).toLowerCase();
    const pasta = job.output.dir || (saida.path ? partesDoCaminho(saida.path).pasta : '');
    if (!pasta) continue;
    const metadados = criarMetadadosCaptura({
      camera: job.camera,
      settings,
      output: { width: saida.width, height: saida.height, samples: job.output.samples, formats: job.output.formats },
      imagem: arquivo,
      formato,
      criadoEmEpochMs: Date.now(),
      projetoNome: editor.project.name,
      vistaSlot: slot,
    });
    try {
      await gravarMetadadosDaCaptura(pasta, arquivo, metadados);
    } catch {
      return;
    }
  }
}

/** O que a integração da view oferece para repetir uma captura. */
export interface AcoesDeRefazer {
  definirCamera(camera: RenderCamera): void;
  atualizarSettings(): void;
  capturar(): void;
}

/** W35b: "Refazer este render" — restaurar vista + configurações e capturar de novo. */
export function refazerCaptura(meta: MetadadosCaptura, acoes: AcoesDeRefazer): void {
  const camera = cameraDeMetadados(meta);
  if (!camera) return;
  if (renderBlockStatus(editor.project) !== 'newer') {
    editor.store.exec({ type: 'setRender', patch: patchDeRefazer(meta) }, 'rv_gallery_refazer');
    acoes.atualizarSettings();
  }
  acoes.definirCamera(camera);
  acoes.capturar();
}
