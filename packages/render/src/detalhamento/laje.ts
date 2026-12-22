import { cosSenDirecao, faixaEstrutural, gerarArmaduraEstrutural, grausDirecaoLaje, isSlab, levelElevation, normalizarGrausDirecao, slabRiseAt, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { extensao, montarBase, type BaseElemento, type GrupoBarras } from './baseElemento.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, textoEspacamento, textoTrecho } from './estilo.ts';
import { desenhosDeDobramento } from './formaDetalhe.ts';
import { Pincel } from './pincel.ts';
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

/** Planta 1:50 de uma face (positiva ou negativa) numa direção: barras, cota do trecho com a chamada, laje em círculo, seta da direção principal. */
function desenharPlanta(c: ContextoLaje, face: 'sup' | 'inf', dir: 'u' | 'v'): DesenhoDetalhe | null {
  const { lang, perfil } = c.base;
  const grupos = malhasPorDirecao(c.base.grupos).filter((g) => faceDe(g) === face && direcaoDoGrupo(g) === dir);
  if (grupos.length === 0) return null;
  const p = new Pincel(c.escalaPlanta, perfil);
  p.preencher(c.contorno, p.paleta.concreto);
  p.linha('contorno-concreto', c.contorno, { closed: true });
  const W = c.larguraU;
  const H = c.larguraV;
  const cruz = dir === 'u' ? 'v' : 'u';
  /** Áreas ocupadas pelas chamadas e trechos, para o círculo da laje não cobri-las. */
  const textosOcupados: { x0: number; y0: number; x1: number; y1: number }[] = [];
  grupos.forEach((g) => {
    const ord = [...g.barras].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    // Todas as barras do grupo, finas e claras; a do meio vira a representante, grossa, com a chamada e o trecho reto.
    ord.forEach((b) => {
      const e = extensao(b, dir);
      const k = extensao(b, cruz).min;
      // Cor da posição (a mesma da tabela), em traço fino; a representativa vai grossa.
      p.linha('barra-interna', dir === 'u' ? [{ x: e.min, y: k }, { x: e.max, y: k }] : [{ x: k, y: e.min }, { x: k, y: e.max }], corDaMalha(g) === 'barra-negativa' ? { cor: p.paleta.negativa } : {});
    });
    const rep = ord[Math.floor(ord.length / 2)]!;
    const e = extensao(rep, dir);
    const k = extensao(rep, cruz).min;
    p.linha(corDaMalha(g), dir === 'u' ? [{ x: e.min, y: k }, { x: e.max, y: k }] : [{ x: k, y: e.min }, { x: k, y: e.max }]);
    const txt = chamadaDaPosicao(g.posicao, lang, g.barras.length);
    // Trecho e perna escritos = os do detalhe de dobramento da posição (somam o C da chamada).
    const cotas = cotasComPernas(formaDaPosicao(rep.barra, g.posicao.comprimentoUnitarioCm));
    const reto = cotas ? textoTrecho(cotas.principal, lang) : '';
    const perna = cotas ? (cotas.inicio ?? cotas.fim) : undefined;
    const meioW = p.m(larguraTextoMm(txt, E.texto.corpoMm));
    if (dir === 'u') textosOcupados.push({ x0: (e.min + e.max - meioW) / 2, x1: (e.min + e.max + meioW) / 2, y0: k - p.m(5), y1: k + p.m(5) });
    else textosOcupados.push({ x0: k, x1: k + p.m(1.5) + meioW, y0: (e.min + e.max) / 2 - p.m(6), y1: (e.min + e.max) / 2 + p.m(4) });
    if (dir === 'u') {
      const xm = (e.min + e.max) / 2;
      p.preencher([{ x: xm - p.m(larguraTextoMm(txt, E.texto.corpoMm)) / 2, y: k - p.m(0.5) }, { x: xm + p.m(larguraTextoMm(txt, E.texto.corpoMm)) / 2, y: k - p.m(0.5) }, { x: xm + p.m(larguraTextoMm(txt, E.texto.corpoMm)) / 2, y: k + p.m(E.texto.corpoMm + 1.2) }, { x: xm - p.m(larguraTextoMm(txt, E.texto.corpoMm)) / 2, y: k + p.m(E.texto.corpoMm + 1.2) }], p.paleta.concreto);
      p.textoSobre(xm, k, txt, { center: true });
      p.textoSob(xm, k, reto, { center: true });
      if (perna !== undefined) p.texto({ x: e.min + p.m(1.5), y: k - p.m(3) }, textoTrecho(perna, lang), { fontMm: E.texto.notaMm });
    } else {
      p.texto({ x: k + p.m(1.5), y: (e.min + e.max) / 2 }, txt);
      p.texto({ x: k + p.m(1.5), y: (e.min + e.max) / 2 - p.m(E.texto.corpoMm * 1.3) }, reto, { fontMm: E.texto.notaMm });
    }
  });
  // Laje em círculo com a marca e a espessura, e a seta da direção da armadura.
  // Fora da barra representativa (que passa pelo meio), para não cobrir a chamada nem o trecho reto.
  const rc = p.m(8);
  const meiaSeta = rc + p.m(15);
  const candidatos: [number, number][] = [];
  for (const fy of dir === 'u' ? [0.25, 0.75, 0.15, 0.85] : [0.5, 0.25, 0.75]) for (const fx of dir === 'u' ? [0.5, 0.25, 0.75] : [0.25, 0.75, 0.5, 0.12]) candidatos.push([W * fx, H * fy]);
  const livre = ([x, y]: [number, number]): boolean => {
    const hx = dir === 'u' ? meiaSeta : rc + p.m(2);
    const hy = dir === 'u' ? rc + p.m(2) : meiaSeta;
    return !textosOcupados.some((o) => o.x0 < x + hx && o.x1 > x - hx && o.y0 < y + hy && o.y1 > y - hy);
  };
  const [cx, cy] = candidatos.find(livre) ?? candidatos[0]!;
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

/** Vigas e outras lajes do mesmo nível: o que o detalhe de continuidade lê além da própria laje (identidades imutáveis, cache estável). */
const apoiosPossiveis = (project: Project, slab: Slab): unknown[] => Object.values(project.elements).filter((e) => e !== slab && 'levelId' in e && e.levelId === slab.levelId && (e.kind === 'beam' || e.kind === 'slab'));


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
  return comCache(slab, chaveOpcoes(opcoes, project), [slab, tipo, armadura, project.levels, ...apoiosPossiveis(project, slab), project.slabTypes, project.beamTypes], () => {
    const c = montarContextoLaje(project, lajeId, opcoes);
    if (!c) return { elementoId: lajeId, marca: '', desenhos: [], avisos: ['nao-e-laje'] };
    if (c.base.avisos.includes('sem-armadura')) return { elementoId: lajeId, marca: c.base.marca, desenhos: [], avisos: c.base.avisos };
    const principais: DesenhoDetalhe[] = [];
    for (const face of ['inf', 'sup'] as const) for (const dir of ['u', 'v'] as const) {
      const d = desenharPlanta(c, face, dir);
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
