import { describe, expect, it } from 'vitest';

import { defaultUnits } from '@hestia/model';
import * as engine from '@hestia/engine';
import { chavesCsv as beam } from '../BeamScheduleDialog.tsx';
import { chavesCsv as ceiling } from '../CeilingScheduleDialog.tsx';
import { chavesCsv as column } from '../ColumnScheduleDialog.tsx';
import { chavesCsv as floor } from '../FloorScheduleDialog.tsx';
import { chavesCsv as footing } from '../FootingScheduleDialog.tsx';
import { chavesCsv as opening } from '../OpeningScheduleDialog.tsx';
import { chavesCsv as ramp } from '../RampScheduleDialog.tsx';
import { chavesCsv as roof } from '../RoofScheduleDialog.tsx';
import { chavesCsv as room } from '../RoomScheduleDialog.tsx';
import { chavesCsv as slab } from '../SlabScheduleDialog.tsx';
import { chavesCsv as stair } from '../StairScheduleDialog.tsx';
import { chavesCsv as wall } from '../WallScheduleDialog.tsx';
import { csvDaTabela, escreverCsv, filtrarColunas, lerCsv } from './csv.ts';
import { alternarColuna, colunasVisiveis } from './modelo.ts';
import { projetoDeTeste } from './projetoTeste.ts';

const p = projetoDeTeste();
const u = defaultUnits('pt');

interface Caso {
  nome: string;
  linhas: unknown[];
  gerar: (l: never[]) => string;
  chaves: (l: never[]) => readonly string[];
}
const caso = <R,>(nome: string, linhas: R[], gerar: (l: R[]) => string, chaves: (l: readonly R[]) => readonly string[]): Caso => ({ nome, linhas, gerar, chaves }) as unknown as Caso;

const CASOS: Caso[] = [
  caso('paredes', engine.buildWallSchedule(p).rows, (l) => engine.scheduleToCsv(l, engine.sumWallRows(l), u), wall),
  caso('pisos', engine.buildFloorSchedule(p).rows, (l) => engine.floorScheduleToCsv(l, engine.sumFloorRows(l), u), floor),
  caso('lajes', engine.buildSlabSchedule(p).rows, (l) => engine.slabScheduleToCsv(l, engine.sumSlabRows(l), u), slab),
  caso('forros', engine.buildCeilingSchedule(p).rows, (l) => engine.ceilingScheduleToCsv(l, engine.sumCeilingRows(l), u), ceiling),
  caso('telhados', engine.buildRoofSchedule(p).rows, (l) => engine.roofScheduleToCsv(l, engine.sumRoofRows(l), u), roof),
  caso('escadas', engine.buildStairSchedule(p).rows, (l) => engine.stairScheduleToCsv(l, engine.sumStairRows(l), u), stair),
  caso('rampas', engine.buildRampSchedule(p).rows, (l) => engine.rampScheduleToCsv(l, engine.sumRampRows(l), u), ramp),
  caso('ambientes', engine.buildRoomSchedule(p).rows, (l) => engine.roomScheduleToCsv(l, engine.sumRoomRows(l), u), room),
  caso('portas e janelas', engine.buildOpeningSchedule(p, 'pt', { executivo: true }).rows, (l) => engine.openingScheduleToCsv(l, engine.sumOpeningRows(l), u, 'pt', ['unitCost'], true), opening(['unitCost'], true)),
  caso('pilares', engine.buildColumnSchedule(p).rows, (l) => engine.columnScheduleToCsv(l, engine.sumColumnRows(l), u), column),
  caso('vigas', engine.buildBeamSchedule(p).rows, (l) => engine.beamScheduleToCsv(l, engine.sumBeamRows(l), u), beam),
  caso('sapatas', engine.buildFootingSchedule(p).rows, (l) => engine.footingScheduleToCsv(l, engine.sumFootingRows(l), u), footing),
];

describe('CSV com as colunas escolhidas', () => {
  it.each(CASOS)('$nome: um id por coluna do CSV do engine, igual ao de hoje sem coluna escondida', ({ linhas, gerar, chaves }) => {
    expect(linhas.length).toBeGreaterThan(0);
    const texto = gerar(linhas as never[]);
    const lido = lerCsv(texto);
    expect(chaves(linhas as never[])).toHaveLength(lido[0]!.length);
    expect(escreverCsv(lido)).toBe(texto);
    expect(csvDaTabela({ linhas, gerar: gerar as never, chaves: chaves as never, ocultas: new Set() })).toBe(texto);
  });

  it.each(CASOS)('$nome: a coluna escondida sai do CSV e o rótulo Total continua', ({ linhas, gerar, chaves }) => {
    const ids = chaves(linhas as never[]);
    const primeira = ids[0]!;
    const saida = lerCsv(csvDaTabela({ linhas, gerar: gerar as never, chaves: chaves as never, ocultas: new Set([primeira]) }));
    const antes = lerCsv(gerar(linhas as never[]));
    const fora = ids.filter((id) => id.split('#')[0] === primeira).length;
    expect(saida[0]).toHaveLength(antes[0]!.length - fora);
    expect(saida[0]).not.toContain(antes[0]![0]);
    expect(saida.some((l) => l.includes('TOTAL') || l.includes('Total'))).toBe(true);
  });

  it('célula com ";" e aspas continua uma só célula', () => {
    expect(filtrarColunas(lerCsv('\uFEFFa;b;c\r\n"x;""y""";2;3\r\n'), ['a', 'b', 'c'], new Set(['b']))).toEqual([['a', 'c'], ['"x;""y"""', '3']]);
  });
});

describe('escolha de colunas', () => {
  const cols = [{ id: 'a' }, { id: 'b' }];
  it('sempre sobra ao menos uma coluna', () => {
    const so = alternarColuna(new Set(), 'a', ['a', 'b']);
    expect([...so]).toEqual(['a']);
    expect(alternarColuna(so, 'b', ['a', 'b'])).toBe(so);
    expect(colunasVisiveis(cols, new Set(['a', 'b']))).toHaveLength(2);
  });
});
