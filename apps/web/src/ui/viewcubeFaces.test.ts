import { describe, expect, it } from 'vitest';
import { POLE_ELEVATION, cameraBasis } from '@hestia/render';
import {
  CUBE_FACES,
  CUBE_MIN_FACE_DEPTH_PERSPECTIVE,
  FACE_NORMAL_CSS,
  FACE_NORMAL_WORLD,
  applyMatrixValues,
  cellCenter,
  cellSign,
  cubeMatrixValues,
  cubeZones,
  faceCells,
  faceDepth,
  faceVisible,
  viewForZone,
  visibleFaces,
  zoneAtPoint,
  zoneId,
  type Face,
} from './viewcube.ts';

/**
 * O cubo inteiro em qualquer orientação: as seis faces, os chanfros e as arestas continuam desenhados e clicáveis nas
 * duas projeções. O culling é o do componente (`visibleFaces`), com a câmera própria do cubo; aqui os valores de
 * referência (lado 64 px, olho a 160 px) e a projeção são literais, independentes da implementação.
 */

const DEG = Math.PI / 180;
/** Meio lado do cubo em px. */
const HALF = 32;
/** Distância do olho ao plano central do cubo na perspectiva própria (5 meios lados). */
const EYE = 160;
/** Elevação exata das vistas de topo e de base (a da órbita fica logo abaixo do polo para não degenerar). */
const APEX = Math.PI / 2;

/** Vistas de varredura: quadrantes e elevações baixas, médias e de polo. */
const VIEWS: [number, number][] = [];
for (const az of [-180, -135, -90, -45, 0, 45, 90, 135, 179])
  for (const el of [-POLE_ELEVATION, -1.1, -0.3, 0, 0.3, 0.5, 1.2, POLE_ELEVATION]) VIEWS.push([az * DEG, el]);

/** Direções de quina (três sinais), de aresta (dois) e de face (um), para as vistas de referência do culling. */
const CORNER_SIGNS: [number, number, number][] = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNER_SIGNS.push([x, y, z]);
const CORNERS: [number, number][] = CORNER_SIGNS.map(([x, y, z]) => [Math.atan2(y, x), Math.asin(z / Math.sqrt(3))] as [number, number]);
const EDGE_SIGNS: [number, number, number][] = [];
for (const [a, b] of [[1, 2], [0, 2], [0, 1]] as const)
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) {
    const s: [number, number, number] = [0, 0, 0];
    s[a] = sa;
    s[b] = sb;
    EDGE_SIGNS.push(s);
  }
const EDGES: [number, number][] = EDGE_SIGNS.map(([x, y, z]) => [Math.atan2(y, x), Math.asin(z / Math.SQRT2)] as [number, number]);

/** Face de um sinal num eixo (0 = x, 1 = y, 2 = z), como em `viewcube.ts`, mas literal aqui. */
function faceOnAxis(axis: number, s: number): Face {
  if (axis === 0) return s > 0 ? 'right' : 'left';
  if (axis === 1) return s > 0 ? 'back' : 'front';
  return s > 0 ? 'top' : 'bottom';
}

/** Faces de uma direção (até três), para comparar com as visíveis. */
function facesOfSign(sign: readonly [number, number, number]): Face[] {
  const out: Face[] = [];
  for (let a = 0; a < 3; a++) if (sign[a] !== 0) out.push(faceOnAxis(a, sign[a]!));
  return out;
}

/** Projeção própria do cubo: ortográfica ou perspectiva com o olho a 160 px, em px a partir do centro. */
function project(p: readonly [number, number, number], az: number, el: number, ortho: boolean): [number, number] {
  const { toCamera: d, right: r, up: u } = cameraBasis(az, el);
  const dot = (v: { x: number; y: number; z: number }): number => p[0] * v.x + p[1] * v.y + p[2] * v.z;
  const sx = HALF * dot(r);
  const sy = -HALF * dot(u);
  if (ortho) return [sx, sy];
  const sz = HALF * dot(d);
  const k = EYE / (EYE - sz);
  return [sx * k, sy * k];
}

