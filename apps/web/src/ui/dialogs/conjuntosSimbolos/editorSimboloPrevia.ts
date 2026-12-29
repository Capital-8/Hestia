import { desenhoParaSimboloResolvido } from '@hestia/engine';
import { caixaDosPrimitivos, type DesenhoSimbolo, type EstiloPrimitivoSimbolo, type PrimitivoDesenhoSimbolo } from '@hestia/model';

/*
 * Pré-visualização nas escalas de papel: reusa o MESMO resolvedor do motor (`desenhoParaSimboloResolvido`) e traz a
 * geometria de volta para mm de papel dividindo pela escala. Assim 1:50, 1:100 e 1:200 mostram exatamente o mesmo
 * tamanho de papel do desenho na prancha, sem conversão própria.
 */

const estiloDeResolvido = (p: { tracoMm?: number; corPaleta?: EstiloPrimitivoSimbolo['cor']; tracejado?: boolean }): EstiloPrimitivoSimbolo => ({
  ...(p.tracoMm !== undefined ? { traco: p.tracoMm } : {}),
  ...(p.corPaleta !== undefined ? { cor: p.corPaleta } : {}),
  ...(p.tracejado ? { tracejado: true } : {}),
});

/** Primitivas do desenho em mm de papel como o motor resolve na escala 1:`escala` (para a prévia). */
export function primitivasDaPrevia(d: DesenhoSimbolo, escala: number): PrimitivoDesenhoSimbolo[] {
  const resolvido = desenhoParaSimboloResolvido(d, escala);
  const e = escala > 0 ? escala : 1;
  const pt = (q: [number, number]): [number, number] => [(q[0] * 1000) / e, (q[1] * 1000) / e];
  const out: PrimitivoDesenhoSimbolo[] = [];
  for (const p of resolvido.primitivos) {
    const est = estiloDeResolvido(p);
    switch (p.tipo) {
      case 'linha':
        out.push({ tipo: 'linha', de: pt(p.de), ate: pt(p.ate), ...est });
        break;
      case 'circulo':
        out.push({ tipo: 'circulo', centro: pt(p.centro), raio: (p.raio * 1000) / e, ...est });
        break;
      case 'arco':
        out.push({ tipo: 'arco', centro: pt(p.centro), raio: (p.raio * 1000) / e, deGraus: (p.inicioRad * 180) / Math.PI, ateGraus: (p.fimRad * 180) / Math.PI, ...est });
        break;
      case 'polilinha':
        out.push({ tipo: 'polilinha', pontos: p.pontos.map(pt), ...(p.fechada ? { fechada: true } : {}), ...est });
        break;
      case 'mascara': {
        const pontos = p.pontos.map(pt);
        if (p.preenchimento) out.push({ tipo: 'poligono', pontos, ...(p.borda ? {} : { borda: false }), ...est });
        else out.push({ tipo: 'polilinha', pontos, fechada: true, ...est });
        break;
      }
      case 'texto':
        out.push({ tipo: 'texto', posicao: pt(p.posicao), texto: p.texto, altura: Math.max((p.altura * 1000) / e, 1.4), ...est });
        break;
    }
  }
  return out;
}

/** Tamanho (mm de papel) da caixa da prévia; deve ser o mesmo em todas as escalas. */
export function caixaDaPrevia(d: DesenhoSimbolo, escala: number): { largura: number; altura: number } {
  const b = caixaDosPrimitivos(primitivasDaPrevia(d, escala));
  return Number.isFinite(b.minX) ? { largura: b.maxX - b.minX, altura: b.maxY - b.minY } : { largura: 0, altura: 0 };
}
