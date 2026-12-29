import { describe, expect, it } from 'vitest';
import { ProjectStore, buildTemplate, defaultPenTable, type Project } from '@hestia/model';
import { addSheetAction, addViewAction, changeSheetAction } from '../sheetActions.ts';
import { celula, conferirPrancha, gerarArquivos, type LinhaConferida } from './motor.ts';
import { linhasDoDxf, tracosDoPdf } from './lerArquivos.ts';
import { relatorioEmTexto } from './relatorio.ts';
import { texto } from './i18n.ts';

/** Prancha com a mesma planta em 1:20 e 1:50 e valores próprios em três linhas. */
function projeto(): { p: Project; sheetId: string } {
  const s = new ProjectStore(buildTemplate('house2'));
  const table = defaultPenTable('fixed');
  table.rows['wall.cut'] = { mm: 0.7 };
  table.rows.dim = { mm: 0.22 };
  table.rows['door.cut'] = { mm: 0.35 };
  s.exec({ type: 'setProjectGraphics', patch: { penTable: table } as never });
  s.exec({ type: 'addDimension', levelId: 'lv_0', dimension: { id: 'd1', a: { x: 0, y: -0.5 }, b: { x: 6, y: -0.5 }, offset: 0.4 } });
  const sheetId = addSheetAction(s);
  changeSheetAction(s, sheetId, { size: 'A0' });
  addViewAction(s, sheetId, { kind: 'plan', levelId: 'lv_0' }, 50);
  addViewAction(s, sheetId, { kind: 'plan', levelId: 'lv_0' }, 20);
  return { p: s.project, sheetId };
}

const linha = (ls: LinhaConferida[], k: string): LinhaConferida => ls.find((l) => l.key === k)!;

describe('conferir penas na folha', () => {
  it('grava o PDF e o DXF, lê de volta e compara em 1:20 e 1:50', async () => {
    const { p, sheetId } = projeto();
    const c = await conferirPrancha(p, sheetId, 'pt');
    expect(c.escalas).toEqual([50, 20]);
    const parede = linha(c.linhas, 'wall.cut');
    expect(parede.celulas.map((x) => x.pdf)).toEqual([[0.7], [0.7]]);
    expect(linha(c.linhas, 'door.cut').celulas[0]!.pdf).toEqual([0.35]);
    expect(linha(c.linhas, 'dim').celulas.map((x) => x.pdf)).toEqual([[0.22], [0.22]]);
    expect(parede.celulas.every((x) => x.dxf.length === 1)).toBe(true);
    expect(relatorioEmTexto(c, 'pt')).toContain('Parede · contorno cortado\t0,70');
  }, 60000);

  it('o DXF da folha grava a espessura de cada linha (0,22 sai 0,20, como o formato permite)', async () => {
    const { p, sheetId } = projeto();
    const c = await conferirPrancha(p, sheetId, 'pt');
    expect(linha(c.linhas, 'wall.cut').celulas.map((x) => x.dxf)).toEqual([[0.7], [0.7]]);
    expect(linha(c.linhas, 'door.cut').celulas[0]!.dxf).toEqual([0.35]);
    expect(linha(c.linhas, 'dim').celulas.map((x) => x.dxf)).toEqual([[0.2], [0.2]]);
    expect(linha(c.linhas, 'dim').situacao).toBe('arredondado');
    expect(c.linhas.filter((l) => l.situacao === 'diferente').map((l) => l.key)).toEqual([]);
  }, 60000);

  it('um `w` adulterado no PDF é acusado', () => {
    const { p, sheetId } = projeto();
    const sheet = p.sheets!.find((s) => s.id === sheetId)!;
    const g = gerarArquivos(p, sheet, p.graphics!.penTable!, 50, 'pt');
    const w = ((0.7 * 72) / 25.4).toFixed(3);
    const texto = Buffer.from(g.pdf).toString('latin1');
    expect(texto).toContain(` ${w} w `);
    const falso = Buffer.from(texto.replace(` ${w} w `, ` ${(Number(w) * 2).toFixed(3)} w `), 'latin1');
    const antes = g.medir(g.pdf, g.dxf).pdf.filter((m) => m.key === 'wall.cut').map((m) => m.mm);
    const depois = g.medir(new Uint8Array(falso), g.dxf).pdf.filter((m) => m.key === 'wall.cut').map((m) => m.mm);
    expect(celula(50, 0.7, antes, [], false).situacao).toBe('igual');
    expect(celula(50, 0.7, depois, [], false).situacao).toBe('diferente');
  }, 60000);

  it('um 370 adulterado no DXF é o valor lido (da entidade, ou da camada)', () => {
    const { p, sheetId } = projeto();
    const sheet = p.sheets!.find((s) => s.id === sheetId)!;
    const g = gerarArquivos(p, sheet, p.graphics!.penTable!, 50, 'pt');
    const parede = (dxf: string): number[] => g.medir(g.pdf, dxf).dxf.filter((m) => m.key === 'wall.cut').map((m) => m.mm);
    const antes = parede(g.dxf);
    // Todo 370 do arquivo (entidade e camada) passa a 2,00 mm.
    const falso = g.dxf.replace(/(\n\s*370\r?\n)\s*-?\d+/g, '$1200');
    expect(falso).not.toBe(g.dxf);
    const depois = parede(falso);
    expect(depois.length).toBe(antes.length);
    expect(depois.every((v) => v === 2)).toBe(true);
    expect(celula(50, 0.7, [], depois, false).situacao).toBe('diferente');
  }, 60000);

  it('leitores: espessura do PDF em mm e 370 da camada na falta do da entidade', () => {
    const pdf = '<< /Length 40 >>\nstream\n0 0 0 RG 1.984 w [] 0 d 0 0 m 10 0 l S\nendstream';
    expect(tracosDoPdf(new TextEncoder().encode(pdf))[0]!.mm).toBeCloseTo(0.7, 3);
    const dxf = ['0', 'SECTION', '2', 'TABLES', '0', 'LAYER', '2', 'A', '370', '35', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
      '0', 'LINE', '8', 'A', '10', '0', '20', '0', '11', '1', '21', '0', '0', 'LINE', '8', 'A', '370', '50', '10', '0', '20', '0', '11', '1', '21', '0', '0', 'ENDSEC', ''].join('\n');
    expect(linhasDoDxf(dxf).map((l) => [l.mm, l.daCamada])).toEqual([[0.35, true], [0.5, false]]);
  });

  it('o que o formato não aceita sai como arredondado', () => {
    expect(celula(50, 0.22, [0.22], [0.2], false).situacao).toBe('arredondado');
    expect(celula(50, 0.25, [], [], true).situacao).toBe('excecao');
    expect(celula(50, 0.25, [], [], false).situacao).toBe('ausente');
  });
});

