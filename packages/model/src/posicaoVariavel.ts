/**
 * Borda inclinada da laje: barras vizinhas iguais em tudo menos no comprimento (que cresce barra a barra) são UMA posição
 * de comprimento variável, do menor ao maior. O comprimento unitário é a média, para o total e o peso fecharem com o 3D.
 */
import type { ArmaduraBarra } from './armadura.ts';

export interface BarraMedida {
  barra: ArmaduraBarra;
  /** Chave sem os comprimentos das cotas variáveis: bitola, aço, face, direção e forma. */
  familia: string;
  /** Comprimento impresso (m). */
  comprimentoM: number;
}

export interface PosicaoVariavel {
  chave: string;
  comprimentoM: number;
  faixaCm: readonly [number, number];
  barras: ArmaduraBarra[];
}

/** Comprimentos diferentes a partir dos quais a família é variável (recorte e degrau dão dois). */
const MINIMO_DE_COMPRIMENTOS = 3;
/** Maior salto entre comprimentos vizinhos, em espaçamentos (cobre bordas até perto de 60°). */
const SALTO_MAXIMO = 1.75;

/** Direção do trecho mais longo da barra, em graus inteiros de 0 a 179. */
export function direcaoDaBarra(barra: ArmaduraBarra): number {
  let maior = 0;
  let graus = 0;
  for (let i = 0; i + 1 < barra.pontos.length; i++) {
    const a = barra.pontos[i]!;
    const b = barra.pontos[i + 1]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len > maior) {
      maior = len;
      graus = Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
    }
  }
  return ((graus % 180) + 180) % 180;
}

/** Famílias em progressão: comprimentos distintos, em ordem, sem salto maior que o passo da malha permite. */
export function posicoesVariaveis(barras: readonly BarraMedida[]): PosicaoVariavel[] {
  const familias = new Map<string, BarraMedida[]>();
  for (const b of barras) familias.set(b.familia, [...(familias.get(b.familia) ?? []), b]);
  const out: PosicaoVariavel[] = [];
  for (const [familia, lista] of familias) {
    const passo = (lista[0]!.barra.espacamentoCm ?? 0) / 100;
    if (!(passo > 0)) continue;
    const ordenadas = [...lista].sort((a, b) => a.comprimentoM - b.comprimentoM);
    let trecho: BarraMedida[] = [];
    const fechar = (): void => {
      const cms = trecho.map((t) => Math.round(t.comprimentoM * 100));
      if (new Set(cms).size >= MINIMO_DE_COMPRIMENTOS) {
        const faixaCm = [cms[0]!, cms[cms.length - 1]!] as const;
        out.push({
          chave: `${familia}|var|${faixaCm[0]}-${faixaCm[1]}|${trecho.length}`,
          comprimentoM: trecho.reduce((s, t) => s + t.comprimentoM, 0) / trecho.length,
          faixaCm,
          barras: trecho.map((t) => t.barra),
        });
      }
      trecho = [];
    };
    for (const b of ordenadas) {
      const anterior = trecho[trecho.length - 1];
      if (anterior && b.comprimentoM - anterior.comprimentoM > passo * SALTO_MAXIMO) fechar();
      trecho.push(b);
    }
    fechar();
  }
  return out;
}
