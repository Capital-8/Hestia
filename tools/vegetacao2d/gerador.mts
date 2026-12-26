/** Monta o desenho 2D de uma espécie a partir da malha 3D. Sem escrita em disco: quem grava é `gerar.mts`. */
import type { Vec2 } from '@hestia/geom';
import { CATALOGO_VEGETACAO } from '../../packages/render/src/vegetacao/catalogo.ts';
import type { Desenho } from './camadas.mts';
import { simplificar } from './contorno.mts';
import { desenharContorno } from './estiloContorno.mts';
import { desenharCopa } from './estiloCopa.mts';
import { desenharLaminas } from './estiloLaminas.mts';
import { desenharRosetas } from './estiloRosetas.mts';
import { desenharPalmeira } from './estiloPalmeira.mts';
import { desenharVerticilo } from './estiloVerticilo.mts';
import { carregarPlanta, type Planta3d } from './malha.mts';
import { lateral, TOPO, type Vista } from './vista.mts';

/** Todo o catálogo, na ordem dele. */
export const TODAS = CATALOGO_VEGETACAO.map((e) => e.id);

/** Vistas que saem só com o contorno simples da copa; o traço próprio fica para depois. */
export const SO_CONTORNO: Readonly<Record<string, { planta: boolean; lados: boolean }>> = {
  coqueiro: { planta: true, lados: true },
  araucaria: { planta: true, lados: false },
  barba_de_serpente: { planta: true, lados: false },
  espada_de_sao_jorge: { planta: true, lados: false },
};

/** O traço é escolhido pelo porte da espécie. */
function estilo(p: Planta3d): (p: Planta3d, v: Vista, reduzido: boolean) => Desenho {
  if (p.sp.grupo === 'palmeiras') return desenharPalmeira;
  if (p.sp.id === 'dracena') return desenharRosetas;
  if (p.sp.simbolo2d === 'araucaria') return desenharVerticilo;
  // vasos e forrações de folha grande: cada folha é uma peça de muitos vértices, e se desenha uma a uma
  const folhas = p.pecas.filter((q) => q.slot === 'folha');
  const porFolha = folhas.reduce((s, q) => s + q.ate - q.de + 1, 0) / Math.max(1, folhas.length);
  if (['vasos', 'forracoes', 'arbustos'].includes(p.sp.grupo) && porFolha > 8) return desenharLaminas;
  return desenharCopa;
}

/** Inteiros em milésimos: copa de largura 1 centrada em x = 0 e altura 1 (lado), ou raio máximo 0,5 (planta). */
function normalizar(d: Desenho, topo: boolean): { m: number[][]; l: number[][]; i: number[][] } {
  const todos = [...d.m, ...d.l, ...d.i].flat();
  let f: (q: Vec2) => Vec2;
  if (topo) {
    const r = Math.max(...todos.map((q) => Math.hypot(q.x, q.y)));
    f = (q) => ({ x: q.x / (2 * r), y: q.y / (2 * r) });
  } else {
    const x0 = Math.min(...todos.map((q) => q.x));
    const x1 = Math.max(...todos.map((q) => q.x));
    const h = Math.max(...todos.map((q) => q.y));
    // o traço que quase toca o chão encosta nele: a altura desenhada é a altura toda
    const pe = Math.min(...todos.map((q) => q.y));
    const chao = pe < h * 0.02 ? pe : 0;
    f = (q) => ({ x: (q.x - (x0 + x1) / 2) / (x1 - x0), y: Math.max(0, q.y - chao) / (h - chao) });
  }
  const inteiros = (l: Vec2[]): number[] => {
    const out: number[] = [];
    for (const q of simplificar(l, 0)) {
      const n = f(q);
      const x = Math.round(n.x * 1000);
      const y = Math.round(n.y * 1000);
      if (out.length >= 2 && out[out.length - 2] === x && out[out.length - 1] === y) continue;
      out.push(x, y);
    }
    return out;
  };
  return { m: d.m.map(inteiros).filter((a) => a.length >= 6), l: d.l.map(inteiros).filter((a) => a.length >= 4), i: d.i.map(inteiros).filter((a) => a.length >= 4) };
}

const pontos = (v: { l: number[][]; i: number[][] }): number => [...v.l, ...v.i].reduce((s, a) => s + a.length / 2, 0);

export function gerarEspecie(id: string): { texto: string; resumo: string } {
  const p = carregarPlanta(id);
  const proprio = estilo(p);
  const simples = SO_CONTORNO[id];
  const desenhar = (q: Planta3d, v: Vista, reduzido: boolean): Desenho => ((v.topo ? simples?.planta : simples?.lados) ? desenharContorno : proprio)(q, v, reduzido);
  const nivel = (reduzido: boolean) => ({
    topo: normalizar(desenhar(p, TOPO, reduzido), true),
    lados: [0, 1, 2, 3].map((k) => normalizar(desenhar(p, lateral((k * Math.PI) / 2), reduzido), false)),
  });
  const dados = { especie: id, cheio: nivel(false), reduzido: nivel(true) };
  const resumo = (['cheio', 'reduzido'] as const).map((n) => `${n}: planta ${pontos(dados[n].topo)}, lados ${dados[n].lados.map(pontos).join('/')}`);
  const texto = `${JSON.stringify(dados)}\n`;
  return { texto, resumo: `${id} ${resumo.join(' | ')} ${(texto.length / 1024).toFixed(1)} KiB` };
}