describe('conferir penas em corte com janela estreita', () => {
  it('mostra o traço afinado com o valor gravado, fora de igual e de diferente, nos sete idiomas', async () => {
    const s = new ProjectStore(buildTemplate('house2'));
    const table = defaultPenTable('fixed');
    table.rows['window.cut'] = { mm: 0.7 };
    s.exec({ type: 'setProjectGraphics', patch: { penTable: table } as never });
    const janela = Object.values(s.project.elements).find((x) => x.kind === 'window') as { hostId: string; offset: number };
    const w = s.project.elements[janela.hostId] as unknown as { a: { x: number; y: number }; b: { x: number; y: number } };
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
    const u = { x: (w.b.x - w.a.x) / len, y: (w.b.y - w.a.y) / len };
    const c = { x: w.a.x + u.x * janela.offset, y: w.a.y + u.y * janela.offset };
    const viewId = 'corte_janela';
    s.exec({ type: 'addView', view: { id: viewId, name: 'Corte', kind: 'section', a: { x: c.x + u.y, y: c.y - u.x }, b: { x: c.x - u.y, y: c.y + u.x }, depth: 0.05 } });
    const sheetId = addSheetAction(s);
    changeSheetAction(s, sheetId, { size: 'A0' });
    addViewAction(s, sheetId, { kind: 'section', sectionId: viewId }, 100);
    const conferencia = await conferirPrancha(s.project, sheetId, 'pt');
    const linhaJanela = linha(conferencia.linhas, 'window.cut');
    const [celulaJanela] = linhaJanela.celulas;
    expect(celulaJanela!.afinadas.pdf.length).toBeGreaterThan(0);
    expect(celulaJanela!.afinadas.dxf.length).toBeGreaterThan(0);
    for (const v of celulaJanela!.afinadas.pdf) expect(v).toBeLessThan(0.7);
    expect(linhaJanela.situacao).not.toBe('diferente');
    expect(celulaJanela!.pdf.every((v) => Math.abs(v - 0.7) < 0.002)).toBe(true);
    expect(conferencia.semNome).toBe(0);
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(relatorioEmTexto(conferencia, lang)).toContain(texto(lang, 'fitted'));
      expect(texto(lang, 'summaryFitted', { n: 2 })).toContain('2');
    }
    expect(new Set(['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'].map((l) => texto(l as 'pt', 'fitted'))).size).toBe(7);
  }, 60000);
});
