import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { viewportsForaDoSelo, type Project, type Sheet, type SheetViewport } from '@hestia/model';
import { buildSheetLayers, lazyDrawListOfLayers, type Lang, type SheetDrawList, type SheetLayers } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useSheetPartsAsync } from './sheetPartsWorker.ts';
import { useVista3dAsync } from './vista3dCliente.ts';

/**
 * Orquestra as camadas da prancha na tela: ajusta vistas fora do selo, dispara workers para plantas/cortes e vista 3D,
 * e libera no máximo uma vista não cacheada por quadro (quadro 0 desenha moldura e carimbo imediatamente).
 */
export function useSheetStageLayers(
  p: Project,
  sheetId: string,
  sheet: Sheet | undefined,
  lang: Lang,
  ativo = true,
  versao = editor.store.version,
): { sheetEfetiva: Sheet | null; layers: SheetLayers | null; list: SheetDrawList | null; pending3dIds: ReadonlySet<string> } {
  const sheetEfetiva = useMemo(() => {
    if (!sheet) return null;
    const vps = viewportsForaDoSelo(p, sheet);
    return vps === sheet.viewports ? sheet : { ...sheet, viewports: vps };
  }, [p, sheet]);

  const obterNivelResolvido = useCallback((levelId: string) => editor.resolucaoPronta(levelId), []);
  const obterSecaoPronta = useCallback((sectionId: string) => (editor.sectionFresh(sectionId) ? editor.sectionOf(sectionId) : null), []);
  const viewportsEfetivos = useMemo(() => sheetEfetiva?.viewports ?? [], [sheetEfetiva]);
  const temSecaoNaPrancha = Boolean(sheetEfetiva?.viewports.some((v) => v.view.kind === 'section'));
  const temPlantaNaPrancha = Boolean(sheetEfetiva?.viewports.some((v) => v.view.kind === 'plan'));
  const sectionTick = useUi((s) => (ativo && (temSecaoNaPrancha || temPlantaNaPrancha) ? s.previewTick : 0));
  const { resolverVista3d } = useVista3dAsync(p, versao, viewportsEfetivos, obterNivelResolvido);
  const { workerAtivo: sheetWorkerAtivo, revisao: sheetPartsRev } = useSheetPartsAsync(p, versao, sheetEfetiva, lang, obterNivelResolvido, obterSecaoPronta, sectionTick);

  const [liberarVistas, setLiberarVistas] = useState(0);
  const v3dLiberadasRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    setLiberarVistas(0);
    v3dLiberadasRef.current = new Set();
  }, [sheetId, p.elements, p.levels]);

  const resolverSecao = useCallback((sectionId: string) => {
    if (sheetWorkerAtivo) return null;
    if (editor.sectionFresh(sectionId)) return editor.sectionOf(sectionId);
    editor.sectionOf(sectionId);
    return null;
  }, [sheetWorkerAtivo]);

  const resolverNivel = useCallback((levelId: string) => {
    if (sheetWorkerAtivo) return null;
    return editor.resolucaoPronta(levelId);
  }, [sheetWorkerAtivo]);

  // Dispara a resolução de cortes/elevações no worker do editor (sem duplicar no worker de pranchas) e pré-aquece níveis se sem worker dedicado.
  useEffect(() => {
    if (!ativo || !sheetEfetiva) return;
    if (!sheetWorkerAtivo) {
      const niveisPendentes = [...new Set(
        sheetEfetiva.viewports
          .filter((v): v is typeof v & { view: { kind: 'plan'; levelId: string } } => v.view.kind === 'plan')
          .map((v) => v.view.levelId)
          .filter((id) => editor.resolucaoPronta(id) === null),
      )];
      if (niveisPendentes.length > 0) editor.fluxo.resolucao.preaquecerNiveis(niveisPendentes);
    }
    for (const v of sheetEfetiva.viewports) {
      if (v.view.kind === 'section' && !editor.sectionFresh(v.view.sectionId)) {
        editor.sectionOf(v.view.sectionId);
      }
    }
  }, [ativo, sheetWorkerAtivo, sheetEfetiva, p]);

  const resolverVista3dEscalonada = useCallback((v: SheetViewport) => {
    if (!resolverVista3d) return null;
    return resolverVista3d(v);
  }, [resolverVista3d]);

  const layers = useMemo(() => {
    if (sectionTick + sheetPartsRev < 0) return null;
    return buildSheetLayers(p, sheetId, lang, {
      ...(resolverVista3d ? { resolverVista3d: resolverVista3dEscalonada } : {}),
      resolverSecao,
      resolverNivel,
      limiteNovasVistas: liberarVistas === 0 ? 0 : 1,
    });
  }, [p, sheetId, lang, resolverVista3d, resolverVista3dEscalonada, resolverSecao, resolverNivel, sectionTick, sheetPartsRev, liberarVistas]);

  // Libera no máximo 1 vista não cacheada (ou 3D recém-chegada) por quadro: quadro 0 desenha moldura/carimbo imediatamente.
  useEffect(() => {
    if (!ativo || !sheetEfetiva || !layers) return;
    const v3dPronta = sheetEfetiva.viewports.find((vp) => vp.view.kind === '3d' && resolverVista3d?.(vp) !== null && !v3dLiberadasRef.current.has(vp.id));
    const outraPronta = layers.layers.some((ly, idx) => {
      const vp = sheetEfetiva.viewports[idx];
      if (!vp || vp.view.kind === '3d' || vp.view.kind === 'freeText' || vp.view.kind === 'freeImage') return false;
      const vazia = ly.parts.fills.length === 0 && ly.parts.paths.length === 0 && ly.parts.texts.length === 0 && !(ly.parts.images?.length);
      if (!vazia) return false;
      if (vp.view.kind === 'plan') return !sheetWorkerAtivo && editor.resolucaoPronta(vp.view.levelId) !== null;
      if (vp.view.kind === 'section') return !sheetWorkerAtivo && editor.sectionFresh(vp.view.sectionId);
      return true;
    });
    if (!outraPronta && !v3dPronta && liberarVistas > 0) return;
    if (liberarVistas === 0 && sheetEfetiva.viewports.length === 0) return;
    const id = requestAnimationFrame(() => {
      if (liberarVistas > 0 && v3dPronta && !outraPronta) v3dLiberadasRef.current.add(v3dPronta.id);
      setLiberarVistas((n) => n + 1);
    });
    return () => cancelAnimationFrame(id);
  }, [ativo, sheetEfetiva, sheetWorkerAtivo, layers, liberarVistas, resolverVista3d, sectionTick, sheetPartsRev]);

  const pending3dIds = useMemo(() => {
    const out = new Set<string>();
    if (!sheetEfetiva || !resolverVista3d) return out;
    for (const v of sheetEfetiva.viewports) {
      if (v.view.kind === '3d' && resolverVista3d(v) === null) out.add(v.id);
    }
    return out;
  }, [sheetEfetiva, resolverVista3d]);

  const list = useMemo(() => (layers ? lazyDrawListOfLayers(layers) : null), [layers]);
  return { sheetEfetiva, layers, list, pending3dIds };
}
