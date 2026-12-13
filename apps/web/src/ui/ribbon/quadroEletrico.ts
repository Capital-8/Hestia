import { comandosDoQuadro, localizarParedeNoPonto, planejarQuadroNaParede } from '@hestia/engine';
import { familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Id, type ProjectStore } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { t as traduzir, useI18n } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { iniciarInsercaoBloco, type ContextoConfirmacaoBloco, type ContextoPreviaBloco, type PosePrevia } from '../viewport/inserirBloco.ts';

/*
 * Quadro de distribuição (M54): entra na parede pela MESMA inserção ao vivo do ponto elétrico (prévia com encaixe, R gira, Esc
 * cancela). Ao clicar, o motor planeja o quadro (centro na altura da nota `altura.quadroCentro`, nome QD1, QD2...) e tudo vai
 * numa transação. Número de posições: valor da instância `posicoes`, editado nas propriedades.
 */

/** Plano do quadro na parede sob o ponto: o MESMO para a prévia e para a gravação (prévia = clique). */
export function planejarQuadroDoClique(ctx: Omit<ContextoConfirmacaoBloco, 'rascunho'>, posicoes?: number): { ok: true; plano: ReturnType<typeof planejarQuadroNaParede> } | { ok: false; motivo: string } {
  const lang = useI18n.getState().lang;
  const achada = localizarParedeNoPonto(ctx.store.project, ctx.levelId, ctx.pontoNaParede ?? ctx.ponto);
  if (!achada) return { ok: false, motivo: traduzir(lang, 'm54_status_sem_parede') };
  const plano = planejarQuadroNaParede(ctx.store.project, {
    paredeId: achada.paredeId,
    posicaoAoLongo: achada.posicaoAoLongo,
    nivelId: ctx.levelId,
    lado: achada.lado,
    ...(posicoes !== undefined ? { posicoes } : {}),
  });
  if (!plano.ok || plano.quadroId === undefined) return { ok: false, motivo: plano.motivo ?? traduzir(lang, 'm54_status_nao_colocou') };
  return { ok: true, plano };
}

/** Pose final do quadro (centro na altura da nota `altura.quadroCentro`) para a prévia ao vivo. */
export function previaDoQuadroEletrico(ctx: ContextoPreviaBloco): PosePrevia | null {
  const r = planejarQuadroDoClique(ctx);
  if (!r.ok) {
    useUi.setState({ status: r.motivo });
    return null;
  }
  const q = r.plano.criar.find((c) => c.id === r.plano.quadroId);
  return q ? { x: q.x, y: q.y, z: q.z, rotation: q.rotation, ...(q.values ? { values: q.values } : {}) } : null;
}

/** Grava o quadro na parede sob o cursor. Devolve o id ou `null` (com o motivo na barra de estado). */
export function gravarQuadroEletrico(ctx: ContextoConfirmacaoBloco, posicoes?: number): Id | null {
  const lang = useI18n.getState().lang;
  const r = planejarQuadroDoClique(ctx, posicoes);
  if (!r.ok) {
    useUi.setState({ status: r.motivo });
    return null;
  }
  const plano = r.plano;
  ctx.store.transaction(traduzir(lang, 'm54_transacao'), () => {
    for (const c of comandosDoQuadro(plano)) ctx.store.exec(c);
  });
  useUi.setState((s) => ({ selection: [plano.quadroId!], selectedLevel: null, status: traduzir(lang, 'm54_colocado', { nome: plano.nome ?? '' }), previewTick: s.previewTick + 1 }));
  return plano.quadroId ?? null;
}

/** Entra na colocação ao vivo do quadro. `false` quando a família não existe. */
export function iniciarQuadroEletrico(store: ProjectStore = editor.store): boolean {
  const lang = useI18n.getState().lang;
  if (!store.project.componentFamilies?.[ID_QUADRO_ELETRICO] && !familiaDaBiblioteca(ID_QUADRO_ELETRICO)) {
    useUi.setState({ status: traduzir(lang, 'm54_familia_ausente') });
    return false;
  }
  const ok = iniciarInsercaoBloco(ID_QUADRO_ELETRICO, 'clique', store, { aoConfirmar: (ctx) => gravarQuadroEletrico(ctx), posePrevia: (ctx) => previaDoQuadroEletrico(ctx) });
  if (ok) useUi.setState({ status: traduzir(lang, 'm54_status_insercao') });
  return ok;
}
