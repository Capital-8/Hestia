import { cosSenDirecao, faixaEstrutural, gerarArmaduraEstrutural, grausDirecaoLaje, isSlab, levelElevation, normalizarGrausDirecao, slabRiseAt, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { extensao, montarBase, type BaseElemento, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, textoEspacamento, textoTrecho } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { caixaDoTexto, Pincel } from './pincel.ts';
import { blocoDe, comporBlocosEmLinhas, comporBlocosQuebrando } from './compor.ts';
import { desenharPlantaGeralLaje } from './lajePlantaGeral.ts';
import { desenharContinuidade } from './lajeContinuidade.ts';
import { desenhosDasTabelas } from './tabelaFerrosDesenho.ts';
import { marcaCorteGen } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { opcoesComEscalasDaPeca } from './escalasDetalhamento.ts';
import { marcaDeTitulo } from './iguais.ts';
import { apoiosDaLaje, desenharPecasDeApoio, rotularApoios } from './lajeApoios.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Largura alvo (mm de papel) das linhas de plantas e cortes, e das linhas de formas e tabelas. */
const LARGURA_PLANTAS_MM = 640;
const LARGURA_ALVO_MM = 420;

export interface ContextoLaje {
  slab: Slab;
  /**
   * Giro do quadro do desenho (graus, de -45 a 45): a direção da armadura levada ao eixo mais próximo, para as barras saírem
   * retas na folha sem virar a laje. Zero sem direção definida ou com ela num dos eixos do projeto.
   */
  giro: number;
  /** Ponto do projeto no quadro local (mesma origem do contorno). */
  local: (q: Vec2) => Vec2;
  base: BaseElemento;
  contorno: Vec2[];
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

/** Giro do desenho para a direção `graus` (em [0, 180)): o menor que põe as barras na horizontal e na vertical. */
export function giroDoDesenho(graus: number): number {
  return graus > 135 ? graus - 180 : graus > 45 ? graus - 90 : graus;
}

/** Ângulo real (graus do projeto) das barras que correm no eixo `dir` do quadro girado `giro`. */
export function grausDaDirecaoNoDesenho(giro: number, dir: 'u' | 'v'): number {
  return normalizarGrausDirecao(giro + (dir === 'v' ? 90 : 0));
}

const textoAngulo = (graus: number, lang: ContextoLaje['base']['lang']): string => `${textoEspacamento(graus, lang)}°`;

/** Rótulo da direção real das barras no desenho: eixo X/Y nos múltiplos de 90° e o ângulo no intermediário. */
export function rotuloDirecaoDaLaje(lang: ContextoLaje['base']['lang'], giro: number, dir: 'u' | 'v'): string {
  const graus = grausDaDirecaoNoDesenho(giro, dir);
  if (graus === 0) return tx(lang, 'direcaoX');
  if (graus === 90) return tx(lang, 'direcaoY');
  return `${tx(lang, 'direcao')} ${textoAngulo(graus, lang)}`;
}

/** Abreviatura da direção real das barras para as chamadas do corte: X, Y ou o ângulo. */
export function abreviacaoDirecaoDaLaje(giro: number, dir: 'u' | 'v', lang: ContextoLaje['base']['lang']): string {
  const graus = grausDaDirecaoNoDesenho(giro, dir);
  if (graus === 0) return 'X';
  if (graus === 90) return 'Y';
  return textoAngulo(graus, lang);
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
    slab,
    giro,
    local: (q) => {
      const g = gira(q);
      return { x: g.x - minX, y: g.y - minY };
    },
    base: desloca(base0),
    contorno: anel.map((q) => ({ x: q.x - minX, y: q.y - minY })),
    espessura: faixa.espessura,
    larguraU: Math.max(...xs) - minX,
    larguraV: Math.max(...ys) - minY,
    escalaPlanta: opcoes.escalaPlanta ?? opcoes.escalaElevacao ?? 50,
    escalaCorte: opcoes.escalaCorte ?? 10,
    escalaPlantaGeral: opcoes.escalaPlanta ?? 100,
    escalaContinuidade: opcoes.escalaCorte ?? 20,
  };
}

const faceDe = (g: GrupoBarras): 'sup' | 'inf' => {
  const b = g.barras[0]!;
  return b.barra.face === 'superior' ? 'sup' : b.barra.face === 'inferior' ? 'inf' : b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length > 0.06 ? 'sup' : 'inf';
};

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
  const livre = (q: Caixa, folga = p.m(0.35)): boolean =>
    !p.colideTexto(q, folga) && !caixasExtras.some((o) => cruza(q, o, folga));
  /** Escreve um texto horizontal no primeiro candidato livre; devolve a caixa escolhida. */
  const textoLivre = (candidatos: readonly Vec2[], texto: string, opts: { fontMm?: number; center?: boolean } = {}): Caixa => {
    let melhor: { at: Vec2; caixa: Caixa; colisoes: number } | null = null;
    for (const at of candidatos) {
      const caixa = caixaDoTexto(p, at, texto, opts);
      const colisoes = p.caixasDeTexto().filter((o) => cruza(caixa, o)).length + caixasExtras.filter((o) => cruza(caixa, o)).length;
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
  for (const g of grupos) {
    const ord = [...g.barras].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    const rep = ord[Math.floor(ord.length / 2)]!;
    const e = extensao(rep, dir);
    const k = extensao(rep, cruz).min;
    const ks = ord.map((b) => extensao(b, cruz).min);
    const k0 = Math.min(...ks);
    const k1 = Math.max(...ks);
    const papel = corDaMalha(g);
    // Uma única barra representativa por posição; as demais da faixa vão na cota da faixa.
    p.linha(papel, dir === 'u' ? [{ x: e.min, y: k }, { x: e.max, y: k }] : [{ x: k, y: e.min }, { x: k, y: e.max }]);
    const espBarra = g.barras[0]?.barra.espacamentoCm;
    const esp = g.posicao.espacamentoCm ?? g.representante?.espacamentoCm ?? espBarra;
    const txt = chamadaDaPosicao(g.posicao, lang, g.barras.length, esp);
    const usaEspacamento = esp !== undefined;
    // Se o espaçamento não veio na posição, acrescenta a partir do que a regra guardou nas barras.
    const chamada = usaEspacamento || espBarra === undefined
      ? txt
      : chamadaDaPosicao(g.posicao, lang, g.barras.length, espBarra);
    const cotas = cotasComPernas(formaDaPosicao(rep.barra, g.posicao.comprimentoUnitarioCm));
    const reto = cotas ? textoTrecho(cotas.principal, lang) : '';
    const perna = cotas ? (cotas.inicio ?? cotas.fim) : undefined;
    // Faixa coberta: cota perpendicular à barra representativa, com os limites de todas as barras da posição.
    if (ord.length > 1) {
      const aoLongo = e.min + (e.max - e.min) * 0.78;
      const linhaFaixa = dir === 'u'
        ? [{ x: aoLongo, y: k0 }, { x: aoLongo, y: k1 }]
        : [{ x: k0, y: aoLongo }, { x: k1, y: aoLongo }];
      p.linha('cota', linhaFaixa);
      p.tique(linhaFaixa[0]!);
      p.tique(linhaFaixa[1]!);
      const faixaTxt = textoCota(k1 - k0);
      const meioFaixa = (k0 + k1) / 2;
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
      void meioFaixa;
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
      const candReto: Vec2[] = [
        { x: baseX, y: caixaCall.y0 - p.m(pequeno + 0.6) },
        { x: baseX, y: caixaCall.y1 + p.m(0.6) },
        { x: caixaCall.x0, y: caixaCall.y0 - p.m(pequeno + 0.6) },
        { x: caixaCall.x1 - p.m(wReto), y: caixaCall.y0 - p.m(pequeno + 0.6) },
      ];
      textoLivre(candReto, reto, opts);
    }
    if (perna !== undefined) {
      const ptxt = textoTrecho(perna, lang);
      const at = dir === 'u'
        ? { x: e.min + p.m(1.5), y: k - p.m(pequeno + 1.2) }
        : { x: k + p.m(1.4), y: e.min - p.m(pequeno * 0.35) };
      if (!p.colideTexto(caixaDoTexto(p, at, ptxt, { fontMm: pequeno }))) p.texto(at, ptxt, { fontMm: pequeno });
    }
  }
  if (apoiosDesenhados.length) rotularApoios(p, apoiosDesenhados, { fontMm: pequeno });
  // Laje em círculo com a marca e a espessura, e a seta da direção da armadura, fora dos textos e das barras.
  const rc = p.m(8);
  const meiaSeta = rc + p.m(15);
  const candidatos: [number, number][] = [];
  for (const fy of [0.25, 0.75, 0.15, 0.85, 0.5, 0.35, 0.65])
    for (const fx of [0.5, 0.25, 0.75, 0.12, 0.88, 0.35, 0.65]) candidatos.push([W * fx, H * fy]);
  const caixaDoCirculo = (x: number, y: number): Caixa => {
    const hx = dir === 'u' ? meiaSeta : rc + p.m(2);
    const hy = dir === 'u' ? rc + p.m(2) : meiaSeta;
    return { x0: x - hx, y0: y - hy, x1: x + hx, y1: y + hy };
  };
  const [cx, cy] = candidatos.find(([x, y]) => livre(caixaDoCirculo(x, y), p.m(1))) ?? candidatos[0]!;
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

/** Corte da laje 1:25 pelo meio: espessura, malha inferior e superior (linhas e pontos nas cotas certas) e chamadas. */
function desenharCorte(c: ContextoLaje, eixo: 'u' | 'v' = 'u'): DesenhoDetalhe {
  const { lang, perfil } = c.base;
  const p = new Pincel(c.escalaCorte, perfil);
  const W = Math.min(eixo === 'u' ? c.larguraU : c.larguraV, 0.7);
  const T = c.espessura;
  const corpo: Vec2[] = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: T }, { x: 0, y: T }];
  p.preencher(corpo, p.paleta.concreto);
  p.linha('contorno-concreto', [corpo[0]!, corpo[3]!]);
  p.linha('contorno-concreto', [corpo[0]!, corpo[1]!, corpo[2]!, corpo[3]!]);
  p.ruptura(-p.m(0.001), 0, 0);
  const alvos: { texto: string; ponto: Vec2 }[] = [];
  const faces = new Set<'sup' | 'inf'>();
  for (const g of malhasPorDirecao(c.base.grupos)) {
    const dir = direcaoDoGrupo(g);
    const b = g.barras[0]!;
    const z = b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length;
    const cor = corDaMalha(g);
    // A mesma posição pode estar em cima e embaixo, e nas duas direções: a chamada diz qual das malhas é.
    const face = faceDe(g);
    faces.add(face);
    const texto = `${chamadaDaPosicao(g.posicao, lang, g.barras.length)} (${tx(lang, face === 'sup' ? 'abrevSup' : 'abrevInf')} ${abreviacaoDirecaoDaLaje(c.giro, dir, lang)})`;
    if (dir === eixo) {
      p.linha(cor, [{ x: 0.02, y: z }, { x: W - 0.02, y: z }]);
      alvos.push({ texto, ponto: { x: W - 0.02, y: z } });
    } else {
      const us = g.barras.map((q) => q.pts[0]![eixo]).filter((x) => x >= 0 && x <= W).sort((a, b) => a - b);
      for (const x of us) p.ponto({ x, y: z }, b.barra.raioM ?? b.barra.bitolaMm / 2000, cor === 'barra-negativa' ? p.paleta.negativa : p.paleta.barra);
      if (us.length) alvos.push({ texto, ponto: { x: us[us.length - 1]!, y: z } });
    }
  }
  p.cotaV(0, T, -p.m(6), textoCota(T), { lado: 'esq' });
  alvos.sort((a, b) => b.ponto.y - a.ponto.y);
  const passo = p.m(E.texto.corpoMm * 1.7);
  alvos.forEach((a, i) => {
    const y = T + p.m(6) - i * passo;
    p.linha('lider', [a.ponto, { x: W + p.m(8), y: y + p.m(E.texto.corpoMm * 0.37) }]);
    p.texto({ x: W + p.m(9), y }, a.texto);
  });
  const letra = eixo === 'u' ? 'A' : 'B';
  const nome = `${c.base.marca} ${tx(lang, 'corte')} ${letra}${faces.size > 1 ? ` (${tx(lang, 'positivaENegativa')})` : ''}`;
  const cb = p.caixa();
  p.titulo({ x: 0, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, c.escalaCorte));
  void marcaCorteGen;
  return { id: `corte-${letra}`, tipo: 'corte', titulo: nome, escala: c.escalaCorte, textoEscala: textoEscalaImpresso(lang, c.escalaCorte), lista: p.lista(), caixa: p.caixa() };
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
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: lajeId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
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
    return { elementoId: lajeId, marca: c.base.marca, desenhos, composicao, avisos: c.base.avisos };
  });
}
