import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeColumn,
  makeLevel,
  migrateProject,
  projectSheets,
  sheetInnerBox,
  sheetOf,
  stampBoxOf,
  type ArmaduraDef,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { criarPranchaDetalhamento } from './pranchaDetalhamento.ts';
import {
  aplicarColocacao,
  planejarColocacao,
  vistaDoBloco,
  vistasDaComposicao,
  type VistaDeComposicao,
} from './pranchaComposicao.ts';

type Caixa = { x: number; y: number; w: number; h: number };

const caixaDoViewport = (v: SheetViewport): Caixa => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h });
const cruza = (a: Caixa, b: Caixa): boolean =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

function conferirFolha(p: Project, s: Sheet): void {
  const inner = sheetInnerBox(s);
  const selo = stampBoxOf(p, s);
  for (const vp of s.viewports) {
    const c = caixaDoViewport(vp);
    expect(c.x, `${s.number} ${vp.id}`).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
    expect(c.y, `${s.number} ${vp.id}`).toBeGreaterThanOrEqual(inner.y0 - 1e-6);
    expect(c.x + c.w, `${s.number} ${vp.id}`).toBeLessThanOrEqual(inner.x1 + 1e-6);
    expect(c.y + c.h, `${s.number} ${vp.id}`).toBeLessThanOrEqual(inner.y1 + 1e-6);
    expect(cruza(c, selo), `${s.number} ${vp.id} sobre o carimbo`).toBe(false);
  }
  for (let i = 0; i < s.viewports.length; i++) {
    for (let j = i + 1; j < s.viewports.length; j++) {
      expect(cruza(caixaDoViewport(s.viewports[i]!), caixaDoViewport(s.viewports[j]!)), `${s.number} ${i}×${j}`).toBe(false);
    }
  }
}

const LONG: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const ESTRIBO: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };

function projetoComPilares(): ProjectStore {
  const base = createEmptyProject('Prancha manual');
  const s = new ProjectStore({ ...base, levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })] });
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [LONG, ESTRIBO] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  return s;
}

function itensDeTeste(): VistaDeComposicao[] {
  const itens: VistaDeComposicao[] = [];
  for (let i = 0; i < 12; i++) {
    const elemento = `E${i}`;
    for (const [desenho, w, h] of [['elevacao', 200, 150], ['corte-A', 130, 100], ['forma-N1', 90, 70]] as const) {
      itens.push(vistaDoBloco(elemento, desenho, w, h, 50));
    }
  }
  return itens;
}

const RESUMO = (p: { folhas: { size: string; orientation: string; viewports: SheetViewport[] }[] }): unknown =>
  p.folhas.map((f) => ({
    size: f.size,
    orientation: f.orientation,
    viewports: f.viewports.map((v) => ({ at: v.at, size: v.size, scale: v.scale, view: v.view })),
  }));

