import { useRef, useState, type ReactElement } from 'react';
import { disciplinasDoProjeto, formatQuantity, type Discipline, type Id, type Level, type PlanView } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { pedirConfirmacao } from '../../editor/confirmacaoPrompt.ts';
import { iconeDaDisciplina } from '../../editor/iconeDaDisciplina.ts';
import { t, useT, type Lang } from '../../editor/i18n.ts';
import { criarPlantaDeDisciplina, duplicarPlanta, excluirPlanta, renomearPlanta, rotuloDaDisciplina } from '../../editor/planViewActions.ts';
import { dragView } from './arraste.ts';
import { useUi } from '../../editor/state.ts';
import type { OpenView } from '../../editor/openViews.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { planKey, viewKey } from '../../editor/viewIdentity.ts';
import { useUnits } from '../useUnits.ts';
import { disciplinaDoNivel, marcaDaDisciplina } from './navModos.ts';
import { Node, type MenuItem } from './Tree.tsx';

/**
 * Plantas de disciplina sob cada nível no navegador (decisão 0060, etapa 4.1): listagem, destaque e os menus de
 * criar/duplicar/renomear/excluir. Toda escrita passa por `planViewActions` (um passo de desfazer cada).
 */

/** Campos da vista ativa que decidem o destaque no navegador. */
export interface CamposDaVistaAtiva {
  view: string;
  planKind?: string;
  levelId: Id;
  planViewId?: Id | null;
}

/** A planta padrão do nível está ativa? Cobertura e área são outras vistas e não contam como a padrão. */
export function plantaPadraoAtiva(v: CamposDaVistaAtiva, levelId: Id): boolean {
  return v.view === 'plan' && (v.planKind ?? 'floor') === 'floor' && v.levelId === levelId && (v.planViewId ?? null) === null;
}

/** A planta de disciplina está ativa? Só na planta de piso do próprio nível. */
export function plantaDeDisciplinaAtiva(v: CamposDaVistaAtiva, plan: PlanView): boolean {
  return v.view === 'plan' && (v.planKind ?? 'floor') === 'floor' && v.levelId === plan.levelId && v.planViewId === plan.id;
}

/**
 * Menu de um nível no navegador: abrir a planta padrão, "Nova planta de disciplina" (submenu das cinco disciplinas)
 * e os níveis. A criação passa por `planViewActions`, que grava um passo de desfazer e abre a planta nova.
 */
export function menuDoNivel(levelId: Id, lang: Lang): MenuItem[] {
  return [
    { label: t(lang, 'btn_open'), run: () => activateView({ kind: 'plan', levelId }) },
    {
      label: t(lang, 'cvn_br_new_discipline_plan'),
      // Todas as disciplinas do projeto (as embutidas e as criadas no gerenciador), com o mesmo menu.
      submenu: disciplinasDoProjeto(editor.project).map(({ id: discipline }) => ({
        label: rotuloDaDisciplina(editor.project, lang, discipline),
        run: () => criarPlantaDeDisciplina(editor.store, levelId, discipline),
      })),
    },
    { label: t(lang, 'cvn_br_levels'), run: () => useUi.setState({ dialog: 'levels' }), sep: true },
    { label: t(lang, 'dsc_title'), run: () => useUi.setState({ dialog: 'disciplineConfig' }) },
  ];
}

/**
 * Exclui a planta só depois da confirmação do app (o mesmo diálogo de `pedirConfirmacao`). Devolve true quando
 * excluiu; cancelar não muda nada.
 */
export function excluirPlantaComConfirmacao(planId: Id, name: string, lang: Lang): Promise<boolean> {
  return pedirConfirmacao(t(lang, 'cvn_br_confirm_delete_discipline_plan', { name })).then((ok) => (ok ? excluirPlanta(editor.store, planId) : false));
}

/** Vista exata que a planta abre (duplo clique no navegador e item "Abrir" do menu): nível + `planViewId`, nunca só o nível. */
export function vistaDaPlantaDeDisciplina(plan: PlanView): OpenView {
  return { kind: 'plan', levelId: plan.levelId, planViewId: plan.id };
}

