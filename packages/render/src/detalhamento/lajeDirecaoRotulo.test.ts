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
      { papel: 'malha', face: 'superior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'superior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  const base = { ...makeSlab({ id: 'l', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 3 }, { x: 0, y: 3 }] }), order: 1, marca: 'L1' } as Slab;
  p.elements.l = base;
  if (graus !== 0) applyCommand(p, { type: 'transform', ids: ['l'], transform: { kind: 'rotate', about: { x: 0, y: 0 }, angle: (graus * Math.PI) / 180 } });
  applyCommand(p, { type: 'updateElements', ids: ['l'], patch: { direcaoArmadura: { modo: 'angulo', graus } } });
  return p;
}

const plantas = (p: Project) => detalharLaje(p, 'l', OPC).desenhos.filter((d) => /^planta-(positiva|negativa)-/.test(d.id));
const labels = (p: Project) => detalharLaje(p, 'l', OPC).desenhos.flatMap((d) => d.lista.labels.map((l) => l.text));

describe('rótulo da planta e do corte mostra a direção real das barras no desenho', () => {
  it.each([0, 90, 180])('direção %i°: eixo X/Y pelo eixo em que as barras correm, nas duas faces', (graus) => {
    const p = projeto(graus);
    const ps = plantas(p);
    expect(ps).toHaveLength(4);
    for (const d of ps) {
      // O sufixo do id é o eixo do desenho em que a barra corre (x = horizontal/u; y = vertical/v).
      if (d.id.endsWith('-x')) {
        expect(d.titulo, d.id).toContain('DIREÇÃO X');
        expect(d.titulo, d.id).not.toContain('DIREÇÃO Y');
      } else {
        expect(d.titulo, d.id).toContain('DIREÇÃO Y');
        expect(d.titulo, d.id).not.toContain('DIREÇÃO X');
      }
    }
    const todos = labels(p).join('|');
    for (const face of ['inf', 'sup']) for (const eixo of ['X', 'Y']) expect(todos, `${graus}° ${face} ${eixo}`).toContain(`(${face}. ${eixo})`);
  });

  it.each([30, 120])('direção intermediária %i°: título e chamadas indicam o ângulo real de cada barra', (graus) => {
    const p = projeto(graus);
    const ps = plantas(p);
    expect(ps).toHaveLength(4);
    for (const d of ps) {
      if (d.id.endsWith('-x')) expect(d.titulo, d.id).toContain('DIREÇÃO 30°');
      else expect(d.titulo, d.id).toContain('DIREÇÃO 120°');
    }
    for (const face of ['inf', 'sup']) for (const ang of ['30°', '120°']) expect(labels(p).join('|')).toContain(`(${face}. ${ang})`);
    expect(labels(p).join('|')).not.toContain('(inf. X)');
    expect(labels(p).join('|')).not.toContain('(sup. X)');
  });
});
