import { useEffect, useRef } from 'react';
import { planOf, type CollabPresence, type Discipline, type Id, type Project } from '@hestia/model';
import { editor, useProjectVersion } from '../editor/controller.ts';
import { useUi, type ViewKind } from '../editor/state.ts';
import { planViewIdDe } from '../editor/viewIdentity.ts';
import { view3dSettingsOf } from '../editor/vista3dSalva.ts';
import { activateView } from '../editor/viewTabActions.ts';
import { collabManager, useCollab } from './session.ts';
import { parseCollabUrlParams } from './tokens.ts';

/** Disciplina publicada na presença: a da vista ativa (decisão 0063), nunca um valor pessoal de sessão. */
export function disciplinaDaVistaPublicada(p: Project, s: { view: ViewKind; levelId: Id; planKind?: string; planViewId?: Id | null; sectionId: Id | null; view3dViewId?: Id | null }): Discipline | undefined {
  if (s.view === 'plan' && (s.planKind ?? 'floor') === 'floor') return planOf(p, s.levelId, planViewIdDe(s)).discipline;
  if (s.view === 'section' && s.sectionId) return p.views.find((v) => v.id === s.sectionId)?.discipline;
  if (s.view === '3d') return view3dSettingsOf(p, s.view3dViewId).discipline;
  return undefined;
}

/**
 * Presença publicada aos demais colaboradores: a disciplina é a da vista ativa (decisão 0063). O campo `minhaDisciplina` fica só para
 * chamadores antigos e é ignorado.
 */
export function presencaParaPublicar(input: {
  view: ViewKind;
  levelId: Id;
  sectionId: Id | null;
  sheetId: Id | null;
  selection: Id[];
  discipline?: Discipline | null;
  /** @deprecated decisão 0063: ignorado. */
  minhaDisciplina?: Discipline | null;
}): Omit<CollabPresence, 'updatedAt'> {
  const { view, levelId, sectionId, sheetId, selection, discipline } = input;
  // Render não é vista colaborativa (UI §4): publica a planta como fallback, sem inventar uma quarta vista.
  const viewPublicada = view === 'render' || view === 'detalhe' ? 'plan' : view;
  return { view: viewPublicada, levelId, sectionId, sheetId, selection, discipline: discipline ?? undefined };
}

/**
 * Conecta o `collabManager` ao `editor.store`, processa convite na URL (`?collab=...&token=...`)
 * e publica mudanças de vista/seleção aos demais colaboradores.
 */
const SEM_SELECAO: Id[] = [];

export function useCollabIntegration(view: ViewKind, levelId: Id, sectionId: Id | null): void {
  const collabMode = useCollab((s) => s.mode);
  const pendingCount = useCollab((s) => s.pendingRequests.length);
  const pendingFirstName = useCollab((s) => s.pendingRequests[0]?.name ?? '');
  const prevPendingRef = useRef(0);
  const sheetId = useUi((s) => s.sheetId);
  // Só assina a seleção com a colaboração ligada: assinar sempre redesenhava o App inteiro a cada clique na planta.
  const selection = useUi((s) => (collabMode === 'off' ? SEM_SELECAO : s.selection));
  const planKind = useUi((s) => s.planKind);
  const planViewId = useUi((s) => s.planViewId);
  const view3dViewId = useUi((s) => s.view3dViewId);
  // A versão só garante o novo render quando a disciplina da vista muda no projeto; a presença republica quando o valor muda.
  useProjectVersion();
  const disciplinaPublicada = disciplinaDaVistaPublicada(editor.project, {
    view,
    levelId,
    planKind,
    planViewId,
    sectionId,
    view3dViewId,
  });

  useEffect(() => {
    const detach = collabManager.attachStore(editor.store, {
      getProjectName: () => editor.project.name || editor.fileName,
      onLoadProject: (p) => {
        editor.load(p, `${p.name || 'colaborativo'}.hestia.json`);
        useUi.setState({ tela: 'editor' });
      },
      onStatus: (msg) => useUi.setState({ status: msg }),
      onFollowView: (p) => {
        if (p.view === 'plan') activateView({ kind: 'plan', levelId: p.levelId, planKind: 'floor' });
        else if (p.view === '3d') activateView({ kind: '3d' });
        else if (p.view === 'section' && p.sectionId) activateView({ kind: 'section', viewId: p.sectionId });
        else if (p.view === 'sheet' && p.sheetId) activateView({ kind: 'sheet', sheetId: p.sheetId });
      },
    });
    const invite = typeof window !== 'undefined' ? parseCollabUrlParams(window.location.search) : null;
    if (invite) {
      useUi.setState({ tela: 'editor' });
      void collabManager.joinSession({ roomId: invite.roomId, token: invite.token, wsEndpoint: invite.wsUrl }).then((ok) => {
        if (!ok) useUi.setState({ dialog: 'collab', dialogArg: 'join' });
      });
    }
    return detach;
  }, []);

  useEffect(() => {
    const prev = prevPendingRef.current;
    prevPendingRef.current = pendingCount;
    if (collabMode !== 'host') return;
    if (prev === 0 && pendingCount > 0) {
      const msg = pendingFirstName
        ? `${pendingFirstName} solicitando entrada (${pendingCount})`
        : `${pendingCount} solicitação(ões) de entrada pendente(s)`;
      useUi.setState((s) => ({
        status: msg,
        ...(s.dialog === null || s.dialog === 'collab' ? { dialog: 'collab', dialogArg: 'peers' } : {}),
      }));
    }
  }, [collabMode, pendingCount, pendingFirstName]);

  useEffect(() => {
    if (collabMode === 'off') return;
    collabManager.publishPresence(
      presencaParaPublicar({
        view,
        levelId,
        sectionId,
        sheetId,
        selection,
        discipline: disciplinaPublicada,
      }),
    );
  }, [collabMode, view, levelId, sectionId, sheetId, selection, disciplinaPublicada]);
}
