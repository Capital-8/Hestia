import * as THREE from 'three';
import { centroDaFace, eixosDaCaixa, moverFace, normalDaCaixa, posicaoDaFace, posicionarFace, type CaixaCorte, type FaceDaCaixa } from '@hestia/model';

/** Contas de tela das alças da caixa de corte: projeção das arestas e o que cada arrasto muda. */

export interface PontoTela {
  x: number;
  y: number;
}

interface Tela {
  width: number;
  height: number;
}

type P3 = { x: number; y: number; z: number };

/** Passo (m) do arrasto sem a grade ligada; Alt solta o passo. */
const PASSO_FACE = 0.05;

const noPasso = (v: number, passo: number): number => Math.round(v / passo) * passo;

const paraTela = (v: THREE.Vector3, camera: THREE.Camera, r: Tela): PontoTela => {
  const q = v.clone().applyMatrix4(camera.projectionMatrix);
  return { x: ((q.x + 1) / 2) * r.width, y: ((1 - q.y) / 2) * r.height };
};

/** Ponto do mundo na tela; null quando está atrás da câmera. */
export function pontaNaTela(p: P3, camera: THREE.Camera, r: Tela): PontoTela | null {
  const v = new THREE.Vector3(p.x, p.y, p.z).applyMatrix4(camera.matrixWorldInverse);
  return v.z > -0.01 ? null : paraTela(v, camera, r);
}

/** As 12 arestas na tela, cortadas no plano próximo da câmera. */
export function arestasNaTela(c: CaixaCorte, camera: THREE.Camera, r: Tela): [PontoTela, PontoTela][] {
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  const u = normalDaCaixa(c, 'xMax');
  const v = normalDaCaixa(c, 'yMax');
  const canto = (i: number): THREE.Vector3 => {
    const a = ((i & 1 ? 1 : -1) * c.tam.x) / 2;
    const b = ((i & 2 ? 1 : -1) * c.tam.y) / 2;
    const h = ((i & 4 ? 1 : -1) * c.tam.z) / 2;
    return new THREE.Vector3(c.centro.x + u.x * a + v.x * b, c.centro.y + u.y * a + v.y * b, c.centro.z + h).applyMatrix4(camera.matrixWorldInverse);
  };
  const cantos = [0, 1, 2, 3, 4, 5, 6, 7].map(canto);
  const out: [PontoTela, PontoTela][] = [];
  for (let i = 0; i < 8; i++) {
    for (const bit of [1, 2, 4]) {
      if (i & bit) continue;
      let a = cantos[i]!;
      let b = cantos[i | bit]!;
      const perto = -0.01;
      if (a.z > perto && b.z > perto) continue;
      if (a.z > perto) a = a.clone().lerp(b, (a.z - perto) / (a.z - b.z));
      else if (b.z > perto) b = b.clone().lerp(a, (b.z - perto) / (b.z - a.z));
      out.push([paraTela(a, camera, r), paraTela(b, camera, r)]);
    }
  }
  return out;
}

const raioDe = (camera: THREE.Camera, r: Tela, p: PontoTela): THREE.Ray => {
  const rc = new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2((p.x / r.width) * 2 - 1, 1 - (p.y / r.height) * 2), camera);
  return rc.ray;
};

/** A caixa com a face arrastada de `de` até `ate` (ponto mais próximo entre o raio do cursor e o eixo da face). */
export function deslocamentoDaFace(c: CaixaCorte, face: FaceDaCaixa, camera: THREE.Camera, r: Tela, de: PontoTela, ate: PontoTela, livre: boolean, grade: number | null = null): CaixaCorte {
  const o = centroDaFace(c, face);
  const nn = normalDaCaixa(c, face);
  const n = new THREE.Vector3(nn.x, nn.y, nn.z);
  const no = (p: PontoTela): number | null => {
    const raio = raioDe(camera, r, p);
    const b = n.dot(raio.direction);
    if (1 - b * b < 0.02) return null;
    const w = new THREE.Vector3(o.x, o.y, o.z).sub(raio.origin);
    return (b * raio.direction.dot(w) - n.dot(w)) / (1 - b * b);
  };
  const a = no(de);
  const b = no(ate);
  if (a === null || b === null) return c;
  if (livre) return moverFace(c, face, b - a);
  if (grade === null) return moverFace(c, face, noPasso(b - a, PASSO_FACE));
  // Encaixe na grade ligado: a posição da face (não o deslocamento) cai no passo.
  const movida = moverFace(c, face, b - a);
  return posicionarFace(movida, face, noPasso(posicaoDaFace(movida, face), grade));
}

/** A caixa girada pelo arrasto em volta do centro, no plano do topo. Passo de 1° (Shift: 15°). */
export function giroDoArrasto(c: CaixaCorte, camera: THREE.Camera, r: Tela, de: PontoTela, ate: PontoTela, grosso: boolean): CaixaCorte {
  const topo = c.centro.z + c.tam.z / 2;
  const angulo = (p: PontoTela): number | null => {
    const raio = raioDe(camera, r, p);
    if (Math.abs(raio.direction.z) < 1e-3) return null;
    const t = (topo - raio.origin.z) / raio.direction.z;
    return Math.atan2(raio.origin.y + raio.direction.y * t - c.centro.y, raio.origin.x + raio.direction.x * t - c.centro.x);
  };
  const a = angulo(de);
  const b = angulo(ate);
  if (a === null || b === null) return c;
  const passo = grosso ? 15 : 1;
  const giro = Math.round((c.giro + ((b - a) * 180) / Math.PI) / passo) * passo;
  return { ...c, giro: ((((giro + 180) % 360) + 360) % 360) - 180 };
}

/** A caixa inteira levada na horizontal, sem mudar o tamanho (cursor no plano do topo; Alt solta o passo). */
export function moverCaixa(c: CaixaCorte, camera: THREE.Camera, r: Tela, de: PontoTela, ate: PontoTela, livre: boolean, grade: number | null = null): CaixaCorte {
  const topo = c.centro.z + c.tam.z / 2;
  const no = (p: PontoTela): THREE.Vector3 | null => {
    const raio = raioDe(camera, r, p);
    if (Math.abs(raio.direction.z) < 0.02) return null;
    const t = (topo - raio.origin.z) / raio.direction.z;
    return t > 0 ? raio.at(t, new THREE.Vector3()) : null;
  };
  const a = no(de);
  const b = no(ate);
  if (!a || !b) return c;
  const levada = (dx: number, dy: number): CaixaCorte => ({ ...c, centro: { x: c.centro.x + dx, y: c.centro.y + dy, z: c.centro.z } });
  if (livre) return levada(b.x - a.x, b.y - a.y);
  if (grade === null) return levada(noPasso(b.x - a.x, PASSO_FACE), noPasso(b.y - a.y, PASSO_FACE));
  // Na grade: as faces esquerda e da frente caem no passo, nos eixos da própria caixa.
  const solta = levada(b.x - a.x, b.y - a.y);
  const { u, v } = eixosDaCaixa(c.giro);
  const falta = (face: FaceDaCaixa): number => noPasso(posicaoDaFace(solta, face), grade) - posicaoDaFace(solta, face);
  const du = falta('xMin');
  const dv = falta('yMin');
  return { ...solta, centro: { x: solta.centro.x + u.x * du + v.x * dv, y: solta.centro.y + u.y * du + v.y * dv, z: c.centro.z } };
}
