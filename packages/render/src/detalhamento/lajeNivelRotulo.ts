import { faixaEstrutural, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { Lang } from '../i18n.ts';
import { numeroNoIdioma } from './estilo.ts';

/**
 * Onde pôr o círculo de uma faixa estreita: ao lado da planta (sem aumentar a altura do desenho; acima ou abaixo só sem
 * lugar dos lados), no lugar livre mais perto da própria faixa. `naLaje` são os pontos onde a linha de chamada pode tocar:
 * a ponta fica sempre dentro da laje indicada. `passa` diz se a linha serve; `evita` é o que se cruza só sem outra saída.
 */
export function lugarForaDaPlanta(
  naLaje: readonly Vec2[],
  planta: { x0: number; x1: number; y0: number; y1: number },
  r: number,
  passa: (q: Vec2, ancora: Vec2) => boolean,
  evita: (q: Vec2, ancora: Vec2) => boolean,
): { q: Vec2; ancora: Vec2 } {
  const lados: Vec2[] = [];
  const pontas: Vec2[] = [];
  for (let anel = 1; anel <= 8; anel++) {
    const d = r * (1 + 1.5 * anel);
    for (let y = planta.y0 + r; y <= planta.y1 - r; y += r) lados.push({ x: planta.x1 + d, y }, { x: planta.x0 - d, y });
    for (let x = planta.x0 + r; x <= planta.x1 - r; x += r) pontas.push({ x, y: planta.y0 - d }, { x, y: planta.y1 + d });
  }
  const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
  const orlas = orlasDe(naLaje);
  // A distância de cada candidato sai uma vez, e só contra os pontos que podem ser o mais perto dele.
  const emOrdem = (qs: readonly Vec2[]): { q: Vec2; ancora: Vec2; d: number }[] =>
    qs.map((q) => {
      const perto = orlas(q);
      let ancora = perto[0]!;
      let d = dist(ancora, q);
      for (let i = 1; i < perto.length; i++) {
        const outra = dist(perto[i]!, q);
        if (outra < d) {
          ancora = perto[i]!;
          d = outra;
        }
      }
      return { q, ancora, d };
    }).sort((a, b) => a.d - b.d);
  const todos = [...emOrdem(lados), ...emOrdem(pontas)];
  const { q, ancora } = todos.find((c) => passa(c.q, c.ancora) && !evita(c.q, c.ancora)) ?? todos.find((c) => passa(c.q, c.ancora)) ?? todos[0]!;
  return { q, ancora };
}

/**
 * Os pontos que podem ser o mais perto de `q`. Visto de um lado de fora de todos, só a ponta daquele lado em cada linha
 * (ou coluna) da grade concorre; a ordem original se mantém, para o empate cair no mesmo ponto.
 */
function orlasDe(pontos: readonly Vec2[]): (q: Vec2) => readonly Vec2[] {
  const orla = (linha: 'x' | 'y', lado: 1 | -1): readonly Vec2[] => {
    const ao = linha === 'x' ? 'y' : 'x';
    const ponta = new Map<number, Vec2>();
    for (const p of pontos) {
      const atual = ponta.get(p[linha]);
      if (!atual || (p[ao] - atual[ao]) * lado > 0) ponta.set(p[linha], p);
    }
    const escolhidos = new Set(ponta.values());
    return pontos.filter((p) => escolhidos.has(p));
  };
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of pontos) [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)];
  const [direita, esquerda, cima, baixo] = [orla('y', 1), orla('y', -1), orla('x', 1), orla('x', -1)];
  return (q) => (q.x > x1 ? direita : q.x < x0 ? esquerda : q.y > y1 ? cima : q.y < y0 ? baixo : pontos);
}

/** Nível do topo estrutural da laje (m): nível do pavimento, desnível da peça e camadas acima da estrutura. */
function topoEstrutural(project: Project, slab: Slab): number {
  const nivel = project.levels.find((l) => l.id === slab.levelId);
  const tipo = project.slabTypes[slab.typeId];
  return (nivel?.elevation ?? 0) + (slab.heightOffset ?? 0) - (tipo ? faixaEstrutural(tipo).recuo : 0);
}

/** Texto do nível ("+3,00") só das lajes cujo topo difere do predominante no pavimento (em centímetros inteiros). */
export function niveisForaDoPredominante(project: Project, slabs: readonly Slab[], lang: Lang | undefined): Map<string, string> {
  const cm = slabs.map((s) => [s.id, Math.round(topoEstrutural(project, s) * 100)] as const);
  const vezes = new Map<number, number>();
  for (const [, v] of cm) vezes.set(v, (vezes.get(v) ?? 0) + 1);
  const comum = [...vezes].sort((a, b) => b[1] - a[1])[0]?.[0];
  return new Map(cm.filter(([, v]) => v !== comum).map(([id, v]) => [id, `${v > 0 ? '+' : v < 0 ? '-' : '±'}${numeroNoIdioma(Math.abs(v) / 100, 2, lang)}`]));
}
