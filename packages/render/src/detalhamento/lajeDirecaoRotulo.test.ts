import { describe, expect, it } from 'vitest';
import { applyCommand, createEmptyProject, makeSlab, type Project, type Slab } from '@hestia/model';
import { detalharLaje } from './laje.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

function projeto(graus: number): Project {
  const p = createEmptyProject();
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  const base = { ...makeSlab({ id: 'l', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 3 }, { x: 0, y: 3 }] }), order: 1, marca: 'L1' } as Slab;
  p.elements.l = base;
  if (graus !== 0) applyCommand(p, { type: 'transform', ids: ['l'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: (graus * Math.PI) / 180 } });
  applyCommand(p, { type: 'updateElements', ids: ['l'], patch: { direcaoArmadura: { modo: 'angulo', graus } } });
  return p;
}

const plantas = (p: Project) => detalharLaje(p, 'l', OPC).desenhos.filter((d) => /^planta-(positiva|negativa)-/.test(d.id));
const corteLabels = (p: Project) => detalharLaje(p, 'l', OPC).desenhos.filter((d) => /^corte-/.test(d.id)).flatMap((d) => d.lista.labels.map((l) => l.text));

describe('rótulo da planta e do corte segue a regra, não o quadro girado', () => {
  it('direção 0° e 30°: a regra X corre no eixo u e é rotulada DIREÇÃO X', () => {
    for (const graus of [0, 30]) {
      const ps = plantas(projeto(graus));
      expect(ps).toHaveLength(2);
      for (const d of ps) expect(d.titulo).toContain(d.id!.endsWith('-x') ? 'DIREÇÃO X' : 'DIREÇÃO Y');
      expect(corteLabels(projeto(graus)).join('|')).toContain('(inf. X)');
      expect(corteLabels(projeto(graus)).join('|')).toContain('(inf. Y)');
    }
  });

  it('direção 90°: giro zero, a regra X corre no eixo v e as plantas saem rotuladas DIREÇÃO X; o eixo u é a regra Y', () => {
    const ps = plantas(projeto(90));
    expect(ps).toHaveLength(2);
    const porEixo = new Map(ps.map((d) => [d.id!, d.titulo]));
    // O tipo só tem malha inferior: a planta u é a regra Y e a planta v é a regra X.
    expect(porEixo.get('planta-positiva-y')).toContain('DIREÇÃO X');
    expect(porEixo.get('planta-positiva-x')).toContain('DIREÇÃO Y');
    expect([...porEixo.values()].filter((t) => t.includes('DIREÇÃO Y'))).toHaveLength(1);
  });

  it('direção 120°: giro 30°, a regra X corre no eixo v do quadro girado e mantém o rótulo DIREÇÃO X', () => {
    const ps = plantas(projeto(120));
    expect(ps).toHaveLength(2);
    for (const d of ps) expect(d.titulo).toContain(d.id!.endsWith('-y') ? 'DIREÇÃO X' : 'DIREÇÃO Y');
    const labels = corteLabels(projeto(120)).join('|');
    expect(labels).toContain('(inf. X)');
    expect(labels).toContain('(inf. Y)');
  });
});
