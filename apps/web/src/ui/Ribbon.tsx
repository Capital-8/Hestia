import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { isSlab, type Opening, type Project } from '@hestia/model';
import { openingHasHinge, temVigasNoNivel } from '@hestia/tools';
import { editor } from '../editor/controller.ts';
import { t, useI18n, type Lang } from '../editor/i18n.ts';
import { perimeterActions, usePerimeter } from '../editor/perimeter.ts';
import { useUi, setRibbonMin } from '../editor/state.ts';
import { Icon } from './Icon.tsx';
import { t as tRibbon, txt, type RibbonPanel, type RibbonTab, type RibbonTabId } from './ribbon/model.ts';
import { PanelView } from './ribbon/parts.tsx';
import { FaixaEmBreve, rotuloDaAba } from './ribbon/abaEmBreve.tsx';
import { FitRow, type FitItem } from './ribbon/FitRow.tsx';
import { prioridadeDaAba } from './ribbon/fitCount.ts';
import { contextTab, pasteLevelsTab, perimeterTab } from './ribbon/context.ts';
import { RenderBlockedPanel, RenderRibbonPanels, renderRibbonTab } from './ribbon/renderTab.tsx';
import { ConfirmCancelPanel } from './ribbon/ConfirmCancelPanel.tsx';
import { DrawGalleryPanel, isGalleryDrawTool } from './ribbon/DrawGalleryPanel.tsx';
import { P_PROPS } from './ribbon/panelsShared.ts';
import { TABS } from './ribbon/tabs.ts';
import { usePluginRibbonPanels, suplementosTab } from './ribbon/pluginRibbon.ts';
import { useRibbonCtx } from './ribbon/useCtx.ts';
import { prioridadeDoPainel } from './ribbon/panelPriority.ts';
import { WallDrawPanel } from './WallDrawPanel.tsx';
import { PerimeterRibbonPanels } from './perimeter/PerimeterRibbonPanels.tsx';
import { FaceStudioRibbonPanels } from './faceStudio/FaceStudioRibbonPanels.tsx';
import './perimeter/perimeter.css';
import { renderHabilitado } from '../editor/recursos.ts';

/** Aba fixa pelo id; na Suplementos acrescenta os painéis dos suplementos ativos. */
function fixedTab(id: RibbonTabId, pluginPanels: RibbonPanel[]): RibbonTab | undefined {
  const tb = TABS.find((x) => x.id === id);
  return tb && tb.id === 'suplementos' ? suplementosTab(tb, pluginPanels) : tb;
}

/**
 * Painel extra da aba contextual de Portas/Janelas: inverte a dobradiça e o sentido da instância selecionada e liga as
 * etiquetas das esquadrias na planta. Usa os mesmos comandos da paleta de propriedades (`updateElements`/`setSettings`).
 * Botões só de ícone (o rótulo fica no tooltip e no aria-label), em coluna.
 */
function OpeningActions({ opening, p, lang }: { opening: Opening; p: Project; lang: Lang }): ReactElement {
  const type = p.openingTypes[opening.typeId];
  const hinge = !!type && openingHasHinge(type);
  const tags = p.settings.showOpeningTags === true;
  const set = (patch: Partial<Opening>): void => editor.store.exec({ type: 'updateElements', ids: [opening.id], patch });
  return (
    <div className="rb-panel" role="group" aria-label={t(lang, 'shr_open_panel')}>
      <div className="rb-cols">
        <div className="rb-stack">
          <button className="rb-btn rb-small rb-iconly" title={t(lang, 'shr_open_flip_facing')} aria-label={t(lang, 'shr_open_flip_facing_aria')} onClick={() => set({ flipFacing: !opening.flipFacing })}>
            <Icon name="rehost" size={16} />
          </button>
          <button className="rb-btn rb-small rb-iconly" title={t(lang, 'shr_open_flip_hand')} aria-label={t(lang, 'shr_open_flip_hand_aria')} disabled={!hinge} onClick={() => set({ flipHand: !opening.flipHand })}>
            <Icon name="door" size={16} />
          </button>
          <button className={`rb-btn rb-small rb-iconly${tags ? ' on' : ''}`} title={t(lang, 'shr_open_tags')} aria-label={t(lang, 'shr_open_tags')} aria-pressed={tags} onClick={() => editor.store.exec({ type: 'setSettings', patch: { showOpeningTags: !tags } })}>
            <Icon name="tag" size={16} />
          </button>
        </div>
      </div>
      <div className="rb-title">{t(lang, 'shr_open_panel')}</div>
    </div>
  );
}