describe('visibilidade das faces em qualquer orientação', () => {
  it('as normais do mundo são as seis direções de fora', () => {
    expect(FACE_NORMAL_WORLD).toEqual({
      front: [0, -1, 0],
      back: [0, 1, 0],
      right: [1, 0, 0],
      left: [-1, 0, 0],
      top: [0, 0, 1],
      bottom: [0, 0, -1],
    });
  });

  it('de frente, de lado, por trás, de cima e de baixo aparece só a face voltada para a câmera', () => {
    const cases: [string, number, number, Face][] = [
      ['frontal', -Math.PI / 2, 0, 'front'],
      ['traseira', Math.PI / 2, 0, 'back'],
      ['direita', 0, 0, 'right'],
      ['esquerda', Math.PI, 0, 'left'],
      ['superior', 0.3, APEX, 'top'],
      ['inferior', 0.3, -APEX, 'bottom'],
    ];
    for (const [name, az, el, face] of cases)
      for (const ortho of [true, false]) expect(visibleFaces(az, el, ortho), `${name} ${ortho ? 'ortho' : 'persp'}`).toEqual([face]);
  });

  it('a vista de quina mostra três faces, a de aresta duas e nenhuma orientação fica sem face', () => {
    CORNERS.forEach(([az, el], i) => {
      const expected = facesOfSign(CORNER_SIGNS[i]!).sort();
      for (const ortho of [true, false]) {
        const visible = visibleFaces(az, el, ortho);
        expect([...visible].sort(), `quina ${CORNER_SIGNS[i]} ${ortho ? 'ortho' : 'persp'}`).toEqual(expected);
      }
    });
    EDGES.forEach(([az, el], i) => {
      const expected = facesOfSign(EDGE_SIGNS[i]!).sort();
      for (const ortho of [true, false]) expect([...visibleFaces(az, el, ortho)].sort(), `aresta ${EDGE_SIGNS[i]}`).toEqual(expected);
    });
    for (const [az, el] of [...VIEWS, ...CORNERS, ...EDGES])
      for (const ortho of [true, false]) expect(visibleFaces(az, el, ortho).length, `az ${az} el ${el}`).toBeGreaterThan(0);
  });

  it('as seis faces aparecem em alguma orientação nas duas projeções (nenhuma some do cubo)', () => {
    for (const ortho of [true, false]) {
      const seen = new Set<Face>();
      for (const [az, el] of [...VIEWS, ...CORNERS, ...EDGES]) for (const f of visibleFaces(az, el, ortho)) seen.add(f);
      expect([...seen].sort(), ortho ? 'ortho' : 'persp').toEqual([...CUBE_FACES].sort());
    }
  });

  it('em perspectiva a face rasante some antes do que em ortogonal (olho finito a 160 px)', () => {
    // A 0,2 rad acima do horizonte, o topo está a n·d = sen 0,2 ≈ 0,1987 < 0,2: o olho já está atrás do plano dele.
    expect(CUBE_MIN_FACE_DEPTH_PERSPECTIVE).toBe(0.2);
    expect(faceVisible('top', 0, 0.2, false)).toBe(false);
    expect(faceVisible('top', 0, 0.2, true)).toBe(true);
    expect(visibleFaces(0, 0.2, false)).toEqual(['right']);
    expect(visibleFaces(0, 0.2, true)).toEqual(['top', 'right']);
  });

  it('a profundidade é n·d e a ordem é da face mais distante para a mais próxima', () => {
    expect(faceDepth('front', -Math.PI / 2, 0)).toBeCloseTo(1, 12);
    expect(faceDepth('front', Math.PI / 2, 0)).toBeCloseTo(-1, 12);
    expect(faceDepth('top', 0, 0)).toBeCloseTo(0, 12);
    expect(faceDepth('top', 0.3, APEX)).toBeCloseTo(1, 12);
    for (const [az, el] of [...VIEWS, ...CORNERS, ...EDGES])
      for (const ortho of [true, false]) {
        const visible = visibleFaces(az, el, ortho);
        for (let i = 1; i < visible.length; i++)
          expect(faceDepth(visible[i]!, az, el), `ordem az ${az} el ${el}`).toBeGreaterThanOrEqual(
            faceDepth(visible[i - 1]!, az, el) - 1e-12,
          );
        // A face mais próxima está do lado da câmera; as de trás ficam fora da lista.
        expect(faceDepth(visible[visible.length - 1]!, az, el)).toBeGreaterThan(ortho ? 0 : CUBE_MIN_FACE_DEPTH_PERSPECTIVE);
      }
  });
});

