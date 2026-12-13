import type { ReactElement } from 'react';
import { formatQuantity, levelElevation, unitsOf, type Project } from '@hestia/model';
import { useProject } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { useT } from '../editor/i18n.ts';
import { ListaSuspensa } from './kit/index.ts';

/** Níveis do projeto por elevação crescente (base antes de topo). */
function niveis(p: Project): Array<{ valor: string; rotulo: string }> {
  return [...p.levels]
    .sort((a, b) => a.elevation - b.elevation)
    .map((l) => ({ valor: l.id, rotulo: l.name }));
}

/**
 * Opções do Poço (abertura na laje/piso): nível de base e nível de topo, escolhidos em listas do kit. Ausentes, a
 * ferramenta usa o nível da face clicada e o nível seguinte; a barra mostra esses valores já resolvidos.
 */
export function AberturaOptionsBar({ tool }: { tool: 'openingShaft' }): ReactElement {
  const p = useProject();
  const o = useUi((s) => s.options);
  const levelId = useUi((s) => s.levelId);
  const { t } = useT();
  const set = (patch: Partial<typeof o>): void => useUi.setState((s) => ({ options: { ...s.options, ...patch } }));
  const lista = niveis(p);
  const base = o.shaftBaseLevelId && p.levels.some((l) => l.id === o.shaftBaseLevelId) ? o.shaftBaseLevelId : (lista.find((l) => l.valor === levelId)?.valor ?? lista[0]?.valor ?? '');
  const i = Math.max(0, lista.findIndex((l) => l.valor === base));
  const topo = o.shaftTopLevelId && p.levels.some((l) => l.id === o.shaftTopLevelId) ? o.shaftTopLevelId : (lista[i + 1]?.valor ?? base);
  const rotuloBase = t('pro_shaft_base');
  const rotuloTopo = t('pro_shaft_top');
  void tool;
  return (
    <>
      <span className="hint">{rotuloBase}</span>
      <ListaSuspensa id="opt-shaft-base" ariaLabel={rotuloBase} value={base} opcoes={lista} onChange={(v) => set({ shaftBaseLevelId: v })} />
      <span className="hint">{rotuloTopo}</span>
      <ListaSuspensa id="opt-shaft-top" ariaLabel={rotuloTopo} value={topo} opcoes={lista} onChange={(v) => set({ shaftTopLevelId: v })} />
      <span className="hint">{`${formatQuantity(unitsOf(p), 'length', levelElevation(p, base))} → ${formatQuantity(unitsOf(p), 'length', levelElevation(p, topo))}`}</span>
    </>
  );
}
