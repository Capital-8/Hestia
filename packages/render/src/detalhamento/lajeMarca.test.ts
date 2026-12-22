import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeBeam, makeLevel, makeSlab, type Element, type Project } from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';
import { detalharLaje } from './laje.ts';

const OPC = { lang: 'pt' as const, perfil: 'cor' as const };

function projeto(): Project {
  const p = createEmptyProject();
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x' },
      { papel: 'malha', face: 'inferior', bitolaMm: 6.3, espacamentoCm: 15, direcao: 'y' },
    ],
  };
  const elements: Record<string, Element> = {};
  const add = (e: object, order: number): void => { const el = e as Element; elements[el.id] = { ...el, order } as Element; };
  add(makeSlab({ id: 'l_2bdfb1fa4', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }), 1);
  add(makeSlab({ id: 'l_c9e640af4', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 5, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 3 }, { x: 5, y: 3 }] }), 2);
  add(makeBeam({ id: 'v_2bdfb1fa4', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: 0 }, b: { x: 5, y: 0 }, marca: 'V1' }), 3);
  p.elements = elements;
  return p;
}

const todosOsTextos = (d: ReturnType<typeof detalharLaje>): string[] => [
  d.marca,
  ...d.desenhos.flatMap((x) => [x.titulo, ...x.lista.labels.map((l) => l.text)]),
];

describe('laje sem marca no detalhamento usa a marca automática, nunca o id interno', () => {
  it('título, desenho e tabela usam L1/L2 e não expõem o identificador interno', () => {
    const p = projeto();
    const a = detalharLaje(p, 'l_2bdfb1fa4', OPC);
    const b = detalharLaje(p, 'l_c9e640af4', OPC);
    expect(a.marca).toBe('L1');
    expect(b.marca).toBe('L2');
    for (const [d, id] of [[a, 'l_2bdfb1fa4'], [b, 'l_c9e640af4']] as const) {
      const textos = todosOsTextos(d);
      expect(textos.some((t) => t.includes(id)), `${id} no detalhe`).toBe(false);
      expect(textos.some((t) => t.includes('DIREÇÃO X'))).toBe(true);
      const tabela = d.desenhos.find((x) => x.id === 'tabela-ferros');
      expect(tabela?.lista.labels.some((l) => l.text.includes(d.marca)), `${id} na tabela`).toBe(true);
    }
  });

  it('a planta de armação do nível também usa L1/L2 nas lajes sem marca', () => {
    const d = detalharArmacaoDoNivel(projeto(), 'lv_0', OPC);
    const textos = d.desenhos.flatMap((x) => [x.titulo, ...x.lista.labels.map((l) => l.text)]);
    expect(textos).toEqual(expect.arrayContaining(['L1', 'L2']));
    expect(textos.some((t) => t.includes('l_2bdfb1fa4') || t.includes('l_c9e640af4'))).toBe(false);
  });
});
