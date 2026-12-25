import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { barrasDoElemento, isSlab, migrateProject, type ArmaduraBarra, type Slab } from './index.ts';

const projeto = migrateProject(JSON.parse(readFileSync(fileURLToPath(new URL('../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url)), 'utf8')));
const lajes = Object.values(projeto.elements).filter((e): e is Slab => isSlab(e) && barrasDoElemento(projeto, e).length > 0);

interface Linha { eixo: 'x' | 'y'; k: number; a: number; b: number; barra: ArmaduraBarra }
const linha = (barra: ArmaduraBarra): Linha => {
  const xs = barra.pontos.map((q) => q[0]);
  const ys = barra.pontos.map((q) => q[1]);
  const eixo = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 'x' : 'y';
  const [ao, cr] = eixo === 'x' ? [xs, ys] : [ys, xs];
  return { eixo, k: cr[0]!, a: Math.min(...ao), b: Math.max(...ao), barra };
};
const sobre = (p: Linha, q: Linha): number => Math.min(p.b, q.b) - Math.max(p.a, q.a);

describe('armadura das lajes: quantidade pela faixa, sem barra repetida', () => {
  it('em toda faixa as barras do mesmo conjunto guardam o espaçamento (quantidade = faixa ÷ espaçamento)', () => {
    const falhas: string[] = [];
    for (const laje of lajes) {
      const ls = barrasDoElemento(projeto, laje).map(linha);
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        const p = ls[i]!;
        const q = ls[j]!;
        const e = (p.barra.espacamentoCm ?? 0) / 100;
        if (p.eixo !== q.eixo || p.barra.face !== q.barra.face || p.barra.bitolaMm !== q.barra.bitolaMm || p.barra.espacamentoCm !== q.barra.espacamentoCm) continue;
        // Meio espaçamento de folga: as estações de borda e as emendas (pequeno traspasse) não contam como repetição.
        if (Math.abs(p.k - q.k) < e / 2 && sobre(p, q) > 0.6 * Math.min(p.b - p.a, q.b - q.a)) falhas.push(`${laje.marca} ${p.barra.face} ${p.eixo} ø${p.barra.bitolaMm} k=${p.k.toFixed(3)}/${q.k.toFixed(3)}`);
      }
    }
    expect(falhas).toEqual([]);
  });

  it('duas barras nunca se sobrepõem em planta na mesma laje, face e direção', () => {
    const falhas: string[] = [];
    for (const laje of lajes) {
      const ls = barrasDoElemento(projeto, laje).map(linha);
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
        const p = ls[i]!;
        const q = ls[j]!;
        const juntas = (p.barra.bitolaMm + q.barra.bitolaMm) / 2000;
        if (p.eixo === q.eixo && p.barra.face === q.barra.face && Math.abs(p.k - q.k) < juntas - 1e-6 && sobre(p, q) > 0.6 * Math.min(p.b - p.a, q.b - q.a)) falhas.push(`${laje.marca} ${p.barra.face} ${p.eixo} k=${p.k.toFixed(3)} ${p.barra.bitolaMm}+${q.barra.bitolaMm}`);
      }
    }
    expect(falhas).toEqual([]);
  });
});