/** Conteúdo do botão "mais" dos painéis: ícone de painéis e seta. */
const PANELS_MORE = (
  <>
    <Icon name="layers" size={14} />
    <span className="fit-arrow" aria-hidden="true">▾</span>
  </>
);

/**
 * Faixa de ferramentas no padrão Revit: aba Arquivo, 14 abas na ordem do Revit e, depois de Modificar, a aba contextual
 * verde. Todo o conteúdo vem dos dados de `ribbon/` (abas → painéis → itens); aqui só se escolhe a aba e se desenha.
 * O que não cabe na largura recolhe: abas excedentes vão para "»" e painéis para o botão suspenso (ver `FitRow`).
 * Com o modo de perímetro aberto, a aba contextual é a dele (Modo e Desenhar no lugar do slot `perimetro`).
 */
export function Ribbon(): ReactElement {
  const lang = useI18n((s) => s.lang);
  const ctx = useRibbonCtx();
  const ribbon = useUi((st) => st.ribbon);
  const ribbonBack = useUi((st) => st.ribbonBack);
  const ribbonMin = useUi((st) => st.ribbonMin);
  const perim = usePerimeter();
  const pastePreview = useUi((st) => st.pastePreview);
  // SUPLEMENTOS: painéis contribuídos pelos manifestos, sempre na aba Suplementos.
  const pluginPanels = usePluginRibbonPanels();
  // A prévia do Colar alinhado manda na aba contextual: vale mais que o perímetro e que a seleção.
  const pasteTab = useMemo(() => (pastePreview ? pasteLevelsTab(pastePreview) : null), [pastePreview]);
  const pTab = useMemo(() => (pasteTab ? null : perim.active ? perimeterTab(perim.target, perim.editing) : null), [pasteTab, perim.active, perim.target, perim.editing]);
  // View Render: a faixa contextual é dela e nenhuma ferramenta de modelagem entra (UI §3.2/U1).
  const renderTab = useMemo(() => (ctx.view === 'render' && renderHabilitado() ? renderRibbonTab(lang) : null), [ctx.view, lang]);
  const faceTab = useMemo(
    () => (pasteTab || pTab || renderTab || ctx.view !== 'face' ? null : { key: 'faceStudio', label: tRibbon('Modificar | Estúdio da Face', 'Modify | Face Studio') }),
    [pasteTab, pTab, renderTab, ctx.view],
  );
  const ctxTab = useMemo(() => (pasteTab || pTab || renderTab || faceTab ? null : contextTab(ctx.tool, ctx.selection, ctx.p)), [pasteTab, pTab, renderTab, faceTab, ctx.tool, ctx.selection, ctx.p]);
  const key = renderTab?.key ?? pasteTab?.key ?? pTab?.key ?? faceTab?.key ?? ctxTab?.key ?? null;
  const ctxLabel = renderTab?.tab.label ?? pasteTab?.tab.label ?? pTab?.label ?? faceTab?.label ?? ctxTab?.tab.label;

  // A aba contextual é selecionada sozinha quando nasce (ou quando o assunto muda) e, ao sumir, devolve a aba de antes.
  // `chaveTratada` é a última chave que o efeito já aplicou ao estado: enquanto a chave nova não foi aplicada, o
  // desenho já mostra a aba contextual (derivada na renderização), sem esperar um 2º commit só para trocar de aba.
  const chaveTratada = useRef<string | null>(null);
  useEffect(() => {
    chaveTratada.current = key;
    const s = useUi.getState();
    if (key && s.ribbon !== 'ctx') useUi.setState({ ribbonBack: s.ribbon, ribbon: 'ctx' });
    else if (!key && s.ribbon === 'ctx') useUi.setState({ ribbon: s.ribbonBack });
  }, [key]);

  const trocaPendente = !!key && key !== chaveTratada.current && ribbon !== 'ctx';
  const activeId: RibbonTabId = ribbon === 'ctx' && !key ? ribbonBack : trocaPendente ? 'ctx' : ribbon;
  const active: RibbonTab | undefined = activeId === 'ctx' ? (renderTab?.tab ?? pasteTab?.tab ?? ctxTab?.tab) : fixedTab(activeId, pluginPanels);
  // Escolher uma aba com a faixa recolhida abre o corpo (como no Revit): o toque na aba também revela os painéis.
  const select = (id: RibbonTabId): void => {
    useUi.setState({ ribbon: id });
    if (ribbonMin) setRibbonMin(false);
  };

  const panelItems = (): FitItem[] => {
    if (renderTab) {
      return activeId === 'ctx'
        ? [{ key: 'render', priority: 2, node: <RenderRibbonPanels /> }]
        : [{ key: 'render-bloqueado', priority: 2, node: <RenderBlockedPanel onBack={() => select('ctx')} /> }];
    }
    if (activeId === 'ctx' && pasteTab && pastePreview) {
      const niveis = ctx.p.levels.filter((l) => pastePreview.levelIds.includes(l.id)).map((l) => l.name);
      const items: FitItem[] = pasteTab.tab.panels.map((panel) => ({ key: panel.id, priority: prioridadeDoPainel(panel.id, panel.items), node: <PanelView panel={panel} ctx={ctx} lang={lang} />, menu: <PanelView panel={panel} ctx={ctx} lang={lang} titleFirst /> }));
      // V verde confirma (um único desfazer); X vermelho cancela e volta à vista de origem.
      items.push({
        key: 'colar-alinhado',
        priority: 2,
        node: (
          <ConfirmCancelPanel
            preview={pastePreview}
            levelNames={niveis}
            lang={lang}
            onConfirm={() => { editor.confirmPasteLevels(); }}
            onCancel={() => { editor.cancelPasteLevels(); }}
          />
        ),
      });
      return items;
    }
    if (activeId === 'ctx' && faceTab) {
      return [
        { key: P_PROPS.id, priority: 1, node: <PanelView panel={P_PROPS} ctx={ctx} lang={lang} /> },
        { key: 'face-studio', priority: 2, node: <FaceStudioRibbonPanels /> },
      ];
    }
    if (activeId !== 'ctx' || !pTab) {
      const items: FitItem[] = active?.panels.map((panel) => ({
        key: panel.id,
        priority: prioridadeDoPainel(panel.id, panel.items),
        node: activeId === 'ctx' && panel.id === 'desenhar' && isGalleryDrawTool(ctx.tool)
          ? <DrawGalleryPanel tool={ctx.tool} />
          : <PanelView panel={panel} ctx={ctx} lang={lang} />,
        // Recolhido, o grupo vira um botão só no "Mais painéis"; dentro dele o nome do grupo vem primeiro.
        menu: <PanelView panel={panel} ctx={ctx} lang={lang} titleFirst />,
      })) ?? [];
      // Com uma porta/janela selecionada, a aba contextual ganha os controles de inversão e o alternador de etiquetas.
      const only = activeId === 'ctx' && ctx.selection.length === 1 ? ctx.p.elements[ctx.selection[0]!] : undefined;
      if (only && (only.kind === 'door' || only.kind === 'window')) items.push({ key: 'abertura', priority: 2, node: <OpeningActions opening={only} p={ctx.p} lang={lang} /> });
      // Laje(s) selecionada(s): botão próprio para dividir o contorno pelas vigas do nível (um passo de desfazer).
      const idsLajes = activeId === 'ctx' ? ctx.selection.filter((id) => isSlab(ctx.p.elements[id])) : [];
      if (idsLajes.length > 0 && idsLajes.length === ctx.selection.length) {
        items.push({
          key: 'dividir-laje-vigas',
          priority: 2,
          node: (
            <div className="rb-panel" role="group" aria-label={t(lang, 'prd_pgrp_slab_beams')}>
              <div className="rb-cols">
                <button
                  type="button"
                  id="ribbon-split-slab-beams"
                  className="rb-btn rb-small"
                  title={t(lang, 'prd_btn_split_slab_beams')}
                  onClick={() => {
                    const p0 = editor.project;
                    const alvos = idsLajes.filter((id) => {
                      const e = p0.elements[id];
                      return !!e && isSlab(e) && temVigasNoNivel(p0, e.levelId);
                    });
                    if (alvos.length === 0) return;
                    editor.store.transaction(t(lang, 'prd_undo_split_slab_beams'), () => {
                      for (const id of alvos) editor.store.exec({ type: 'splitSlabByBeams', id });
                    });
                  }}
                >
                  <span className="rb-lbl">{t(lang, 'prd_btn_split_slab_beams')}</span>
                </button>
              </div>
              <div className="rb-title">{t(lang, 'prd_pgrp_slab_beams')}</div>
            </div>
          ),
        });
      }
      // Parede: a galeria "Desenhar" é a do modo de perímetro, ligada à opção wallShape.
      if (activeId === 'ctx' && ctx.tool === 'wall' && ctxTab?.key === 'tool:wall') {
        items.push({ key: 'desenhar', priority: 2, node: <WallDrawPanel options={ctx.options} onPatch={(patch) => useUi.setState((s) => ({ options: { ...s.options, ...patch } }))} /> });
      }
      // Linha de detalhe: a aba contextual não tem painel `desenhar` próprio; a galeria entra como a da Parede.
      // Topografia e Editar terreno (curvas de nível): a mesma galeria, com a spline; o painel some fora do modo de curvas.
      if (activeId === 'ctx' && isGalleryDrawTool(ctx.tool) && ctxTab?.key === `tool:${ctx.tool}` && !items.some((i) => i.key === 'desenhar')) {
        items.push({ key: 'desenhar', priority: 2, node: <DrawGalleryPanel tool={ctx.tool} /> });
      }
      return items;
    }
    return pTab.slots.map((slot) => slot.kind === 'panel'
      ? { key: slot.panel.id, priority: prioridadeDoPainel(slot.panel.id, slot.panel.items), node: <PanelView panel={slot.panel} ctx={ctx} lang={lang} /> }
      : {
        key: 'perimetro',
        priority: 2,
        node: (
          <PerimeterRibbonPanels
            target={perim.target}
            result={perim.result}
            lineKind={perim.lineKind}
            shape={perim.shape}
            modify={perim.modify}
            onLineKind={perimeterActions.setLineKind}
            onShape={perimeterActions.setShape}
            onFinish={perimeterActions.finish}
            onCancel={perimeterActions.cancel}
          />
        ),
      });
  };

  const tabItems: FitItem[] = TABS.map((tb) => {
    const { dica, conteudo } = rotuloDaAba(tb, lang);
    return {
      key: tb.id,
      node: <button className={`rtab${activeId === tb.id ? ' on' : ''}`} title={dica} onClick={() => select(tb.id)}>{conteudo}</button>,
      menu: <button className={`fit-tab${activeId === tb.id ? ' on' : ''}`} title={dica} onClick={() => select(tb.id)}>{conteudo}</button>,
      active: activeId === tb.id,
      // Modificar, Suplementos e a aba aberta ficam na linha; as demais saem para o "»" na ordem de sempre.
      priority: prioridadeDaAba(tb.id, activeId),
    };
  });

  return (
    <>
      <nav className="ribbon-tabs" aria-label={t(lang, 'shr_tabs_aria')}>
        <button className="rtab file" onClick={() => useUi.setState({ fileMenu: true })} aria-haspopup="dialog">
          {t(lang, 'shr_file_tab')}
        </button>
        <FitRow
          className="rtabs-fit"
          ariaLabel={t(lang, 'shr_tabs')}
          items={tabItems}
          moreLabel={t(lang, 'shr_more_tabs')}
          moreContent="»"
          popClass="tabs"
        />
        {ctxLabel && (
          <button className={`rtab contextual${activeId === 'ctx' ? ' on' : ''}`} onClick={() => select('ctx')}>
            {txt(ctxLabel, lang)}
          </button>
        )}
        <button
          className={`rtab-min${ribbonMin ? ' min' : ''}`}
          onClick={() => setRibbonMin(!ribbonMin)}
          title={t(lang, ribbonMin ? 'shr_expand_ribbon' : 'shr_minimize_ribbon')}
          aria-label={t(lang, ribbonMin ? 'shr_expand_ribbon' : 'shr_minimize_ribbon')}
          aria-expanded={!ribbonMin}
        >
          {ribbonMin ? '▴' : '▾'}
        </button>
      </nav>
      {ribbonMin ? <div className="ribbon min" aria-hidden="true" /> : active?.emBreve ? (
        <FaixaEmBreve lang={lang} />
      ) : (
        <FitRow
          className={`ribbon${activeId === 'ctx' ? ' ctx' : ''}`}
          role="toolbar"
          ariaLabel={t(lang, 'shr_toolbar_aria')}
          items={panelItems()}
          moreLabel={t(lang, 'shr_more_panels')}
          moreContent={PANELS_MORE}
          popClass="panels"
        />
      )}
    </>
  );
}
