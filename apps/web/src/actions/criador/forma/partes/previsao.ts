/**
 * Como a parte ficaria sem refazer o móvel: o traçado é projetado sobre a superfície atual pela câmera dele e o
 * polígono 3D é visto de volta pelas outras vistas. Serve para escolher as trocas; a geometria é refeita uma vez só.
 */

import type { JsonObject } from '../../../content/common.ts';
import { suavizar } from '../../formas.ts';
import { menos, type V2, type V3 } from '../linear.ts';
import { cruzamentos, type Triangulos } from '../malha3d.ts';
import { indiceProjetado, projecaoDoEixo, sobreSuperficie, type Projecao } from '../recorte.ts';
import { caixaDe, type CorpoVisto } from '../conferencia/tipos.ts';
import type { Vista } from '../vista.ts';
import { correspondentes, LARGURA, type VistaPronta } from './conferirPartes.ts';
import { formaDe, type Forma } from './forma.ts';
import { contar, preencher, semAsDeDentro } from './mapa.ts';

const projecao = (v: Vista): Projecao => ({ projetar: (p) => v.projetar(p), raio: (q) => v.raio(q), paraOlho: (p) => v.paraOlho(p), mmPorUnidade: 1 });

interface Lado {
  vista: VistaPronta;
  largura: number;
  altura: number;
  sob: (q: V2) => Triangulos;
  alvos: Uint8Array[];
  objeto: Uint8Array;
}

export interface Previsor {
  /** O traçado (px da foto de `vista`) assentado na superfície, em mm. */
  assentar(vista: Vista, linhaPx: readonly V2[]): V3[];
  /** Os pontos de um recorte de forma dada ([a, b] no plano do `eixo`, visto do `lado`) assentados na superfície. */
  assentarForma(recorte: JsonObject, perto: readonly V3[]): V3[];
  /** A parte `nome` vista de `refId`, se ela fosse o polígono (e a cópia do outro lado, se houver). */
  ver(refId: string, nome: string, poligono: readonly V3[], espelhar: boolean): { coincidencia: number; forma: Forma } | null;
}

