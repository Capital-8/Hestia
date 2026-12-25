import type { Vec2 } from '@hestia/geom';

/**
 * Rebatimento de uma barra com dobras em planos diferentes. Projetar o caminho num só plano esconderia as dobras dos
 * outros planos (um desvio sairia reto); aqui cada dobra gira do seu ângulo verdadeiro no plano do desenho, a partir do
 * trecho principal. Só apresentação: comprimentos, ângulos e a barra 3D não mudam.
 */
type V3 = [number, number, number];

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Cosseno do desvio entre normais até o qual duas dobras contam como do mesmo plano. */
const MESMO_PLANO = Math.cos((10 * Math.PI) / 180);
const DOBRA_MINIMA_RAD = (2 * Math.PI) / 180;

interface Dobra {
  ang: number;
  n: V3 | null;
}

const dobrasDe = (retos: readonly { dirIni: V3; dirFim: V3 }[]): Dobra[] =>
  retos.slice(1).map((q, k) => {
    const a = unit(retos[k]!.dirFim);
    const b = unit(q.dirIni);
    const c = cross(a, b);
    const ang = Math.atan2(Math.hypot(c[0], c[1], c[2]), dot(a, b));
    return { ang, n: ang > DOBRA_MINIMA_RAD && ang < Math.PI - DOBRA_MINIMA_RAD ? unit(c) : null };
  });

/**
 * Rumo (rad) de cada trecho no desenho, ou `null` quando todas as dobras estão num mesmo plano (vale a projeção).
 * `r` e `u` são a direita e o alto do desenho; `principal` é o índice do trecho que mantém o rumo da projeção.
 */
function rumosRebatidos(retos: readonly { dirIni: V3; dirFim: V3 }[], r: V3, u: V3, principal: number): number[] | null {
  const dobras = dobrasDe(retos);
  let maior = -1;
  dobras.forEach((d, k) => {
    if (!d.n) return;
    const m = dobras[maior];
    const vizinha = (i: number): boolean => i === principal || i + 1 === principal;
    if (!m || d.ang > m.ang + 0.01 || (d.ang > m.ang - 0.01 && vizinha(k) && !vizinha(maior))) maior = k;
  });
  if (maior < 0) return null;
  const n0 = dobras[maior]!.n!;
  const noPlano = (n: V3): boolean => Math.abs(dot(n, n0)) >= MESMO_PLANO;
  if (dobras.every((d) => !d.n || noPlano(d.n))) return null;

  const w = cross(r, u);
  const vista = dot(n0, w) < 0 ? -1 : 1;
  const sinal = dobras.map((d) => (d.n && noPlano(d.n) ? vista * Math.sign(dot(d.n, n0)) : 0));
  // Gancho = ponta livre vizinha da dobra maior: o desvio rebatido abre para o lado contrário ao dele.
  const ganchoNoInicio = maior < principal;
  const lado = sinal[maior]!;
  const trechoGancho = unit(retos[ganchoNoInicio ? maior : maior + 1]!.dirIni);
  const d0 = unit(retos[principal]!.dirIni);
  const paraGancho = unit(
    ((v: V3): V3 => [v[0] - d0[0] * dot(v, d0), v[1] - d0[1] * dot(v, d0), v[2] - d0[2] * dot(v, d0)])(
      ganchoNoInicio ? [-trechoGancho[0], -trechoGancho[1], -trechoGancho[2]] : trechoGancho,
    ),
  );
  dobras.forEach((d, k) => {
    if (!d.n || sinal[k] !== 0) return;
    const par = dobras.findIndex((o, j) => j < k && o.n !== null && !noPlano(o.n) && Math.abs(dot(o.n, d.n!)) >= MESMO_PLANO);
    if (par >= 0) {
      sinal[k] = sinal[par]! * Math.sign(dot(d.n, dobras[par]!.n!));
      return;
    }
    const a = unit(retos[k]!.dirFim);
    const b = unit(retos[k + 1]!.dirIni);
    const desloca = dot([b[0] - a[0], b[1] - a[1], b[2] - a[2]], paraGancho);
    const contrario = ganchoNoInicio ? -lado : lado;
    sinal[k] = desloca > 0.01 ? -contrario : contrario;
  });

  const rumos = new Array<number>(retos.length).fill(0);
  const p = retos[principal]!.dirIni;
  rumos[principal] = Math.atan2(dot(p, u), dot(p, r));
  for (let k = principal; k < dobras.length; k++) rumos[k + 1] = rumos[k]! + sinal[k]! * dobras[k]!.ang;
  for (let k = principal - 1; k >= 0; k--) rumos[k] = rumos[k + 1]! - sinal[k]! * dobras[k]!.ang;
  return rumos;
}

/**
 * Vértices (m) da barra aberta com dobras em planos diferentes; `null` quando vale a projeção num só plano (inclui o
 * estribo fechado, cujas pontas se encontram). O trecho mais longo mantém o rumo da projeção.
 */
export function verticesRebatidosDaBarra(
  pontos: readonly (readonly [number, number, number])[],
  retos: readonly { dirIni: V3; dirFim: V3 }[],
  r: V3,
  u: V3,
  trechosMm: readonly number[],
): Vec2[] | null {
  const a = pontos[0]!;
  const b = pontos[pontos.length - 1]!;
  const diag = Math.hypot(...[0, 1, 2].map((k) => Math.max(...pontos.map((q) => q[k]!)) - Math.min(...pontos.map((q) => q[k]!))));
  if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < diag * 0.25) return null;
  let principal = 0;
  trechosMm.forEach((mm, k) => {
    if (mm > trechosMm[principal]!) principal = k;
  });
  const rumos = rumosRebatidos(retos, r, u, principal);
  if (!rumos) return null;
  const vertices: Vec2[] = [{ x: 0, y: 0 }];
  trechosMm.forEach((mm, k) => {
    const q = vertices[vertices.length - 1]!;
    vertices.push({ x: q.x + (Math.cos(rumos[k]!) * mm) / 1000, y: q.y + (Math.sin(rumos[k]!) * mm) / 1000 });
  });
  return vertices;
}