describe('o desenho (matriz CSS) e o culling concordam', () => {
  it('as faces mostradas são exatamente as de normal voltada para a câmera depois da matriz CSS do cubo', () => {
    // A normal de cada face no espaço local CSS, girada pela matriz que o componente escreve, tem z = n·d (n·d em
    // unidades de meio lado). A profundidade mínima em perspectiva é 32/160 = 0,2; em ortogonal, qualquer z > 0.
    const minDepth = HALF / EYE;
    for (const [az, el] of [...VIEWS, ...CORNERS, ...EDGES]) {
      const m = cubeMatrixValues(az, el);
      for (const ortho of [true, false]) {
        const byCss = CUBE_FACES.filter((f) => {
          const z = applyMatrixValues(m, FACE_NORMAL_CSS[f])[2];
          return ortho ? z > 1e-9 : z > minDepth + 1e-9;
        });
        expect([...visibleFaces(az, el, ortho)].sort(), `az ${az} el ${el} ${ortho ? 'ortho' : 'persp'}`).toEqual(
          [...byCss].sort(),
        );
      }
    }
  });
});

describe('clique nas 26 zonas nas duas projeções', () => {
  it('o centro da tela leva à zona da direção da câmera, para face, aresta e canto', () => {
    for (const zone of cubeZones('pt')) {
      const v = viewForZone(zone.sign, 0.3);
      for (const ortho of [true, false]) {
        const hit = zoneAtPoint(v.azimuth, v.elevation, 0, 0, HALF, ortho);
        expect(hit?.id, `${zone.id} ${ortho ? 'ortho' : 'persp'}`).toBe(zone.id);
        // A vista da zona clicada põe a câmera na direção dela (o clique leva à vista certa).
        const target = viewForZone(hit!.sign, 0.3);
        const d = cameraBasis(target.azimuth, target.elevation).toCamera;
        const n = Math.hypot(...hit!.sign);
        const dot = (hit!.sign[0] * d.x + hit!.sign[1] * d.y + hit!.sign[2] * d.z) / n;
        expect(dot, zone.id).toBeGreaterThan(0.9995);
      }
    }
  });

  it('cada célula de cada face visível cai na própria zona, inclusive em vistas de quina e de baixo', () => {
    const cases: [string, number, number][] = [
      ['padrão', -Math.PI / 4, 0.5],
      ['quina de baixo', Math.PI / 4, -0.6],
      ['quase embaixo', 0.9, -POLE_ELEVATION + 0.1],
      ['quina alta', 2.4, 0.8],
      ['baixo e de lado', -2, -1.2],
      ['rasante', 0.2, 0.15],
    ];
    let checked = 0;
    for (const [name, az, el] of cases)
      for (const ortho of [true, false]) {
        const visible = visibleFaces(az, el, ortho);
        expect(visible.length, `${name} ${ortho ? 'ortho' : 'persp'}`).toBeGreaterThan(0);
        for (const f of visible)
          for (let row = 0; row < 3; row++)
            for (let col = 0; col < 3; col++) {
              const [x, y] = project(cellCenter(f, row, col), az, el, ortho);
              expect(zoneAtPoint(az, el, x, y, HALF, ortho)?.id, `${name}: ${f} ${row}${col}`).toBe(zoneId(cellSign(f, row, col)));
              checked++;
            }
      }
    expect(checked).toBeGreaterThan(250);
  });

  it('as 26 zonas (6 faces, 12 arestas, 8 cantos) aparecem em células visíveis nas duas projeções', () => {
    for (const ortho of [true, false]) {
      const seen = new Set<string>();
      for (const [az, el] of [...VIEWS, ...CORNERS, ...EDGES])
        for (const f of visibleFaces(az, el, ortho)) for (const c of faceCells(f)) seen.add(c.zone.id);
      expect(seen.size, ortho ? 'ortho' : 'persp').toBe(26);
      const kinds = cubeZones('pt').filter((z) => seen.has(z.id)).map((z) => z.kind);
      expect(kinds.filter((k) => k === 'face')).toHaveLength(6);
      expect(kinds.filter((k) => k === 'edge')).toHaveLength(12);
      expect(kinds.filter((k) => k === 'corner')).toHaveLength(8);
    }
  });
});
