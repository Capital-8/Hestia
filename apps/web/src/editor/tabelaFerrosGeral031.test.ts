import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  barrasDoElemento,
  createEmptyProject,
  makeColumn,
  migrateProject,
  posicoesDoElemento,
  projectSheets,
  tabelaFerrosDoProjeto,
  type Element,
  type Project,
} from '@hestia/model';
import { buildSheetDrawList, scheduleTableContent, t as tRender } from '@hestia/render';
import { newSheet } from './sheetActions.ts';
import { colocarTabelaFerrosNaPrancha } from './tabelaFerrosSheet.ts';

const bruto = JSON.parse(readFileSync(new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url), 'utf8')) as { project?: Project };
const vitrine = migrateProject(bruto) as Project;

const long = (bitolaMm = 12.5, quantidade = 4) => ({ papel: 'longitudinal' as const, bitolaMm, quantidade, recobrimentoMm: 25, material: 'CA-50' });
const estribo = (bitolaMm = 5) => ({ papel: 'estribo' as const, bitolaMm, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function projetoPequeno(nPilares: number): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Tabela geral'));
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [long(), estribo()] } });
  for (let i = 0; i < nPilares; i++) {
    s.exec({
      type: 'addColumn',
      column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i * 1.2, y: 0 }, height: 3, marca: `P${i + 1}` }),
    });
  }
  return s;
}

const ehLinhaDeGrupo = (cells: string[]): boolean => cells[0] !== '' && cells.slice(1).every((c) => c === '');

interface FolhaConferida {
  textos: string[];
  blocos: { linhaInicio: number; linhaFim: number }[];
  view: Extract<Parameters<typeof scheduleTableContent>[1], { kind: 'scheduleTable' }>;
}

function folhasDaTabela(p: Project, lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl', tabela: 'ferros' | 'resumoAco' = 'ferros'): FolhaConferida[] {
  const out: FolhaConferida[] = [];
  for (const sh of projectSheets(p)) {
    const vp = sh.viewports.find((v) => v.view.kind === 'scheduleTable' && v.view.table === tabela);
    if (!vp || vp.view.kind !== 'scheduleTable') continue;
    const lista = buildSheetDrawList(p, sh.id, lang)!;
    const idx = sh.viewports.indexOf(vp);
    out.push({ textos: lista.groups[idx]!.texts.map((x) => x.text), blocos: vp.view.blocos ?? [], view: vp.view });
  }
  return out;
}

/** Confere o desenho impresso (lista de desenho) contra todas as linhas do quadro, inclusive continuações. */
function conferirDesenhoDaTabela(p: Project, lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl' = 'pt'): void {
  const view = { kind: 'scheduleTable' as const, table: 'ferros' as const };
  const content = scheduleTableContent(p, view, lang);
  const folhas = folhasDaTabela(p, lang);
  expect(folhas.length).toBeGreaterThan(0);
  const fixos = new Set([content.title, ...content.columns.map((c) => c.label)]);
  const sufixo = ` (${tRender(lang, 'rn_rebar_continuation')})`;
  const impressos: string[] = [];
  for (const f of folhas) {
    for (const t of f.textos) {
      if (fixos.has(t) || t.endsWith(sufixo)) continue;
      impressos.push(t);
    }
  }
  const esperados = content.rows.flatMap((r) => r.cells.filter((c) => c !== ''));
  expect(impressos.sort()).toEqual(esperados.sort());

  // Retroalimentação: cada bloco que começa no meio de um grupo abre com a marca repetida e "(continuação)".
  for (const f of folhas) {
    if (f.blocos.length === 0) continue;
    const usados = new Set<string>();
    let restantes = [...f.textos];
    for (const b of f.blocos) {
      const inicio = Math.max(0, Math.min(content.rows.length, b.linhaInicio));
      const fim = Math.max(inicio, Math.min(content.rows.length, b.linhaFim));
      const primeira = content.rows[inicio];
      const ehCabecalho = !!primeira && primeira.strong === true && ehLinhaDeGrupo(primeira.cells);
      let cont = '';
      if (inicio > 0 && !ehCabecalho) {
        for (let i = inicio - 1; i >= 0; i--) {
          if (content.rows[i]!.strong === true && ehLinhaDeGrupo(content.rows[i]!.cells)) {
            cont = `${content.rows[i]!.cells[0]}${sufixo}`;
            break;
          }
        }
        expect(cont, `bloco ${b.linhaInicio}-${b.linhaFim} sem marca anterior`).not.toBe('');
        const posCont = restantes.findIndex((x) => x === cont);
        expect(posCont, `bloco ${b.linhaInicio}-${b.linhaFim} sem "${cont}"`).toBeGreaterThanOrEqual(0);
        // A continuação é a primeira linha depois de título e cabeçalho do bloco.
        const posTitulo = restantes.findIndex((x) => x === content.title);
        expect(posCont).toBeGreaterThan(posTitulo);
        restantes = restantes.filter((_, i) => i !== posCont);
        usados.add(cont);
      }
      void fim;
    }
    expect(usados.size).toBe(new Set(usados).size);
  }
}

