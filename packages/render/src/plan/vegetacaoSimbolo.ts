import type { Vec2 } from '@hestia/geom';
import type { SimboloPlanta2d } from '../vegetacao/catalogo.ts';

/** Geometria 2D do símbolo de uma planta: anéis fechados (copa, vaso) e traços abertos (folhas, tronco). */
export interface SimboloPlantaGeom {
  aneis: Vec2[][];
  tracos: Vec2[][];
  /** Raio da copa (m): metade do diâmetro real. */
  raio: number;
}

/** Ruído suave e determinístico em [-1, 1] pelo ângulo e pela semente: o contorno da copa é irregular, mas sempre o mesmo. */
function ruido(theta: number, semente: number): number {
  const s = (semente % 1000) * 0.137;
  return 0.55 * Math.sin(3 * theta + s) + 0.3 * Math.sin(5 * theta + 2.1 * s) + 0.15 * Math.sin(9 * theta + 0.7 * s);
}

function anel(at: Vec2, r: number, n: number, raioEm: (theta: number) => number): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const th = (i / n) * Math.PI * 2;
    const rr = r * raioEm(th);
    return { x: at.x + Math.cos(th) * rr, y: at.y + Math.sin(th) * rr };
  });
}

function marcaTronco(at: Vec2, tronco: number): Vec2[][] {
  return [
    [{ x: at.x - tronco, y: at.y }, { x: at.x + tronco, y: at.y }],
    [{ x: at.x, y: at.y - tronco }, { x: at.x, y: at.y + tronco }],
  ];
}

/** Escala o desenho para o maior raio ser exatamente `r`: o diâmetro do símbolo é sempre o da copa real. */
function normalizar(g: SimboloPlantaGeom, at: Vec2, r: number): SimboloPlantaGeom {
  let m = 0;
  for (const a of g.aneis) for (const q of a) m = Math.max(m, Math.hypot(q.x - at.x, q.y - at.y));
  for (const t of g.tracos) for (const q of t) m = Math.max(m, Math.hypot(q.x - at.x, q.y - at.y));
  if (m <= 1e-12) return { ...g, raio: r };
  const k = r / m;
  const escalar = (q: Vec2): Vec2 => ({ x: at.x + (q.x - at.x) * k, y: at.y + (q.y - at.y) * k });
  const aneis = g.aneis.map((a) => a.map(escalar));
  const tracos = g.tracos.map((t) => t.map(escalar));
  // Garante também a extensão cheia da copa nos eixos (o contorno toca os quatro pontos cardeais em r).
  let idx = -1;
  let maiorAnel = 0;
  aneis.forEach((a, i) => {
    for (const q of a) {
      const d = Math.hypot(q.x - at.x, q.y - at.y);
      if (d > maiorAnel) {
        maiorAnel = d;
        idx = i;
      }
    }
  });
  const cardinais: Vec2[] = [{ x: at.x + r, y: at.y }, { x: at.x, y: at.y + r }, { x: at.x - r, y: at.y }, { x: at.x, y: at.y - r }];
  if (idx >= 0 && maiorAnel > r * 0.98) {
    const anelAtual = aneis[idx]!;
    const semDuplicados = anelAtual.filter((q) => !cardinais.some((c) => Math.hypot(q.x - c.x, q.y - c.y) < 1e-9));
    aneis[idx] = [...semDuplicados, ...cardinais].sort((a, b) => Math.atan2(a.y - at.y, a.x - at.x) - Math.atan2(b.y - at.y, b.x - at.x));
  } else {
    aneis.push(anel(at, r, 48, () => 1));
  }
  return { raio: r, aneis, tracos };
}

/**
 * Símbolo em planta pelo tipo de espécie, com o diâmetro REAL da copa: o maior raio do desenho é `copa / 2`. O giro
 * e a semente só mudam o detalhe (contorno irregular, folhas), nunca o diâmetro. Todos os tipos têm a marca do tronco.
 */
