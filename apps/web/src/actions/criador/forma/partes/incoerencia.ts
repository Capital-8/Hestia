/** Marcas que não podem estar certas são recusadas na hora, com o porquê: melhor que medir o móvel contra um erro. */

import type { CorpoVisto } from '../conferencia/tipos.ts';
import type { V2 } from '../linear.ts';
import { nomeBase } from './cobertura.ts';
import { casa } from './conferirPartes.ts';
import { contar, preencher, type Marcacao } from './mapa.ts';

function cruza(a: V2, b: V2, c: V2, d: V2): boolean {
  const lado = (p: V2, q: V2, r: V2): number => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return lado(a, b, c) * lado(a, b, d) < 0 && lado(c, d, a) * lado(c, d, b) < 0;
}

function lacada(p: readonly V2[]): boolean {
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 2; j < p.length; j++) {
      if ((j + 1) % p.length === i) continue;
      if (cruza(p[i]!, p[i + 1]!, p[j]!, p[(j + 1) % p.length]!)) return true;
    }
  }
  return false;
}

/** Problemas das marcas (pontos como a IA os deu), numa grade reduzida da imagem. Vazio = coerente. */
export function incoerencias(contorno: Marcacao, partes: readonly Marcacao[], largura: number, altura: number): string[] {
  const f = Math.min(1, 500 / largura);
  const [w, h] = [Math.round(largura * f), Math.round(altura * f)];
  const pontos = (m: Marcacao): V2[] => m.pontos.map((p): V2 => [p[0]! * f, p[1]! * f]);
  const todos = [contorno, ...partes];
  const mascaras = todos.map((m) => preencher(pontos(m), w, h));
  const areas = mascaras.map(contar);
  const erros: string[] = [];
  todos.forEach((m, i) => {
    const nome = m === contorno ? 'o contorno' : `a parte "${m.nome}"`;
    if (lacada(pontos(m))) erros.push(`${nome} se cruza: dê os pontos em ordem, dando a volta na região`);
    else if (areas[i]! < 12) erros.push(`${nome} não cerca área nenhuma (${areas[i]} px²): confira os pontos na grade`);
  });
  for (let i = 1; i < todos.length; i++) {
    let dentro = 0;
    for (let k = 0; k < mascaras[0]!.length; k++) dentro += mascaras[i]![k]! & mascaras[0]![k]!;
    if (areas[i]! >= 12 && dentro < areas[i]! * 0.5) erros.push(`a parte "${todos[i]!.nome}" está quase toda fora do contorno do objeto: um dos dois está no lugar errado`);
    for (let j = i + 1; j < todos.length; j++) {
      let comum = 0;
      for (let k = 0; k < mascaras[i]!.length; k++) comum += mascaras[i]![k]! & mascaras[j]![k]!;
      if (areas[i]! >= 12 && comum > Math.max(areas[i]!, areas[j]!) * 0.85) erros.push(`"${todos[i]!.nome}" e "${todos[j]!.nome}" são a mesma região: fique com uma`);
    }
  }
  return erros;
}

/** Um corpo (que não seja linha) não pode ser duas peças: a medida de uma contaria a outra. Devolve o erro, ou nulo. */
export function pecaDisputada(corpos: readonly CorpoVisto[], mapas: readonly (readonly Marcacao[])[]): string | null {
  for (const c of corpos) {
    if (c.friso) continue;
    const nomes = [...new Set(mapas.flatMap((m) => m.filter((p) => casa(c.id, p.corpos)).map((p) => nomeBase(p.nome))))];
    if (nomes.length > 1) return `o corpo "${c.id}" foi dado a mais de uma parte (${nomes.join(', ')}): escreva "corpo" mais preciso em criador.mapear (o "*" pega tudo que começa igual)`;
  }
  return null;
}
