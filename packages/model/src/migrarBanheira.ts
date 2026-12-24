/**
 * Projetos antigos trazem embutida a banheira oval de apoio com um símbolo de planta que supunha largura maior que o
 * comprimento (na de 800 × 1700 as curvas se cruzam e atravessam a parede). Troca só em memória, sem bump de
 * `SCHEMA_VERSION`, e só quando o símbolo é exatamente o antigo: símbolo editado pelo usuário não muda.
 */
import { FAMILIA_BANHEIRA_APOIO } from './familia/biblioteca/banhoBanheiras.ts';
import type { Primitivo2D, Simbolo2D } from './familia/tiposRepresentacao.ts';
import type { Project } from './types.ts';

type Pontos = [string, string][];

const r6 = (v: number): number => Math.round(v * 1e6) / 1e6 + 0;
const termo = (w: string, c: number): string => (c === 0 ? '0' : c === 1 ? w : `${w} * ${r6(c)}`);

/** Pista oval como a biblioteca antiga a escrevia (33 pontos por ponta). */
function ovalAntiga(l: string, p: string): Pontos {
  const pontos: Pontos = [];
  for (let k = 0; k <= 32; k++) {
    const a = -Math.PI / 2 + (Math.PI * k) / 32;
    const u = r6((1 - Math.cos(a)) / 2);
    pontos.push([u === 0 ? l : `${l} - ${p} * ${u}`, termo(p, r6((1 + Math.sin(a)) / 2))]);
  }
  for (let k = 0; k <= 32; k++) {
    const a = Math.PI / 2 + (Math.PI * k) / 32;
    pontos.push([termo(p, r6((1 + Math.cos(a)) / 2)), termo(p, r6((1 + Math.sin(a)) / 2))]);
  }
  return pontos;
}

function simbolosAntigos(): Simbolo2D[] {
  const borda: Primitivo2D = {
    tipo: 'polilinha',
    pontos: ovalAntiga('L - 2 * esp', 'P - 2 * esp').map(([x, y]) => [`${x} + esp`, `${y} + esp`] as [string, string]),
    fechada: true,
  };
  return [{ id: 'planta', nome: 'Planta', vistas: ['planta'], plano: 'xy', substituiGeometria: true, primitivos: [{ tipo: 'mascara', pontos: ovalAntiga('L', 'P'), borda: true }, borda] }];
}

/** Texto com as chaves em ordem, para comparar sem depender da ordem em que o arquivo as gravou. */
const canonico = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

export function migrarSimboloDaBanheira(p: Project): Project {
  const familia = p.componentFamilies?.[FAMILIA_BANHEIRA_APOIO.id];
  if (!familia?.simbolos || canonico(familia.simbolos) !== canonico(simbolosAntigos())) return p;
  const nova = { ...familia, simbolos: structuredClone(FAMILIA_BANHEIRA_APOIO.simbolos) };
  return { ...p, componentFamilies: { ...p.componentFamilies, [familia.id]: nova } };
}
