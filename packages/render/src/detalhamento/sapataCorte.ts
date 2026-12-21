import type { Vec2 } from '@hestia/geom';
import { chamadaDaPosicao } from './chamadas.ts';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota, textoCotaMm } from './estilo.ts';
import { Pincel } from './pincel.ts';
import { marcaNivel } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import { extensao, type BarraLocal } from './baseElemento.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { direcaoDoGrupo, malhasPorDirecao, type ContextoSapata } from './sapataContexto.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const ALTURA_PILAR_M = 0.5;

/** Trecho da polilinha (u, z) até a altura `zMax` (o resto sai do desenho com a ruptura do pilar). */
function cortarEmZ(pts: readonly Vec2[], zMax: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const q = pts[i]!;
    if (q.y <= zMax) {
      out.push(q);
      continue;
    }
    const a = pts[i - 1];
    if (a && a.y < zMax) out.push({ x: a.x + ((q.x - a.x) * (zMax - a.y)) / (q.y - a.y), y: zMax });
    break;
  }
  return out;
}

const posU = (b: BarraLocal): number => b.pts.reduce((a, q) => a + q.u, 0) / b.pts.length;

/** Corte da sapata pelo eixo do pilar (1:25): base, pilar com ruptura, arranque dobrado para dentro da base, malha em linha e pontos. */
export function desenharCorteSapata(c: ContextoSapata): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escala, perfil);
  const T = c.espessura;
  const W = c.larguraU;
  p.preencher(c.perfil, p.paleta.concreto);
  p.linha('contorno-concreto', c.perfil, { closed: true });

  // Pilar sobre a base, interrompido por ruptura.
  let colU0 = -0.1;
  let colU1 = 0.1;
  if (c.colunaPoly) {
    colU0 = Math.min(...c.colunaPoly.map((q) => q.x));
    colU1 = Math.max(...c.colunaPoly.map((q) => q.x));
  }
  const zPilar = T + ALTURA_PILAR_M;
  if (c.coluna) {
    const pil = [{ x: colU0, y: T }, { x: colU0, y: zPilar }, { x: colU1, y: zPilar }, { x: colU1, y: T }];
    p.preencher(pil, p.paleta.concreto);
    p.linha('contorno-concreto', [pil[0]!, pil[1]!]);
    p.linha('contorno-concreto', [pil[3]!, pil[2]!]);
    p.ruptura(colU0 - p.m(1), colU1 + p.m(1), zPilar);
  }

  const malhas = malhasPorDirecao(c.base.grupos);
  const arranques = c.base.grupos.filter((g) => g.posicao.papel === 'arranque');
  const alvos: { texto: string; ponto: Vec2 }[] = [];
  for (const g of malhas) {
    const dir = direcaoDoGrupo(g);
    const z = g.barras[0]!.pts.reduce((a, q) => a + q.z, 0) / g.barras[0]!.pts.length;
    if (dir === 'u') {
      // Barras que correm ao longo do corte: uma linha com as pernas dobradas para cima nas pontas.
      const b = g.barras[0]!;
      const linha: Vec2[] = b.pts.map((q) => ({ x: q.u, y: q.z }));
      p.linha('barra', linha);
      const e = extensao(b, 'u');
      alvos.push({ texto: chamadaDaPosicao(g.posicao, lang), ponto: { x: e.max, y: z } });
    } else {
      // Barras que cruzam o corte: círculos cheios na posição de cada uma.
      const bs = [...g.barras].sort((a, b) => posU(a) - posU(b));
      for (const b of bs) p.ponto({ x: posU(b), y: z }, b.barra.raioM ?? b.barra.bitolaMm / 2000, p.paleta.barra);
      alvos.push({ texto: chamadaDaPosicao(g.posicao, lang), ponto: { x: posU(bs[bs.length - 1]!), y: z } });
    }
  }
  const vistas = new Set<string>();
  for (const g of arranques) {
    for (const b of g.barras) {
      const linha: Vec2[] = cortarEmZ(b.pts.map((q) => ({ x: q.u, y: q.z })), zPilar - p.m(1));
      const chave = linha.map((q) => `${q.x.toFixed(3)},${q.y.toFixed(3)}`).join(';');
      if (linha.length < 2 || vistas.has(chave)) continue;
      vistas.add(chave);
      p.linha('barra', linha);
    }
    // A chamada toca o trecho vertical da barra (o ponto mais alto), não a perna dobrada do pé.
    const altoU = (b: BarraLocal): number => b.pts.reduce((m, q) => (q.z > m.z ? q : m), b.pts[0]!).u;
    const b0 = [...g.barras].sort((a, b) => altoU(b) - altoU(a))[0]!;
    alvos.push({ texto: chamadaDaPosicao(g.posicao, lang), ponto: { x: altoU(b0), y: Math.min(zPilar, T) + 0.5 * (zPilar - T) } });
    // Cota da ancoragem do arranque dentro da base e da perna dobrada.
    const e = extensao(b0, 'z');
    const ancoragem = T - e.min;
    if (ancoragem > 0.05) p.cotaV(e.min, T, colU0 - p.m(8), textoCota(ancoragem), { lado: 'esq' });
    const gancho = g.posicao.forma.cotasMm;
    const pe = Math.min(...gancho) / 1000;
    const bp = b0.pts[0]!;
    if (pe > 0) p.texto({ x: bp.u - p.m(6), y: e.min + p.m(1.5) }, textoCotaMm(pe * 1000, lang));
  }

  // Cotas: espessura à direita, largura embaixo, altura da base do tronco se piramidal.
  p.cotaV(0, T, -W / 2 - p.m(6), textoCota(T), { lado: 'esq' });
  p.cotaH(-W / 2, W / 2, -p.m(6), textoCota(W), { abaixo: true });
  // Níveis do topo e da base da sapata.
  const nv = (z: number): string => String(Math.round(z * 100));
  marcaNivel(p, -W / 2 - p.m(30), -W / 2, T, nv(c.zTopo), -1);
  marcaNivel(p, -W / 2 - p.m(30), -W / 2, 0, nv(c.zBase), -1);

  // Chamadas à direita, empilhadas, com líder até a barra.
  const passo = p.m(E.texto.corpoMm * 1.6);
  const x0 = W / 2 + p.m(24);
  alvos.sort((a, b) => b.ponto.y - a.ponto.y);
  alvos.forEach((a, i) => {
    const yT = T + p.m(10) - i * passo;
    p.linha('lider', [a.ponto, { x: x0 - p.m(1), y: yT + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: x0, y: yT }, a.texto);
  });

  const nome = `${c.base.marca} ${tx(lang, 'corte')} A`;
  const cb = p.caixa();
  p.titulo({ x: -W / 2, y: cb.maxY + p.m(E.texto.subtituloMm + 6) }, `${tx(lang, 'corte').toUpperCase()} A-A`, textoEscalaImpresso(lang, c.escala));
  return { id: 'corte-A', tipo: 'corte', titulo: nome, escala: c.escala, textoEscala: textoEscalaImpresso(lang, c.escala), lista: p.lista(), caixa: p.caixa() };
}
