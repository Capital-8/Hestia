import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { marcaNivel } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { estribosDoPilar, type ContextoPilar } from './pilarContexto.ts';
import { extensao } from './baseElemento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Vista lateral do pilar (H olhando pelo lado da largura em u, B pelo lado em v): barras como linhas grossas, estribos como traços, níveis e pé-direito. */
export function desenharElevacaoPilar(c: ContextoPilar, vista: 'H' | 'B'): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const eixo = vista === 'H' ? 'u' : 'v';
  const p = new Pincel(c.escalaVista, perfil);
  const larg = vista === 'H' ? c.larguraU : c.larguraV;
  const H = c.altura;
  const xe = -larg / 2;
  const xd = larg / 2;
  p.preencher([{ x: xe, y: 0 }, { x: xd, y: 0 }, { x: xd, y: H }, { x: xe, y: H }], p.paleta.concreto);
  p.linha('contorno-concreto', [{ x: xe, y: 0 }, { x: xd, y: 0 }, { x: xd, y: H }, { x: xe, y: H }], { closed: true });

  const longitudinais: { grupo: (typeof c.base.grupos)[number]; xs: number[] }[] = [];
  const vistas = new Set<string>();
  for (const g of c.base.grupos) {
    if (g.posicao.papel === 'estribo' || g.posicao.papel === 'estriboVertical') continue;
    const xs: number[] = [];
    for (const b of g.barras) {
      const linha: Vec2[] = b.pts.map((q) => ({ x: q[eixo], y: q.z }));
      const chave = linha.map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`).join(';');
      if (!xs.some((x) => Math.abs(x - linha[0]!.x) < 0.004)) xs.push(linha[0]!.x);
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      p.linha('barra', linha);
    }
    longitudinais.push({ grupo: g, xs: xs.sort((a, a2) => a - a2) });
  }

  const estribos = estribosDoPilar(c);
  for (const e of estribos) {
    for (const b of e.grupo.barras) {
      const ex = extensao(b, eixo);
      const z = b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length;
      p.seg('estribo', { x: ex.min, y: z }, { x: ex.max, y: z });
    }
  }

  // Níveis (base e topo) à esquerda, com o pé-direito cotado entre eles.
  const nivelX0 = xe - p.m(30);
  marcaNivel(p, nivelX0, xe, 0, c.nomeBase, -1);
  marcaNivel(p, nivelX0, xe, H, c.nomeTopo ?? tx(lang, 'topo'), -1);
  p.cotaVSetas(0, H, xe - p.m(10), textoCota(H), { lado: 'esq' });
  p.cotaH(xe, xd, -p.m(5), textoCota(larg), { abaixo: true });

  // À direita do corpo, tudo em texto vertical (lê de baixo para cima), como a chamada vertical da referência: primeiro as
  // barras longitudinais, coladas ao corpo, cada uma com um líder horizontal até a sua barra; depois, uma coluna por zona de
  // estribo, com a cota do trecho e `n N ø c/esp` ao lado da própria cota.
  const passoCol = p.m(5);
  const xCol0 = xd + p.m(5);
  const ocupados: { x: number; z0: number; z1: number }[] = [];
  const textos = longitudinais.map((l) => chamadaDaPosicao(l.grupo.posicao, lang, undefined, undefined));
  const larguras = textos.map((txt) => p.m(larguraTextoMm(txt, E.texto.corpoMm)));
  longitudinais.forEach((l, i) => {
    const barra = l.grupo.barras[0]!;
    const zc0 = Math.max(0, extensao(barra, 'z').min);
    const zc1 = Math.min(H, extensao(barra, 'z').max);
    const desejado = zc0 + ((i + 0.5) / longitudinais.length) * Math.max(0.001, zc1 - zc0);
    const meia = larguras[i]! / 2 + p.m(1);
    const centro = Math.min(Math.max(desejado, meia + 0), Math.max(meia, H - meia));
    let col = 0;
    while (ocupados.some((o) => o.x === col && o.z0 < centro + meia && o.z1 > centro - meia)) col++;
    ocupados.push({ x: col, z0: centro - meia, z1: centro + meia });
    // Altura do líder: dentro do texto, fora dos textos das colunas mais próximas.
    const bloqueio = ocupados.filter((o) => o.x < col);
    let zl = centro;
    for (const f of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75]) {
      const z = centro + f * (meia - p.m(1));
      if (!bloqueio.some((o) => z > o.z0 && z < o.z1)) {
        zl = z;
        break;
      }
    }
    const xTxt = xCol0 + col * passoCol;
    const xBarra = l.xs[Math.min(i, l.xs.length - 1)] ?? xe;
    p.linha('lider', [{ x: xBarra, y: zl }, { x: xTxt - p.m(1.4), y: zl }]);
    p.textoVertical(xTxt, centro, textos[i]!);
  });
  const nCols = ocupados.reduce((m, o) => Math.max(m, o.x + 1), 0);
  let k = 0;
  for (const e of estribos) {
    for (const z of e.zonas) {
      const regra = e.grupo.posicao.espacamentoCm;
      const txt = chamadaDaPosicao(e.grupo.posicao, lang, z.n, espacamentoNominalCm(z, regra));
      const z0 = z.n > 1 ? z.sIni : Math.max(0, z.sIni - 0.05);
      const z1 = z.n > 1 ? z.sFim : Math.min(H, z.sFim + 0.05);
      p.cotaVTextoVertical(z0, z1, xCol0 + (nCols + 0.6) * passoCol + k * p.m(6), txt, { limites: [0, H] });
      k++;
    }
  }

  const nome = `${c.tituloMarca} ${tx(lang, vista === 'H' ? 'vistaH' : 'vistaB')}`;
  const cb = p.caixa();
  p.titulo({ x: xe, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaVista));
  return { id: `vista-${vista}`, tipo: 'elevacao', titulo: nome, escala: c.escalaVista, textoEscala: textoEscalaImpresso(lang, c.escalaVista), lista: p.lista(), caixa: p.caixa() };
}
