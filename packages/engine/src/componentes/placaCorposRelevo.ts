/*
 * Relevo da face das placas no 3D: o degrau de cada forma (o que cobre outra cor sobe) e a união das formas de mesma cor e
 * degrau, para as letras e os traços sobrepostos não gerarem faces coincidentes.
 */
import { unionClipper, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
import type { FormaFace } from '@hestia/model';

type CaixaUv = [number, number, number, number];

function caixaDoAnel(anel: readonly (readonly [number, number])[]): CaixaUv {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of anel) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** `true` quando a caixa `b` cabe inteira num dos furos da forma (moldura em volta não conta como "por baixo"). */
function dentroDeFuro(furos: CaixaUv[], b: CaixaUv): boolean {
  return furos.some((f) => b[0] >= f[0] - 1e-6 && b[1] >= f[1] - 1e-6 && b[2] <= f[2] + 1e-6 && b[3] <= f[3] + 1e-6);
}

/** Degrau de cada forma, na ordem do pintor: 0 na base; um acima da mais alta de outra cor que ela cobre. */
function degrausDasFormas(formas: readonly FormaFace[]): number[] {
  const caixas = formas.map((f) => caixaDoAnel(f.pontos));
  const furos = formas.map((f) => (f.furos ?? []).map(caixaDoAnel));
  const degraus: number[] = [];
  for (let i = 0; i < formas.length; i++) {
    const a = caixas[i]!;
    let degrau = 0;
    for (let j = 0; j < i; j++) {
      const b = caixas[j]!;
      if (a[0] >= b[2] - 1e-6 || a[2] <= b[0] + 1e-6 || a[1] >= b[3] - 1e-6 || a[3] <= b[1] + 1e-6) continue;
      if (dentroDeFuro(furos[j]!, a) || dentroDeFuro(furos[i]!, b)) continue;
      degrau = Math.max(degrau, formas[j]!.cor === formas[i]!.cor ? degraus[j]! : degraus[j]! + 1);
    }
    degraus.push(degrau);
  }
  return degraus;
}

export const paraPoligono = (f: FormaFace): Polygon => [f.pontos, ...(f.furos ?? [])].map((anel) => anel.map(([x, y]) => ({ x, y }) as Vec2)) as Polygon;

/**
 * Une as formas de mesma cor e degrau (os traços de uma letra, por exemplo, se cruzam): sem a união, cada polígono deixaria a
 * própria borda por dentro da figura no 3D. Roda uma vez por combinação (a geometria fica em cache).
 */
export function unirPorCorEDegrau(formas: readonly FormaFace[]): Array<{ forma: FormaFace; degrau: number }> {
  const degraus = degrausDasFormas(formas);
  const grupos = new Map<string, { cor: string; degrau: number; itens: FormaFace[] }>();
  formas.forEach((forma, i) => {
    const chave = `${degraus[i]!}|${forma.cor}`;
    const grupo = grupos.get(chave);
    if (grupo) grupo.itens.push(forma);
    else grupos.set(chave, { cor: forma.cor, degrau: degraus[i]!, itens: [forma] });
  });
  const saida: Array<{ forma: FormaFace; degrau: number }> = [];
  for (const { cor, degrau, itens } of grupos.values()) {
    if (itens.length === 1) {
      saida.push({ forma: itens[0]!, degrau });
      continue;
    }
    const unidas: MultiPolygon = unionClipper(...itens.map((f): MultiPolygon => [paraPoligono(f)]));
    for (const poly of unidas) {
      const [externo, ...furos] = poly.map((anel) => anel.map((v) => [v.x, v.y] as [number, number]));
      if (externo) saida.push({ forma: { pontos: externo, cor, ...(furos.length > 0 ? { furos } : {}) }, degrau });
    }
  }
  return saida;
}
