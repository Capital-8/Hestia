import type { Peca } from './tipos.ts';
import type { AjustePecaCaixaria } from './tiposCaixaria.ts';

/* Aplicação (pura) dos ajustes por peça da caixaria às fórmulas geradas; as operações de edição ficam em `caixariaAjustes.ts`. */

export type EixoPeca = 0 | 1 | 2;

const arredondar = (v: number): number => {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
};

const ehNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Campo da peça que guarda a extensão do eixo do mundo (x → espessura em peça de eixo x etc.): `0`/`1` = tamanho, `'e'` = espessura. */
export function campoDaExtensao(eixoPeca: Peca['eixo'], eixo: EixoPeca): 0 | 1 | 'e' {
  if (eixoPeca === 'x') return eixo === 0 ? 'e' : eixo === 1 ? 0 : 1;
  if (eixoPeca === 'y') return eixo === 0 ? 0 : eixo === 1 ? 'e' : 1;
  return eixo === 2 ? 'e' : eixo === 0 ? 0 : 1;
}

const ehLiteral = (expr: string): boolean => /^-?\d+(\.\d+)?$/.test(expr.trim());

/** Fórmula com `delta` mm somados (literal numérico vira a soma direta). */
function somarFormula(expr: string, delta: number): string {
  const d = arredondar(delta);
  if (d === 0) return expr;
  if (ehLiteral(expr)) return String(arredondar(Number(expr) + d));
  return d > 0 ? `(${expr}) + ${d}` : `(${expr}) - ${Math.abs(d)}`;
}

/** Aplica os ajustes às peças geradas (cópias rasas das fórmulas). Peça sem ajuste passa intacta. */
export function aplicarAjustesDePecas(pecas: Peca[], ajustes: Record<string, AjustePecaCaixaria> | undefined): Peca[] {
  if (ajustes === undefined) return pecas;
  return pecas.map((p) => {
    const a = ajustes[p.id];
    if (a === undefined) return p;
    const origem: [string, string, string] = [...p.origem];
    const tamanho: [string, string] = [...p.tamanho];
    let espessura = p.espessura;
    for (const eixo of [0, 1, 2] as const) {
      const campo = campoDaExtensao(p.eixo, eixo);
      const fixaO = a.fixaOrigem?.[eixo];
      origem[eixo] = ehNumero(fixaO) ? String(arredondar(fixaO)) : somarFormula(origem[eixo], a.origem?.[eixo] ?? 0);
      const fixaE = a.fixaExtensao?.[eixo];
      const somar = (expr: string): string => (ehNumero(fixaE) ? String(arredondar(fixaE)) : somarFormula(expr, a.extensao?.[eixo] ?? 0));
      if (campo === 'e') espessura = somar(espessura);
      else tamanho[campo] = somar(tamanho[campo]);
    }
    return { ...p, origem, tamanho, espessura };
  });
}

