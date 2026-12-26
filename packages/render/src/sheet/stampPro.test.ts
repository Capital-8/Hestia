import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STAMPS,
  CLASSIC_STAMP,
  PRO_STAMPS,
  ProjectStore,
  SCHEMA_VERSION,
  SHEET_BINDING_MARGINS,
  STRIP_STAMP,
  createEmptyProject,
  effectiveTitleBlock,
  emptyTitleBlock,
  sheetInnerBox,
  stampBoxOf,
  stampPlacement,
  stampTemplateIssue,
  type Project,
  type Sheet,
} from '@hestia/model';
import { furnitureParts } from './frame.ts';
import { wrapStampText } from './stamp.ts';

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
  titleBlock: { ...emptyTitleBlock(), project: 'Arquivo', date: '22/12/2026', revision: '0' },
  viewports: [], ...over,
});
const project = (s: Sheet[], data?: Project['titleData']): Project => ({ ...createEmptyProject(), name: 'Arquivo', sheets: s, ...(data ? { titleData: data } : {}) });
const texts = (p: Project, s: Sheet): string[] => furnitureParts(p, s, 'pt').texts.map((t) => t.text);
const LONG = 'Residência multifamiliar com ampliação do pavimento superior, garagem coberta e área de lazer nos fundos do terreno';

describe('dados da obra herdados', () => {
  it('campo vazio herda, campo da prancha vence e projeto sem dados não muda', () => {
    const s = sheet({ titleBlock: { ...emptyTitleBlock(), project: 'Arquivo', client: 'Só desta' } });
    const p = project([s], { project: 'Obra Nova', client: 'Cliente Geral', address: 'Rua 1' });
    expect(effectiveTitleBlock(p, s)).toMatchObject({ project: 'Obra Nova', client: 'Só desta', address: 'Rua 1' });
    expect(effectiveTitleBlock(project([s]), s)).toBe(s.titleBlock);
    expect(effectiveTitleBlock(p, { titleBlock: { ...s.titleBlock, project: 'Anexo' } }).project).toBe('Anexo');
  });

  it('comando grava, limpa os vazios, desfaz e não muda a versão do arquivo', () => {
    const store = new ProjectStore(createEmptyProject());
    store.exec({ type: 'setTitleData', data: { client: 'Fulano', address: ' ' } });
    expect(store.project.titleData).toEqual({ client: 'Fulano' });
    expect(store.project.schemaVersion).toBe(SCHEMA_VERSION);
    store.undo();
    expect(store.project.titleData).toBeUndefined();
  });
});

describe('margens por lado', () => {
  it('área útil respeita cada lado; sem margens vale a única', () => {
    expect(sheetInnerBox(sheet())).toEqual({ x0: 10, y0: 10, x1: 410, y1: 287 });
    expect(sheetInnerBox(sheet({ margins: { ...SHEET_BINDING_MARGINS } }))).toEqual({ x0: 25, y0: 10, x1: 410, y1: 287 });
  });
});

