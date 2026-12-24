import { cosSenDirecao, faixaEstrutural, gerarArmaduraEstrutural, grausDirecaoLaje, isSlab, levelElevation, slabRiseAt, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { extensao, montarBase, type BaseElemento } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, textoTrecho } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { caixaDoTexto, Pincel } from './pincel.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { desenharPlantaGeralLaje } from './lajePlantaGeral.ts';
import { desenharContinuidade } from './lajeContinuidade.ts';
import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';
import { marcaDeTitulo } from './iguais.ts';
import { apoiosDaLaje, desenharPecasDeApoio, rotularApoios } from './lajeApoios.ts';
import { faceDe, giroDoDesenho, marcarLetrasDosCortes, marcarLinhasDosCortes, rotuloDirecaoDaLaje } from './lajeCorte.ts';
import { desenharCorte } from './lajeCorteDesenho.ts';
import { centroDaLaje, desenharFurosDaLaje, pontoDentroDaLaje } from './lajePano.ts';
export { abreviacaoDirecaoDaLaje, giroDoDesenho, grausDaDirecaoNoDesenho, rotuloDirecaoDaLaje } from './lajeCorte.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

interface SegmentoCaixa {
  a: Vec2;
  b: Vec2;
}

/** Segmento (a→b) cruza o retângulo `c` expandido por `folga`? (Liang-Barsky) */
function segmentoCruzaCaixa(a: Vec2, b: Vec2, c: { x0: number; y0: number; x1: number; y1: number }, folga = 0): boolean {
  const x0 = c.x0 - folga;
  const y0 = c.y0 - folga;
  const x1 = c.x1 + folga;
  const y1 = c.y1 + folga;
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [pp, qq] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]] as const) {
    if (Math.abs(pp) < 1e-12) {
      if (qq < 0) return false;
      continue;
    }
    const t = qq / pp;
    if (pp < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** Largura alvo (mm de papel) das linhas de plantas e cortes, e das linhas de formas e tabelas. */
const LARGURA_PLANTAS_MM = 640;
const LARGURA_ALVO_MM = 420;

export interface ContextoLaje {
  project: Project;
  slab: Slab;
  /**
   * Giro do quadro do desenho (graus, de -45 a 45): a direção da armadura levada ao eixo mais próximo, para as barras saírem
   * retas na folha sem virar a laje. Zero sem direção definida ou com ela num dos eixos do projeto.
   */
  giro: number;
  /** Ponto do projeto no quadro local (mesma origem do contorno). */
  local: (q: Vec2) => Vec2;
  /** Ponto do quadro local de volta ao projeto (mesma origem do contorno). */
  mundo: (q: Vec2) => Vec2;
  base: BaseElemento;
  contorno: Vec2[];
  /** Cota absoluta da face inferior da estrutura da laje (z local zero). */
  zBase: number;
  espessura: number;
  larguraU: number;
  larguraV: number;
  escalaPlanta: number;
  escalaCorte: number;
  /** Planta geral com vizinhas (1:100 por padrão; acompanha a planta quando ela foi configurada). */
  escalaPlantaGeral: number;
  /** Corte de continuidade (1:20 por padrão; acompanha o corte quando ele foi configurado). */
  escalaContinuidade: number;
}


export function montarContextoLaje(project: Project, id: string, opcoes: OpcoesDetalhe): ContextoLaje | null {
  const slab = project.elements[id];
  if (!slab || !isSlab(slab)) return null;
  const tipo = project.slabTypes[slab.typeId];
  const graus = grausDirecaoLaje(project, slab);
  const giro = giroDoDesenho(graus);
  const { cos, sen } = cosSenDirecao(giro);
  const gira = (q: Vec2): Vec2 => (giro === 0 ? q : { x: q.x * cos + q.y * sen, y: q.y * cos - q.x * sen });
  const mundo = (q: Vec2): Vec2 => (giro === 0 ? q : { x: q.x * cos - q.y * sen, y: q.x * sen + q.y * cos });
  const anel = slab.boundary.map(gira);
  const xs = anel.map((q) => q.x);
  const ys = anel.map((q) => q.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  // z local: zero na face de baixo da ESTRUTURA da laje (acabamento e argamassa não entram no desenho da armadura).
  const base0 = montarBase(project, slab, marcaDeTitulo(project, slab), (q) => {
    const g = gira({ x: q[0], y: q[1] });
    return { u: g.x - minX, v: g.y - minY, z: q[2] };
  }, opcoes);
  const faixa = tipo ? faixaEstrutural(tipo) : { recuo: 0, espessura: 0.12 };
  const z0 = levelElevation(project, slab.levelId) + slab.heightOffset - faixa.recuo - faixa.espessura;
  const altura = (q: { u: number; v: number; z: number }): number => q.z - z0 - slabRiseAt(slab.slope, mundo({ x: q.u + minX, y: q.v + minY }));
  const desloca = (b: BaseElemento): BaseElemento => ({
    ...b,
    barras: b.barras.map((x) => ({ ...x, pts: x.pts.map((q) => ({ ...q, z: altura(q) })) })),
    grupos: b.grupos.map((g) => ({ ...g, barras: g.barras.map((x) => ({ ...x, pts: x.pts.map((q) => ({ ...q, z: altura(q) })) })) })),
  });
  return {
    project,
    slab,
    giro,
    local: (q) => {
      const g = gira(q);
      return { x: g.x - minX, y: g.y - minY };
    },
    mundo: (q) => {
      const x = q.x + minX;
      const y = q.y + minY;
      return giro === 0 ? { x, y } : { x: x * cos - y * sen, y: x * sen + y * cos };
    },
    base: desloca(base0),
    contorno: anel.map((q) => ({ x: q.x - minX, y: q.y - minY })),
    zBase: z0,
    espessura: faixa.espessura,
    larguraU: Math.max(...xs) - minX,
    larguraV: Math.max(...ys) - minY,
    escalaPlanta: opcoes.escalaPlanta ?? opcoes.escalaElevacao ?? 50,
    escalaCorte: opcoes.escalaCorte ?? 10,
    escalaPlantaGeral: opcoes.escalaPlanta ?? 100,
    escalaContinuidade: opcoes.escalaCorte ?? 20,
  };
}



/**
 * Planta 1:50 de uma face (positiva ou negativa) numa direção: uma barra representativa por posição (nunca todas as
 * barras), com a quantidade, o espaçamento e a faixa coberta cotada, a laje em círculo e a seta da direção principal.
 * Os textos escolhem lugar livre e nunca se sobrepõem.
 */
function desenharPlanta(project: Project, c: ContextoLaje, face: 'sup' | 'inf', dir: 'u' | 'v'): DesenhoDetalhe | null {
  const { lang, perfil } = c.base;
  const grupos = malhasPorDirecao(c.base.grupos).filter((g) => faceDe(g) === face && direcaoDoGrupo(g) === dir);
  if (grupos.length === 0) return null;
  const p = new Pincel(c.escalaPlanta, perfil);
  p.preencher(c.contorno, p.paleta.concreto);
  p.linha('contorno-concreto', c.contorno, { closed: true });
  desenharFurosDaLaje(project, c, p, (q) => q, { preencher: true });
  const apoios = apoiosDaLaje(project, c.slab);
  const xsCont = c.contorno.map((q) => q.x);
  const ysCont = c.contorno.map((q) => q.y);
  const apoiosDesenhados = apoios.length ? desenharPecasDeApoio(p, apoios, c.local, { x0: Math.min(...xsCont) - 0.6, y0: Math.min(...ysCont) - 0.6, x1: Math.max(...xsCont) + 0.6, y1: Math.max(...ysCont) + 0.6 }) : [];
  const W = c.larguraU;
  const H = c.larguraV;
  const cruz = dir === 'u' ? 'v' : 'u';
  /** Retângulo no desenho para o posicionamento dos rótulos (sem giro). */
  interface Caixa { x0: number; y0: number; x1: number; y1: number }
  const cruza = (a: Caixa, b: Caixa, folga = 0): boolean =>
    a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;
  const caixasExtras: Caixa[] = [];
  // Obstáculos de geometria (linhas de corte + marcas, barras representativas, cotas de faixa) e peças de apoio.
  const segmentos: SegmentoCaixa[] = [...marcarLinhasDosCortes(c, p)];
  const areasOcupadas: Caixa[] = apoiosDesenhados.map((d) => d.caixa);
  const colisoesDaCaixa = (caixa: Caixa, folga: number): number => {
    let n = p.caixasDeTexto().filter((o) => cruza(caixa, o, folga)).length + caixasExtras.filter((o) => cruza(caixa, o, folga)).length;
    n += areasOcupadas.filter((o) => cruza(caixa, o, folga)).length;
    n += segmentos.filter((s) => segmentoCruzaCaixa(s.a, s.b, caixa, folga)).length;
    return n;
  };
  const livre = (q: Caixa, folga = p.m(0.35)): boolean => colisoesDaCaixa(q, folga) === 0;
  /** Escreve um texto horizontal no primeiro candidato livre; devolve a caixa escolhida. */
  const textoLivre = (candidatos: readonly Vec2[], texto: string, opts: { fontMm?: number; center?: boolean } = {}): Caixa => {
    const folga = p.m(0.45);
    let melhor: { at: Vec2; caixa: Caixa; colisoes: number } | null = null;
    for (const at of candidatos) {
      const caixa = caixaDoTexto(p, at, texto, opts);
      const colisoes = colisoesDaCaixa(caixa, folga);
      if (colisoes === 0) {
        p.texto(at, texto, opts);
        caixasExtras.push(caixa);
        return caixa;
      }
      if (!melhor || colisoes < melhor.colisoes) melhor = { at, caixa, colisoes };
    }
    const at = melhor!.at;
    p.texto(at, texto, opts);
    caixasExtras.push(melhor!.caixa);
    return melhor!.caixa;
  };
  const pequeno = E.texto.notaMm;
  const corpo = E.texto.corpoMm;
  const preparados = grupos.map((g) => {
    const ord = [...g.barras].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    const ks = ord.map((b) => extensao(b, cruz).min);
    const k0 = Math.min(...ks);
    const k1 = Math.max(...ks);
    // Uma linha representativa por posição; numa barra emendada vão as duas peças com o transpasse.
    const vistasBarras = new Set<(typeof g.barras)[number]>();
    const linhas: { barras: typeof g.barras; k: number }[] = [];
    for (const b of g.barras) {
      if (vistasBarras.has(b)) continue;
      const barras = b.barra.emenda !== undefined ? g.barras.filter((o) => o.barra.emenda === b.barra.emenda) : [b];
      for (const o of barras) vistasBarras.add(o);
      linhas.push({ barras, k: Math.min(...barras.map((o) => extensao(o, cruz).min)) });
    }
    linhas.sort((a, b) => a.k - b.k);
    const rep = linhas[Math.floor(linhas.length / 2)]!;
    const barrasDesenho = rep.barras;
    const e = {
      min: Math.min(...barrasDesenho.map((b) => extensao(b, dir).min)),
      max: Math.max(...barrasDesenho.map((b) => extensao(b, dir).max)),
    };
    const k = barrasDesenho.reduce((s, b) => s + extensao(b, cruz).min, 0) / barrasDesenho.length;
    const papel = corDaMalha(g);
    const espBarra = g.barras[0]?.barra.espacamentoCm;
    const esp = g.posicao.espacamentoCm ?? g.representante?.espacamentoCm ?? espBarra;
    const txt = chamadaDaPosicao(g.posicao, lang, g.barras.length, esp);
    const usaEspacamento = esp !== undefined;
    // Se o espaçamento não veio na posição, acrescenta a partir do que a regra guardou nas barras.
    const chamada = usaEspacamento || espBarra === undefined
      ? txt
      : chamadaDaPosicao(g.posicao, lang, g.barras.length, espBarra);
    const cotas = cotasComPernas(formaDaPosicao(barrasDesenho[0]!.barra, g.posicao.comprimentoUnitarioCm));
    const reto = cotas ? textoTrecho(cotas.principal, lang) : '';
    const perna = cotas ? (cotas.inicio ?? cotas.fim) : undefined;
    const faixa = ord.length > 1
      ? (() => {
          const aoLongo = e.min + (e.max - e.min) * 0.78;
          const linha = dir === 'u'
            ? [{ x: aoLongo, y: k0 }, { x: aoLongo, y: k1 }]
            : [{ x: k0, y: aoLongo }, { x: k1, y: aoLongo }];
          return { aoLongo, linha };
        })()
      : null;
    return { g, ks, k0, k1, barrasDesenho, e, k, papel, chamada, reto, perna, faixa };
  });
  // Desenha primeiro todas as barras/faixas para que nenhum texto seja posto sobre linha de outro grupo.
  for (const it of preparados) {
    for (const b of it.barrasDesenho) {
      const eb = extensao(b, dir);
      const kb = extensao(b, cruz).min;
      const a = dir === 'u' ? { x: eb.min, y: kb } : { x: kb, y: eb.min };
      const z = dir === 'u' ? { x: eb.max, y: kb } : { x: kb, y: eb.max };
      p.linha(it.papel, [a, z]);
      segmentos.push({ a, b: z });
    }
    if (it.faixa) {
      p.linha('cota', it.faixa.linha);
      p.tique(it.faixa.linha[0]!);
      p.tique(it.faixa.linha[1]!);
      segmentos.push({ a: it.faixa.linha[0]!, b: it.faixa.linha[1]! });
    }
  }
  for (const it of preparados) {
    const { e, k, k0, k1, chamada, reto, perna, faixa } = it;
    // Faixa coberta: cota perpendicular à barra representativa, com os limites de todas as barras da posição.
    if (faixa) {
      const aoLongo = faixa.aoLongo;
      const faixaTxt = textoCota(k1 - k0);
      const candidatosFaixa: Vec2[] = dir === 'u'
        ? [0.12, 0.88, 0.3, 0.7, 0.5].flatMap((f) => [
            { x: aoLongo + p.m(1.4), y: k0 + (k1 - k0) * f - p.m(pequeno * 0.35) },
            { x: aoLongo - p.m(1.4) - p.m(larguraTextoMm(faixaTxt, pequeno)), y: k0 + (k1 - k0) * f - p.m(pequeno * 0.35) },
          ])
        : [0.12, 0.88, 0.3, 0.7, 0.5].flatMap((f) => [
            { x: k0 + (k1 - k0) * f - p.m(larguraTextoMm(faixaTxt, pequeno)) / 2, y: aoLongo + p.m(1.2) },
            { x: k0 + (k1 - k0) * f - p.m(larguraTextoMm(faixaTxt, pequeno)) / 2, y: aoLongo - p.m(pequeno + 1.2) },
          ]);
      textoLivre(candidatosFaixa, faixaTxt, { fontMm: pequeno });
    }
    // Chamada e trecho reto: posições ao longo da barra, acima/abaixo ou dos lados, sempre longe dos textos já postos.
    const frac = [0.5, 0.35, 0.65, 0.22, 0.78, 0.12, 0.88, 0.3, 0.7, 0.42, 0.58];
    const pontoCall = (f: number, desvio: number, texto: string): Vec2 => {
      const s = e.min + (e.max - e.min) * f;
      if (dir === 'u') return { x: s - p.m(larguraTextoMm(texto, corpo)) / 2, y: k + desvio };
      return { x: k + desvio, y: s - p.m(corpo * 0.35) };
    };
    const callOpts = { fontMm: corpo };
    const candidatosCall: Vec2[] = [];
    for (const f of frac) {
      if (dir === 'u') {
        candidatosCall.push(pontoCall(f, p.m(1.1), chamada));
        candidatosCall.push(pontoCall(f, -p.m(corpo + 1.1), chamada));
      } else {
        candidatosCall.push(pontoCall(f, p.m(1.4), chamada));
        candidatosCall.push(pontoCall(f, -p.m(1.4) - p.m(larguraTextoMm(chamada, corpo)), chamada));
      }
    }
    const caixaCall = textoLivre(candidatosCall, chamada, callOpts);
    if (reto) {
      // Trecho reto logo abaixo (ou acima) da chamada, no mesmo alinhamento; se ocupado, desloca para o outro lado.
      const opts = { fontMm: pequeno };
      const wCh = larguraTextoMm(chamada, corpo);
      const wReto = larguraTextoMm(reto, pequeno);
      const baseX = caixaCall.x0 + p.m((wCh - wReto) / 2);
      const vao = p.m(pequeno + 1.4);
      const candReto: Vec2[] = [
        { x: baseX, y: caixaCall.y0 - vao },
        { x: baseX, y: caixaCall.y1 + vao },
        { x: caixaCall.x0, y: caixaCall.y0 - vao },
        { x: caixaCall.x1 - p.m(wReto), y: caixaCall.y0 - vao },
      ];
      textoLivre(candReto, reto, opts);
    }
    if (perna !== undefined) {
      const ptxt = textoTrecho(perna, lang);
      const at = dir === 'u'
        ? { x: e.min + p.m(1.5), y: k - p.m(pequeno + 1.2) }
        : { x: k + p.m(1.4), y: e.min - p.m(pequeno * 0.35) };
      const cx = caixaDoTexto(p, at, ptxt, { fontMm: pequeno });
      if (colisoesDaCaixa(cx, p.m(0.4)) === 0) {
        p.texto(at, ptxt, { fontMm: pequeno });
        caixasExtras.push(cx);
      }
    }
  }
  // As letras dos cortes são reservadas antes dos nomes dos apoios, que assim não as encobrem.
  marcarLetrasDosCortes(c, p);
  if (apoiosDesenhados.length) {
    const evitar: { x0: number; y0: number; x1: number; y1: number }[] = segmentos.map((s) => {
      const f = p.m(1);
      return {
        x0: Math.min(s.a.x, s.b.x) - f,
        y0: Math.min(s.a.y, s.b.y) - f,
        x1: Math.max(s.a.x, s.b.x) + f,
        y1: Math.max(s.a.y, s.b.y) + f,
      };
    });
    rotularApoios(p, apoiosDesenhados, { fontMm: pequeno, evitar });
  }
  // Laje em círculo com a marca e a espessura, e a seta da direção da armadura, dentro do pano real (fora dos furos e
  // do recorte da forma, não só da caixa envolvente) e fora dos textos e das barras.
  const rc = p.m(8);
  const meiaSeta = rc + p.m(15);
  const candidatos: [number, number][] = [];
  for (const fy of [0.25, 0.75, 0.15, 0.85, 0.5, 0.35, 0.65, 0.2, 0.4, 0.6, 0.8, 0.1, 0.9])
    for (const fx of [0.5, 0.25, 0.75, 0.12, 0.88, 0.35, 0.65, 0.2, 0.4, 0.6, 0.8, 0.1, 0.9]) candidatos.push([W * fx, H * fy]);
  const centroPano = centroDaLaje(c);
  candidatos.push([centroPano.x, centroPano.y]);
  const caixaDoCirculo = (x: number, y: number, soCirculo = false): Caixa => {
    const hx = soCirculo ? rc + p.m(2) : dir === 'u' ? meiaSeta : rc + p.m(2);
    const hy = soCirculo ? rc + p.m(2) : dir === 'u' ? rc + p.m(2) : meiaSeta;
    return { x0: x - hx, y0: y - hy, x1: x + hx, y1: y + hy };
  };
  const circuloDentroDoPano = (x: number, y: number, r = rc): boolean => {
    for (let i = 0; i < 16; i++) {
      const a = (2 * Math.PI * i) / 16;
      if (!pontoDentroDaLaje(c, { x: x + r * Math.cos(a), y: y + r * Math.sin(a) })) return false;
    }
    return pontoDentroDaLaje(c, { x, y });
  };
  // Primeiro tenta o conjunto círculo + seta livre; se não houver, garante ao menos o círculo dentro do pano e sem
  // barras/linhas.
  const escolhido =
    candidatos.find(([x, y]) => circuloDentroDoPano(x, y) && livre(caixaDoCirculo(x, y), p.m(1))) ??
    candidatos.find(([x, y]) => circuloDentroDoPano(x, y) && colisoesDaCaixa(caixaDoCirculo(x, y, true), p.m(1)) === 0) ??
    candidatos.find(([x, y]) => circuloDentroDoPano(x, y)) ??
    [centroPano.x, centroPano.y] as [number, number];
  const [cx, cy] = escolhido;
  p.preencher(p.pontosArco({ x: cx, y: cy }, rc, 0, 360, 24), p.paleta.papel);
  p.linha('contorno-concreto', p.pontosArco({ x: cx, y: cy }, rc, 0, 360, 24), { closed: true });
  p.texto({ x: cx, y: cy + p.m(1) }, c.base.marca, { center: true });
  p.texto({ x: cx, y: cy - p.m(E.texto.corpoMm * 1.1) }, `${tx(lang, 'espessura')}=${textoCotaMm(c.espessura * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
  const a0 = dir === 'u' ? { x: cx - rc - p.m(14), y: cy } : { x: cx, y: cy - rc - p.m(14) };
  const a1 = dir === 'u' ? { x: cx + rc + p.m(14), y: cy } : { x: cx, y: cy + rc + p.m(14) };
  p.seg('lider', a0, a1);
  p.seta(a0, { x: dir === 'u' ? -1 : 0, y: dir === 'u' ? 0 : -1 });
  p.seta(a1, { x: dir === 'u' ? 1 : 0, y: dir === 'u' ? 0 : 1 });
  p.cotaH(0, W, -p.m(6), textoCota(W), { abaixo: true });
  p.cotaV(0, H, -p.m(6), textoCota(H), { lado: 'esq' });
  const nomeFace = tx(lang, face === 'inf' ? 'armacaoPositiva' : 'armacaoNegativa');
  const nome = `${c.base.marca} ${nomeFace} ${rotuloDirecaoDaLaje(lang, c.giro, dir)}`;
  const cb = p.caixa();
  p.titulo({ x: 0, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaPlanta));
  return {
    id: `planta-${face === 'inf' ? 'positiva' : 'negativa'}-${dir === 'u' ? 'x' : 'y'}`,
    tipo: 'elevacao',
    titulo: nome,
    escala: c.escalaPlanta,
    textoEscala: textoEscalaImpresso(lang, c.escalaPlanta),
    lista: p.lista(),
    caixa: p.caixa(),
  };
}

/** Folga em planta (m) para considerar vigas e lajes vizinhas nas vistas de continuidade/planta geral. */
const MARGEM_APOIO_M = 1.5;
const VIZINHOS_CACHE = new WeakMap<Project['elements'], Map<string, unknown[]>>();

/** Vigas e outras lajes do mesmo nível que chegam perto da laje (só o que as vistas de continuidade e a planta geral leem). */
function apoiosPossiveis(project: Project, slab: Slab): unknown[] {
  let porId = VIZINHOS_CACHE.get(project.elements);
  if (!porId) {
    porId = new Map();
    VIZINHOS_CACHE.set(project.elements, porId);
  }
  const salvo = porId.get(slab.id);
  if (salvo) return salvo;
  const xs = slab.boundary.map((q) => q.x);
  const ys = slab.boundary.map((q) => q.y);
  const x0 = Math.min(...xs) - MARGEM_APOIO_M;
  const x1 = Math.max(...xs) + MARGEM_APOIO_M;
  const y0 = Math.min(...ys) - MARGEM_APOIO_M;
  const y1 = Math.max(...ys) + MARGEM_APOIO_M;
  const perto = (ax: number, ay: number, bx: number, by: number): boolean =>
    Math.max(ax, bx) >= x0 && Math.min(ax, bx) <= x1 && Math.max(ay, by) >= y0 && Math.min(ay, by) <= y1;
  const lista = Object.values(project.elements).filter((e) => {
    if (!e || e === slab || !('levelId' in e) || e.levelId !== slab.levelId) return false;
    if (e.kind === 'slab') {
      const x = e.boundary.map((q) => q.x);
      const y = e.boundary.map((q) => q.y);
      return perto(Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y));
    }
    if (e.kind === 'beam') return perto(e.a.x, e.a.y, e.b.x, e.b.y);
    if (e.kind === 'column') return perto(e.at.x, e.at.y, e.at.x, e.at.y);
    return false;
  });
  porId.set(slab.id, lista);
  return lista;
}


/**
 * Folha de detalhamento de uma laje com armadura: uma planta 1:50 por face (positiva e negativa) e direção (X e Y), com a
 * laje em círculo e a seta da direção, o corte 1:10 com a malha em linhas e pontos, as formas das barras dobradas e o
 * resumo de aço. Só mostra o que o app gera; escada não tem armadura gerada e não entra aqui.
 */
export function detalharLaje(project: Project, lajeId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const slab = project.elements[lajeId];
  if (!slab || !isSlab(slab)) return { elementoId: lajeId, marca: '', desenhos: [], avisos: ['nao-e-laje'] };
  opcoes = opcoesComEscalasDaPeca(project, lajeId, opcoes);
  const tipo = project.slabTypes[slab.typeId];
  const armadura = gerarArmaduraEstrutural(project, slab);
  return comCache(slab, chaveOpcoes(opcoes, project), [slab, tipo, armadura, project.levels, ...apoiosPossiveis(project, slab), project.slabTypes, project.beamTypes, project.columnTypes], () => {
    const c = montarContextoLaje(project, lajeId, opcoes);
    if (!c) return { elementoId: lajeId, marca: '', desenhos: [], avisos: ['nao-e-laje'] };
    const avisos = [...new Set([...c.base.avisos, ...armadura.avisos])];
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: lajeId, marca: c.base.marca, desenhos: [], avisos };
    const principais: DesenhoDetalhe[] = [];
    for (const face of ['inf', 'sup'] as const) for (const dir of ['u', 'v'] as const) {
      const d = desenharPlanta(project, c, face, dir);
      if (d) principais.push(d);
    }
    const apoio: DesenhoDetalhe[] = [desenharCorte(c, 'u'), desenharCorte(c, 'v')];
    const geral = desenharPlantaGeralLaje(project, c);
    if (geral) apoio.push(geral);
    const cont = desenharContinuidade(project, c);
    if (cont) apoio.push(cont);
    const resto: DesenhoDetalhe[] = [];
    resto.push(...desenhosDeDobramento(project, lajeId, c.base.lang, c.base.perfil, undefined, opcoes.escalaForma));
    resto.push(...desenhosDasTabelas(project, lajeId, c.base.marca, c.base.lang, c.base.perfil, opcoes.perdaPct, undefined, true, undefined, undefined, opcoes.escalaGanchos));
    // Composição contínua: plantas das faces, depois cortes e planta geral, depois uma forma por posição e as tabelas.
    const linhas = [...comporBlocosQuebrando(principais.map(blocoDe), LARGURA_PLANTAS_MM), ...comporBlocosQuebrando(apoio.map(blocoDe), LARGURA_PLANTAS_MM), ...comporBlocosQuebrando(resto.map(blocoDe), LARGURA_ALVO_MM)];
    const { desenhos, composicao } = comporBlocosEmLinhas(linhas);
    return { elementoId: lajeId, marca: c.base.marca, desenhos, composicao, avisos };
  });
}
