import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeRoom,
  makeWall,
  type Project,
  type Room,
  type Wall,
} from '@hestia/model';
import { PisoAntiderrapante3d } from './pisoAntiderrapante3d.ts';

const P = (x: number, y: number) => ({ x, y });

function grade(total: number): Project {
  const p = createEmptyProject('grade3d');
  const cols = 16;
  const largura = cols * 10;
  const altura = 100;
  const anel = [P(0, 0), P(largura, 0), P(largura, altura), P(0, altura)];
  anel.forEach((a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i } as Wall;
  });
  p.levels[0]!.roomSeparators = [
    ...Array.from({ length: cols - 1 }, (_, i) => ({ id: `sv${i}`, a: P((i + 1) * 10, 0), b: P((i + 1) * 10, altura) })),
    ...Array.from({ length: 9 }, (_, i) => ({ id: `sh${i}`, a: P(0, (i + 1) * 10), b: P(largura, (i + 1) * 10) })),
  ];
  for (let i = 0; i < total; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    p.elements[`r${i}`] = {
      ...makeRoom({ id: `r${i}`, levelId: 'lv_0', name: `Sala ${i}`, number: String(i), point: P(col * 10 + 5, row * 10 + 5) }),
      order: 100 + i,
      pisoAntiderrapante: 'Classe 2',
    } as Room;
  }
  return p;
}

const semOcultos = new Set<string>();
const tudoVisivel = () => true;

describe('fluidez do piso antiderrapante no 3D', () => {
  it('150 ambientes: cada malha é criada uma vez; inserir ou mover um sem marcação não refaz; mover/inserir marcado refaz só o dele', () => {
    const s = new ProjectStore(grade(150));
    const camada = new PisoAntiderrapante3d();
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    expect(camada.estatisticas()).toEqual({ geometriasCriadas: 150, elementos: 150 });
    const malhaDeR0 = camada.geometriaDoElemento('r0');
    const malhaDeR1 = camada.geometriaDoElemento('r1');

    // Mesmo projeto e mudança de elemento sem marcação: nenhuma malha nova.
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    s.exec({ type: 'addRoom', room: makeRoom({ id: 'comum', levelId: 'lv_0', name: 'Comum', number: '998', point: P(155, 95) }) });
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    expect(camada.estatisticas().geometriasCriadas).toBe(150);

    // Mover um marcado: só a malha dele é refeita; os outros continuam com a mesma geometria.
    s.exec({ type: 'updateElements', ids: ['r0'], patch: { point: P(5.5, 5.5) } });
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    expect(camada.estatisticas().geometriasCriadas).toBe(151);
    expect(camada.geometriaDoElemento('r0')).not.toBe(malhaDeR0);
    expect(camada.geometriaDoElemento('r1')).toBe(malhaDeR1);

    // Inserir um marcado: só ele é construído.
    s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'nova', levelId: 'lv_0', name: 'Nova', number: '999', point: P(145, 95) }), pisoAntiderrapante: 'Classe 3' } });
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    expect(camada.estatisticas()).toEqual({ geometriasCriadas: 152, elementos: 151 });

    // Categoria oculta tira a película; teto de tempo folgado.
    const inicio = performance.now();
    camada.atualizar(s.project, new Set(['lv_0']), semOcultos, (cat) => cat !== 'room');
    expect(camada.estatisticas().elementos).toBe(0);
    for (let i = 0; i < 10; i++) camada.atualizar(s.project, new Set(['lv_0']), semOcultos, tudoVisivel);
    expect(camada.estatisticas().elementos).toBe(151);
    expect(performance.now() - inicio).toBeLessThan(3000);
    camada.dispose();
  }, 60_000);
});
