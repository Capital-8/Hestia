/**
 * Vistas de detalhamento já salvas cuja janela ficou pequena para o desenho atual.
 */
import { sheetInnerBox, viewportAnchor, type Id, type Project, type ProjectStore, type SheetViewport } from '@hestia/model';
import { tamanhoDaVista, type Lang, type VistaDistribuivel } from '@hestia/render';
import { distribuirVistasDaPrancha, folhaDaPrancha } from './distribuicaoVistasPrancha.ts';
import { MARGEM_VISTA_MM } from './pranchaComposicao.ts';

/** Caixa de papel de uma vista (mm, y para cima). */
const caixaDaVista = (vp: Pick<SheetViewport, 'at' | 'size'>): { x: number; y: number; w: number; h: number } => ({ x: vp.at.x, y: vp.at.y, w: vp.size.w, h: vp.size.h });

const colide = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, eps = 1e-6): boolean =>
  a.x < b.x + b.w - eps && b.x < a.x + a.w - eps && a.y < b.y + b.h - eps && b.y < a.y + a.h - eps;

/**
 * Ajusta as vistas de detalhamento já salvas cuja janela ficou pequena para o conteúdo atual (o desenho é cortado):
 * cresce a caixa só o necessário em volta do ponto de ancoragem, mantendo a escala, sem tocar nas vistas que o usuário
 * dimensionou/moveu de propósito (têm âncora) nem nas travadas e sem mover as demais. Só quando duas vistas ajustadas
 * passam a colidir entre si a folha é reorganizada, mantendo as não ajustadas como obstáculos fixos. Função pura.
 */
export function atualizarVistasDetalhadasSalvas(project: Project, lang: Lang): { project: Project; atualizadas: number; folhasReorganizadas: Id[] } {
  let atualizadas = 0;
  const folhasReorganizadas: Id[] = [];
  const sheets = (project.sheets ?? []).map((sheet) => {
    const box = sheetInnerBox(sheet);
    const ajustadas = new Set<Id>();
    const viewports = sheet.viewports.map((vp) => {
      if (vp.view.kind !== 'armaduraDetail' || vp.view.desenho === undefined || vp.view.elementId === undefined) return vp;
      if (vp.anchor !== undefined || vp.locked === true) return vp;
      const base = tamanhoDaVista(project, { elementId: vp.view.elementId, desenho: vp.view.desenho }, lang);
      if (!base) return vp;
      const ancora = viewportAnchor(vp);
      const contida =
        ancora.x - base.w / 2 >= vp.at.x - 1e-6 &&
        ancora.x + base.w / 2 <= vp.at.x + vp.size.w + 1e-6 &&
        ancora.y - base.h / 2 >= vp.at.y - 1e-6 &&
        ancora.y + base.h / 2 <= vp.at.y + vp.size.h + 1e-6;
      if (contida) return vp;
      const w = Math.min(box.x1 - box.x0, Math.max(vp.size.w, base.w + 2 * MARGEM_VISTA_MM));
      const h = Math.min(box.y1 - box.y0, Math.max(vp.size.h, base.h + 2 * MARGEM_VISTA_MM));
      const desloc = vp.offset ?? { x: 0, y: 0 };
      // Cresce em volta do ponto de ancoragem (centro do desenho), sem deslocar o conteúdo nem a escala.
      const at = { x: ancora.x - desloc.x - w / 2, y: ancora.y - desloc.y - h / 2 };
      ajustadas.add(vp.id);
      atualizadas += 1;
      return { ...vp, at, size: { w, h } };
    });
    if (ajustadas.size === 0) return sheet;
    const rects = viewports.map((v) => ({ id: v.id, r: caixaDaVista(v) }));
    const colideEntreAjustadas = (): boolean => {
      for (let i = 0; i < rects.length; i++) {
        const a = rects[i]!;
        if (!ajustadas.has(a.id)) continue;
        for (let j = i + 1; j < rects.length; j++) {
          const b = rects[j]!;
          if (!ajustadas.has(b.id)) continue;
          if (colide(a.r, b.r)) return true;
        }
      }
      return false;
    };
    const ajustadaForaDaFolha = (): boolean =>
      rects.some(({ id, r }) => ajustadas.has(id) && (r.x < box.x0 - 1e-6 || r.y < box.y0 - 1e-6 || r.x + r.w > box.x1 + 1e-6 || r.y + r.h > box.y1 + 1e-6));
    if (!colideEntreAjustadas() || !ajustadaForaDaFolha()) return { ...sheet, viewports };
    // Duas vistas ajustadas colidem e a caixa sai da folha: tenta reposicionar só as ajustadas, com as demais fixas como obstáculos.
    const fixas = viewports.filter((v) => !ajustadas.has(v.id)).map(caixaDaVista);
    const flex = viewports.filter((v) => ajustadas.has(v.id));
    const vistas: VistaDistribuivel[] = flex.map((v) => ({
      id: v.id,
      tipo: 'outra',
      w: v.size.w,
      h: v.size.h,
      escala: v.scale,
      escalavel: false,
    }));
    try {
      const dist = distribuirVistasDaPrancha(vistas, folhaDaPrancha(project, sheet, fixas));
      if (dist.folhas.length === 1 && dist.folhas[0]!.vistas.length === flex.length) {
        const porId = new Map(dist.folhas[0]!.vistas.map((v) => [v.id, v]));
        const reorganizadas = viewports.map((v) => {
          const p = porId.get(v.id);
          return p ? { ...v, at: { x: p.x, y: p.y }, size: { w: p.w, h: p.h } } : v;
        });
        folhasReorganizadas.push(sheet.id);
        return { ...sheet, viewports: reorganizadas };
      }
    } catch {
      // Sem lugar na folha atual para reorganizar: fica o ajuste de caixa já calculado.
    }
    return { ...sheet, viewports };
  });
  return { project: { ...project, sheets }, atualizadas, folhasReorganizadas };
}