export function previsor(corpos: readonly CorpoVisto[], vistas: readonly VistaPronta[]): Previsor {
  const base: Triangulos = { p: [], t: [] };
  for (const c of corpos) {
    if (c.friso) continue;
    const n = base.p.length;
    for (const p of c.malha.p) base.p.push(p);
    for (const [i, j, k] of c.malha.t) base.t.push([i + n, j + n, k + n]);
  }
  const todos = caixaDe(base.p);
  const cx = (todos.min[0] + todos.max[0]) / 2;
  const lados = new Map<string, Lado>();
  const lado = (refId: string): Lado | undefined => {
    const v = vistas.find((x) => x.ref.id === refId);
    if (!v) return undefined;
    let l = lados.get(refId);
    if (!l) {
      const f = Math.min(1, LARGURA / v.ref.raster.largura);
      const [largura, altura] = [Math.round(v.ref.raster.largura * f), Math.round(v.ref.raster.altura * f)];
      const cheia = (linha: readonly V2[]): Uint8Array => preencher(linha.map(([x, y]) => [x * f, y * f] as V2), largura, altura);
      l = { vista: v, largura, altura, sob: indiceProjetado(base, projecao(v.foto.vista)), alvos: semAsDeDentro(v.partes.map((p) => cheia(p.linha))), objeto: cheia(v.contorno.linha) };
      lados.set(refId, l);
    }
    return l;
  };
  return {
    assentar(vista, linhaPx) {
      const passo = Math.max(1, Math.floor(linhaPx.length / 240));
      return sobreSuperficie(base, linhaPx.filter((_, i) => i % passo === 0), projecao(vista), 0);
    },
    assentarForma(recorte, perto) {
      const eixo = recorte.eixo === 'x' ? 'x' : recorte.eixo === 'z' ? 'z' : 'y';
      const [a, b, fundo] = eixo === 'x' ? [1, 2, 0] : eixo === 'y' ? [0, 2, 1] : [0, 1, 2];
      const dados = (recorte.pontos as number[][]).map((q) => [q[0]!, q[1]!]);
      // Arredondado como o recorte de verdade vai arredondar, senão a previsão promete o que a peça não entrega.
      const pontos = (recorte.suave === true ? suavizar(dados, true, 8, 2) : dados).map((q): V2 => [q[0]!, q[1]!]);
      const linha = pontos.flatMap((q, i) => {
        const r = pontos[(i + 1) % pontos.length]!;
        const n = Math.max(1, Math.ceil(Math.hypot(r[0] - q[0], r[1] - q[1]) / 25));
        return Array.from({ length: n }, (_, k): V2 => [q[0] + ((r[0] - q[0]) * k) / n, q[1] + ((r[1] - q[1]) * k) / n]);
      });
      const assentados = sobreSuperficie(base, linha, projecaoDoEixo(eixo, recorte.lado === '-' ? -1 : 1), 0);
      // Sem superfície por baixo (a ponta passou da borda): fica a profundidade do traçado.
      if (assentados.length === linha.length) return assentados;
      const z = perto.reduce((s, q) => s + q[fundo!]!, 0) / (perto.length || 1);
      return linha.map(([u, v]) => {
        const q: V3 = [z, z, z];
        q[a!] = u;
        q[b!] = v;
        return q;
      });
    },
    ver(refId, nome, poligono, espelhar) {
      const l = lado(refId);
      const i = l ? l.vista.partes.findIndex((p) => p.marca.nome === nome) : -1;
      if (!l || i < 0 || poligono.length < 3) return null;
      const { vista } = l.vista.foto;
      const f = Math.min(1, LARGURA / l.vista.ref.raster.largura);
      const uniao = new Uint8Array(l.largura * l.altura);
      const inteira = new Uint8Array(uniao.length);
      const copias = espelhar ? [poligono, poligono.map(([x, y, z]): V3 => [2 * cx - x, y, z])] : [poligono];
      for (const copia of copias) {
        const px = copia.map((p) => vista.projetar(p));
        if (px.some((q) => !q)) continue;
        let oculto = 0;
        copia.forEach((p, k) => {
          const q = px[k]!;
          const r = vista.raio(q);
          const hit = cruzamentos(l.sob(q), r.origem, r.direcao)[0];
          if (hit && Math.hypot(...menos(hit.ponto, r.origem)) < Math.hypot(...menos(p, r.origem)) - 30) oculto++;
        });
        // A cópia que está do lado de lá do móvel não aparece.
        if (oculto > copia.length * 0.6) continue;
        const m = preencher(px.map((q) => [q![0] * f, q![1] * f] as V2), l.largura, l.altura);
        m.forEach((v, k) => {
          if (v) inteira[k] = 1;
          if (v && oculto < copia.length * 0.5) uniao[k] = 1;
        });
      }
      const alvo = l.alvos[i]!;
      const visto = contar(uniao) ? correspondentes(uniao, alvo, l.largura) : uniao;
      let [comum, junta] = [0, 0];
      for (let k = 0; k < alvo.length; k++) {
        comum += alvo[k]! & visto[k]!;
        junta += alvo[k]! | visto[k]!;
      }
      const marca = l.vista.partes[i]!.marca;
      const alheio = l.objeto.map((v, k) => (!v || l.alvos.some((m, j) => j !== i && m[k]) ? 1 : 0));
      const forma = contar(visto) ? formaDe(visto, visto, alvo, alheio, l.largura) : { serrilhado: 0, irregular: 0, invade: 0, encoberta: 100 };
      return {
        coincidencia: Math.round((marca.cortada ? comum / (contar(alvo) || 1) : comum / (junta || 1)) * 100),
        // Serrilhado, entalhe e peça encoberta só se julgam na peça refeita de verdade: o polígono assentado não é a peça.
        forma: { ...forma, serrilhado: 0, irregular: 0, encoberta: 0 },
      };
    },
  };
}
