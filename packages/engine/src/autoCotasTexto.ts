/** Previsão de onde o desenho põe o valor de cada trecho de uma cadeia de cotas automáticas (ver `layoutDimensions`). */

/**
 * Previsão do que o desenho fará com o valor de cada segmento da cadeia (a mesma ordem de `layoutDimensions`, em uma
 * dimensão): cabe dentro; senão, logo fora junto à linha de chamada da ponta, acima ou abaixo (consecutivos alternam); só
 * então chamada. Devolve quantos segmentos precisam de chamada. `largura(t0, t1)` é a largura do texto; `folga` (entre a
 * chamada da ponta e o texto) e `respiro` (entre textos), em metros.
 */
export function chamadasPrevistas(segs: ReadonlyArray<{ t0: number; t1: number }>, largura: (t0: number, t1: number) => number, folga: number, respiro: number): number {
  const ocupado: Array<Array<[number, number]>> = [[], []];
  const pontos = segs.flatMap((s) => [s.t0, s.t1]);
  const sobrepoe = (lado: number, lo: number, hi: number): boolean => ocupado[lado]!.some(([a, b]) => lo < b + respiro && hi > a - respiro);
  const cortaChamada = (lo: number, hi: number): boolean => pontos.some((x) => x > lo + 1e-6 && x < hi - 1e-6);
  const curtos: number[] = [];
  segs.forEach((s, i) => {
    const w = largura(s.t0, s.t1);
    if (w <= s.t1 - s.t0 + 1e-6) ocupado[0]!.push([(s.t0 + s.t1) / 2 - w / 2, (s.t0 + s.t1) / 2 + w / 2]);
    else curtos.push(i);
  });
  let chamadas = 0;
  let anterior = null as { i: number; lado: number } | null;
  for (const i of curtos) {
    const s = segs[i]!;
    const w = largura(s.t0, s.t1);
    const consecutivo: boolean = anterior !== null && Math.abs(segs[anterior.i]!.t1 - s.t0) < 1e-3;
    const preferido: number = consecutivo ? 1 - anterior!.lado : 0;
    let escolhido = null as { lado: number; lo: number; hi: number } | null;
    for (const lado of [preferido, 1 - preferido]) {
      const cands: Array<[number, number]> = [[s.t0 - folga - w, s.t0 - folga], [s.t1 + folga, s.t1 + folga + w]];
      const livres = cands.filter(([lo, hi]) => !sobrepoe(lado, lo, hi) && !cortaChamada(lo, hi));
      if (livres.length > 0) {
        const folgaDe = ([lo, hi]: [number, number]): number => ocupado[lado]!.reduce((m, [a, b]) => Math.min(m, Math.abs((lo + hi) / 2 - (a + b) / 2)), Infinity);
        livres.sort((p, q) => folgaDe(q) - folgaDe(p));
        escolhido = { lado, lo: livres[0]![0], hi: livres[0]![1] };
        break;
      }
    }
    if (escolhido) {
      ocupado[escolhido.lado]!.push([escolhido.lo, escolhido.hi]);
      anterior = { i, lado: escolhido.lado };
    } else {
      chamadas++;
      anterior = null;
    }
  }
  return chamadas;
}