/** Aplica o ajuste de vistas salvas no projeto (um passo de desfazer quando há mudança). */
export function sincronizarVistasDetalhadas(store: ProjectStore, lang: Lang): { atualizadas: number; folhasReorganizadas: Id[] } {
  const antes = store.project;
  const r = atualizarVistasDetalhadasSalvas(antes, lang);
  if (r.atualizadas === 0) return { atualizadas: r.atualizadas, folhasReorganizadas: r.folhasReorganizadas };
  const commands: { type: 'updateViewport'; sheetId: Id; id: Id; patch: { at: { x: number; y: number }; size: { w: number; h: number } } }[] = [];
  for (const s of r.project.sheets ?? []) {
    const velha = antes.sheets?.find((x) => x.id === s.id);
    if (!velha) continue;
    const inner = sheetInnerBox(s);
    for (const v of s.viewports) {
      const o = velha.viewports.find((x) => x.id === v.id);
      if (!o) continue;
      if (Math.abs(o.at.x - v.at.x) < 1e-6 && Math.abs(o.at.y - v.at.y) < 1e-6 && Math.abs(o.size.w - v.size.w) < 1e-6 && Math.abs(o.size.h - v.size.h) < 1e-6) continue;
      // O comando recusa vista fora da área útil: encosta a caixa na margem mantendo o tamanho (escala).
      const at = {
        x: Math.min(Math.max(v.at.x, inner.x0), inner.x1 - v.size.w),
        y: Math.min(Math.max(v.at.y, inner.y0), inner.y1 - v.size.h),
      };
      commands.push({ type: 'updateViewport', sheetId: s.id, id: v.id, patch: { at, size: v.size } });
    }
  }
  if (commands.length > 0) store.exec({ type: 'batch', commands }, 'Ajustar vistas de detalhamento');
  return { atualizadas: r.atualizadas, folhasReorganizadas: r.folhasReorganizadas };
}
