import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import * as engine from '@hestia/engine';
import { defaultUnits } from '@hestia/model';
import { chavesCsv as beamKeys } from '../BeamScheduleDialog.tsx';
import { chavesCsv as openingKeys } from '../OpeningScheduleDialog.tsx';
import { chavesCsv as roomKeys } from '../RoomScheduleDialog.tsx';
import { chavesCsv as wallKeys } from '../WallScheduleDialog.tsx';
import { agruparLinhas, somar, type CamposDeGrupo } from './agrupar.ts';
import type { ColunaTela } from './colunas.ts';
import { csvDaTabela, lerCsv } from './csv.ts';
import { projetoDeTeste } from './projetoTeste.ts';
import { TabelaElementos } from './TabelaElementos.tsx';

const p = projetoDeTeste();
const u = defaultUnits('pt');
const opcoes = { niveis: p.levels.map((l) => l.id), comparar: (a: string, b: string) => a.localeCompare(b) };
const sub = (n: string): string => `Subtotal ${n}`;

const vigas = engine.buildBeamSchedule(p).rows;
type Viga = (typeof vigas)[number];
const CAMPOS: CamposDeGrupo<Viga> = { tipo: (r) => [r.typeId, r.typeName], nivel: (r) => [r.levelId, r.levelName] };

describe('agrupar por tipo ou nível', () => {
  it('sem agrupamento não há grupos', () => {
    expect(agruparLinhas(vigas, '', CAMPOS, opcoes)).toBeNull();
  });

  it('nível segue a ordem do projeto e cada linha fica em um só grupo', () => {
    const g = agruparLinhas([...vigas].reverse(), 'nivel', CAMPOS, opcoes)!;
    expect(g.map((x) => x.id)).toEqual(p.levels.map((l) => l.id).filter((id) => vigas.some((r) => r.levelId === id)));
    expect(g.flatMap((x) => x.linhas)).toHaveLength(vigas.length);
  });

  it('a soma dos subtotais é o total das linhas', () => {
    for (const por of ['tipo', 'nivel'] as const) {
      const g = agruparLinhas(vigas, por, CAMPOS, opcoes)!;
      const total = engine.sumBeamRows(vigas);
      for (const campo of ['length', 'volume', 'areaFormwork', 'cost'] as const) {
        expect(somar(g, (x) => somar(x.linhas, (r) => r[campo]))!).toBeCloseTo(total[campo], 9);
      }
    }
  });
});

const num = (s: string): number => Number(s.replace(/\./g, '').replace(',', '.'));

describe('CSV agrupado', () => {
  const gerar = (l: Viga[]): string => engine.beamScheduleToCsv(l, engine.sumBeamRows(l), u);
  const grupos = agruparLinhas(vigas, 'tipo', CAMPOS, opcoes)!;

  it('um subtotal por grupo, na ordem da tela, e o total no fim', () => {
    const doc = lerCsv(csvDaTabela({ linhas: vigas, gerar, chaves: beamKeys, ocultas: new Set(), grupos, rotuloSubtotal: sub }));
    expect(doc).toHaveLength(1 + vigas.length + grupos.length + 1);
    const subtotais = doc.filter((l) => l[0]!.startsWith('Subtotal '));
    expect(subtotais.map((l) => l[0])).toEqual(grupos.map((g) => sub(g.titulo)));
    const total = doc.at(-1)!;
    const coluna = beamKeys().indexOf('length');
    expect(subtotais.reduce((a, l) => a + num(l[coluna]!), 0)).toBeCloseTo(num(total[coluna]!), 6);
    expect(total).toEqual(lerCsv(gerar(grupos.flatMap((g) => g.linhas))).at(-1));
  });

  it('primeira coluna escondida: cada subtotal e o total mantêm o rótulo', () => {
    const doc = lerCsv(csvDaTabela({ linhas: vigas, gerar, chaves: beamKeys, ocultas: new Set(['mark']), grupos, rotuloSubtotal: sub }));
    expect(doc.flat().filter((c) => c.startsWith('Subtotal '))).toHaveLength(grupos.length);
    expect(doc.flat()).toContain('Total');
  });

  it('coluna que só alguns grupos têm continua alinhada', () => {
    const base = engine.buildWallSchedule(p).rows.slice(0, 4);
    // Só o primeiro grupo tem recorte: volume bruto diferente do líquido.
    const linhas = base.map((r, i) => ({ ...r, levelId: i < 2 ? 'a' : 'b', levelName: i < 2 ? 'A' : 'B', volume: 1, grossVolume: i < 2 ? 2 : 1 }));
    const g = agruparLinhas(linhas, 'nivel', { nivel: (r) => [r.levelId, r.levelName] }, { ...opcoes, niveis: ['a', 'b'] })!;
    const doc = lerCsv(csvDaTabela({ linhas, gerar: (l) => engine.scheduleToCsv(l, engine.sumWallRows(l), u), chaves: wallKeys, ocultas: new Set(), grupos: g, rotuloSubtotal: sub }));
    expect(new Set(doc.map((l) => l.length))).toEqual(new Set([wallKeys(linhas).length]));
    const subB = doc.find((l) => l[0] === 'Subtotal B')!;
    expect(subB.at(-1)).toBe(subB[wallKeys(linhas).indexOf('volume')]);
  });

  it('ambientes por nível: sem repetir o subtotal que o CSV sem agrupamento já traz', () => {
    const rows = engine.buildRoomSchedule(p).rows;
    const g = agruparLinhas(rows, 'nivel', { nivel: (r) => [r.levelId, r.levelName] }, opcoes)!;
    const doc = lerCsv(csvDaTabela({ linhas: rows, gerar: (l) => engine.roomScheduleToCsv(l, engine.sumRoomRows(l), u), chaves: roomKeys, ocultas: new Set(), grupos: g, rotuloSubtotal: sub }));
    expect(doc).toHaveLength(1 + rows.length + g.length + 1);
  });
});

