import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  csvTabelaFerros,
  makeBeam,
  makeColumn,
  makeLevel,
  migrateProject,
  tabelaFerrosDoProjeto,
  type Project,
} from '@hestia/model';
import {
  detalharPilar,
  detalharResumo,
  larguraTextoMm,
  scheduleTableContent,
  scheduleTablePartsOf,
  scheduleTableSizeMm,
  type Lang,
} from '@hestia/render';
import type { SheetViewport } from '@hestia/model';

const LONGO = { papel: 'longitudinal' as const, bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const ESTRIBO = { papel: 'estribo' as const, bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };
const LANGS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const CONTINUACAO: Record<(typeof LANGS)[number], string> = {
  pt: 'continuação',
  en: 'continued',
  es: 'continuación',
  de: 'Fortsetzung',
  fr: 'suite',
  it: 'continuazione',
  pl: 'ciąg dalszy',
};

function projetoNiveis(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Níveis'));
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 }) });
  s.exec({ type: 'upsertLevel', level: makeLevel({ id: 'lv_1', name: 'Pavimento superior', elevation: 3 }) });
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [LONGO, ESTRIBO] } });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_1', at: { x: 0, y: 0 }, height: 2.8, marca: 'P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 3, y: 0 }, height: 3, marca: 'P2' }) });
  return s;
}

