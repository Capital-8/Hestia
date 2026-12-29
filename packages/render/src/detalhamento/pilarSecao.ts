import type { Vec2 } from '@hestia/geom';
import type { ArmaduraBarra } from '@hestia/model';
import { ESTILO_DESENHO_DETALHAMENTO, textoBitola, textoCota } from './estilo.ts';
import { chamadaDaPosicao, temVariosPassos } from './chamadas.ts';
import { AMPLIACAO_FORMA, desenharEstriboCircular, desenharEstriboDesdobrado } from './formaEstribo.ts';
import { cotasDoEstribo, formaDaPosicao } from './formaTrechos.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';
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

/** Menor distância (m) do ponto ao caminho (polilinha). */
function distanciaAoCaminho(q: Vec2, caminho: readonly Vec2[]): number {
  let d = Infinity;
  for (let i = 0; i < caminho.length; i++) {
    const a = caminho[i]!;
    const b = caminho[(i + 1) % caminho.length]!;
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const l2 = abx * abx + aby * aby;
    const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.x - a.x) * abx + (q.y - a.y) * aby) / l2));
    d = Math.min(d, Math.hypot(q.x - (a.x + abx * t), q.y - (a.y + aby * t)));
  }
  return d;
}

const raioDe = (b: BarraLocal): number => b.barra.raioM ?? b.barra.bitolaMm / 2000;

type ModeloEstriboSecao = {
  b: BarraLocal;
  n: number;
  zona: ReturnType<typeof estribosDoPilar>[number]['zonas'][number];
  grupo: ReturnType<typeof estribosDoPilar>[number]['grupo'];
};

