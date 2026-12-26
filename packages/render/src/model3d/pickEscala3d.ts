import * as THREE from 'three';

/** Metros por pixel da tela na profundidade `d` (perspectiva ou ortográfica). */
export function metrosPorPixels(camera: THREE.Camera, d: number, alturaPx: number): number {
  const h = Math.max(1, alturaPx);
  const ortografica = camera as THREE.OrthographicCamera;
  if (ortografica.isOrthographicCamera) return ((ortografica.top - ortografica.bottom) / ortografica.zoom) / h;
  const perspectiva = camera as THREE.PerspectiveCamera;
  if (perspectiva.isPerspectiveCamera) return (2 * Math.max(0.05, d) * Math.tan(THREE.MathUtils.degToRad(perspectiva.fov) / 2)) / h;
  return 0;
}

/** Maior escala das colunas da matriz do mundo (as malhas do modelo são rígidas; a conta cobre importados escalados). */
export function escalaMaxima(matrix: THREE.Matrix4): number {
  const e = matrix.elements;
  const escala = Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!));
  return escala > 1e-9 ? escala : 1;
}
