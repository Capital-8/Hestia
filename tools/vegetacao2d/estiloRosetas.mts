import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { sorte } from './contorno.mts';
import type { Planta3d, V3 } from './malha.mts';
import { madeira } from './madeira.mts';
import type { Vista } from './vista.mts';

/** Plantas de folhas em roseta (pontas saindo de um miolo): uma estrela em cada penacho do modelo, sobre os caules. */
export function desenharRosetas(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const D = p.sp.diametroCopaM;
  const grupos: { c: V3; pts: V3[] }[] = [];
  for (const q of p.pecas) {
    if (q.slot !== 'folha') continue;
    const vs = Array.from({ length: q.ate - q.de + 1 }, (_, i) => p.ponto(q.de + i));
    const c = vs.reduce<V3>((s, x) => [s[0] + x[0] / vs.length, s[1] + x[1] / vs.length, s[2] + x[2] / vs.length], [0, 0, 0]);
    const g = grupos.find((o) => Math.hypot(o.c[0] - c[0], o.c[1] - c[1], o.c[2] - c[2]) < D * 0.3);
    if (g) g.pts.push(...vs);
    else grupos.push({ c, pts: vs });
  }
  const camadas: Camada[] = grupos.filter((g) => g.pts.length > 12).map((g, n) => {
    const centro = v.projetar(g.c);
    const pts = g.pts.map((q) => v.projetar(q));
    const pontas = reduzido ? 9 : 15;
    const alcance = Array.from({ length: pontas }, (_, i) => {
      const no = pts.filter((q) => Math.floor(((Math.atan2(q.y - centro.y, q.x - centro.x) / (Math.PI * 2) + 1) % 1) * pontas) === i);
      return Math.max(0, ...no.map((q) => Math.hypot(q.x - centro.x, q.y - centro.y)));
    });
    const maior = Math.max(...alcance);
    const anel: Vec2[] = [];
    const nervuras: Vec2[][] = [];
    alcance.forEach((r, i) => {
      const a = ((i + 0.5 + (sorte(n * 31 + i) - 0.5) * 0.5) / pontas) * Math.PI * 2;
      const b = ((i + 1) / pontas) * Math.PI * 2;
      const longe = Math.max(r, maior * 0.45);
      const ponta = { x: centro.x + Math.cos(a) * longe, y: centro.y + Math.sin(a) * longe };
      anel.push(ponta, { x: centro.x + Math.cos(b) * maior * 0.2, y: centro.y + Math.sin(b) * maior * 0.2 });
      if (!reduzido) nervuras.push([{ x: centro.x, y: centro.y }, { x: (centro.x + ponta.x * 3) / 4, y: (centro.y + ponta.y * 3) / 4 }]);
    });
    return { d: centro.d, mascaras: [anel], linhas: [fechar(anel)], internas: nervuras };
  });
  if (!v.topo) camadas.push(madeira(p, v, 1e3));
  return compor(camadas);
}
