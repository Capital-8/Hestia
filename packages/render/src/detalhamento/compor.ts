import type { ComposicaoDetalhe, DesenhoDetalhe } from './tipos.ts';

/** Respiro entre desenhos da composição (mm de papel). */
export const RESPIRO_COMPOSICAO_MM = 10;

/** Tamanho de um desenho em mm de papel (a caixa em metros reais na escala própria). */
export function tamanhoDoDesenhoMm(d: DesenhoDetalhe): { w: number; h: number } {
  const escala = Number.isFinite(d.escala) && d.escala > 0 ? d.escala : 50;
  const k = 1000 / escala;
  return { w: Math.max(1, (d.caixa.maxX - d.caixa.minX) * k), h: Math.max(1, (d.caixa.maxY - d.caixa.minY) * k) };
}

/** Um ou mais desenhos já posicionados entre si (mm de papel, origem no canto inferior esquerdo do bloco). */
export interface Bloco {
  itens: { d: DesenhoDetalhe; x: number; y: number }[];
  w: number;
  h: number;
  /** Distância (mm) da base do bloco até uma linha de referência comum (ex.: a base do pilar): blocos de uma mesma linha com `ref` ficam alinhados por ela. */
  ref?: number;
}

/** Bloco de um desenho só. */
export const blocoDe = (d: DesenhoDetalhe): Bloco => {
  const { w, h } = tamanhoDoDesenhoMm(d);
  return { itens: [{ d, x: 0, y: 0 }], w, h };
};

/** Junta desenhos posicionados livremente (x, y = canto inferior esquerdo, em mm) num bloco normalizado para a origem. */
export function blocoLivre(itens: readonly { d: DesenhoDetalhe; x: number; y: number }[]): Bloco {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const it of itens) {
    const m = tamanhoDoDesenhoMm(it.d);
    x0 = Math.min(x0, it.x);
    y0 = Math.min(y0, it.y);
    x1 = Math.max(x1, it.x + m.w);
    y1 = Math.max(y1, it.y + m.h);
  }
  if (!Number.isFinite(x0)) return { itens: [], w: 1, h: 1 };
  return { itens: itens.map((it) => ({ d: it.d, x: it.x - x0, y: it.y - y0 })), w: x1 - x0, h: y1 - y0 };
}

/**
 * Posiciona blocos em LINHAS (de cima para baixo; dentro de cada linha, da esquerda para a direita, alinhados pelo topo)
 * numa composição contínua, sem moldura. Devolve cópias rasas dos desenhos com `posicao` e o tamanho total.
 */
export function comporBlocosEmLinhas(linhas: readonly (readonly Bloco[])[], respiroMm: number = RESPIRO_COMPOSICAO_MM): { desenhos: DesenhoDetalhe[]; composicao: ComposicaoDetalhe } {
  const cheias = linhas.filter((l) => l.length > 0);
  // Linhas em que todos os blocos têm `ref` ficam alinhadas por ela (base na mesma linha de referência); as demais, pelo topo.
  const porRef = cheias.map((l) => l.length > 1 && l.every((b) => b.ref !== undefined));
  const deslocBase = cheias.map((l, r) => (porRef[r] ? l.map((b) => Math.max(...l.map((o) => o.ref!)) - b.ref!) : l.map(() => 0)));
  const alturas = cheias.map((l, r) => (porRef[r] ? Math.max(...l.map((b, i) => deslocBase[r]![i]! + b.h)) : Math.max(...l.map((b) => b.h))));
  const larguras = cheias.map((l) => l.reduce((s, b) => s + b.w, 0) + respiroMm * (l.length - 1));
  const largura = Math.max(1, ...larguras);
  const altura = alturas.reduce((s, h) => s + h, 0) + respiroMm * Math.max(0, cheias.length - 1);
  const out: DesenhoDetalhe[] = [];
  let yTopo = altura;
  cheias.forEach((linha, r) => {
    let x = 0;
    linha.forEach((b, i) => {
      const yBase = porRef[r] ? yTopo - alturas[r]! + deslocBase[r]![i]! : yTopo - b.h;
      for (const it of b.itens) out.push({ ...it.d, posicao: { x: x + it.x, y: yBase + it.y } });
      x += b.w + respiroMm;
    });
    yTopo -= alturas[r]! + respiroMm;
  });
  return { desenhos: out, composicao: { larguraMm: largura, alturaMm: Math.max(1, altura) } };
}

/** Atalho: cada desenho vira um bloco. */
export const comporEmLinhas = (linhas: readonly (readonly DesenhoDetalhe[])[], respiroMm: number = RESPIRO_COMPOSICAO_MM): { desenhos: DesenhoDetalhe[]; composicao: ComposicaoDetalhe } =>
  comporBlocosEmLinhas(linhas.map((l) => l.map(blocoDe)), respiroMm);

/**
 * Distribui blocos em linhas que não passam de `larguraAlvoMm` (quebra a linha quando o próximo não cabe), na ordem.
 * Um bloco mais largo que o alvo ocupa uma linha só.
 */
export function comporBlocosQuebrando(blocos: readonly Bloco[], larguraAlvoMm: number, respiroMm: number = RESPIRO_COMPOSICAO_MM): Bloco[][] {
  const linhas: Bloco[][] = [];
  let atual: Bloco[] = [];
  let larg = 0;
  for (const b of blocos) {
    if (atual.length > 0 && larg + respiroMm + b.w > larguraAlvoMm) {
      linhas.push(atual);
      atual = [];
      larg = 0;
    }
    larg += (atual.length > 0 ? respiroMm : 0) + b.w;
    atual.push(b);
  }
  if (atual.length > 0) linhas.push(atual);
  return linhas;
}

/** Atalho: desenhos soltos quebrados em linhas pela largura alvo. */
export const comporQuebrando = (desenhos: readonly DesenhoDetalhe[], larguraAlvoMm: number, respiroMm: number = RESPIRO_COMPOSICAO_MM): { desenhos: DesenhoDetalhe[]; composicao: ComposicaoDetalhe } =>
  comporBlocosEmLinhas(comporBlocosQuebrando(desenhos.map(blocoDe), larguraAlvoMm, respiroMm), respiroMm);
