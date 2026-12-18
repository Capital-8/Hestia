import { casaDeTresComodos, comComponentes, componenteDeTeste, familiaPlacaTeste } from '@hestia/engine';
import type { Project, SheetViewport } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';

/* 0.3.0: quadros de especificação e notas na prancha. */

const EXT = 'fam_inc_extintor_pqs';
const FUMACA = 'fam_inc_detector_fumaca';

function cena(): Project {
  const p = comComponentes(casaDeTresComodos({ familias: [familiaPlacaTeste(FUMACA)] }), [
    componenteDeTeste('e1', EXT, 2.5, 3.5),
    componenteDeTeste('d1', FUMACA, 7.5, 5.5),
  ]);
  return {
    ...p,
    preventivoEspecificacoes: { central: { modelo: 'Central do projeto', tensao: '24 V' } },
    preventivoNotasGerais: ['Nota própria 1', 'Nota própria 2'],
  };
}

function viewport(p: Project, view: Parameters<typeof mepSheetSizeMm>[1]): SheetViewport {
  return { id: 'vp', view, at: { x: 20, y: 20 }, size: mepSheetSizeMm(p, view)!, scale: 100 };
}

describe('quadros de especificação e notas do preventivo na prancha', () => {
  it('um quadro por equipamento: título, quatro campos e valores do projeto sobre o padrão', () => {
    const p = cena();
    const view = { kind: 'preventivoTable' as const, equipamento: 'central' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view, 'pt').texts.map((x) => x.text);
    expect(textos).toContain('Quadro de especificação — Central de alarme');
    expect(textos).toEqual(expect.arrayContaining(['Modelo', 'Tensão', 'Autonomia', 'Grau de proteção']));
    expect(textos).toContain('Central do projeto');
    expect(textos).toContain('24 V');
    // Campo não editado continua com o padrão marcado (conferir).
    expect(textos.some((x) => x.includes('24 h') && x.includes('(conferir)'))).toBe(true);
    // Outro idioma: título e rótulos próprios.
    const en = mepSheetPartsOf(p, vp, view, 'en').texts.map((x) => x.text);
    expect(en).toContain('Specification table — Alarm control panel');
    expect(en).toEqual(expect.arrayContaining(['Model', 'Voltage', 'Autonomy', 'Protection degree']));
  });

  it('quadro de notas gerais editável: imprime as notas do projeto na ordem e cresce com mais linhas', () => {
    const p = cena();
    const view = { kind: 'preventivoNotes' as const };
    const vp = viewport(p, view);
    const textos = mepSheetPartsOf(p, vp, view, 'pt').texts.map((x) => x.text);
    expect(textos).toContain('Notas gerais do preventivo');
    expect(textos).toContain('Nota própria 1');
    expect(textos).toContain('Nota própria 2');
    const tamanho = mepSheetSizeMm(p, view)!;
    const maior = mepSheetSizeMm({ ...p, preventivoNotasGerais: ['1', '2', '3', '4', '5'] }, view)!;
    expect(maior.h).toBeGreaterThan(tamanho.h);
    expect(mepSheetPartsOf({ ...p, preventivoNotasGerais: [] }, vp, view, 'pt').texts.some((x) => x.text === 'Sem itens')).toBe(true);
  });

  it('tamanho da caixa: tabela de especificação tem 200 mm de largura', () => {
    const p = cena();
    expect(mepSheetSizeMm(p, { kind: 'preventivoTable', equipamento: 'detector' })!.w).toBe(200);
    expect(mepSheetSizeMm(p, { kind: 'preventivoNotes' })!.w).toBe(200);
  });
});
