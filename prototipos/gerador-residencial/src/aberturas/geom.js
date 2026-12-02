// Geometria de parede para o módulo de aberturas (v1: só paredes ortogonais).
// Coordenada "mundo ao longo" (s) = x para parede horizontal, y para vertical.
// ao_longo (t) = distância a partir do ponto `a` da parede, sempre >= 0 dentro da parede.
import { TOL_GEOM } from './constantes.js';

const EPS = 1e-6;

export function parsearParede(p) {
  const [ax, ay] = p.a;
  const [bx, by] = p.b;
  const horizontal = Math.abs(ay - by) <= EPS;
  const vertical = Math.abs(ax - bx) <= EPS;
  if (horizontal === vertical) {
    throw new Error(`aberturas: parede ${p.id} não é ortogonal ou tem comprimento zero (v1 só trata geometria ortogonal)`);
  }
  const a0 = horizontal ? ax : ay;
  const b0 = horizontal ? bx : by;
  return {
    id: p.id,
    pavimento: p.pavimento,
    papel: p.papel,
    orientacao: p.orientacao,
    espessura: p.espessura,
    horizontal,
    linha: horizontal ? ay : ax,
    a0,
    sinal: b0 >= a0 ? 1 : -1,
    ini: Math.min(a0, b0),
    fim: Math.max(a0, b0),
    comprimento: Math.abs(b0 - a0),
  };
}

/** Coordenada mundo (ao longo) -> ao_longo da parede. */
export const aoLongoDe = (w, s) => (s - w.a0) * w.sinal;
/** ao_longo -> coordenada mundo. */
export const mundoDe = (w, t) => w.a0 + w.sinal * t;

/** Extensão do cômodo ao longo do eixo da parede. */
export const extensaoDoComodo = (w, c) => (w.horizontal ? [c.x, c.x + c.largura] : [c.y, c.y + c.profundidade]);

/**
 * Relação cômodo x parede: lado do cômodo (+1 coordenadas maiores, -1 menores), distância da face
 * do cômodo à linha da parede (<= espessura, mesmo critério do validador) e trecho comum ao longo.
 */
export function relacaoComodoParede(w, c) {
  const [perp0, perp1] = w.horizontal ? [c.y, c.y + c.profundidade] : [c.x, c.x + c.largura];
  const dMais = perp0 - w.linha;
  const dMenos = w.linha - perp1;
  let lado;
  let dist;
  if (dMais >= -TOL_GEOM && dMais <= w.espessura + TOL_GEOM) { lado = 1; dist = dMais; }
  else if (dMenos >= -TOL_GEOM && dMenos <= w.espessura + TOL_GEOM) { lado = -1; dist = dMenos; }
  else return null;
  const ext = extensaoDoComodo(w, c);
  const de = Math.max(ext[0], w.ini);
  const ate = Math.min(ext[1], w.fim);
  if (ate - de <= TOL_GEOM) return null;
  return { lado, dist, de, ate, ext };
}

/**
 * Contatos entre cômodos do mesmo pavimento por paredes internas.
 * Devolve [{ a, b, parede, de, ate, extA, extB }] com a no lado de coordenadas menores.
 */
export function contatosEntre(paredes, comodos) {
  const saida = [];
  for (const w of paredes) {
    if (w.papel !== 'interna') continue;
    const rels = [];
    for (const c of comodos) {
      const r = relacaoComodoParede(w, c);
      if (r) rels.push({ c, r });
    }
    for (const A of rels.filter((x) => x.r.lado === -1)) {
      for (const B of rels.filter((x) => x.r.lado === 1)) {
        const de = Math.max(A.r.de, B.r.de);
        const ate = Math.min(A.r.ate, B.r.ate);
        if (ate - de <= TOL_GEOM) continue;
        saida.push({ a: A.c.id, b: B.c.id, parede: w, de, ate, ext: { [A.c.id]: A.r.ext, [B.c.id]: B.r.ext } });
      }
    }
  }
  return saida;
}

/** Intervalo [lo,hi] em ao_longo ocupado por uma abertura. */
export const intervaloT = (ab) => [ab.ao_longo - ab.largura / 2, ab.ao_longo + ab.largura / 2];