export function simboloPlanta(simbolo: SimboloPlanta2d, at: Vec2, copa: number, giro: number, semente: number): SimboloPlantaGeom {
  const r = Math.max(0.02, copa / 2);
  const g = ((): SimboloPlantaGeom => {
    switch (simbolo) {
      case 'araucaria': {
        // verticilos: braços retos com a ponta em garfo
        const n = 9;
        const tracos: Vec2[][] = [];
        for (let k = 0; k < n; k++) {
          const th = giro + (k / n) * Math.PI * 2 + 0.07 * ruido(k, semente);
          const em = (f: number, d: number): Vec2 => ({ x: at.x + Math.cos(th + d) * r * f, y: at.y + Math.sin(th + d) * r * f });
          tracos.push([at, em(0.96, 0)], [em(0.78, 0.13), em(0.62, 0), em(0.78, -0.13)]);
        }
        return { raio: r, aneis: [anel(at, r, 54, (th) => 0.92 + 0.08 * Math.cos(9 * (th - giro)))], tracos };
      }
      case 'conifera': {
        const pontas = 14;
        const contorno = anel(at, r, pontas * 2, (th) => (Math.round(((th / Math.PI) * pontas)) % 2 === 0 ? 1 : 0.8));
        const tracos: Vec2[][] = [];
        for (let k = 0; k < 7; k++) {
          const th = giro + (k / 7) * Math.PI * 2;
          tracos.push([at, { x: at.x + Math.cos(th) * r * 0.7, y: at.y + Math.sin(th) * r * 0.7 }]);
        }
        return { raio: r, aneis: [contorno], tracos };
      }
      case 'coluna': {
        return {
          raio: r,
          aneis: [anel(at, r, 36, (th) => 0.95 + 0.05 * ruido(th * 2 + giro, semente)), anel(at, r * 0.55, 24, () => 1)],
          tracos: marcaTronco(at, Math.min(0.1, r * 0.2)),
        };
      }
      case 'pendente': {
        const n = 16;
        const tracos = marcaTronco(at, Math.min(0.18, r * 0.16));
        for (let k = 0; k < n; k++) {
          const th = giro + (k / n) * Math.PI * 2;
          const em = (f: number, d: number): Vec2 => ({ x: at.x + Math.cos(th + d) * r * f, y: at.y + Math.sin(th + d) * r * f });
          tracos.push([em(0.45, 0), em(0.7, 0.09), em(0.92, 0.05)]);
        }
        return { raio: r, aneis: [anel(at, r, 64, (th) => 0.94 + 0.06 * Math.cos(n * (th - giro)))], tracos };
      }
      case 'copa_irregular': {
        const tronco = Math.min(0.18, r * 0.18);
        return {
          raio: r,
          aneis: [anel(at, r, 48, (th) => 1 - 0.07 + 0.07 * ruido(th + giro, semente))],
          tracos: marcaTronco(at, tronco),
        };
      }
      case 'palmeira': {
        const n = 10;
        const tracos: Vec2[][] = [];
        for (let k = 0; k < n; k++) {
          const th = giro + (k / n) * Math.PI * 2 + 0.08 * ruido(k, semente);
          const c = Math.cos(th);
          const s = Math.sin(th);
          const comp = r * (0.94 + 0.06 * ruido(k * 2.3, semente));
          // Folha levemente curva: o meio sai deslocado de lado.
          const lado = 0.07 * comp;
          tracos.push([
            at,
            { x: at.x + c * comp * 0.5 - s * lado, y: at.y + s * comp * 0.5 + c * lado },
            { x: at.x + c * comp, y: at.y + s * comp },
          ]);
        }
        return { raio: r, aneis: [anel(at, Math.min(0.12, r * 0.1), 12, () => 1)], tracos };
      }
      case 'arbusto': {
        const lobos = 9;
        return {
          raio: r,
          aneis: [anel(at, r, 54, (th) => 0.94 + 0.06 * Math.cos(lobos * (th + giro))), anel(at, r * 0.35, 20, (th) => 1 + 0.12 * Math.cos(5 * th + semente))],
          tracos: marcaTronco(at, Math.min(0.12, r * 0.12)),
        };
      }
      case 'forracao': {
        return {
          raio: r,
          aneis: [anel(at, r, 24, (th) => 0.9 + 0.1 * Math.cos(6 * (th + giro)))],
          tracos: marcaTronco(at, Math.min(0.06, r * 0.1)),
        };
      }
      case 'vaso': {
        return {
          raio: r,
          aneis: [anel(at, r, 36, () => 1), anel(at, r * 0.78, 36, () => 1), anel(at, r * 0.5, 30, (th) => 0.92 + 0.08 * Math.cos(7 * (th + giro)))],
          tracos: marcaTronco(at, Math.min(0.08, r * 0.12)),
        };
      }
    }
  })();
  return normalizar(g, at, r);
}

/** Maior distância de um ponto do desenho ao centro (m): a conferência de que o diâmetro é o real. */
export function raioDoSimbolo(g: SimboloPlantaGeom, at: Vec2): number {
  let m = 0;
  for (const a of g.aneis) for (const q of a) m = Math.max(m, Math.hypot(q.x - at.x, q.y - at.y));
  for (const t of g.tracos) for (const q of t) m = Math.max(m, Math.hypot(q.x - at.x, q.y - at.y));
  return m;
}
