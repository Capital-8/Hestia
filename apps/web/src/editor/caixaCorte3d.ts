import * as THREE from 'three';
import { create } from 'zustand';
import { caixaCorteValida, caixaQueEnvolve, type CaixaCorte, type Id, type Project } from '@hestia/model';
import { CaixaNaCena, limitesDoModelo, pontosDosElementos, type ModelScene } from '@hestia/render';
import { editor } from './controller.ts';
import { editView3dAtual } from './graphicsActions.ts';
import { useUi } from './state.ts';
import { lerCena3D } from './vista3dAoVivo.ts';
import { view3dSettingsOf } from './vista3dSalva.ts';

/** Caixa de corte no app: o que está em uso em cada vista 3D (a gravada ou a que se arrasta) e as ações do painel. */

/** Folga (m) ao envolver o modelo e ao ajustar à seleção. */
const FOLGA_MODELO = 0.3;
const FOLGA_SELECAO = 0.2;

interface EstadoDaCaixa {
  /** Com a caixa selecionada aparecem as alças. */
  selecionada: boolean;
  /** Arrasto em curso: nada é gravado até soltar. `face` (0..5) ou null no giro. */
  arrasto: { viewId: Id | null; caixa: CaixaCorte; face: number | null } | null;
}

export const useCaixaCorte = create<EstadoDaCaixa>(() => ({ selecionada: false, arrasto: null }));

/** A caixa gravada na vista (ligada ou não). */
export function caixaGravada(p: Project, viewId: Id | null): CaixaCorte | null {
  const c = view3dSettingsOf(p, viewId).caixaCorte;
  return caixaCorteValida(c) ? c : null;
}

/** A caixa que vale agora na tela; null = sem corte. */
export function caixaEmUso(p: Project, viewId: Id | null): CaixaCorte | null {
  const a = useCaixaCorte.getState().arrasto;
  if (a && a.viewId === viewId) return a.caixa;
  const c = caixaGravada(p, viewId);
  return c?.ativa ? c : null;
}

/** Grava a caixa na vista (um passo de desfazer). */
export function gravarCaixa(viewId: Id | null, caixa: CaixaCorte): string | null {
  return editView3dAtual(editor.store, viewId, { caixaCorte: caixa }).error;
}

export function arrastarCaixa(viewId: Id | null, caixa: CaixaCorte, face: number | null): void {
  useCaixaCorte.setState({ arrasto: { viewId, caixa, face } });
  useUi.setState((u) => ({ previewTick: u.previewTick + 1 }));
}

export function soltarCaixa(): void {
  const a = useCaixaCorte.getState().arrasto;
  if (!a) return;
  gravarCaixa(a.viewId, a.caixa);
  useCaixaCorte.setState({ arrasto: null });
  useUi.setState((u) => ({ previewTick: u.previewTick + 1 }));
}

/** Caixa em volta do modelo visível da vista 3D aberta. */
export function caixaDoModelo(giro = 0): CaixaCorte | null {
  const cena = lerCena3D();
  if (!cena) return null;
  const { min, max } = limitesDoModelo(cena.scene);
  const cantos = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: i & 1 ? max.x : min.x, y: i & 2 ? max.y : min.y, z: i & 4 ? max.z : min.z }));
  return cantos.every((c) => Number.isFinite(c.x + c.y + c.z)) ? caixaQueEnvolve(cantos, giro, FOLGA_MODELO) : null;
}

/** Liga (voltando à última posição, ou envolvendo o modelo) ou desliga a caixa da vista. */
export function ligarCaixa(viewId: Id | null, ligar: boolean): string | null {
  const antes = caixaGravada(editor.project, viewId);
  const caixa = antes ? { ...antes, ativa: ligar } : ligar ? caixaDoModelo() : null;
  useCaixaCorte.setState({ selecionada: ligar && caixa !== null, arrasto: null });
  return caixa ? gravarCaixa(viewId, caixa) : null;
}

/** Leva a caixa ao redor dos elementos selecionados, mantendo o giro. */
export function ajustarCaixaASelecao(viewId: Id | null, ids: readonly Id[]): string | null {
  const cena = lerCena3D();
  const atual = caixaGravada(editor.project, viewId);
  if (!cena || !atual || ids.length === 0) return null;
  const caixa = caixaQueEnvolve(pontosDosElementos(cena.scene, new Set(ids)), atual.giro, FOLGA_SELECAO);
  return caixa ? gravarCaixa(viewId, caixa) : null;
}

const porCena = new WeakMap<ModelScene, { cena: CaixaNaCena; sombraPendente: boolean }>();

/** Aplica a caixa da vista no quadro 3D que vai ser desenhado (ou a retira). Chamado pelo canvas. */
export function quadroDaCaixa(m: ModelScene, renderer: { localClippingEnabled: boolean }, p: Project, viewId: Id | null): void {
  const caixa = caixaEmUso(p, viewId);
  let alvo = porCena.get(m);
  if (!caixa) {
    if (alvo?.cena.remover()) m.sombra.marcar();
    return;
  }
  if (!alvo) porCena.set(m, (alvo = { cena: new CaixaNaCena(m.scene as THREE.Scene), sombraPendente: false }));
  const estilo = view3dSettingsOf(p, viewId).style;
  const a = useCaixaCorte.getState().arrasto;
  const mudou = alvo.cena.sincronizar(renderer, p, caixa, {
    preencher: estilo !== 'wireframe',
    papel: estilo === 'hiddenLine' ? '#ffffff' : null,
    arrastando: a ? (a.face ?? -1) : null,
  });
  // A sombra só é refeita com a caixa parada: o mapa é o passo caro.
  alvo.sombraPendente ||= mudou;
  if (alvo.sombraPendente && !a) {
    alvo.sombraPendente = false;
    m.sombra.marcar();
  }
}