/**
 * Menu de uma planta de disciplina: abrir, duplicar (com e sem as anotações), renomear (o pai liga a edição no lugar)
 * e excluir com confirmação. Tudo pelas ações de `planViewActions`.
 */
export function menuDaPlantaDeDisciplina(plan: PlanView, lang: Lang, onRename: () => void): MenuItem[] {
  return [
    { label: t(lang, 'btn_open'), run: () => activateView(vistaDaPlantaDeDisciplina(plan)) },
    { label: t(lang, 'cvn_br_duplicate'), run: () => { duplicarPlanta(editor.store, plan.id); } },
    { label: t(lang, 'cvn_br_duplicate_with_annotations'), run: () => { duplicarPlanta(editor.store, plan.id, { withAnnotations: true }); } },
    { label: t(lang, 'cvn_br_rename'), run: onRename },
    { label: t(lang, 'cvn_br_delete'), run: () => { void excluirPlantaComConfirmacao(plan.id, plan.name, lang); }, danger: true, sep: true },
    { label: t(lang, 'dsc_title'), run: () => useUi.setState({ dialog: 'disciplineConfig' }) },
  ];
}

/** Grava o nome editado da planta; o comando garante o nome único no nível (sufixo numérico quando ocupado). */
export function finalizarRenomeDaPlanta(planId: Id, name: string): string | null {
  return renomearPlanta(editor.store, planId, name);
}

/** Nó de uma planta de disciplina: ativa no duplo clique, renomeia no lugar (como cortes e pontos 3D). */
export function PlantaDeDisciplinaNode({ plan }: { plan: PlanView }): ReactElement {
  const { t, lang } = useT();
  const view = useUi((s) => s.view);
  const planKind = useUi((s) => s.planKind);
  const levelId = useUi((s) => s.levelId);
  const planViewId = useUi((s) => s.planViewId);
  const active = plantaDeDisciplinaAtiva({ view, planKind, levelId, planViewId }, plan);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(plan.name);
  // Enter, Esc e a perda de foco podem disparar em sequência; só o primeiro encerra a edição.
  const editingRef = useRef(false);
  const open = (): void => activateView(vistaDaPlantaDeDisciplina(plan));
  const start = (): void => {
    editingRef.current = true;
    setDraft(plan.name);
    setEditing(true);
  };
  const finish = (save: boolean): void => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (save && draft.trim() !== plan.name) finalizarRenomeDaPlanta(plan.id, draft);
  };
  const label = editing ? (
    <input
      className="input view-rename"
      aria-label={t('cvn_br_rename_aria', { name: plan.name })}
      autoFocus
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
      }}
      onBlur={() => finish(true)}
    />
  ) : plan.name;
  return (
    <Node
      id={viewKey({ kind: 'plan', levelId: plan.levelId, planViewId: plan.id })}
      label={label}
      icon={iconeDaDisciplina(plan.discipline)}
      bold={active}
      mark={marcaDaDisciplina(editor.project, plan.discipline)}
      title={t('cvn_br_discipline_plan_title', { discipline: rotuloDaDisciplina(editor.project, lang, plan.discipline) })}
      onOpen={open}
      drag={dragView({ kind: 'plan', levelId: plan.levelId, planId: plan.id }, t('cvn_br_drag_discipline_plan', { name: plan.name }))}
      menu={menuDaPlantaDeDisciplina(plan, lang, start)}
    />
  );
}

/** Plantas adicionais agrupadas pela disciplina, na ordem em que aparecem no projeto. */
function agruparPorDisciplina(plans: readonly PlanView[]): Array<[Discipline, PlanView[]]> {
  const grupos = new Map<Discipline, PlanView[]>();
  for (const plan of plans) {
    const lista = grupos.get(plan.discipline);
    if (lista) lista.push(plan);
    else grupos.set(plan.discipline, [plan]);
  }
  return [...grupos.entries()];
}