describe('tabela de ferros: marcas repetidas em pavimentos diferentes', () => {
  it('marca repetida sai com o nome do nível em cada grupo; marca única fica sem nível', () => {
    const s = projetoNiveis();
    const tf = tabelaFerrosDoProjeto(s.project, { lang: 'pt' });
    expect(tf.grupos.map((g) => [g.marca, g.rotulo])).toEqual([
      ['P1', 'P1 · Térreo'],
      ['P1', 'P1 · Pavimento superior'],
      ['P2', 'P2'],
    ]);
    const conteudo = scheduleTableContent(s.project, { kind: 'scheduleTable', table: 'ferros' }, 'pt');
    const cabecalhos = conteudo.rows.filter((r) => r.strong && r.cells[0] !== '' && r.cells.slice(1).every((c) => c === '')).map((r) => r.cells[0]);
    expect(cabecalhos).toEqual(['P1 · Térreo', 'P1 · Pavimento superior', 'P2']);

    // Tabela da folha de detalhe / aba de detalhamento usa o mesmo rótulo.
    const resumo = detalharResumo(s.project, 'ferros', { lang: 'pt', perfil: 'cor' });
    expect(resumo.desenhos).toHaveLength(3);
    const rotulosDetalhe = resumo.desenhos.map((d) => d.lista.labels.find((l) => /^P1|^P2/.test(l.text))?.text);
    expect(rotulosDetalhe).toEqual(['P1 · Térreo', 'P1 · Pavimento superior', 'P2']);

    // Exportação CSV leva o mesmo rótulo na coluna Marca.
    const csv = csvTabelaFerros(s.project, { lang: 'pt' }).split('\n');
    const marcasCsv = [...new Set(csv.slice(1).filter((l) => !l.startsWith('TOTAL;')).map((l) => l.split(';')[7]))];
    expect(marcasCsv).toEqual(['P1 · Térreo', 'P1 · Pavimento superior', 'P2']);
  });

  it('marca e nível iguais em grupos separados continuam separados e sem sufixo inventado', () => {
    const s = projetoNiveis();
    s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [LONGO, ESTRIBO] } });
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 5, y: 0 }, marca: 'P1' }) });
    const tf = tabelaFerrosDoProjeto(s.project, { lang: 'pt' });
    const repetidos = tf.grupos.filter((g) => g.marca === 'P1' && g.kind !== 'beam' ? g.nivel === 'Térreo' : g.marca === 'P1' && g.nivel === 'Térreo');
    expect(repetidos).toHaveLength(2);
    expect(tf.grupos.filter((g) => g.rotulo === 'P1 · Térreo')).toHaveLength(2);
    expect(tf.grupos.some((g) => /P1 · Térreo \(/.test(g.rotulo ?? ''))).toBe(false);
  });

  it('continuação de coluna repete o cabeçalho com o nível nos sete idiomas', () => {
    const s = projetoNiveis();
    s.exec({ type: 'deleteElements', ids: ['c3'] });
    for (const lang of LANGS) {
      const view = {
        kind: 'scheduleTable' as const,
        table: 'ferros' as const,
        blocos: [{ linhaInicio: 0, linhaFim: 2 }, { linhaInicio: 2, linhaFim: 5 }, { linhaInicio: 5, linhaFim: 10 }],
      };
      const content = scheduleTableContent(s.project, { kind: 'scheduleTable', table: 'ferros' }, lang);
      expect(content.rows, lang).toHaveLength(10);
      const size = scheduleTableSizeMm(s.project, view, lang);
      const vp: SheetViewport = { id: 'v1', view, at: { x: 20, y: 20 }, size, scale: 100 };
      const textos = scheduleTablePartsOf(s.project, vp, view, lang).texts.map((t) => t.text);
      expect(textos, lang).toContain(`P1 · Térreo (${CONTINUACAO[lang]})`);
      expect(textos, lang).toContain('P1 · Térreo');
      expect(textos, lang).toContain('P1 · Pavimento superior');
      expect(textos.filter((t) => t.includes(`(${CONTINUACAO[lang]})`)), lang).toHaveLength(1);
    }
  });

  it('pesos, linhas e ordem da casa estrutural ficam iguais; P1 sai com 412 cm no térreo e 317 cm no superior', () => {
    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
    const vitrine = migrateProject(bruto) as Project;
    const tf = tabelaFerrosDoProjeto(vitrine, { lang: 'pt' });
    // 10753,25 + 4,03 (arranques pilar sobre viga) + 574,83 (lajes: barras cheias, bordas e negativa por trechos)
    // + 10,00 (cobrimento na borda de vão) + 8,01 (6/6 arranques em P20/P21) + 1,27 (V14/V43 fecham o canto do P21).
    // + 0,027: esperas de P20/P21 em L reto, 6 × 104,38 cm em cada (antes 4 × 104,56 + 2 × 103,31 cm com desvio):
    // +13,8 mm de ferro 12,5 (0,963 kg/m) por pilar.
    expect(tf.resumo.total.pesoBaseKg).toBeCloseTo(11351.40, 2);
    const p1 = tf.grupos.filter((g) => g.marca === 'P1');
    expect(p1.map((g) => g.rotulo)).toEqual(['P1 · Térreo', 'P1 · Pavimento superior']);
    expect(p1.map((g) => g.posicoes[0]!.comprimentoUnitarioCm)).toEqual([412, 317]);
    expect(tf.grupos.filter((g) => g.marca === 'P2').map((g) => g.rotulo)).toEqual(['P2 · Térreo', 'P2 · Pavimento superior']);
    expect(tf.grupos.find((g) => g.marca === 'V1')!.rotulo).toBe('V1');
    expect(tf.grupos.every((g) => g.posicoes.every((p, i, a) => i === 0 || p.numero > a[i - 1]!.numero))).toBe(true);
  });

  it('o cabeçalho com nível cabe na célula/quadro nos sete idiomas, e o detalhe do pilar usa o mesmo nome de nível', () => {
    const s = projetoNiveis();
    for (const lang of LANGS satisfies readonly Lang[]) {
      const view = { kind: 'scheduleTable' as const, table: 'ferros' as const };
      const size = scheduleTableSizeMm(s.project, view, lang);
      const vp: SheetViewport = { id: 'v1', view, at: { x: 20, y: 20 }, size, scale: 100 };
      const partes = scheduleTablePartsOf(s.project, vp, view, lang);
      const cab = partes.texts.filter((t) => t.text === 'P1 · Térreo' || t.text === 'P1 · Pavimento superior');
      expect(cab, lang).toHaveLength(2);
      for (const t of cab) {
        expect(t.at.x, lang).toBeGreaterThanOrEqual(vp.at.x);
        expect(t.at.x + larguraTextoMm(t.text, t.sizeMm), `${lang} ${t.text}`).toBeLessThanOrEqual(vp.at.x + vp.size.w);
      }
      const resumo = detalharResumo(s.project, 'ferros', { lang, perfil: 'cor' });
      const esperados = ['P1 · Térreo', 'P1 · Pavimento superior', 'P2'];
      expect(resumo.desenhos, lang).toHaveLength(esperados.length);
      resumo.desenhos.forEach((d, i) => {
        const rotulo = d.lista.labels.find((l) => l.text === esperados[i]);
        expect(rotulo, lang).toBeDefined();
        const k = (rotulo!.papel?.escala ?? d.escala ?? 50) / 1000;
        const x0 = rotulo!.center ? rotulo!.at.x - (larguraTextoMm(rotulo!.text, rotulo!.papel?.fontMm ?? 2.5) * k) / 2 : rotulo!.at.x;
        const x1 = x0 + larguraTextoMm(rotulo!.text, rotulo!.papel?.fontMm ?? 2.5) * k;
        expect(x0, `${lang} ${rotulo!.text}`).toBeGreaterThanOrEqual(d.caixa.minX);
        expect(x1, `${lang} ${rotulo!.text}`).toBeLessThanOrEqual(d.caixa.maxX);
      });
    }

    const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
    const vitrine = migrateProject(bruto) as Project;
    const tf = tabelaFerrosDoProjeto(vitrine, { lang: 'pt' });
    const superior = tf.grupos.find((g) => g.marca === 'P1' && g.rotulo === 'P1 · Pavimento superior')!;
    expect(superior.nivel).toBe('Pavimento superior');
    const pSuperior = Object.values(vitrine.elements).find((e) => e && e.kind === 'column' && (e as { marca?: string }).marca === 'P1' && (e as { levelId?: string }).levelId === 'lv_1')!;
    const detalhe = detalharPilar(vitrine, pSuperior.id, { lang: 'pt', perfil: 'cor' });
    const lances = detalhe.desenhos.find((d) => d.id === 'lances')!;
    expect(lances.lista.labels.some((l) => l.text === superior.nivel)).toBe(true);
  });
});
