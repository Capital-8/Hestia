import { montarDiagramaUnifilar } from '@hestia/engine';
import { createEmptyProject, familiaDaBiblioteca, type CircuitoEletrico, type Component, type ModuloQuadro } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { unifilarPartsOf } from './unifilar.ts';

/*
 * Julgamento 031, item 3: o diagrama unifilar lê o geral, os diferenciais e o surto da MONTAGEM do quadro (módulos
 * da placa), e não só dos valores soltos da instância. Assim o "Geral —" some quando a placa tem disjuntor geral.
 */

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, rotulo: 'Geral' },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true, rotulo: 'DR' },
  { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' },
  { id: 'd1', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: true, circuitoId: 'c1' },
];

function cena(): ReturnType<typeof createEmptyProject> {
  const fam = structuredClone(familiaDaBiblioteca('fam_quadro_distribuicao_eletrico')!);
  const tom = structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!);
  const p = createEmptyProject('pt');
  p.componentFamilies = { [fam.id]: fam, [tom.id]: tom };
  p.elements.qd = { id: 'qd', kind: 'component', familyId: fam.id, typeId: null, levelId: 'lv_0', order: 0, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos: structuredClone(MODULOS) } as Component;
  p.elements.t1 = { id: 't1', kind: 'component', familyId: tom.id, typeId: null, levelId: 'lv_0', order: 0, x: 3, y: 0, z: 0, rotation: 0, mirrored: false, mark: 't1' } as Component;
  p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } as CircuitoEletrico };
  p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
  return p;
}

const textos = (p: ReturnType<typeof cena>): string => unifilarPartsOf(p, { id: 'v', view: { kind: 'unifilar', quadroId: 'qd' }, at: { x: 20, y: 30 }, size: { w: 160, h: 110 }, scale: 50 }, 'pt').texts.map((t) => t.text).join(' | ');

describe('031: unifilar coerente com a montagem do quadro', () => {
  it('geral, DR e DPS saem dos módulos da montagem e o texto deixa de ser "Geral —"', () => {
    const p = cena();
    const a = montarDiagramaUnifilar(p, 'qd').alimentacao;
    expect(a.disjuntorGeralA).toBe(63);
    expect(a.dr).toBe(true);
    expect(a.dps).toBe(true);
    const t = textos(p);
    expect(t).toContain('Geral 63 A');
    expect(t).not.toContain('Geral —');
    expect(t).toContain('DR');
    expect(t).toContain('DPS');
  });

  it('sem módulos de geral/DR/DPS mas com valores declarados na instância continua lendo a instância', () => {
    const p = cena();
    (p.elements.qd as Component).modulos = [{ id: 'd1', tipo: '1P', polos: 1, corrente: 16, ligado: true, circuitoId: 'c1' }];
    (p.elements.qd as Component).values = { disjuntorGeral: 40, dr: true, dps: true };
    const a = montarDiagramaUnifilar(p, 'qd').alimentacao;
    expect(a).toMatchObject({ disjuntorGeralA: 40, dr: true, dps: true });
  });
});
