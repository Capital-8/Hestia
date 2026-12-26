import type { Desenho } from './camadas.mts';
import { fechar } from './camadas.mts';
import { contornos, festonar, semLacos, simplificar } from './contorno.mts';
import type { Planta3d } from './malha.mts';
import { fechamento, gradeVazia, rasterizar, type Vista } from './vista.mts';

/**
 * Contorno simples: só a borda da silhueta do modelo, sem galhos nem folhas. Usado nas vistas em que o traço detalhado
 * da espécie ainda não representa bem a planta.
 */
export function desenharContorno(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const D = p.sp.diametroCopaM;
  const H = p.g.boundsMax[2];
  const R = Math.max(...[p.g.boundsMin[0], p.g.boundsMin[1], p.g.boundsMax[0], p.g.boundsMax[1]].map(Math.abs)) * 1.6;
  const k = 420 / Math.max(H, D);
  const grade = gradeVazia(-R, v.topo ? -R : 0, R, v.topo ? R : H * 1.05, k);
  for (const q of p.pecas) rasterizar(p, v, grade, q.tris, q.slot === 'folha' || q.slot === 'flor' ? p.texturas[q.slot] : undefined);
  const manchas = contornos(fechamento(grade, Math.round((v.topo ? 0.04 : 0.012) * D * k)), 0.01 * D * D);
  // em planta a borda da copa sai em gomos, como a das demais; o capim e a vista de lado seguem a silhueta
  const gomos = v.topo && p.sp.grupo !== 'forracoes';
  const aneis = manchas
    .map((m) => simplificar(m, D * (reduzido ? 0.025 : 0.008)))
    .filter((a) => a.length > 2)
    .map((a, i) => semLacos(gomos ? festonar(a, D * (reduzido ? 0.17 : 0.11), 0.2, reduzido ? 2 : 4, i * 13) : a));
  return { m: aneis, l: aneis.map(fechar), i: [] };
}