describe('pranchas 031: ocupação e junção de blocos', () => {
  it('a ocupação útil média do modelo casa-vitrine-estrutural sobe e nenhuma folha de detalhe sobrepõe ou invade margem/selo', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8'));
    const p = migrateProject(bruto) as Project;
    const folhas = projectSheets(p);
    const medidas = folhas.map((s) => {
      const inner = sheetInnerBox(s);
      const selo = stampBoxOf(p, s);
      const livre = Math.max(1, (inner.x1 - inner.x0) * (inner.y1 - inner.y0) - selo.w * selo.h);
      const area = s.viewports.reduce((soma, v) => soma + v.size.w * v.size.h, 0);
      return { numero: s.number, ocupacao: area / livre };
    });
    const media = medidas.reduce((soma, m) => soma + m.ocupacao, 0) / medidas.length;
    const automaticas = medidas.filter((m) => m.numero.startsWith('E-2'));
    const mediaAutomaticas = automaticas.reduce((soma, m) => soma + m.ocupacao, 0) / automaticas.length;

    // Antes da junção: 50,2% no modelo inteiro e 43,2% nas 35 folhas automáticas (E-201..E-235).
    // As vistas de cada elemento ficam contíguas (ordem de leitura): custa uma folha e alguns pontos de ocupação em
    // relação a espalhar cada vista solta (65,6% em 23 folhas).
    expect(media).toBeGreaterThan(0.58);
    expect(mediaAutomaticas).toBeGreaterThan(0.56);
    // Lista exata das folhas automáticas. Eram 25; o conteúdo novo que mudou a conta:
    // lajes do pavimento superior e da cobertura: a armação negativa passou a ter uma planta por direção (X e Y), e três
    // plantas na ordem positiva, X, Y não cabem duas a duas numa A1 na mesma escala (+1 folha em cada);
    // escada: o detalhamento da armação dela passou a existir (+1 folha); os pilares superiores juntaram-se (-1 folha).
    expect(folhas.filter((x) => x.number.startsWith('E-2')).map((x) => `${x.number} ${x.name}`)).toEqual([
      'E-201 Fundação',
      'E-202 Fundação',
      'E-203 Pilares – Térreo',
      'E-204 Pilares – Térreo',
      'E-205 Pilares – Térreo',
      'E-206 Pilares – Pavimento superior',
      'E-207 Vigas – Térreo',
      'E-208 Vigas – Térreo',
      'E-209 Vigas – Térreo',
      'E-210 Vigas – Pavimento superior',
      'E-211 Vigas – Pavimento superior',
      'E-212 Vigas – Pavimento superior',
      'E-213 Vigas – Pavimento superior',
      'E-214 Vigas – Cobertura',
      'E-215 Vigas – Cobertura',
      'E-216 Vigas – Cobertura',
      'E-217 Vigas – Cobertura',
      'E-218 Vigas – Cobertura do estar',
      'E-219 Lajes – Térreo',
      'E-220 Lajes – Pavimento superior',
      'E-221 Lajes – Pavimento superior',
      'E-222 Lajes – Pavimento superior',
      'E-223 Lajes – Cobertura',
      'E-224 Lajes – Cobertura',
      'E-225 Lajes – Cobertura',
      'E-226 Lajes – Cobertura do estar',
      'E-227 Escadas – Térreo',
    ]);

    for (const s of folhas.filter((x) => x.number.startsWith('E-'))) conferirFolha(p, s);
  });

  it('junta blocos da mesma disciplina e assunto em folhas seguidas, sem perder bloco, sem sobrepor e preservando a escala', () => {
    const store = new ProjectStore({ ...createEmptyProject('Junção de blocos'), levels: [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })] });
    for (let i = 0; i < 12; i++) {
      store.exec({ type: 'addColumn', column: makeColumn({ id: `E${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i * 2, y: 0 }, height: 3 }) });
    }
    const itens = itensDeTeste();
    const opcoes = { nome: 'Vigas – Térreo', nova: true, reduzir: true, today: new Date(2026, 11, 21) };
    const a = planejarColocacao(store.project, itens, opcoes);
    const b = planejarColocacao(store.project, itens, opcoes);
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    if (!a || a.tipo !== 'novas' || !b || b.tipo !== 'novas') throw new Error('plano deveria criar folhas novas');
    expect(a.folhas.length).toBeGreaterThanOrEqual(2);
    expect(RESUMO(a)).toEqual(RESUMO(b));

    aplicarColocacao(store, a, 'teste');
    const folhas = projectSheets(store.project);
    expect(folhas).toHaveLength(a.folhas.length);
    const vistos: string[] = [];
    for (const s of folhas) {
      expect(s.name).toBe('Vigas – Térreo');
      expect(s.discipline).toBeUndefined();
      for (const vp of s.viewports) {
        expect(vp.scale).toBe(50);
        if (vp.view.kind === 'armaduraDetail') vistos.push(`${vp.view.elementId}:${vp.view.desenho}`);
      }
      conferirFolha(store.project, s);
    }
    const esperados = itens.map((i) => (i.view.kind === 'armaduraDetail' ? `${i.view.elementId}:${i.view.desenho}` : ''));
    expect(vistos.sort()).toEqual(esperados.sort());
    // Cada elemento fica inteiro na mesma folha (não é partido entre folhas).
    for (let i = 0; i < 12; i++) {
      const nasFolhas = folhas.filter((s) =>
        s.viewports.some((v) => v.view.kind === 'armaduraDetail' && v.view.elementId === `E${i}`),
      );
      expect(nasFolhas).toHaveLength(1);
    }
  });

  it('folha posicionada à mão pelo usuário não muda ao colocar uma peça nova', () => {
    const s = projetoComPilares();
    const hoje = new Date(2026, 11, 21);
    const r = criarPranchaDetalhamento(s, { ids: ['c1'], today: hoje });
    const sheet = sheetOf(s.project, r.sheetId)!;
    const inner = sheetInnerBox(sheet);
    const vp = sheet.viewports.find((v) => v.view.kind === 'armaduraDetail')!;
    const x = vp.at.x + 1 + vp.size.w <= inner.x1 ? vp.at.x + 1 : vp.at.x - 1;
    const y = vp.at.y + 1 + vp.size.h <= inner.y1 ? vp.at.y + 1 : vp.at.y - 1;
    s.exec({ type: 'updateViewport', sheetId: sheet.id, id: vp.id, patch: { at: { x, y } } }, 'posição manual');
    const manual = { at: { x, y }, size: { ...vp.size } };

    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, height: 3, marca: 'P2' }) });
    criarPranchaDetalhamento(s, { ids: ['c2'], today: hoje });

    const depois = sheetOf(s.project, sheet.id)!;
    const mesmo = depois.viewports.find((v) => v.id === vp.id)!;
    expect(mesmo.at).toEqual(manual.at);
    expect(mesmo.size).toEqual(manual.size);
    for (const outra of projectSheets(s.project)) conferirFolha(s.project, outra);
  });

  it('a composição do elemento é determinística e reutilizada pelo cache', () => {
    const s = projetoComPilares();
    const a = vistasDaComposicao(s.project, 'c1', 'pt');
    const b = vistasDaComposicao(s.project, 'c1', 'pt');
    expect(b).toBe(a);
    expect(a.length).toBeGreaterThan(0);
    const en = vistasDaComposicao(s.project, 'c1', 'en');
    expect(en).not.toBe(a);
    expect(en.map((i) => i.vista.id)).toEqual(a.map((i) => i.vista.id));
  });
});