describe('tabela geral de ferros 031: completude, soma e desenho', () => {
  it('lista todas as peças com armadura e a soma dos pesos bate com as peças do modelo, por bitola e no total', () => {
    const tf = tabelaFerrosDoProjeto(vitrine, { lang: 'pt' });
    const idsDaTabela = new Set(tf.grupos.flatMap((g) => g.elementoIds));
    let pecasComArmadura = 0;
    const pesoPorBitola = new Map<number, number>();
    let pesoTotal = 0;
    for (const e of Object.values(vitrine.elements)) {
      if (!e) continue;
      if (barrasDoElemento(vitrine, e.id).length === 0) continue;
      pecasComArmadura++;
      expect(idsDaTabela.has(e.id), `${e.id} (${e.kind}) fora da tabela`).toBe(true);
      for (const pos of posicoesDoElemento(vitrine, e.id)) {
        pesoPorBitola.set(pos.bitolaMm, (pesoPorBitola.get(pos.bitolaMm) ?? 0) + pos.pesoTotalKg);
        pesoTotal += pos.pesoTotalKg;
      }
    }
    expect(pecasComArmadura).toBeGreaterThan(100);
    for (const b of tf.resumo.porBitola) {
      expect(b.pesoBaseKg, `bitola ${b.bitolaMm}`).toBeCloseTo(pesoPorBitola.get(b.bitolaMm) ?? 0, 6);
    }
    expect([...pesoPorBitola.keys()].sort((a, b) => a - b)).toEqual(tf.resumo.porBitola.map((b) => b.bitolaMm));
    expect(tf.resumo.total.pesoBaseKg).toBeCloseTo(pesoTotal, 6);

    // As posições por bitola também batem com as linhas das peças.
    const pesoDasLinhas = new Map<number, number>();
    let totalLinhas = 0;
    for (const g of tf.grupos) {
      for (const p of g.posicoes) {
        pesoDasLinhas.set(p.bitolaMm, (pesoDasLinhas.get(p.bitolaMm) ?? 0) + p.pesoTotalKg);
        totalLinhas += p.pesoTotalKg;
      }
    }
    expect(totalLinhas).toBeCloseTo(pesoTotal, 6);
    for (const [bitola, peso] of pesoPorBitola) expect(pesoDasLinhas.get(bitola) ?? 0, `linhas bitola ${bitola}`).toBeCloseTo(peso, 6);
  });

  it('nenhuma linha do modelo falta no desenho impresso das folhas E-30x e os grupos quebrados repetem a marca com continuação', () => {
    conferirDesenhoDaTabela(vitrine, 'pt');
  });

  it('posições saem em ordem numérica dentro de cada peça; N1 e N2 existem no pilar e a sapata começa em N3 sem omissão', () => {
    const tf = tabelaFerrosDoProjeto(vitrine, { lang: 'pt' });
    for (const g of tf.grupos) {
      const nums = g.posicoes.map((p) => p.numero);
      expect(nums, `${g.marca} (${g.kind})`).toEqual([...nums].sort((a, b) => a - b));
      for (let i = 1; i < nums.length; i++) expect(nums[i], `${g.marca} repetido`).toBeGreaterThan(nums[i - 1]!);
    }
    for (const marca of ['B1', 'B4']) {
      const g = tf.grupos.find((x) => x.marca === marca)!;
      expect(g).toBeDefined();
      const labels = g.posicoes.map((p) => p.posicao);
      expect(labels.indexOf('N8')).toBeGreaterThanOrEqual(0);
      expect(labels.indexOf('N8')).toBeLessThan(labels.indexOf('N9'));
      expect(labels.indexOf('N9')).toBeLessThan(labels.indexOf('N10'));
    }
    // N1 e N2 não são barras omitidas da sapata: são as posições do pilar do conjunto (numeração única).
    const sapata = Object.values(vitrine.elements).find((e): e is Element => !!e && e.kind === 'footing' && (e as { marca?: string }).marca === 'S1')!;
    const pilarId = (sapata as { columnId?: string }).columnId!;
    const gPilar = tf.grupos.find((g) => g.elementoIds.includes(pilarId))!;
    const gSapata = tf.grupos.find((g) => g.elementoIds.includes(sapata.id))!;
    expect(gPilar.posicoes.map((p) => p.posicao)).toEqual(expect.arrayContaining(['N1', 'N2']));
    expect(gSapata.posicoes.map((p) => p.posicao)).toEqual(['N3', 'N4']);
  });

  it('caso pequeno fora da casa-vitrine: quebra de coluna com continuação, sem linha sem dono, em todos os idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const s = projetoPequeno(7);
      const sh = { ...newSheet(s.project, new Date(2026, 11, 24), 'E'), margins: { left: 25, right: 10, top: 160, bottom: 10 } };
      s.exec({ type: 'addSheet', sheet: sh });
      const r = colocarTabelaFerrosNaPrancha(s, sh.id);
      expect(r.blocos, lang).toBeGreaterThan(2);
      const folhas = folhasDaTabela(s.project, lang);
      expect(folhas.length, lang).toBe(r.paginas);
      const content = scheduleTableContent(s.project, { kind: 'scheduleTable', table: 'ferros' }, lang);
      const sufixo = ` (${tRender(lang, 'rn_rebar_continuation')})`;
      const todas = folhas.flatMap((f) => f.blocos);
      const continuacoes = folhas.flatMap((f) => f.textos.filter((x) => x.endsWith(sufixo)));
      let esperadas = 0;
      for (const b of todas) {
        const primeira = content.rows[b.linhaInicio];
        const ehCab = !!primeira && primeira.strong === true && ehLinhaDeGrupo(primeira.cells);
        if (b.linhaInicio > 0 && !ehCab) esperadas++;
      }
      expect(esperadas, lang).toBeGreaterThan(0);
      expect(continuacoes, lang).toHaveLength(esperadas);
      for (const c of continuacoes) expect(c.endsWith(sufixo), `${lang} ${c}`).toBe(true);
      // Todas as linhas do pequeno projeto estão no desenho, sem repetir nem sumir.
      const fixos = new Set([content.title, ...content.columns.map((c) => c.label)]);
      const impressos = folhas.flatMap((f) => f.textos).filter((t) => !fixos.has(t) && !t.endsWith(sufixo));
      const esperados = content.rows.flatMap((row) => row.cells.filter((c) => c !== ''));
      expect(impressos.slice().sort(), lang).toEqual(esperados.slice().sort());
    }
  }, 120_000);

  it('a folha E-303 de resumo de aço também soma o peso do modelo', () => {
    const tf = tabelaFerrosDoProjeto(vitrine, { lang: 'pt' });
    const view = { kind: 'scheduleTable' as const, table: 'resumoAco' as const };
    const content = scheduleTableContent(vitrine, view, 'pt');
    const total = content.rows.at(-1)!;
    expect(total.cells[0]).toBe('Total');
    expect(total.cells[3]).toBe(tf.resumo.total.pesoKg.toFixed(2).replace('.', ','));
    expect(folhasDaTabela(vitrine, 'pt', 'resumoAco').length).toBeGreaterThan(0);
  });
});
