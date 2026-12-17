import * as THREE from 'three';
import { refDaEsquadriaInclinada, type OpeningGeometry } from '@hestia/engine';
import type { Project } from '@hestia/model';
import { caixaDaPeca, deslocamentoDaPeca } from './geometriaPeca3d.ts';
import type { OpeningPiece } from './openingParts.ts';

/**
 * Referencial da esquadria numa parede inclinada (C3, decisões E1/E11). O vão 3D vive no sistema local do vão
 * (x = ao longo, y = normal à esquerda, z = altura a partir do peitoril, origem no eixo da base em z = peitoril). Esta
 * matriz leva esse sistema ao lugar certo da parede de inclinação θ (+ = topo para +y):
 *  - plano 'inclinado' (g.tiltPlane): todo o conjunto no plano da face: rotação −θ em torno de x e deslocamento
 *    y = peitoril·tanθ (a altura é medida na face; ocupação vertical h·cosθ);
 *  - plano 'vertical' (porta, ou janela cujo arco não comporta o inclinado): caixilho em prumo, ANCORADO na face de
 *    ancoragem em z = peitoril (a face para a qual a parede se afasta do prumo): a face externa da peça mais saliente
 *    fica nela e o resto recua para dentro (recuo ≥ 0 nas quatro bordas).
 * Parede vertical (sem tilt) ou sem hospedeiro parede: null (a esquadria fica como sempre foi).
 */
export function referencialDaEsquadria(p: Project, g: OpeningGeometry, pecas: readonly OpeningPiece[]): THREE.Matrix4 | null {
  const w = p.elements[g.hostId];
  const tilt = w && w.kind === 'wall' ? w.tilt : undefined;
  if (!tilt) return null;
  // A lei é a do motor (`refDaEsquadriaInclinada`), a mesma que o IFC usa.
  const r = refDaEsquadriaInclinada(tilt, g.tiltPlane === 'inclinado' ? 'inclinado' : 'vertical', g.sill, g.thickness, pecas.map((piece) => ({ s0: caixaDaPeca(piece).s0, s1: caixaDaPeca(piece).s1, dy: deslocamentoDaPeca(piece).dy })));
  if (!r) return null;
  return new THREE.Matrix4().makeTranslation(0, r.ty, 0).multiply(new THREE.Matrix4().makeRotationX(r.rx));
}