describe('selos completos', () => {
  const revs = [1, 2, 3, 4].map((n) => ({ tag: `R${n}`, date: '22/12/2026', description: `Alteração ${n}`, by: `AB${n}` }));
  const data = {
    project: LONG, client: 'Cliente de nome muito comprido para testar a quebra de linha', address: 'Rua das Acácias, 1000', responsible: 'Responsável A',
    responsibleRegistration: 'Registro 123', responsible2: 'Responsável B', officeName: 'Escritório Exemplo', builtArea: '210,50 m²',
  };

  it('são válidos', () => {
    for (const t of BUILTIN_STAMPS) expect(stampTemplateIssue(t), t.id).toBeNull();
  });

  for (const tpl of PRO_STAMPS) {
    for (const size of ['A1', 'A3'] as const) {
      it(`${tpl.id} em ${size}: texto inteiro, dentro do selo, revisões com autor e folha X de Y`, () => {
        const s = sheet({ size, margins: { ...SHEET_BINDING_MARGINS }, stamp: { templateId: tpl.id }, revisions: revs });
        const p = project([s, sheet({ id: 'sh2' })], data);
        const parts = furnitureParts(p, s, 'pt');
        const all = parts.texts.map((t) => t.text).join(' ').replace(/\s+/g, ' ');
        for (const w of [...LONG.split(' '), 'Responsável A', 'Registro 123', 'R4', 'AB4', '01/02', 'Acácias,', 'A-101']) expect(all, w).toContain(w);
        const box = stampBoxOf(p, s);
        const inner = sheetInnerBox(s);
        expect(box.x).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
        expect(box.y + box.h).toBeLessThanOrEqual(inner.y1 + 1e-6);
        // Todo texto começa dentro da caixa do selo (não há vistas nesta prancha).
        for (const t of parts.texts) {
          expect(t.at.x, t.text).toBeGreaterThanOrEqual(box.x - 1e-6);
          expect(t.at.x, t.text).toBeLessThanOrEqual(box.x + box.w);
          expect(t.at.y, t.text).toBeGreaterThanOrEqual(box.y - 1e-6);
          expect(t.at.y, t.text).toBeLessThanOrEqual(box.y + box.h);
        }
      });
    }
    it(`${tpl.id} com campos vazios não quebra`, () => {
      const s = sheet({ stamp: { templateId: tpl.id }, titleBlock: emptyTitleBlock() });
      // Folha impressa sem logotipo nem escritório: o lugar fica em branco.
      expect(texts(project([s]), s)).not.toContain('Logotipo');
    });
  }
});

describe('correções dos selos antigos', () => {
  it('o número da faixa não cruza a divisória', () => {
    const number = STRIP_STAMP.elements.find((e) => e.id === 'number' && e.kind === 'field')!;
    const h1 = STRIP_STAMP.elements.find((e) => e.id === 'h1' && e.kind === 'line')!;
    expect(h1.kind === 'line' && number.kind === 'field' && h1.x2 <= number.x).toBe(true);
  });

  it('clássico imprime endereço, responsável e registro só quando preenchidos', () => {
    const empty = sheet();
    expect(stampPlacement(CLASSIC_STAMP, empty).box.h).toBe(44);
    const full = sheet({ titleBlock: { ...empty.titleBlock, address: 'Rua 1', responsible: 'Fulano', responsibleRegistration: 'R-9' } });
    expect(stampPlacement(CLASSIC_STAMP, full).box.h).toBe(60);
    const all = texts(project([full]), full);
    expect(all).toContain('Endereço: Rua 1');
    expect(all).toContain('Responsável técnico: Fulano · R-9');
  });

  it('texto longo quebra antes de encolher e nada é cortado', () => {
    const two = wrapStampText('uma frase que precisa de duas linhas', 3, 40, 8);
    expect(two.sizeMm).toBe(3);
    expect(two.lines.length).toBe(2);
    const tiny = wrapStampText(LONG, 3.5, 30, 5);
    expect(tiny.lines.join(' ')).toBe(LONG);
  });
});

/** Caixa ocupada por um texto (largura média por caractere; do pé ao topo das letras). */
function textBox(t: { at: { x: number; y: number }; text: string; sizeMm: number; center: boolean }) {
  const w = t.text.length * t.sizeMm * (t.text === t.text.toUpperCase() && t.text !== t.text.toLowerCase() ? 0.62 : 0.52);
  const x0 = t.center ? t.at.x - w / 2 : t.at.x;
  return { x0, x1: x0 + w, y0: t.at.y - t.sizeMm * 0.05, y1: t.at.y + t.sizeMm * 0.72, text: t.text };
}

