import { larguraDoTexto, type DesenhoFios } from './planFiacaoGrupos.ts';
import { LINHA_TEXTO_MM, RAIO_NUMERO_MM, TEXTO_PONTO_MM, TRACO_CHAMADA_MM, TRACO_FIO_MM, registrarTexto, rotulo, traco, type Contexto } from './planFiacaoBase.ts';
import { comprimentoDoPercurso, pontoNoPercurso, type Percurso } from './planFiacaoPercursos.ts';
import type { CaixaMm } from './planFiacaoPosicao.ts';

/* Chamadas fora do eletroduto: o grupo de fios, o número no círculo e o diâmetro diferente do usual. */

interface Lugar {
  custo: number;
  livre: boolean;
  ancora: [number, number];
  fim: [number, number];
  sx: number;
  caixa: CaixaMm;
}

const FRACOES = [0.5, 0.35, 0.65, 0.22, 0.78, 0.1, 0.9];

/** Melhor lugar de uma chamada ao longo do percurso: `caixaEm` diz o que ela ocupa a partir do fim da linha inclinada. */
function procurar(ctx: Contexto, percurso: Percurso, subidas: readonly number[], caixaEm: (x: number, y: number, sx: number, sy: number) => CaixaMm): Lugar {
  let melhor = null as Lugar | null;
  const comprimento = comprimentoDoPercurso(percurso);
  for (const d of subidas) {
    for (const t of comprimento > 0 ? FRACOES : [0.5]) {
      const [mx, my] = pontoNoPercurso(percurso, t);
      const a: [number, number] = [mx * ctx.k, my * ctx.k];
      const extra = Math.abs(t - 0.5) * 6 + (ctx.oc.dentroDeSimbolo(a[0], a[1]) ? 8 : 0);
      for (const sy of [1, -1]) {
        for (const sx of [1, -1]) {
          const fim: [number, number] = [a[0] + sx * d * 0.75, a[1] + sy * d];
          const caixa = caixaEm(fim[0], fim[1], sx, sy);
          const lider = ctx.oc.invasaoDoLider([a[0], a[1], fim[0], fim[1]]);
          const invasao = ctx.oc.invasaoDaCaixa(caixa);
          const livre = invasao === 0 && lider.proibido === 0;
          const custo = (livre ? 0 : 1000 + invasao * 50 + lider.proibido * 200) + d + extra + lider.peso + ctx.oc.paredesSob(caixa) * 6 + (sy < 0 ? 0.6 : 0) + (sx < 0 ? 0.3 : 0);
          if (!melhor || custo < melhor.custo) melhor = { custo, livre, ancora: a, fim, sx, caixa };
        }
      }
    }
    // Uma linha curta e livre já serve: subidas maiores só entram quando as menores não cabem.
    if (melhor && melhor.livre && melhor.custo < d + 5) break;
  }
  return melhor!;
}

export function colocarGrupo(ctx: Contexto, percurso: Percurso, desenho: DesenhoFios): boolean {
  const largura = desenho.largura + 1;
  const lugar = procurar(ctx, percurso, [3.5, 5.5, 8, 11.5, 16, 22], (x, y, sx) => ({ x0: sx > 0 ? x : x - largura, x1: sx > 0 ? x + largura : x, y0: y + desenho.baixo, y1: y + desenho.alto }));
  if (!lugar.livre) return false;
  const [ex, ey] = lugar.fim;
  const x0 = lugar.caixa.x0 + 0.5;
  traco(ctx, [lugar.ancora, lugar.fim, [ex + lugar.sx * largura, ey]], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  for (const t of desenho.tracos) traco(ctx, t.pts.map(([x, y]) => [x0 + x, ey + y] as const), TRACO_FIO_MM, t.cor, 'condutor');
  for (const t of desenho.textos) rotulo(ctx, x0 + t.x, ey + t.y, t.texto, t.mm);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], ex, ey]);
  registrarTexto(ctx, lugar.caixa, 'chamada', desenho.textos.map((t) => t.texto).join(' '));
  return true;
}

/** Círculo na ponta de uma linha inclinada; devolve o centro (o número é escrito depois). */
export function colocarCirculo(ctx: Contexto, percurso: Percurso): [number, number] {
  const r = RAIO_NUMERO_MM;
  const centro = (x: number, y: number, sx: number, sy: number): [number, number] => [x + sx * r * 0.6, y + sy * r * 0.8];
  const lugar = procurar(ctx, percurso, [2.5, 4.5, 7, 10, 14, 19, 26], (x, y, sx, sy) => {
    const [cx, cy] = centro(x, y, sx, sy);
    return { x0: cx - r, y0: cy - r, x1: cx + r, y1: cy + r };
  });
  const c: [number, number] = [(lugar.caixa.x0 + lugar.caixa.x1) / 2, (lugar.caixa.y0 + lugar.caixa.y1) / 2];
  const dist = Math.hypot(c[0] - lugar.ancora[0], c[1] - lugar.ancora[1]) || 1;
  const borda: [number, number] = [c[0] - ((c[0] - lugar.ancora[0]) * r) / dist, c[1] - ((c[1] - lugar.ancora[1]) * r) / dist];
  traco(ctx, [lugar.ancora, borda], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  traco(ctx, Array.from({ length: 24 }, (_, i) => [c[0] + r * Math.cos((i * Math.PI) / 12), c[1] + r * Math.sin((i * Math.PI) / 12)] as const), TRACO_CHAMADA_MM, ctx.ink, 'chamada-circulo', true);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], borda[0], borda[1]]);
  return c;
}

/** Diâmetro diferente do usual: uma vez por percurso, afastado da linha. */
export function colocarDn(ctx: Contexto, percurso: Percurso, texto: string): void {
  const w = larguraDoTexto(texto, TEXTO_PONTO_MM) + 0.4;
  const h = LINHA_TEXTO_MM;
  const lugar = procurar(ctx, percurso, [2.5, 4.5, 7, 10, 14], (x, y, sx, sy) => ({ x0: sx > 0 ? x : x - w, x1: sx > 0 ? x + w : x, y0: sy > 0 ? y : y - h, y1: sy > 0 ? y + h : y }));
  traco(ctx, [lugar.ancora, lugar.fim], TRACO_CHAMADA_MM, ctx.ink, 'chamada');
  rotulo(ctx, (lugar.caixa.x0 + lugar.caixa.x1) / 2, (lugar.caixa.y0 + lugar.caixa.y1) / 2, texto, TEXTO_PONTO_MM);
  ctx.oc.lider([lugar.ancora[0], lugar.ancora[1], lugar.fim[0], lugar.fim[1]]);
  registrarTexto(ctx, lugar.caixa, 'dn', texto);
}
