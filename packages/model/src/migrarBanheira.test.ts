import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEmptyProject } from './defaults.ts';
import { FAMILIA_BANHEIRA_APOIO } from './familia/biblioteca/banhoBanheiras.ts';
import type { Familia } from './familia/tipos.ts';
import { migrateProject } from './migrate.ts';

/** Família como um projeto salvo pela versão anterior a carregava. */
const ANTIGA = JSON.parse(readFileSync(new URL('./__fixtures__/banheiraApoio029.json', import.meta.url), 'utf8')) as Familia;
const abrir = (familia: Familia) => {
  const salvo = JSON.stringify({ ...createEmptyProject('t'), componentFamilies: { [familia.id]: familia } });
  return { salvo, familia: migrateProject(JSON.parse(salvo)).componentFamilies![familia.id]! };
};

describe('banheira oval em projeto salvo antes', () => {
  it('projeto antigo abre com o símbolo atual, sem mexer no resto da família', () => {
    const { salvo, familia } = abrir(ANTIGA);
    expect(familia.simbolos).toEqual(FAMILIA_BANHEIRA_APOIO.simbolos);
    expect({ ...familia, simbolos: ANTIGA.simbolos }).toEqual(ANTIGA);
    expect(salvo).toContain('L - P * 0.5');
  });

  it('símbolo editado pelo usuário não muda', () => {
    const editada = structuredClone(ANTIGA);
    editada.simbolos![0]!.primitivos.push({ tipo: 'circulo', centro: ['L / 2', 'P / 2'], raio: '45' });
    expect(abrir(editada).familia.simbolos).toEqual(editada.simbolos);
  });

  it('um único ponto movido também conta como edição', () => {
    const editada = structuredClone(ANTIGA);
    const mascara = editada.simbolos![0]!.primitivos[0] as { pontos: [string, string][] };
    mascara.pontos[5] = ['L', 'P / 3'];
    expect(abrir(editada).familia.simbolos).toEqual(editada.simbolos);
  });

  it('projeto novo fica como está', () => {
    expect(abrir(structuredClone(FAMILIA_BANHEIRA_APOIO)).familia.simbolos).toEqual(FAMILIA_BANHEIRA_APOIO.simbolos);
  });
});
