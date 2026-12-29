/**
 * Nós do navegador para o que vai em prancha e não tem vista própria para abrir: quadros, legendas, esquemas e detalhes.
 * A lista é a mesma da janela "Inserir vistas" (`gruposDeVistas`), calculada só quando o grupo está aberto.
 */
import { useMemo, type ReactElement } from 'react';
import { isComponent, type Project } from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT, type Lang } from '../../editor/i18n.ts';
import { gruposDeVistas, type FonteVista, type TipoFonteVista } from '../../editor/sheetInsertSources.ts';
import { dragView } from './arraste.ts';
import { Node } from './Tree.tsx';

export function useFontesDaPrancha(): { fontes: Map<string, FonteVista>; grupos: ReturnType<typeof gruposDeVistas> } {
  const p = useProject();
  const { lang } = useT();
  return useMemo(() => {
    const grupos = gruposDeVistas(p, lang);
    return { grupos, fontes: new Map(grupos.flatMap((g) => g.fontes.map((f) => [f.key, f] as const))) };
  }, [p, lang]);
}

/** Um item que só se arrasta para a folha. */
export function NoFonte({ fonte, icon = 'schedule' }: { fonte: FonteVista; icon?: string }): ReactElement {
  const { t } = useT();
  return <Node id={`fonte:${fonte.key}`} label={fonte.label} icon={icon} title={t('cvn_br_drag_hint')} drag={dragView(fonte.view, fonte.label)} />;
}

/** Detalhes de família das instâncias do projeto: um por família e detalhe. */
function detalhesDeFamilia(p: Project, lang: Lang): FonteVista[] {
  const vistos = new Map<string, FonteVista>();
  for (const e of Object.values(p.elements)) {
    if (!e || !isComponent(e)) continue;
    const familia = p.componentFamilies?.[e.familyId];
    for (const d of familia?.detalhes ?? []) {
      const key = `familia:${e.familyId}:${d.id}`;
      if (!vistos.has(key)) vistos.set(key, { key, label: `${familia!.nome} · ${d.nome}`, view: { kind: 'familyDetail', componentId: e.id, detailId: d.id } });
    }
  }
  return [...vistos.values()].sort((a, b) => a.label.localeCompare(b.label, lang));
}

const GRUPOS_SEM_VISTA: readonly TipoFonteVista[] = ['esquemaQuadro', 'preventivoPlano', 'preventivoDetalhe'];

function Esquemas(): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const { grupos } = useFontesDaPrancha();
  const familias = useMemo(() => detalhesDeFamilia(p, lang), [p, lang]);
  const meus = grupos.filter((g) => GRUPOS_SEM_VISTA.includes(g.tipo));
  return (
    <>
      {meus.map((g) => (
        <Node key={g.tipo} id={`g:prancha:${g.tipo}`} label={g.titulo} icon="detail" group>
          {g.fontes.map((f) => <NoFonte key={f.key} fonte={f} icon="detail" />)}
        </Node>
      ))}
      {familias.length > 0 ? (
        <Node id="g:prancha:familias" label={t('cvn_br_family_details')} icon="detail" group>
          {familias.map((f) => <NoFonte key={f.key} fonte={f} icon="detail" />)}
        </Node>
      ) : null}
    </>
  );
}

export function EsquemasEDetalhesTree(): ReactElement {
  const { t } = useT();
  return (
    <Node id="g:prancha" label={t('cvn_br_sheet_items')} icon="detail" group>
      <Esquemas />
    </Node>
  );
}
