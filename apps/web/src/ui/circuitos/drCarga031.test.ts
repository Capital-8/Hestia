import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  createEmptyProject,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { conferirEletrica } from './conferirEletrica.ts';

const circ = (id: string, nome: string, va: number): CircuitoEletrico => ({
  id, nome, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 220, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: va }],
});

function projeto(): Project {
  const p = createEmptyProject('dr-conferir');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, rotulo: 'DPS' },
    { id: 'dr', tipo: 'DR4P', polos: 4, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1', 'c2', 'c3', 'c4'] },
    { id: 'm1', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1' },
    { id: 'm2', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c2' },
    { id: 'm3', tipo: '2P', polos: 2, corrente: 25, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c3' },
    { id: 'm4', tipo: '2P', polos: 2, corrente: 10, curva: 'C', ligado: true, fase: 'T', circuitoId: 'c4' },
  ];
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QDX', modulos,
  } as Component;
  p.circuitosEletricos = {
    c1: circ('c1', 'C1', 5500),
    c2: circ('c2', 'C2', 5500),
    c3: circ('c3', 'C3', 5500),
    c4: circ('c4', 'C4', 1500),
  };
  return p;
}

describe('conferir elétrica: aviso de DR menor que a carga nos sete idiomas', () => {
  it('traz o aviso com as duas correntes em português e inglês, sem bloquear', () => {
    const p = projeto();
    const pt = conferirEletrica(p, 'pt').find((i) => i.codigo === 'dr_abaixo_carga')!;
    expect(pt.gravidade).toBe('aviso');
    expect(pt.texto).toContain('DR menor que a carga dos circuitos dele');
    expect(pt.texto).toContain('25');
    expect(pt.texto).toContain('56,8');
    const en = conferirEletrica(p, 'en').find((i) => i.codigo === 'dr_abaixo_carga')!;
    expect(en.texto).toContain('RCD smaller than the load of its circuits');
    expect(en.texto).toContain('25');
    expect(en.texto).toContain('56.8');
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const item = conferirEletrica(p, lang).find((i) => i.codigo === 'dr_abaixo_carga')!;
      expect(item.texto, lang).toContain('25');
      expect(item.texto, lang).toContain(lang === 'pt' || lang === 'es' || lang === 'de' || lang === 'fr' || lang === 'it' || lang === 'pl' ? '56,8' : '56.8');
    }
  });
});
