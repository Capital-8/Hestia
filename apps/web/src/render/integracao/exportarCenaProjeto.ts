/**
 * Exportador da cena de um projeto real para o banco de prova da prévia (ficha W38).
 *
 * O caminho é o mesmo da view Render: `migrateProject` (o carregamento de arquivo do app),
 * `montarCenaDoProjeto` → `cenaEnviavel` → `snapshotParaOFio` (exatamente o que vai ao fio),
 * `montarSettingsDoProjeto` com a sessão padrão do painel e uma câmera inicial (vista salva do
 * projeto ou o enquadramento de abertura). O resultado é gravado em quatro arquivos que o
 * `banco_previa` (Rust) lê sem saber nada do editor:
 *
 * - `cena.json` — mensagem `scene.snapshot` pronta;
 * - `settings.json` — mensagem `render.settings.set` pronta;
 * - `camera.json` — mensagem `camera.update` pronta;
 * - `resumo.json` — contagens para o relatório (entidades, materiais, luzes, triângulos, bytes).
 *
 * Fora do desktop não há texturas de bloco/catálogo; é o mesmo comportamento de `cenaEnviavel`
 * com texturas pendentes (elas saem da cena, o material perde só os slots de mapa).
 */

import { migrateProject, renderOf, type Project } from '@hestia/model';
import {
  type RenderCamera,
  type RenderSettings,
  type SceneSnapshot,
} from '@hestia/plugin-api';
import { useRenderView, type RenderViewSessionState } from '../../editor/renderView.ts';
import { caixaDaCena, cameraInicial } from '../camera/orbit.ts';
import { poseDeVista, vistasDoProjeto } from '../camera/vistas.ts';
import { snapshotParaOFio } from '../session/malhasCompartilhadas.ts';
import { cenaEnviavel } from './cenaEnviavel.ts';
import { montarCenaDoProjeto, montarSettingsDoProjeto } from './cenaHost.ts';

/** Sessão padrão do painel Render (o mesmo default de `useRenderView`). */
export function sessaoPadraoDoPainel(): RenderViewSessionState {
  return { ...useRenderView.getState().panelSession };
}

/** Contagens do relatório; `bytes` é o tamanho UTF-8 da mensagem `scene.snapshot` pronta. */
export interface ResumoDaCena {
  entidades: number;
  materiais: number;
  luzes: number;
  triangulos: number;
  bytes: number;
}

export interface CenaExportada {
  cena: SceneSnapshot;
  settings: RenderSettings;
  camera: RenderCamera;
  resumo: ResumoDaCena;
}

export interface OpcoesExportacao {
  /** Sessão do painel; ausente = o default do painel. */
  sessao?: RenderViewSessionState;
  /** Revisão da cena enviada no snapshot (padrão 1). */
  revision?: number;
  /** Câmera explícita; ausente = vista salva do projeto ou o enquadramento de abertura. */
  camera?: RenderCamera;
}

/** Triângulos de uma entidade: `indexCount` quando há índice; senão, um triângulo a cada 3 vértices. */
function triangulosDaCena(cena: SceneSnapshot): number {
  let total = 0;
  for (const entidade of cena.entities) {
    const malha = entidade.mesh;
    if (!malha) continue;
    total += malha.indexCount > 0 ? Math.floor(malha.indexCount / 3) : Math.floor(malha.positions.length / 9);
  }
  return total;
}

/** Câmera inicial: a primeira vista salva do projeto (slot 1…9) ou o enquadramento de abertura. */
export function cameraDaCenaDoProjeto(p: Project, cena: SceneSnapshot): RenderCamera {
  const vista = vistasDoProjeto(renderOf(p).views)[0];
  if (vista) {
    const pose = poseDeVista(vista.camera);
    if (pose) return pose;
  }
  return cameraInicial(caixaDaCena(cena));
}

/** Cena + settings + câmera prontos para o banco de prova, pelo caminho da view Render. */
export function exportarCenaDoProjeto(p: Project, opcoes: OpcoesExportacao = {}): CenaExportada {
  const montada = montarCenaDoProjeto(p, {
    camera: opcoes.camera ?? cameraInicial(null),
    revision: opcoes.revision ?? 1,
    projectId: `projeto:${p.name}`,
  });
  const cena = snapshotParaOFio(cenaEnviavel(montada));
  // A caixa de enquadramento usa a cena completa: nas instâncias repetidas do fio só resta o hash.
  const camera = opcoes.camera ?? cameraDaCenaDoProjeto(p, montada);
  const comCamera: SceneSnapshot = { ...cena, camera };
  const settings = montarSettingsDoProjeto(p, opcoes.sessao ?? sessaoPadraoDoPainel());
  const resumo: ResumoDaCena = {
    entidades: comCamera.entities.length,
    materiais: comCamera.materials.length,
    luzes: comCamera.lights?.length ?? 0,
    triangulos: triangulosDaCena(comCamera),
    bytes: new TextEncoder().encode(JSON.stringify(mensagemDeCena(comCamera))).length,
  };
  return { cena: comCamera, settings, camera, resumo };
}

/** Mesma entrada do app ao abrir arquivo: `JSON.parse` + `migrateProject`. */
export function exportarProjetoDoTexto(texto: string, opcoes: OpcoesExportacao = {}): CenaExportada {
  return exportarCenaDoProjeto(migrateProject(JSON.parse(texto) as unknown), opcoes);
}

/** `scene.snapshot` pronta (o `seq` é reescrito pelo cliente da bancada). */
export function mensagemDeCena(cena: SceneSnapshot): Record<string, unknown> {
  return { t: 'scene.snapshot', seq: 0, snapshot: cena };
}

/** `render.settings.set` pronta. */
export function mensagemDeSettings(settings: RenderSettings): Record<string, unknown> {
  return { t: 'render.settings.set', seq: 0, settingsRev: 1, settings };
}

/** `camera.update` pronta (a bancada incrementa `cameraRev`). */
export function mensagemDeCamera(camera: RenderCamera): Record<string, unknown> {
  return { t: 'camera.update', seq: 0, cameraRev: 1, origin: 'hestia', camera };
}

/** Nomes dos arquivos gravados, na ordem. */
export const ARQUIVOS_EXPORTADOS = ['cena.json', 'settings.json', 'camera.json', 'resumo.json'] as const;

/**
 * Grava a exportação na pasta (criada se faltar). O `node:fs` é importado em tempo de execução:
 * este módulo também é alcançável pelo bundle da view (que nunca chama a gravação).
 */
export async function gravarExportacao(pasta: string, exportada: CenaExportada): Promise<string[]> {
  const [{ mkdir, writeFile }, { join }] = await Promise.all([import('node:fs/promises'), import('node:path')]);
  await mkdir(pasta, { recursive: true });
  const conteudo: Record<(typeof ARQUIVOS_EXPORTADOS)[number], unknown> = {
    'cena.json': mensagemDeCena(exportada.cena),
    'settings.json': mensagemDeSettings(exportada.settings),
    'camera.json': mensagemDeCamera(exportada.camera),
    'resumo.json': exportada.resumo,
  };
  const escritos: string[] = [];
  for (const nome of ARQUIVOS_EXPORTADOS) {
    const caminho = join(pasta, nome);
    await writeFile(caminho, `${JSON.stringify(conteudo[nome], null, 2)}\n`, 'utf8');
    escritos.push(caminho);
  }
  return escritos;
}
