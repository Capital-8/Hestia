import type { Vec2 } from '@hestia/geom';
import { ESTILO_DESENHO_DETALHAMENTO, textoCota } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { desenharEstriboCircular, desenharEstriboDesdobrado } from './formaEstribo.ts';
import { Pincel } from './pincel.ts';
import { legendarPontos, type PontoLegenda } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { estribosDoPilar, type ContextoPilar } from './pilarContexto.ts';
import type { BarraLocal } from './baseElemento.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Ponto (u, v) em que a barra cruza o plano horizontal de altura `z`; `null` se não passa por ele. */
export function cruzaEmZ(b: BarraLocal, z: number): Vec2 | null {
  for (let i = 0; i + 1 < b.pts.length; i++) {
    const p = b.pts[i]!;
    const q = b.pts[i + 1]!;
    const lo = Math.min(p.z, q.z);
    const hi = Math.max(p.z, q.z);
    if (hi - lo < 1e-6) continue;
    if (z >= lo - 1e-9 && z <= hi + 1e-9) {
      const t = (z - p.z) / (q.z - p.z);
      return { x: p.u + (q.u - p.u) * t, y: p.v + (q.v - p.v) * t };
    }
  }
  return null;
}

const raioDe = (b: BarraLocal): number => b.barra.raioM ?? b.barra.bitolaMm / 2000;

/** Seção horizontal do pilar (1:20): concreto sólido claro, barras em círculos cheios, estribo fino, cotas, legendas e o estribo desdobrado. */
export function desenharSecaoPilar(c: ContextoPilar): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escalaSecao, perfil);
  p.preencher(c.anel, p.paleta.concreto);
  p.linha('contorno-concreto', c.anel, { closed: true });

  const zMeio = c.altura / 2;
  const estribos = estribosDoPilar(c);
  // Estribo mostrado: o mais próximo da meia altura (a seção passa por um estribo, como no corte da viga).
  let modelo: { b: BarraLocal; n: number; zona: (typeof estribos)[number]['zonas'][number]; grupo: (typeof estribos)[number]['grupo'] } | null = null;
  let dMin = Infinity;
  for (const e of estribos) {
    for (const z of e.zonas) {
      for (const bp of z.barras) {
        const original = e.grupo.barras.find((x) => x.barra === bp.barra);
        if (!original) continue;
        const zm = original.pts.reduce((a, q) => a + q.z, 0) / original.pts.length;
        if (Math.abs(zm - zMeio) < dMin) {
          dMin = Math.abs(zm - zMeio);
          modelo = { b: original, n: z.n, zona: z, grupo: e.grupo };
        }
      }
    }
  }
  if (modelo) p.linha('estribo-corte', modelo.b.pts.map((q) => ({ x: q.u, y: q.v })));

  const zCorte = modelo ? modelo.b.pts[0]!.z : zMeio;
  const pts: PontoLegenda[] = [];
  for (const b of c.base.barras) {
    const papel = b.barra.papel;
    if (papel === 'estribo' || papel === 'estriboVertical') continue;
    const q = cruzaEmZ(b, zCorte);
    if (!q) continue;
    p.ponto(q, raioDe(b), p.paleta.barra);
    pts.push({ x: q.x, y: q.y, bitolaMm: b.barra.bitolaMm, raio: Math.max(raioDe(b), p.m(E.simbolo.pontoMinMm)), pele: papel === 'pele' });
  }

  const us = c.anel.map((q) => q.x);
  const vs = c.anel.map((q) => q.y);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  p.cotaH(minU, maxU, minV - p.m(4), textoCota(maxU - minU), { abaixo: true });
  p.cotaV(minV, maxV, minU - p.m(4), textoCota(maxV - minV), { lado: 'esq' });
  legendarPontos(p, pts, lang, maxU, c.tipo.shape === 'round');

  const yAbaixo = minV - p.m(4) - p.m(E.texto.corpoMm + 14);
  if (modelo) {
    const forma = modelo.grupo.posicao.forma;
    const gancho = modelo.b.barra.ganchos?.[0];
    const cx = (minU + maxU) / 2;
    const chamada = chamadaDaPosicao(modelo.grupo.posicao, lang, modelo.n, espacamentoNominalCm(modelo.zona, modelo.grupo.posicao.espacamentoCm));
    if (forma.codigo === 'estriboRetangular') {
      const caminho = modelo.b.pts.map((q) => ({ x: q.u, y: q.v }));
      const r = desenharEstriboDesdobrado(
        p,
        caminho,
        cx,
        yAbaixo,
        { larguraMm: forma.cotasMm[0] ?? 0, alturaMm: forma.cotasMm[1] ?? 0, anguloGancho: gancho?.anguloGraus ?? 0 },
        (gancho?.comprimentoRetoM ?? 0) * 1000,
        lang,
      );
      p.texto({ x: cx, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamada, { center: true });
    } else if (forma.codigo === 'estriboCircular') {
      const caminho = modelo.b.pts.map((q) => ({ x: q.u, y: q.v }));
      const r = desenharEstriboCircular(p, caminho, cx, yAbaixo, { diametroMm: forma.cotasMm[0] ?? 0, anguloGancho: gancho?.anguloGraus ?? 0 }, (gancho?.comprimentoRetoM ?? 0) * 1000, lang);
      p.texto({ x: cx, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamada, { center: true });
    } else {
      p.texto({ x: cx, y: yAbaixo - p.m(E.texto.corpoMm) }, chamada, { center: true });
    }
  }

  const nome = `${tx(lang, 'secao')} ${c.tituloMarca}`;
  const cb = p.caixa();
  p.titulo({ x: (minU + maxU) / 2, y: Math.max(cb.maxY, maxV) + p.m(4) + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaSecao), { center: true });
  return { id: 'secao', tipo: 'corte', titulo: nome, escala: c.escalaSecao, textoEscala: textoEscalaImpresso(lang, c.escalaSecao), lista: p.lista(), caixa: p.caixa() };
}
