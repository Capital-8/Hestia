import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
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

  // Zonas de estribo à direita: cota do trecho com `n N c/esp` ao lado.
  const xz = xd + p.m(6);
  for (const e of estribos) {
    for (const z of e.zonas) {
      const regra = e.grupo.posicao.espacamentoCm;
      const txt = chamadaDaPosicao(e.grupo.posicao, lang, z.n, espacamentoNominalCm(z, regra));
      const z0 = z.n > 1 ? z.sIni : Math.max(0, z.sIni - 0.05);
      const z1 = z.n > 1 ? z.sFim : Math.min(H, z.sFim + 0.05);
      p.cotaV(z0, z1, xz, txt);
    }
  }

  // Chamadas das barras longitudinais acima do topo, cada uma com um líder vertical até a sua barra.
  const passo = p.m(E.texto.corpoMm * 1.5);
  longitudinais.forEach((l, i) => {
    const yTxt = H + p.m(8) + (longitudinais.length - 1 - i) * passo;
    const xBarra = l.xs[Math.min(i, l.xs.length - 1)] ?? xe;
    const pos = l.grupo.posicao;
    const barra = l.grupo.barras[0]!;
    const zTopo = Math.min(H, extensao(barra, 'z').max);
    p.linha('lider', [{ x: xBarra, y: zTopo }, { x: xBarra, y: yTxt + p.m(E.texto.corpoMm * 0.37) }, { x: xBarra + p.m(3), y: yTxt + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: xBarra + p.m(4), y: yTxt }, chamadaDaPosicao(pos, lang, undefined, undefined));
  });

  const nome = `${c.tituloMarca} ${tx(lang, vista === 'H' ? 'vistaH' : 'vistaB')}`;
  const cb = p.caixa();
  p.titulo({ x: xe, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaVista));
  return { id: `vista-${vista}`, tipo: 'elevacao', titulo: nome, escala: c.escalaVista, textoEscala: textoEscalaImpresso(lang, c.escalaVista), lista: p.lista(), caixa: p.caixa() };
}