describe('grupo sem valor', () => {
  const vaos = engine.buildOpeningSchedule(p, 'pt').rows;
  const semCusto = vaos.map((r) => ({ ...r, unitCost: null, totalCost: null }));
  const campos = { tipo: (r: (typeof vaos)[number]) => [r.typeId, r.typeName] as const };

  it('a soma é nula, não zero', () => {
    expect(somar(semCusto, (r) => r.totalCost)).toBeNull();
    expect(somar([{ v: null }, { v: 2 }], (r) => r.v)).toBe(2);
  });

  it('na tela, subtotal e total geral ficam vazios como as linhas', () => {
    type L = { id: string; custo: number | null };
    const linhas: L[] = [{ id: 'a', custo: null }, { id: 'b', custo: null }];
    const colunas: ColunaTela<L>[] = [
      { id: 'id', titulo: 'I', celula: (r) => r.id },
      { id: 'custo', titulo: 'C', num: true, soma: (r) => r.custo, formatoSoma: (v) => v.toFixed(2), celula: () => '' },
    ];
    const grupos = [{ id: 'g', titulo: 'G', linhas }];
    const html = renderToStaticMarkup(createElement(TabelaElementos<L>, { colunas, linhas, grupos, chave: (r) => r.id, sort: null, onSort: () => undefined }));
    expect(html).toContain('wsched-total-geral');
    expect(html).not.toContain('0.00');
  });

  it('no CSV agrupado, o subtotal de custo não cadastrado fica vazio', () => {
    const g = agruparLinhas(semCusto, 'tipo', campos, opcoes)!;
    const chaves = openingKeys(['totalCost'], false);
    const doc = lerCsv(csvDaTabela({ linhas: semCusto, gerar: (l) => engine.openingScheduleToCsv(l, engine.sumOpeningRows(l), u, 'pt', ['totalCost']), chaves, ocultas: new Set(), grupos: g, rotuloSubtotal: sub }));
    const col = chaves(semCusto).indexOf('totalCost');
    const subtotais = doc.filter((l) => l[0]!.startsWith('Subtotal '));
    expect(subtotais).toHaveLength(g.length);
    expect(subtotais.map((l) => l[col])).toEqual(g.map(() => ''));
  });
});

describe('projeto grande', () => {
  it('milhares de linhas: agrupar e desenhar só a faixa visível', () => {
    const grande = engine.buildBeamSchedule(projetoDeTeste(700)).rows;
    expect(grande.length).toBeGreaterThan(4000);
    const colunas: ColunaTela<Viga>[] = [
      { id: 'mark', titulo: 'M', celula: (r) => r.mark },
      { id: 'volume', titulo: 'V', num: true, soma: (r) => r.volume, celula: (r) => r.volume },
    ];
    const t0 = performance.now();
    const grupos = agruparLinhas(grande, 'tipo', CAMPOS, opcoes)!;
    const html = renderToStaticMarkup(createElement(TabelaElementos<Viga>, { colunas, linhas: grande, grupos, chave: (r) => r.beamId, sort: null, onSort: () => undefined }));
    const ms = performance.now() - t0;
    console.log(`[tabelas] ${grande.length} linhas agrupadas e desenhadas em ${ms.toFixed(0)} ms`);
    expect(html.match(/<tr/g)!.length).toBeLessThan(60);
    expect(html).toContain('wsched-total-geral');
    expect(ms).toBeLessThan(1500);
  });
});
