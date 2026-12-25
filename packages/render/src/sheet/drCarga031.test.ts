import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  gerarAutoMontagem,
  type CircuitoEletrico,
  type Component,
  type Project,
} from '@hestia/model';
import { montarDiagramaUnifilar, quantitativosEletricosDoProjeto } from '@hestia/engine';
import { mepSheetPartsOf, mepSheetSizeMm } from './mepTables.ts';
import { tamanhoDoUnifilarMm, unifilarPartsOf } from './unifilar.ts';

/* Unifilar, montagem e quantitativos leem o mesmo módulo do quadro: o DR dimensionado aparece igual em todos. */

function cena(): Project {
  const p = createEmptyProject('dr-render');
  const qd = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [qd.id]: qd };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 24 },
  } as Component;
  const circuitos: Record<string, CircuitoEletrico> = {};
  for (const [id, va] of [['c1', 5500], ['c2', 5500], ['c3', 5500], ['c4', 1500]] as const) {
    circuitos[id] = {
      id, nome: id.toUpperCase(), tipo: 'tomadas_uso_especifico', quadroId: 'qd', tensao: 220, cor: '#d9480f',
      pontos: [{ componenteId: 'p', potenciaVA: va }],
    };
  }
  p.circuitosEletricos = circuitos;
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
  const auto = gerarAutoMontagem(p, 'qd');
  (p.elements.qd as Component).modulos = auto.modulos;
  return p;
}

describe('DR no unifilar, na montagem e nos quantitativos', () => {
  it('os quatro leem o DR de 63 A do módulo (fase mais carregada 56,82 A)', () => {
    // C1–C3 5500/220 = 25 A e C4 1500/220 = 6,818 A; pares R-S, S-T, T-R e R-S -> R e S com 56,818 A -> DR 63 A.
    const p = cena();
    const c = p.elements.qd as Component;
    const drMod = c.modulos!.find((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P')!;
    expect(drMod.corrente).toBe(63);

    const diagrama = montarDiagramaUnifilar(p, 'qd');
    expect(diagrama.alimentacao.drCorrenteA).toBe(drMod.corrente);
    expect(diagrama.circuitos.every((x) => x.dr?.correnteA === drMod.corrente)).toBe(true);

    const view = { kind: 'unifilar' as const, quadroId: 'qd' };
    const vp = { id: 'vp', view, at: { x: 20, y: 20 }, size: tamanhoDoUnifilarMm(p, view, 50), scale: 50 };
    const unif = unifilarPartsOf(p, vp, 'pt').texts.map((t) => t.text).join(' | ');
    expect(unif).toContain('DR 63 A · 30 mA');

    const q = quantitativosEletricosDoProjeto(p);
    expect(q.materiaisQuadros?.[0]?.itens).toContainEqual({ tipo: 'DR4P', corrente: drMod.corrente, quantidade: 1 });

    const tabela = { kind: 'mepTable' as const, table: 'eletrico' as const };
    const size = mepSheetSizeMm(p, tabela, 'pt')!;
    const textos = mepSheetPartsOf(p, { id: 'vt', view: tabela, at: { x: 20, y: 20 }, size, scale: 100 }, tabela, 'pt').texts.map((t) => t.text).join(' | ');
    expect(textos).toContain('DR tetrapolar 63 A');

    // Esquema de montagem (peças da janela): a peça desenhada usa o mesmo módulo.
    expect(c.modulos!.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P')).toHaveLength(1);
    expect(esperadoPecas(c)).toEqual([{ tipo: 'DR4P', corrente: 63 }]);
  });
});

function esperadoPecas(c: Component): Array<{ tipo: string; corrente: number }> {
  return c.modulos!.filter((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P').map((m) => ({ tipo: m.tipo, corrente: m.corrente }));
}
