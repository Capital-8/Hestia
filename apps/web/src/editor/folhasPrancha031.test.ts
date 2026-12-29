import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  makeColumn,
  makeLevel,
  migrateProject,
  projectSheets,
  sheetInnerBox,
  stampBoxOf,
  ProjectStore,
  type Element,
  type Project,
  type SheetViewport,
} from '@hestia/model';
import { tamanhoDaVista } from '@hestia/render';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import {
  atualizarVistasDetalhadasSalvas,
  sincronizarVistasDetalhadas,
  vistasDaComposicao,
} from './pranchaComposicao.ts';
import { avisoDetalhamento } from './detalhamentoEstrutural.ts';

const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };


interface R { x: number; y: number; w: number; h: number }
const r = (v: Pick<SheetViewport, 'at' | 'size'>): R => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h });
const colide = (a: R, b: R): boolean => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

describe('folhas estruturais 031: vistas salvas, formas retas e avisos', () => {
  it('ajusta a caixa da vista de detalhamento ao desenho novo, reorganiza se colidir e preserva vistas dimensionadas à mão', () => {
    const p = migrateProject(bruto) as Project;
    const origem = projectSheets(p).find((s) => s.viewports.filter((v) => v.view.kind === 'armaduraDetail').length >= 2)!;
    const dv = origem.viewports.filter((v) => v.view.kind === 'armaduraDetail').slice(0, 2);
    const [a, b] = dv;
    if (!a || !b || a.view.kind !== 'armaduraDetail' || b.view.kind !== 'armaduraDetail') throw new Error('vistas de detalhe esperadas');
    const baseA = tamanhoDaVista(p, { elementId: a.view.elementId!, desenho: a.view.desenho! }, 'pt')!;
    const baseB = tamanhoDaVista(p, { elementId: b.view.elementId!, desenho: b.view.desenho! }, 'pt')!;
    const manual: SheetViewport = { ...a, id: 'vp_manual', at: { x: 25, y: 25 }, size: { w: 33, h: 44 }, ...(a.anchor ? {} : { anchor: { x: 30, y: 40 } }) };
    const travada: SheetViewport = { ...b, id: 'vp_travada', at: { x: 300, y: 25 }, size: { w: 55, h: 66 }, locked: true };
    delete (travada as { anchor?: unknown }).anchor;
    const pequenaA: SheetViewport = { ...a, id: 'vp_a', at: { x: 25, y: 25 }, size: { w: 20, h: 20 }, frame: false };
    const pequenaB: SheetViewport = { ...b, id: 'vp_b', at: { x: 25, y: 25 }, size: { w: 20, h: 20 }, frame: false };
    delete (pequenaA as { anchor?: unknown }).anchor;
    delete (pequenaB as { anchor?: unknown }).anchor;
    const sheet = { ...origem, id: 'sh_test', number: 'X-1', name: 'Teste', viewports: [pequenaA, pequenaB, manual, travada] };
    const proj: Project = { ...p, sheets: [sheet] };
    const out = atualizarVistasDetalhadasSalvas(proj, 'pt');
    const s = out.project.sheets![0]!;
    expect(out.atualizadas).toBe(2);
    expect(out.folhasReorganizadas).toContain('sh_test');
    const va = s.viewports.find((v) => v.id === 'vp_a')!;
    const vb = s.viewports.find((v) => v.id === 'vp_b')!;
    expect(va.size.w).toBeCloseTo(Math.min(sheetInnerBox(s).x1 - sheetInnerBox(s).x0, baseA.w + 4), 6);
    expect(va.size.h).toBeCloseTo(Math.min(sheetInnerBox(s).y1 - sheetInnerBox(s).y0, baseA.h + 4), 6);
    expect(vb.size.w).toBeCloseTo(Math.min(sheetInnerBox(s).x1 - sheetInnerBox(s).x0, baseB.w + 4), 6);
    expect(colide(r(va), r(vb))).toBe(false);
    const inner = sheetInnerBox(s);
    const selo = stampBoxOf(p, s);
    for (const v of [va, vb]) {
      const c = r(v);
      expect(c.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
      expect(c.y).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
      expect(c.x + c.w).toBeLessThanOrEqual(inner.x1 + 1e-6);
      expect(c.y + c.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
      expect(colide(c, selo)).toBe(false);
    }
    // Vistas com âncora (dimensionada à mão) e travada ficam exatamente como estavam.
    expect(s.viewports.find((v) => v.id === 'vp_manual')).toEqual(manual);
    expect(s.viewports.find((v) => v.id === 'vp_travada')).toEqual(travada);
  });

  it('sincronizarVistasDetalhadas grava o ajuste num só passo de desfazer', () => {
    const p = migrateProject(bruto) as Project;
    const s0 = projectSheets(p).find((s) => s.viewports.some((v) => v.view.kind === 'armaduraDetail'))!;
    const v0 = s0.viewports.find((v) => v.view.kind === 'armaduraDetail')!;
    const velho = { ...v0, id: 'vp_velho', at: { x: 25, y: 25 }, size: { w: 10, h: 10 } };
    delete (velho as { anchor?: unknown }).anchor;
    const proj: Project = { ...p, sheets: [{ ...s0, id: 'sh_sync', viewports: [velho] }] };
    const store = new ProjectStore(proj);
    const antes = store.project.sheets![0]!.viewports[0]!;
    const res = sincronizarVistasDetalhadas(store, 'pt');
    expect(res.atualizadas).toBe(1);
    const depois = store.project.sheets![0]!.viewports[0]!;
    expect(depois.size.w).not.toBe(antes.size.w);
    expect(depois.size.w).toBeGreaterThan(10);
  });

  it('as formas de barra reta ficam fora da folha automática; as dobradas continuam', () => {
    const base = createEmptyProject('Forma reta');
    const p: Project = { ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })], elements: {} as Record<string, Element> };
    const s = new ProjectStore(p);
    s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [{ papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' }] } });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
    const itens = vistasDaComposicao(s.project, 'c1', 'pt');
    const reta = itens.find((i) => i.vista.id === 'c1:forma-N1')!;
    expect(reta).toBeDefined();
    expect(reta.formaReta).toBe(true);
    const r = criarPranchaDetalhamento(s, { ids: ['c1'], today: new Date(2026, 11, 21) });
    const sheet = projectSheets(s.project).find((x) => x.id === r.sheetId)!;
    expect(sheet.viewports.some((v) => v.view.kind === 'armaduraDetail' && v.view.desenho === 'forma-N1')).toBe(false);
    expect(sheet.viewports.some((v) => v.view.kind === 'armaduraDetail' && (v.view.desenho ?? '').startsWith('tabela'))).toBe(true);
  });

  it('o aviso de falta de arranque tem texto nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dict = {
        pt: 'O apoio existe, mas não tem armadura de espera (arranque) gerada.',
        en: 'The support exists, but no starter bars were generated.',
        es: 'El apoyo existe, pero no se generó armadura de espera (arranque).',
        de: 'Das Auflager ist vorhanden, es wurde jedoch keine Anschlussbewehrung erzeugt.',
        fr: 'L’appui existe, mais aucune armature d’attente n’a été générée.',
        it: 'L’appoggio esiste, ma non è stata generata armatura di ripresa.',
        pl: 'Podpora istnieje, ale nie wygenerowano zbrojenia łączącego.',
      } as const;
      const texto = avisoDetalhamento('sem-arranque', (k) => (k === 'det031_aviso_sem_arranque' ? dict[lang] : k));
      expect(texto, lang).toBe(dict[lang]);
    }
  });
});
