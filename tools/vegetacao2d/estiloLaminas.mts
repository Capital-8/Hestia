import type { Vec2 } from '@hestia/geom';
import { compor, fechar, type Camada, type Desenho } from './camadas.mts';
import { contornos, simplificar } from './contorno.mts';
import type { Peca, Planta3d, V3 } from './malha.mts';
import { madeira } from './madeira.mts';
import { fechamento, gradeVazia, rasterizar, type Vista } from './vista.mts';

/** Um passe de corte de cantos: a folha perde as pontas duras do recorte. */
const arredondar = (a: Vec2[]): Vec2[] => a.flatMap((q, i) => {
  const r = a[(i + 1) % a.length]!;
  return [{ x: q.x * 0.75 + r.x * 0.25, y: q.y * 0.75 + r.y * 0.25 }, { x: q.x * 0.25 + r.x * 0.75, y: q.y * 0.25 + r.y * 0.75 }];
});

/** As peças de folha mais espalhadas entre si: o desenho fica cheio sem embolar. */
function espalhadas(todas: { q: Peca; c: V3 }[], n: number): Peca[] {
  const escolhidas = [todas[0]!];
  const longe = todas.map(() => Infinity);
  while (escolhidas.length < Math.min(n, todas.length)) {
    const u = escolhidas[escolhidas.length - 1]!.c;
    let melhor = 0;
    todas.forEach((t, i) => {
      longe[i] = Math.min(longe[i]!, Math.hypot(t.c[0] - u[0], t.c[1] - u[1], t.c[2] - u[2]));
      if (longe[i]! > longe[melhor]!) melhor = i;
    });
    escolhidas.push(todas[melhor]!);
  }
  return escolhidas.map((e) => e.q);
}

/** Folhas grandes (vasos, forrações de folha comprida): o recorte de cada folha, a da frente cobrindo a de trás. */
export function desenharLaminas(p: Planta3d, v: Vista, reduzido: boolean): Desenho {
  const D = Math.max(p.g.boundsMax[0] - p.g.boundsMin[0], p.g.boundsMax[2]);
  const R = D * 1.6;
  const k = 420 / D;
  const folhas = p.pecas.filter((q) => q.slot === 'folha' || q.slot === 'flor').map((q) => {
    const c: V3 = [0, 0, 0];
    const n = q.ate - q.de + 1;
    for (let i = q.de; i <= q.ate; i++) {
      const x = p.ponto(i);
      c[0] += x[0] / n;
      c[1] += x[1] / n;
      c[2] += x[2] / n;
    }
    return { q, c };
  });
  const camadas: Camada[] = [];
  for (const q of espalhadas(folhas, reduzido ? 14 : 34)) {
    const grade = gradeVazia(-R, v.topo ? -R : -D * 0.2, R, R, k);
    rasterizar(p, v, grade, q.tris, p.texturas[q.slot]);
    const mancha = contornos(fechamento(grade, 2), D * D * 0.0004)[0];
    if (!mancha) continue;
    const anel = arredondar(simplificar(mancha, D * (reduzido ? 0.022 : 0.01)));
    if (anel.length < 3) continue;
    let d = 0;
    for (let i = q.de; i <= q.ate; i++) d += v.projetar(p.ponto(i)).d / (q.ate - q.de + 1);
    camadas.push({ d, mascaras: [anel], linhas: [fechar(anel)] });
  }
  if (!v.topo && p.pecas.some((q) => q.slot === 'casca')) camadas.push(madeira(p, v, 1e3));
  if (v.topo) {
    // cada folha ligada ao pé da planta, e o miolo fechado
    const miolo = Array.from({ length: 10 }, (_, i) => ({ x: Math.cos((i / 10) * Math.PI * 2) * D * 0.06, y: Math.sin((i / 10) * Math.PI * 2) * D * 0.06 }));
    camadas.push({ d: 2e3, mascaras: [], linhas: [], internas: camadas.map((c) => {
      const a = c.mascaras[0]!;
      return [{ x: 0, y: 0 }, { x: a.reduce((s, q) => s + q.x, 0) / a.length, y: a.reduce((s, q) => s + q.y, 0) / a.length }];
    }) });
    if (p.sp.grupo === 'forracoes') camadas.push({ d: -1e3, mascaras: [miolo], linhas: [fechar(miolo)] });
  }
  return compor([...camadas, ...vaso(p, v)]);
}

/** O vaso: a envoltória das suas peças. De lado fica na frente do que nasce atrás; em planta, embaixo de tudo. */
export function vaso(p: Planta3d, v: Vista): Camada[] {
  const pts: Vec2[] = p.pecas.filter((q) => q.slot === 'vaso').flatMap((q) => q.tris.map((i) => v.projetar(p.ponto(i))).map((r) => ({ x: r.x, y: r.y })));
  if (pts.length < 3) return [];
  pts.sort((a, b) => a.x - b.x || a.y - b.y);
  const giro = (o: Vec2, a: Vec2, b: Vec2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const meia = (l: Vec2[]): Vec2[] => {
    const h: Vec2[] = [];
    for (const q of l) {
      while (h.length > 1 && giro(h[h.length - 2]!, h[h.length - 1]!, q) <= 1e-12) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  const anel = [...meia(pts), ...meia([...pts].reverse())];
  // em planta o vaso fica embaixo de tudo; de lado, na frente do que nasce atrás da sua borda
  const d = v.topo ? 1e4 : -(Math.max(...pts.map((q) => q.x)) - Math.min(...pts.map((q) => q.x))) / 2;
  return [{ d, mascaras: [anel], linhas: [fechar(anel)] }];
}
