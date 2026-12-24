import { pointInMulti, type MultiPolygon } from '@hestia/geom';
import { larguraDoTexto } from './planFiacaoGrupos.ts';
import { LINHA_TEXTO_MM, TEXTO_PONTO_MM, TRACO_CHAMADA_MM, registrarTexto, rotulo, traco, type Contexto } from './planFiacaoBase.ts';
import type { PontoEletrico } from './planFiacaoPontos.ts';
import type { CaixaMm } from './planFiacaoPosicao.ts';

/* Nomes de ambiente e blocos de texto dos pontos: o primeiro lugar livre perto de quem eles identificam. */

/** Nome do ambiente: no lugar de sempre se estiver livre; senão, o lugar livre mais perto dentro do ambiente. */
export function colocarAmbiente(ctx: Contexto, nome: string, x: number, y: number, poligono: MultiPolygon, pode: boolean, graus: number): void {
  // O rótulo do ambiente começa no ponto e a linha de base passa por ele.
  // Nome é texto corrido (mais estreito por letra que os números): estimar largo demais o impede de caber entre dois obstáculos.
  const w = nome.length * 2.6 * 0.5 + 0.5;
  // Nome em pé (ambiente estreito) lê de baixo para cima, ou ao contrário, a partir do mesmo ponto.
  const sen = Math.sin((graus * Math.PI) / 180);
  const em = (dx: number, dy: number): CaixaMm => {
    const [a, b] = [x + dx, y + dy];
    if (sen > 0.7) return { x0: a - 2.8, y0: b - 0.5, x1: a + 1.5, y1: b + w };
    if (sen < -0.7) return { x0: a - 1.5, y0: b - w, x1: a + 2.8, y1: b + 0.5 };
    return { x0: a - 0.5, y0: b - 1.5, x1: a + w, y1: b + 2.8 };
  };
  // Com um milímetro de folga, o nome não encosta em símbolo.
  const folgada = (dx: number, dy: number): CaixaMm => {
    const c = em(dx, dy);
    return { x0: c.x0 - 1, y0: c.y0 - 1, x1: c.x1 + 1, y1: c.y1 + 1 };
  };
  let escolhido: [number, number] = [0, 0];
  if (pode && ctx.oc.invasaoDaCaixa(folgada(0, 0)) + ctx.oc.paredesSob(folgada(0, 0)) > 0) {
    let melhor = Infinity;
    for (let i = -14; i <= 14; i++) {
      for (let j = -12; j <= 12; j++) {
        const dx = i * 2.5;
        const dy = j * 2.5;
        const c = em(dx, dy);
        const dentro = pointInMulti({ x: (c.x0 + c.x1) / 2 / ctx.k, y: (c.y0 + c.y1) / 2 / ctx.k }, poligono);
        const custo = (dentro ? 0 : 1000) + ctx.oc.invasaoDaCaixa(folgada(dx, dy)) * 300 + ctx.oc.paredesSob(folgada(dx, dy)) * 20 + Math.hypot(dx, dy);
        if (custo < melhor) [melhor, escolhido] = [custo, [dx, dy]];
      }
    }
    if (escolhido[0] !== 0 || escolhido[1] !== 0) ctx.out.ambientes.set(nome, { x: escolhido[0] / ctx.k, y: escolhido[1] / ctx.k });
  }
  registrarTexto(ctx, em(...escolhido), 'ambiente', nome);
}

/** Bloco de texto de um ponto: empilhado ou numa linha só, no primeiro lugar livre em volta do símbolo. */
export function colocarPonto(ctx: Contexto, ponto: PontoEletrico): void {
  const s = { x0: ponto.caixa.minX * ctx.k, y0: ponto.caixa.minY * ctx.k, x1: ponto.caixa.maxX * ctx.k, y1: ponto.caixa.maxY * ctx.k };
  const cx = (s.x0 + s.x1) / 2;
  const cy = (s.y0 + s.y1) / 2;
  const formas = [ponto.linhas, ...(ponto.linhas.length > 1 ? [[ponto.linhas.join(' ')]] : [])];
  let melhor = null as { custo: number; caixa: CaixaMm; linhas: string[]; gap: number } | null;
  // A letra do interruptor fica do lado do ambiente, nunca sobre a parede em que ele está.
  const naParede = /interruptor/.test(ponto.componente.familyId);
  const [ox, oy] = [ponto.componente.x * ctx.k, ponto.componente.y * ctx.k];
  const atras = (c: CaixaMm): number => (naParede && ((c.x0 + c.x1) / 2 - ox) * (cx - ox) + ((c.y0 + c.y1) / 2 - oy) * (cy - oy) < 0 ? 30 : 0);
  for (const gap of [0.4, 1, 1.8, 2.6, 3.5, 6, 9]) {
    for (const [f, linhas] of formas.entries()) {
      const w = Math.max(...linhas.map((l) => larguraDoTexto(l, TEXTO_PONTO_MM))) + 0.3;
      const h = linhas.length * LINHA_TEXTO_MM;
      const lugares: [number, number][] = [
        [s.x1 + gap, cy - h / 2], [s.x0 - gap - w, cy - h / 2], [cx - w / 2, s.y0 - gap - h], [cx - w / 2, s.y1 + gap],
        // Os mesmos lados, escorregados, antes de o texto se afastar do símbolo.
        [s.x1 + gap, cy - h], [s.x1 + gap, cy], [s.x0 - gap - w, cy - h], [s.x0 - gap - w, cy],
        [cx, s.y0 - gap - h], [cx - w, s.y0 - gap - h], [cx, s.y1 + gap], [cx - w, s.y1 + gap],
        [s.x1 + gap * 0.5, s.y1 + gap * 0.5], [s.x1 + gap * 0.5, s.y0 - h - gap * 0.5], [s.x0 - w - gap * 0.5, s.y1 + gap * 0.5], [s.x0 - w - gap * 0.5, s.y0 - h - gap * 0.5],
      ];
      for (const [i, [x0, y0]] of lugares.entries()) {
        const caixa = { x0, y0, x1: x0 + w, y1: y0 + h };
        const custo = ctx.oc.invasaoDaCaixa(caixa) * 100 + gap * 4 + f * 2.5 + i * 0.15 + ctx.oc.paredesSob(caixa) * 3 + atras(caixa);
        if (!melhor || custo < melhor.custo) melhor = { custo, caixa, linhas, gap };
      }
    }
    if (melhor && melhor.custo < 100) break;
  }
  if (!melhor) return;
  const { caixa, linhas, gap } = melhor;
  const meio = (caixa.x0 + caixa.x1) / 2;
  linhas.forEach((l, i) => rotulo(ctx, meio, caixa.y1 - LINHA_TEXTO_MM * (i + 0.5), l, TEXTO_PONTO_MM));
  if (gap > 3) {
    const alvo: [number, number] = [Math.max(caixa.x0, Math.min(caixa.x1, cx)), Math.max(caixa.y0, Math.min(caixa.y1, cy))];
    traco(ctx, [[cx, cy], alvo], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
    ctx.oc.lider([cx, cy, alvo[0], alvo[1]]);
  }
  registrarTexto(ctx, caixa, 'ponto', linhas.join('\n'));
}