/** Planta padrão de um nível (o nó de sempre, usado sozinho ou dentro do grupo do nível). */
export function PlantaPadraoNode({ level, plans, title: titleOverride }: { level: Level; plans: readonly PlanView[]; title?: string }): ReactElement {
  const { t, lang } = useT();
  const units = useUnits();
  const view = useUi((s) => s.view);
  const planKind = useUi((s) => s.planKind);
  const levelId = useUi((s) => s.levelId);
  const planViewId = useUi((s) => s.planViewId);
  const activeDefault = plantaPadraoAtiva({ view, planKind, levelId, planViewId }, level.id);
  const title = titleOverride ?? t('cvn_br_plan_level_title', { value: formatQuantity(units, 'length', level.elevation) });
  const openDefault = (): void => activateView({ kind: 'plan', levelId: level.id });
  return (
    <Node
      id={planKey(level.id)}
      label={plans.length ? t('cvn_br_default_plan') : level.name}
      icon="plan"
      bold={activeDefault}
      mark={marcaDaDisciplina(editor.project, disciplinaDoNivel(level))}
      title={title}
      onOpen={openDefault}
      drag={dragView({ kind: 'plan', levelId: level.id }, t('cvn_br_drag_plan', { name: level.name }))}
      menu={menuDoNivel(level.id, lang)}
    />
  );
}

/**
 * Nível na árvore de plantas de piso. Sem plantas de disciplina, é exatamente o nó de sempre (a planta padrão). Com
 * elas, o nível vira um grupo: a planta padrão e as adicionais; havendo mais de uma adicional, elas ficam agrupadas
 * pela disciplina (ícone e rótulo traduzido). `incluirPadrao` falso serve ao modo "Por disciplina", que mostra só as
 * plantas daquela disciplina; `idSufixo` evita repetir a chave do grupo quando o nível aparece em mais de um ramo.
 */
export function NivelDePlantas({ level, plans, incluirPadrao = true, idSufixo = '', abrir, contagem }: { level: Level; plans: readonly PlanView[]; incluirPadrao?: boolean; idSufixo?: string; abrir?: boolean; contagem?: number }): ReactElement | null {
  const { t, lang } = useT();
  const p = editor.project;
  const units = useUnits();
  const view = useUi((s) => s.view);
  const planKind = useUi((s) => s.planKind);
  const levelId = useUi((s) => s.levelId);
  const planViewId = useUi((s) => s.planViewId);
  const activeDefault = plantaPadraoAtiva({ view, planKind, levelId, planViewId }, level.id);
  const title = t('cvn_br_plan_level_title', { value: formatQuantity(units, 'length', level.elevation) });
  const openDefault = (): void => activateView({ kind: 'plan', levelId: level.id });
  const padrao = <PlantaPadraoNode level={level} plans={plans} title={title} />;
  if (plans.length === 0) return incluirPadrao ? padrao : null;
  const ativa = (incluirPadrao && activeDefault) || plans.some((plan) => plantaDeDisciplinaAtiva({ view, planKind, levelId, planViewId }, plan));
  return (
    <Node
      id={`g:nivel:${level.id}${idSufixo}`}
      label={contagem === undefined ? level.name : `${level.name} (${contagem})`}
      icon="plan"
      group
      open={abrir ?? ativa}
      bold={incluirPadrao && activeDefault}
      title={title}
      onOpen={openDefault}
      menu={menuDoNivel(level.id, lang)}
    >
      {incluirPadrao ? padrao : null}
      {plans.length === 1 ? (
        <PlantaDeDisciplinaNode plan={plans[0]!} />
      ) : (
        agruparPorDisciplina(plans).map(([discipline, lista]) => (
          <Node key={discipline} id={`g:disc:${level.id}${idSufixo}:${discipline}`} label={rotuloDaDisciplina(p, lang, discipline) || `Disciplina ${discipline}`} icon={iconeDaDisciplina(discipline)} group open={abrir ?? true}>
            {lista.map((plan) => <PlantaDeDisciplinaNode key={plan.id} plan={plan} />)}
          </Node>
        ))
      )}
    </Node>
  );
}
