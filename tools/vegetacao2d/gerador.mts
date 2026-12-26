/** Monta o desenho 2D de uma espécie a partir da malha 3D. Sem escrita em disco: quem grava é `gerar.mts`. */
import type { Vec2 } from '@hestia/geom';
import type { Desenho } from './camadas.mts';
import { simplificar } from './contorno.mts';
import { desenharCopa } from './estiloCopa.mts';
import { desenharPalmeira } from './estiloPalmeira.mts';
import { desenharVerticilo } from './estiloVerticilo.mts';
import { carregarPlanta, type Planta3d } from './malha.mts';
import { lateral, TOPO, type Vista } from './vista.mts';

export const PILOTO = ['ipe_amarelo', 'palmeira_imperial', 'araucaria'];

/** O traço é escolhido pelo porte da espécie. */
function estilo(p: Planta3d): (p: Planta3d, v: Vista, reduzido: boolean) => Desenho {
  if (p.sp.grupo === 'palmeiras') return desenharPalmeira;
  if (p.sp.simbolo2d === 'araucaria') return desenharVerticilo;
  return desenharCopa;
}

/** Inteiros em milésimos: copa de largura 1 centrada em x = 0 e altura 1 (lado), ou raio máximo 0,5 (planta). */
function normalizar(d: Desenho, topo: boolean): { m: number[][]; l: number[][] } {
  const todos = [...d.m, ...d.l].flat();
  let f: (q: Vec2) => Vec2;
  if (topo) {
    const r = Math.max(...todos.map((q) => Math.hypot(q.x, q.y)));
    f = (q) => ({ x: q.x / (2 * r), y: q.y / (2 * r) });
  } else {
    const x0 = Math.min(...todos.map((q) => q.x));
    const x1 = Math.max(...todos.map((q) => q.x));
    const h = Math.max(...todos.map((q) => q.y));
    f = (q) => ({ x: (q.x - (x0 + x1) / 2) / (x1 - x0), y: Math.max(0, q.y) / h });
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
  return { m: d.m.map(inteiros).filter((a) => a.length >= 6), l: d.l.map(inteiros).filter((a) => a.length >= 4) };
}

const pontos = (v: { l: number[][] }): number => v.l.reduce((s, a) => s + a.length / 2, 0);

export function gerarEspecie(id: string): { texto: string; resumo: string } {
  const p = carregarPlanta(id);
  const desenhar = estilo(p);
  const nivel = (reduzido: boolean) => ({
    topo: normalizar(desenhar(p, TOPO, reduzido), true),
    lados: [0, 1, 2, 3].map((k) => normalizar(desenhar(p, lateral((k * Math.PI) / 2), reduzido), false)),
  });
  const dados = { especie: id, cheio: nivel(false), reduzido: nivel(true) };
  const resumo = (['cheio', 'reduzido'] as const).map((n) => `${n}: planta ${pontos(dados[n].topo)}, lados ${dados[n].lados.map(pontos).join('/')}`);
  const texto = `${JSON.stringify(dados)}\n`;
  return { texto, resumo: `${id} ${resumo.join(' | ')} ${(texto.length / 1024).toFixed(1)} KiB` };
}
