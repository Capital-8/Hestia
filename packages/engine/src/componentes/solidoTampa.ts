/*
 * Subtração de sólidos, rede de segurança: se sobrou alguma aresta sem par (lascas na casa da tolerância),
 * o contorno do vão é seguido e fechado com triângulos.
 */
import { chaveDir, cross, dot, norma, sub, unitario } from './solidoBase.ts';
import type { Pontos, V3 } from './solidoBase.ts';
import type { Tri } from './solidoLimpeza.ts';

/** Acima disto o contorno não é uma lasca: fica como está. */
const MAIOR_CONTORNO = 64;

interface Borda {
  para: number;
  /** Triângulo que tem a aresta no sentido oposto (empresta normal). */
  dono: number;
}

/** Fecha um contorno recortando orelhas, sempre a de melhor forma. */
function fechar(tris: Tri[], laco: number[], normais: V3[], pontos: Pontos): void {
  let giro: V3 = [0, 0, 0];
  for (let i = 0; i < laco.length; i++) {
    const c = cross(pontos.p[laco[i]!]!, pontos.p[laco[(i + 1) % laco.length]!]!);
    giro = [giro[0] + c[0], giro[1] + c[1], giro[2] + c[2]];
  }
  const resto = laco.map((_, i) => i);
  while (resto.length >= 3) {
    let melhor = 0, nota = -Infinity;
    for (let i = 0; i < resto.length; i++) {
      const a = pontos.p[laco[resto[(i + resto.length - 1) % resto.length]!]!]!;
      const b = pontos.p[laco[resto[i]!]!]!;
      const c = pontos.p[laco[resto[(i + 1) % resto.length]!]!]!;
      const n = cross(sub(b, a), sub(c, a));
      const m = dot(sub(b, a), sub(b, a)) + dot(sub(c, b), sub(c, b)) + dot(sub(a, c), sub(a, c));
      const q = m > 0 ? (dot(n, giro) >= 0 ? norma(n) : -norma(n)) / m : 0;
      if (q > nota) { nota = q; melhor = i; }
    }
    const i = resto[(melhor + resto.length - 1) % resto.length]!, j = resto[melhor]!, k = resto[(melhor + 1) % resto.length]!;
    const v: [number, number, number] = [laco[i]!, laco[j]!, laco[k]!];
    const a = pontos.p[v[0]]!;
    const n = unitario(cross(sub(pontos.p[v[1]]!, a), sub(pontos.p[v[2]]!, a)), normais[j]!);
    tris.push({ v, n, cn: [normais[i]!, normais[j]!, normais[k]!], vivo: true });
    resto.splice(melhor, 1);
  }
}

export function tampar(tris: Tri[], pontos: Pontos): void {
  const saldo = new Map<number, number>();
  for (const t of tris) {
    if (!t.vivo) continue;
    for (let k = 0; k < 3; k++) {
      const a = t.v[k]!, b = t.v[(k + 1) % 3]!;
      const volta = saldo.get(chaveDir(b, a)) ?? 0;
      if (volta > 0) saldo.set(chaveDir(b, a), volta - 1);
      else saldo.set(chaveDir(a, b), (saldo.get(chaveDir(a, b)) ?? 0) + 1);
    }
  }
  const saidas = new Map<number, Borda[]>();
  const inicios: number[] = [];
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    if (!t.vivo) continue;
    for (let k = 0; k < 3; k++) {
      const a = t.v[k]!, b = t.v[(k + 1) % 3]!;
      const n = saldo.get(chaveDir(a, b)) ?? 0;
      if (n <= 0) continue;
      saldo.set(chaveDir(a, b), n - 1);
      const lista = saidas.get(b);
      if (lista) lista.push({ para: a, dono: i }); else saidas.set(b, [{ para: a, dono: i }]);
      inicios.push(b);
    }
  }
  for (const inicio of inicios) {
    // Caminha pelo contorno; cada volta fechada vira uma tampa.
    const caminho = [inicio];
    const normais: V3[] = [];
    let atual = inicio;
    for (;;) {
      const passo = saidas.get(atual)?.pop();
      if (!passo) break;
      const dono = tris[passo.dono]!;
      normais.push(dono.cn[dono.v.indexOf(atual)]!);
      const ja = caminho.indexOf(passo.para);
      if (ja >= 0) {
        const laco = caminho.splice(ja + 1);
        const nl = normais.splice(ja);
        laco.unshift(passo.para);
        // normais[i] é a do ponto de onde saiu o passo i.
        if (laco.length >= 3 && laco.length <= MAIOR_CONTORNO) fechar(tris, laco, nl, pontos);
      } else {
        caminho.push(passo.para);
      }
      atual = passo.para;
    }
  }
}
