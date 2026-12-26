import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, projectSheets, viewportAnchor, type Project, type SheetViewport } from '@hestia/model';
import { buildSheetDrawList, detalharEscada, larguraTextoMm } from '@hestia/render';
import { atualizarVistasDetalhadasSalvas } from './pranchaComposicao.ts';

const estruturais = (p: Project) => projectSheets(p).filter((s) => /^E-/.test(s.number));

function foraDaJanela(p: Project): string[] {
  const out: string[] = [];
  for (const s of estruturais(p)) {
    const dl = buildSheetDrawList(p, s.id, 'pt')!;
    for (let i = 0; i < s.viewports.length; i++) {
      const vp = s.viewports[i]!;
      if (vp.view.kind !== 'armaduraDetail') continue;
      const g = dl.groups[i]!;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const add = (x: number, y: number): void => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
      for (const pa of g.paths) for (const q of pa.pts) add(q.x, q.y);
      for (const f of g.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) add(q.x, q.y);
      for (const t of g.texts) {
        const w = larguraTextoMm(t.text, t.sizeMm);
        const h = t.sizeMm * 0.8 * Math.max(1, t.text.split('\n').length);
        if (Math.abs((t.rotation ?? 0) - 90) < 1e-6) { add(t.at.x - h / 2, t.at.y - w / 2); add(t.at.x + h / 2, t.at.y + w / 2); }
        else { const ax = t.center ? t.at.x - w / 2 : t.at.x; add(ax, t.at.y); add(ax + w, t.at.y + h); }
      }
      if (x0 < vp.at.x - 0.05 || x1 > vp.at.x + vp.size.w + 0.05 || y0 < vp.at.y - 0.05 || y1 > vp.at.y + vp.size.h + 0.05) {
        out.push(`${s.number} ${vp.id} ${vp.view.elementId}:${vp.view.desenho}`);
      }
    }
  }
  return out;
}

const cabeca = (vp: SheetViewport): SheetViewport => ({ ...vp });
const igualCaixa = (a: SheetViewport, b: SheetViewport): boolean =>
  Math.abs(a.at.x - b.at.x) < 1e-9 && Math.abs(a.at.y - b.at.y) < 1e-9 && Math.abs(a.size.w - b.size.w) < 1e-9 && Math.abs(a.size.h - b.size.h) < 1e-9;

describe('folhas estruturais: recorte de desenhos desdobrados em projeto salvo', () => {
  const antigo = migrateProject(JSON.parse(execFileSync('git', ['show', '74b31598d:modelos/casa-vitrine-estrutural.hestia.json'], { maxBuffer: 64 * 1024 * 1024 }).toString())) as Project;
  const regerado = migrateProject(JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8'))) as Project;

  it('nenhum texto ou barra fora da janela nas folhas estruturais do modelo salvo antigo, ajustando só as janelas cortadas', () => {
    const r = atualizarVistasDetalhadasSalvas(antigo, 'pt');
    expect(r.atualizadas).toBeGreaterThan(0);
    expect(foraDaJanela(r.project)).toEqual([]);
    // As janelas que já continham o conteúdo não mudaram; as ajustadas mantiveram o ponto de ancoragem e a escala.
    for (const s of estruturais(antigo)) {
      const ns = r.project.sheets!.find((x) => x.id === s.id)!;
      for (let i = 0; i < s.viewports.length; i++) {
        const a = s.viewports[i]!;
        const b = ns.viewports[i]!;
        if (a.view.kind !== 'armaduraDetail' || a.view.desenho === undefined || a.view.elementId === undefined) {
          expect(igualCaixa(a, b), `${s.number} ${a.id}`).toBe(true);
          continue;
        }
        const mudou = !igualCaixa(a, b);
        expect(b.scale, `${s.number} ${a.id} escala`).toBe(a.scale);
        if (!mudou) continue;
        const aa = viewportAnchor(a);
        const bb = viewportAnchor(b);
        expect(Math.hypot(aa.x - bb.x, aa.y - bb.y), `${s.number} ${a.id} âncora`).toBeLessThan(1e-6);
      }
    }
    // Exemplo citado: N5 grande da V1 (E-208) cresce e fica inteiro. A N2 da escada (E-228) do modelo antigo já não
    // tem forma própria no detalhamento atual da escada (a janela mostra o aviso e não precisa crescer).
    for (const [folha, desenho] of [['E-208', 'V-B01:forma-N5']] as const) {
      const s = antigo.sheets!.find((x) => x.number === folha)!;
      const vp = s.viewports.find((v) => v.view.kind === 'armaduraDetail' && `${v.view.elementId}:${v.view.desenho}` === desenho)!;
      const nv = r.project.sheets!.find((x) => x.id === s.id)!.viewports.find((v) => v.id === vp.id)!;
      expect(nv.size.h, `${folha} ${desenho}`).toBeGreaterThan(vp.size.h);
    }
    // A escada já não tem desenho separado da N2 (ela sai desdobrada sob o corte): a janela antiga não tem o que crescer.
    const escada = Object.values(antigo.elements).find((e) => e.kind === 'stair')!;
    expect(detalharEscada(antigo, escada.id, { lang: 'pt' }).desenhos.map((d) => d.id)).not.toContain('forma-N2');
  }, 180_000);

  it('modelo regerado: nenhum texto ou barra fora da janela e nenhuma janela precisando de ajuste', () => {
    expect(foraDaJanela(regerado)).toEqual([]);
    expect(atualizarVistasDetalhadasSalvas(regerado, 'pt').atualizadas).toBe(0);
  }, 180_000);

  it('ajuste preserva vistas não cortadas e a escala', () => {
    const s0 = projectSheets(antigo).find((s) => s.viewports.some((v) => v.view.kind === 'armaduraDetail'))!;
    const originais = s0.viewports.map(cabeca);
    const r = atualizarVistasDetalhadasSalvas({ ...antigo, sheets: [s0] }, 'pt');
    const ns = r.project.sheets![0]!;
    let cortadas = 0;
    for (let i = 0; i < originais.length; i++) {
      const a = originais[i]!;
      const b = ns.viewports[i]!;
      expect(b.scale).toBe(a.scale);
      if (!igualCaixa(a, b)) cortadas++;
    }
    expect(r.atualizadas).toBe(cortadas);
  }, 120_000);
});