/** Estribo que a seção do pilar mostra (o mais próximo da meia altura, como no corte da viga). */
function estriboDaSecaoPilar(c: ContextoPilar): ModeloEstriboSecao | null {
  const zMeio = c.altura / 2;
  let modelo: ModeloEstriboSecao | null = null;
  let dMin = Infinity;
  for (const e of estribosDoPilar(c)) {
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
  return modelo;
}

/** Posição do estribo cujo desdobramento já sai junto da seção do pilar; `null` quando a seção não desenha a forma. */
export function numeroEstriboDesenhadoNaSecao(c: ContextoPilar): number | null {
  const modelo = estriboDaSecaoPilar(c);
  if (!modelo) return null;
  const forma = modelo.grupo.posicao.forma;
  return forma.codigo === 'estriboRetangular' || forma.codigo === 'estriboCircular' ? modelo.grupo.posicao.numero : null;
}

export interface OpcoesSecaoPilar {
  /** Título `SEÇÃO P1` + escala acima da seção (padrão). Falso nos blocos por lance, que não levam título. */
  titulo?: boolean;
  /** Pontos (u, v) das barras que vêm do lance de baixo: ganham um anel cinza ao redor (aço de continuação). */
  deBaixo?: readonly Vec2[];
  /** Marca as direções das vistas H (à direita) e B (abaixo) ao lado da seção. */
  setasVista?: boolean;
}

/**
 * Seção horizontal do pilar (1:20): concreto sólido cinza, contorno azul, barras em círculos cheios, estribo fino, cotas dos
 * dois lados, as legendas `n Nx ø` abaixo e o estribo desdobrado com a chamada completa embaixo.
 */
export function desenharSecaoPilar(c: ContextoPilar, opts: OpcoesSecaoPilar = {}): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escalaSecao, perfil);
  p.preencher(c.anel, p.paleta.concreto);
  p.linha('contorno-concreto', c.anel, { closed: true });

  const zMeio = c.altura / 2;
  const modelo = estriboDaSecaoPilar(c);
  // A forma do estribo é sempre a da barra representativa da posição (a mesma da tabela, do detalhe e da célula);
  // o estribo escolhido perto da meia altura só define a cota do corte e a quantidade da zona.
  let caminhoEstribo: Vec2[] | null = null;
  let barraEstribo: ArmaduraBarra | null = null;
  if (modelo) {
    const rep = modelo.grupo.representante ? modelo.grupo.barras.find((x) => x.barra === modelo.grupo.representante) : undefined;
    const canonica = rep ?? modelo.grupo.barras[0] ?? modelo.b;
    barraEstribo = canonica.barra;
    caminhoEstribo = canonica.pts.map((q) => ({ x: q.u, y: q.v }));
    p.linha('estribo-corte', caminhoEstribo);
  }

  const estriboPts = caminhoEstribo;
  const zCorte = modelo ? modelo.b.pts[0]!.z : zMeio;
  const numeroDe = new Map<unknown, number>();
  for (const g of c.base.grupos) for (const b of g.barras) numeroDe.set(b, g.posicao.numero);
  interface Item {
    n: number;
    pos: number;
    bitolaMm: number;
    pele: boolean;
    deBaixo: boolean;
  }
  const itens = new Map<string, Item>();
  for (const b of c.base.barras) {
    const papel = b.barra.papel;
    if (papel === 'estribo' || papel === 'estriboVertical') continue;
    const q = cruzaEmZ(b, zCorte);
    if (!q) continue;
    const r = raioDe(b);
    const vemDeBaixo = (opts.deBaixo ?? []).some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 0.02);
    // UM símbolo por barra, no diâmetro real (com um mínimo legível) e sempre inteiro dentro do estribo: círculo cheio é a
    // barra do próprio lance; círculo vazio (mesmo diâmetro, sem ponto) é a barra que vem do lance de baixo.
    const folga = estriboPts ? distanciaAoCaminho(q, estriboPts) - p.m(0.14) : Infinity;
    const rs = Math.min(Math.max(r, p.m(E.simbolo.barraSecaoMinMm)), Math.max(folga, p.m(0.15)));
    if (vemDeBaixo) p.linha('forma', p.pontosArco(q, Math.max(rs - p.m(0.1), p.m(0.1)), 0, 360, 20), { closed: true, mm: 0.2, cor: p.paleta.barra });
    else {
      const anelBarra = p.pontosArco(q, rs, 0, 360, 16).slice(0, 16);
      p.preencher(anelBarra, p.paleta.barra);
      p.linha('barra', anelBarra, { closed: true, mm: 0.18, cor: p.paleta.texto });
    }
    const pos = numeroDe.get(b) ?? 0;
    const chave = `${pos}|${b.barra.bitolaMm}|${vemDeBaixo ? 1 : 0}`;
    const it = itens.get(chave);
    if (it) it.n++;
    else itens.set(chave, { n: 1, pos, bitolaMm: b.barra.bitolaMm, pele: papel === 'pele', deBaixo: vemDeBaixo });
  }

  const us = c.anel.map((q) => q.x);
  const vs = c.anel.map((q) => q.y);
  const minU = Math.min(...us);
  const maxU = Math.max(...us);
  const minV = Math.min(...vs);
  const maxV = Math.max(...vs);
  p.cotaH(minU, maxU, maxV + p.m(4), textoCota(maxU - minU));
  p.cotaV(minV, maxV, minU - p.m(4), textoCota(maxV - minV), { lado: 'esq' });

  if (opts.setasVista) {
    const t = p.m(2.2);
    const xs = maxU + p.m(5);
    const ym = (minV + maxV) / 2;
    p.linha('simbolo-corte', [{ x: xs, y: ym + t * 0.7 }, { x: xs - t, y: ym }, { x: xs, y: ym - t * 0.7 }], { closed: true });
    p.textoVertical(xs + p.m(3.4), ym, tx(lang, 'vistaB'), { fontMm: E.texto.notaMm });
    const xm = (minU + maxU) / 2;
    const yb = minV - p.m(4);
    p.linha('simbolo-corte', [{ x: xm - t * 0.7, y: yb }, { x: xm, y: yb + t }, { x: xm + t * 0.7, y: yb }], { closed: true });
    p.texto({ x: xm, y: yb - p.m(E.texto.notaMm + 0.8) }, tx(lang, 'vistaH'), { center: true, fontMm: E.texto.notaMm });
  }
  // Legendas abaixo da seção: um círculo (cheio = próprio, anel = vem de baixo) e `n Nx øbitola`.
  let yTxt = minV - p.m((opts.setasVista ? 9 : 4) + E.texto.corpoMm);
  const xTxt = minU + p.m(4);
  for (const it of [...itens.values()].sort((a, b) => a.pos - b.pos)) {
    const rot = `${it.n} ${it.pos > 0 ? `N${it.pos} ` : ''}${textoBitola(it.bitolaMm, lang)}${it.pele ? ` (${tx(lang, 'pele')})` : ''}`;
    const cy = yTxt + p.m(E.texto.corpoMm * 0.37);
    if (it.deBaixo) p.linha('forma', p.pontosArco({ x: minU + p.m(1.6), y: cy }, p.m(0.55), 0, 360, 14), { closed: true, mm: 0.2, cor: p.paleta.barra });
    else p.ponto({ x: minU + p.m(1.6), y: cy }, 0, p.paleta.barra);
    p.texto({ x: xTxt, y: yTxt }, rot);
    yTxt -= p.m(E.texto.corpoMm * 1.35);
  }

  const yAbaixo = yTxt - p.m(5);
  if (modelo) {
    const forma = modelo.grupo.posicao.forma;
    const barraForma = barraEstribo ?? modelo.b.barra;
    const gancho = barraForma.ganchos?.[0];
    const cx = (minU + maxU) / 2;
    // A seção vale para o lance inteiro: quantidade total da posição; com mais de um passo, o "c/" fica nas zonas da vista.
    const chamada = chamadaDaPosicao(modelo.grupo.posicao, lang, modelo.grupo.posicao.quantidade, temVariosPassos(modelo.grupo.barras.map((b) => b.barra)) ? null : modelo.grupo.posicao.espacamentoCm);
    if (forma.codigo === 'estriboRetangular') {
      const caminho = caminhoEstribo ?? modelo.b.pts.map((q) => ({ x: q.u, y: q.v }));
      const cotas = cotasDoEstribo(formaDaPosicao(barraForma, modelo.grupo.posicao.comprimentoUnitarioCm), forma.cotasMm[0] ?? 0, forma.cotasMm[1] ?? 0);
      const r = desenharEstriboDesdobrado(p, caminho, cx, yAbaixo, { cotas, lang, anguloGancho: gancho?.anguloGraus ?? 0, ...(gancho ? { raioM: gancho.raioDobraM, retoM: gancho.comprimentoRetoM } : {}), ampliacao: opts.titulo === false ? 1 : AMPLIACAO_FORMA });
      p.texto({ x: cx, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamada, { center: true });
    } else if (forma.codigo === 'estriboCircular') {
      const caminho = caminhoEstribo ?? modelo.b.pts.map((q) => ({ x: q.u, y: q.v }));
      const fAnel = formaDaPosicao(barraForma, modelo.grupo.posicao.comprimentoUnitarioCm);
      const anel = fAnel?.anelRaioM;
      const diametroMm = fAnel?.anelDiametroExternoM !== undefined ? fAnel.anelDiametroExternoM * 1000 : (anel ? anel * 2000 : (forma.cotasMm[0] ?? 0));
      const r = desenharEstriboCircular(p, caminho, cx, yAbaixo, { diametroMm, anguloGancho: gancho?.anguloGraus ?? 0, ...(gancho ? { raioM: gancho.raioDobraM, retoM: gancho.comprimentoRetoM } : {}), ...(anel !== undefined ? { raioAnelM: anel } : {}) }, lang);
      p.texto({ x: cx, y: r.yMin - p.m(E.texto.corpoMm * 0.8) }, chamada, { center: true });
    } else {
      p.texto({ x: cx, y: yAbaixo - p.m(E.texto.corpoMm) }, chamada, { center: true });
    }
  }

  const nome = `${tx(lang, 'secao')} ${c.tituloMarca}`;
  if (opts.titulo !== false) {
    const cb = p.caixa();
    p.titulo({ x: (minU + maxU) / 2, y: Math.max(cb.maxY, maxV) + p.m(2) + p.m(E.texto.subtituloMm + 3) }, nome, textoEscalaImpresso(lang, c.escalaSecao), { center: true });
  }
  return { id: 'secao', tipo: 'corte', titulo: nome, escala: c.escalaSecao, textoEscala: textoEscalaImpresso(lang, c.escalaSecao), lista: p.lista(), caixa: p.caixa() };
}