describe('selos completos sem sobreposição de textos e células', () => {
  const revs = [1, 2, 3, 4, 5, 6].map((n) => ({ tag: `R${n}`, date: '22/12/2026', description: `Compatibilização das esquadrias, calhas e estrutura da fachada ${n}`, by: 'ABC' }));
  const data = {
    project: LONG, client: 'Associação de Moradores do Conjunto Residencial das Palmeiras Imperiais', address: 'Rua das Acácias de Exemplo, 1000, bloco B, Bairro Central, Cidade de Exemplo',
    author: 'Projetista de Exemplo com Sobrenome Comprido', responsible: 'Responsável pelo Projeto de Exemplo', responsibleRegistration: 'REG 000000-0',
    responsible2: 'Responsável pela Execução de Exemplo', responsible2Registration: 'REG 111111-1', status: 'Projeto executivo',
    officeName: 'Escritório de Exemplo', officeContact: 'Rua Modelo, 10 - contato@exemplo', builtArea: '214,30 m²',
  };
  for (const tpl of PRO_STAMPS) {
    for (const size of ['A0', 'A1', 'A2', 'A3', 'A4'] as const) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        it(`${tpl.id} ${size} ${orientation}`, () => {
          const s = sheet({
            size, orientation, margins: { ...SHEET_BINDING_MARGINS }, stamp: { templateId: tpl.id }, revisions: revs, discipline: 'Arquitetura',
            name: 'Planta baixa do pavimento superior, cobertura e detalhes das esquadrias',
            titleBlock: { ...emptyTitleBlock(), date: '22/12/2026', revision: 'R6' },
          });
          const p = project([s], data);
          const parts = furnitureParts(p, s, 'pt');
          const box = stampBoxOf(p, s);
          const inside = (q: { x: number; y: number }) => q.x >= box.x - 1e-6 && q.x <= box.x + box.w + 1e-6 && q.y >= box.y - 1e-6 && q.y <= box.y + box.h + 1e-6;
          const boxes = parts.texts.map(textBox);
          for (const b of boxes) {
            expect(b.x0, b.text).toBeGreaterThanOrEqual(box.x - 0.05);
            expect(b.x1, b.text).toBeLessThanOrEqual(box.x + box.w + 0.05);
          }
          const bad: string[] = [];
          boxes.forEach((a, i) => {
            for (const b of boxes.slice(i + 1)) {
              if (a.x0 < b.x1 - 0.1 && b.x0 < a.x1 - 0.1 && a.y0 < b.y1 - 0.1 && b.y0 < a.y1 - 0.1) bad.push(`textos: "${a.text}" × "${b.text}"`);
            }
            for (const path of parts.paths) {
              const pts = path.closed ? [...path.pts, path.pts[0]!] : path.pts;
              for (let k = 1; k < pts.length; k++) {
                const u = pts[k - 1]!;
                const v = pts[k]!;
                if (!inside(u) || !inside(v)) continue;
                const horizontal = Math.abs(u.y - v.y) < 1e-6 && u.y > a.y0 + 0.1 && u.y < a.y1 - 0.1 && Math.min(u.x, v.x) < a.x1 - 0.1 && Math.max(u.x, v.x) > a.x0 + 0.1;
                const vertical = Math.abs(u.x - v.x) < 1e-6 && u.x > a.x0 + 0.1 && u.x < a.x1 - 0.1 && Math.min(u.y, v.y) < a.y1 - 0.1 && Math.max(u.y, v.y) > a.y0 + 0.1;
                if (horizontal || vertical) bad.push(`linha ${horizontal ? `y=${u.y.toFixed(1)}` : `x=${u.x.toFixed(1)}`} sobre "${a.text}"`);
              }
            }
          });
          expect(bad.slice(0, 8)).toEqual([]);
        });
      }
    }
  }
});

describe('legenda de vista encostada na moldura', () => {
  it('recua o título e a escala para dentro da moldura', () => {
    const s = sheet({ viewports: [{ id: 'vp', view: { kind: '3d' }, at: { x: 0, y: 100 }, size: { w: 100, h: 80 }, scale: 50 }] });
    const box = sheetInnerBox(s);
    const legenda = furnitureParts(project([s]), s, 'pt').texts.filter((t) => t.at.y < 100 && t.at.x < 50);
    expect(legenda.length).toBeGreaterThan(0);
    for (const t of legenda) expect(t.at.x).toBeGreaterThanOrEqual(box.x0 + 2);
  });
});
