/**
 * Planta de armação da escada, limpa como a de obra: vigas e pilares que encostam nela, degraus em linha fina, seta de
 * subida com o nome do lance, uma barra de cada posição com a chamada ao longo dela, níveis e as marcas dos cortes fora
 * do desenho.
 */
import type { Vec2 } from '@hestia/geom';
import {
  encontroDoLance,
  vigaNoCanto,
  barrasDoElemento,
  chavePosicaoBarra,
  columnElevationSpan,
  columnPolygon,
  columnTypeMap,
  contornoDoPatamar,
  intervalosNoAnel,
  isColumn,
  posicoesComBarrasDoElemento,
  stairBaseZ,
  stairTopZ,
  type ArmaduraBarra,
  type LanceEscada,
  type Project,
  type Stair,
  type VizinhosEscada,
} from '@hestia/model';
import { chamadaDaPosicao } from './chamadas.ts';
import { caixasOcupadas, cotaDeNivel, cruzaCaixa, foraDasCaixas, segmentosDe, textoCotaDecimal, textoNoTrecho, tracosDesenhados, type Segmento } from './escadaDesdobrada.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm } from './estilo.ts';
import { marcasDeExibicao } from './marcas.ts';
import { Pincel, caixaDoTexto } from './pincel.ts';
import { encostarNaFace, linhaDeInterrupcao, nivelDaPonta, recortarApoio, semSobrepostos, ladoPara } from './escadaRecorte.ts';
import { marcaCorteGen } from './simbolos.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;
const CONCRETO_APOIO = '#d9d9d9';

export function desenharPlantaEscada(
  project: Project,
  stair: Stair,
  marca: string,
  opcoes: OpcoesDetalhe,
  lances: readonly LanceEscada[],
  viz: VizinhosEscada,
  negativa = false,
): DesenhoDetalhe {
  const lang = opcoes.lang ?? project.lang ?? 'pt';
  // A planta sai na mesma escala dos cortes.
  const escala = opcoes.escalaPlanta ?? 25;
  const p = new Pincel(escala, opcoes.perfil ?? 'mono');
  const textoEscala = textoEscalaImpresso(lang, escala);
  const id = negativa ? 'planta-negativa' : 'planta';
  const nome = `${marca} ${tx(lang, negativa ? 'armacaoNegativaEscada' : 'planta')}`;
  const patamares = stair.components.flatMap((c, ci) => {
    const poly = c.kind === 'landing' ? contornoDoPatamar(c) : [];
    return poly.length >= 3 ? [{ ci, poly }] : [];
  });
  const escada = [...lances.map((l) => [l.ponto(0, 0), l.ponto(l.L, 0), l.ponto(l.L, 1), l.ponto(0, 1)]), ...patamares.map((q) => q.poly)];
  if (escada.length === 0) return { id, tipo: 'planta', titulo: nome, escala, textoEscala, lista: p.lista(), caixa: p.caixa() };
  const origem = { x: Math.min(...escada.flat().map((q) => q.x)), y: Math.min(...escada.flat().map((q) => q.y)) };
  const plano = (q: Vec2): Vec2 => ({ x: q.x - origem.x, y: q.y - origem.y });

  const { desenhados: apoiosNoPlano, nomear } = apoios(p, project, stair, viz, escada, plano, vigaDaSaida(project, stair, lances, viz));
  for (const poly of escada) p.linha('contorno-concreto', poly.map(plano), { closed: true });
  // Os degraus entram depois dos textos, interrompidos onde há texto.
  const degraus = lances.flatMap((l) =>
    Array.from({ length: l.n }, (_, k) => l.s0 + k * l.passo)
      .filter((s) => s >= -1e-6 && s <= l.L + 1e-6)
      .map((s): Segmento => [plano(l.ponto(s, 0)), plano(l.ponto(s, 1))]),
  );
  // Primeiro todos os traços; os textos ao longo deles entram depois, para não caírem sobre nenhum.
  const distribuicoes: Segmento[] = [];
  const rotulos = [...barras(p, project, stair, lances, plano, lang, distribuicoes, negativa), ...setas(p, lances, plano, lang)];
  // Os nomes dos apoios entram depois das barras, para deslizarem para fora delas.
  nomear();
  const nivel = niveis(p, project, stair, lances, patamares, plano, lang, distribuicoes, viz);
  marcasDeCorte(p, lances, plano, escada.flat().map(plano), viz.apoios.flatMap((a) => a.poly.map(plano)));
  const tracos = tracosDesenhados(p);
  const linhas = [...tracos, ...degraus];
  const fortes = [...p.lista().strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => segmentosDe(s.pts, false)), ...distribuicoes, ...patamares.flatMap((q) => segmentosDe(q.poly.map(plano), true))];
  // Folga em volta dos nomes já escritos: a chamada não encosta neles.
  const nomes = caixasOcupadas(p).flatMap((c) => {
    const [x0, y0, x1, y1] = [c.x0 - p.m(1.5), c.y0 - p.m(1.5), c.x1 + p.m(1.5), c.y1 + p.m(1.5)];
    return segmentosDe([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], true);
  });
  // A chamada fica junto da sua barra, mesmo sobre um degrau (a linha dele é interrompida), antes de ir além da ponta.
  for (const r of rotulos) textoNoTrecho(p, r.a, r.b, r.texto, r.lado, r.fontMm, [...linhas, ...nomes], [...fortes, ...nomes], [...tracos, ...fortes, ...nomes]);
  const textos = caixasOcupadas(p).map((c) => ({ x0: c.x0 - p.m(0.4), y0: c.y0 - p.m(0.4), x1: c.x1 + p.m(0.4), y1: c.y1 + p.m(0.4) }));
  for (const d of degraus) for (const [a, b] of foraDasCaixas(d, textos)) p.seg('cota', a, b);
  // Os níveis por último: sobre nenhum traço, texto, viga ou barra.
  for (const n of nivel) nivelEmLugarLivre(p, n.candidatos, n.texto, apoiosNoPlano);

  const cb = p.caixa();
  p.titulo({ x: (cb.minX + cb.maxX) / 2, y: cb.minY - p.m(5) }, `${tx(lang, negativa ? 'armacaoNegativaEscada' : 'armacaoEscada')} ${marca}`, textoEscala, { center: true, elemento: true });
  return { id, tipo: 'planta', titulo: nome, escala, textoEscala, lista: p.lista(), caixa: p.caixa() };
}

type NoPlano = (q: Vec2) => Vec2;

interface Rotulo {
  a: Vec2;
  b: Vec2;
  texto: string;
  lado: 1 | -1;
  fontMm: number;
}

/** A viga que recebe o começo do primeiro lance. */
function vigaDaSaida(project: Project, stair: Stair, lances: readonly LanceEscada[], viz: VizinhosEscada): string | undefined {
  const tipo = project.stairTypes[stair.typeId];
  const l = lances[0];
  if (!tipo || !l) return undefined;
  const n = encontroDoLance(stair, tipo, lances, viz, l, 'ini').naLinha(0.5);
  return (vigaNoCanto(n) ?? n.longe)?.id;
}

/** Vigas e paredes de concreto em cinza, pilares hachurados, só os que encostam na escada, com nome e seção. */
function apoios(p: Pincel, project: Project, stair: Stair, viz: VizinhosEscada, escada: readonly Vec2[][], plano: NoPlano, idDaSaida: string | undefined): { desenhados: Vec2[][]; nomear: () => void } {
  const marcas = marcasDeExibicao(project);
  const todos = escada.flat();
  const caixa = (pts: readonly Vec2[]) => ({ x0: Math.min(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), x1: Math.max(...pts.map((q) => q.x)), y1: Math.max(...pts.map((q) => q.y)) });
  const c = caixa(todos);
  const encosta = (pts: readonly Vec2[]): boolean => {
    const d = caixa(pts);
    return d.x1 >= c.x0 - 0.15 && d.x0 <= c.x1 + 0.15 && d.y1 >= c.y0 - 0.15 && d.y0 <= c.y1 + 0.15;
  };
  const centro = plano({ x: (c.x0 + c.x1) / 2, y: (c.y0 + c.y1) / 2 });
  const desenhados: Vec2[][] = [];
  const nomes: { at: Vec2; dir: Vec2; graus: number; texto: string }[] = [];
  const tipos = columnTypeMap(project);
  const z0 = stairBaseZ(project, stair);
  const z1 = stairTopZ(project, stair);
  // Pilares junto da escada: os que tocam o lance e os das extremidades da linha de apoio; a viga vai até eles.
  const perto = (pts: readonly Vec2[]): boolean => {
    const d = caixa(pts);
    const folga = 1.0;
    return d.x1 >= c.x0 - folga && d.x0 <= c.x1 + folga && d.y1 >= c.y0 - folga && d.y0 <= c.y1 + folga;
  };
  const pilares = Object.values(project.elements).filter(isColumn).flatMap((e) => {
    const t = tipos[e.typeId];
    const faixa = columnElevationSpan(project, e);
    const mundo = columnPolygon(e, t);
    return !t || faixa.z1 < z0 - 0.5 || faixa.z0 > z1 + 0.5 || !perto(mundo) ? [] : [{ e, t, mundo }];
  });
  const limites = [...todos, ...pilares.flatMap((q) => q.mundo)];
  const trechos = viz.apoios.filter((a) => encosta(a.poly)).map((a) => ({ ...a, ...recortarApoio(a.poly, a.dir, limites) }));
  for (const a of encostarNaFace(semSobrepostos(trechos, (v) => v.id === idDaSaida))) {
    const poly = a.poly.map(plano);
    desenhados.push(poly);
    p.preencher(poly, CONCRETO_APOIO);
    p.linha('contorno-concreto', poly, { closed: true });
    for (const [de, ate] of a.cortes) linhaDeInterrupcao(p, [plano(de), plano(ate)]);
    const meio = { x: poly.reduce((s, q) => s + q.x, 0) / poly.length, y: poly.reduce((s, q) => s + q.y, 0) / poly.length };
    let n = { x: -a.dir.y, y: a.dir.x };
    if ((meio.x - centro.x) * n.x + (meio.y - centro.y) * n.y < 0) n = { x: -n.x, y: -n.y };
    const larg = Math.max(...poly.map((q) => Math.abs((q.x - meio.x) * n.x + (q.y - meio.y) * n.y)));
    const at = { x: meio.x + n.x * (larg + p.m(3)), y: meio.y + n.y * (larg + p.m(3)) };
    let graus = (Math.atan2(a.dir.y, a.dir.x) * 180) / Math.PI;
    if (graus > 90) graus -= 180;
    if (graus <= -90) graus += 180;
    nomes.push({ at, dir: a.dir, graus, texto: `${marcas.get(a.id) ?? a.nome} ${a.secao}` });
  }
  const vistos = new Set<string>();
  for (const { e, t, mundo } of pilares) {
    const poly = mundo.map(plano);
    const b = caixa(poly);
    const marca = marcas.get(e.id) ?? e.id;
    const chave = `${marca}|${((b.x0 + b.x1) / 2).toFixed(2)}|${((b.y0 + b.y1) / 2).toFixed(2)}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    p.linha('contorno-concreto', poly, { closed: true });
    const dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
    for (let d = b.x0 - b.y1; d < b.x1 - b.y0; d += p.m(1.5)) {
      const o = { x: d, y: 0 };
      for (const [u, v] of intervalosNoAnel(poly, o, dir)) p.seg('cota', { x: o.x + dir.x * u, y: o.y + dir.y * u }, { x: o.x + dir.x * v, y: o.y + dir.y * v });
    }
    const texto = `${marca} ${Math.round(t.width * 100)}x${Math.round(t.depth * 100)}`;
    const larg = p.m(larguraTextoMm(texto, E.texto.notaMm));
    const meioX = (b.x0 + b.x1) / 2;
    const meioY = (b.y0 + b.y1) / 2;
    const esq = b.x0 - p.m(1.5) - larg / 2;
    const dirE = b.x1 + p.m(1.5) + larg / 2;
    const topo = b.y1 + p.m(1);
    const base = b.y0 - p.m(1.5) - p.m(E.texto.notaMm * 0.8);
    const candidatos = [
      { x: esq, y: topo },
      { x: dirE, y: topo },
      { x: meioX, y: topo },
      { x: esq, y: meioY - p.m(E.texto.notaMm * 0.35) },
      { x: dirE, y: meioY - p.m(E.texto.notaMm * 0.35) },
      { x: meioX, y: base },
      { x: esq, y: base },
      { x: dirE, y: base },
    ];
    const linhas = tracosDesenhados(p);
    const livre = candidatos.find((q) => {
      const cx = caixaDoTexto(p, q, texto, { center: true, fontMm: E.texto.notaMm });
      return !p.colideTexto(cx, p.m(0.3)) && !linhas.some((s) => cruzaCaixa(s, cx));
    });
    if (livre) p.texto(livre, texto, { center: true, fontMm: E.texto.notaMm });
    else p.textoEmLugar(texto, candidatos, { center: true, fontMm: E.texto.notaMm }, p.m(0.3));
  }
  return { desenhados, nomear: () => nomes.forEach((n) => nomeDoApoio(p, n.at, n.dir, n.graus, n.texto)) };
}

/** O nome no meio do trecho; onde já houver outro nome (vigas de níveis diferentes), desliza ao longo da viga. */
function nomeDoApoio(p: Pincel, meio: Vec2, dir: Vec2, graus: number, texto: string): void {
  const r = (graus * Math.PI) / 180;
  const [w, h] = [p.m(larguraTextoMm(texto, E.texto.notaMm)) / 2, p.m(E.texto.notaMm) / 2];
  const dx = Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * h;
  const dy = Math.abs(Math.sin(r)) * w + Math.abs(Math.cos(r)) * h;
  const u = { x: dir.x / (Math.hypot(dir.x, dir.y) || 1), y: dir.y / (Math.hypot(dir.x, dir.y) || 1) };
  const em = [0, 1, -1, 1.6, -1.6, 2.4, -2.4].map((k) => ({ x: meio.x + u.x * k * (w + p.m(2)), y: meio.y + u.y * k * (w + p.m(2)) }));
  const linhas = tracosDesenhados(p);
  const caixaEm = (q: Vec2) => ({ x0: q.x - dx, y0: q.y - dy, x1: q.x + dx, y1: q.y + dy });
  const semTexto = (q: Vec2): boolean => !p.colideTexto(caixaEm(q), p.m(0.3));
  const livre = em.find((q) => semTexto(q) && !linhas.some((s) => cruzaCaixa(s, caixaEm(q)))) ?? em.find(semTexto);
  p.textoGirado(livre ?? meio, graus, texto, { fontMm: E.texto.notaMm });
}

/** Uma barra de cada posição em cada lance, afastadas entre si, com a chamada ao longo dela. */
function barras(p: Pincel, project: Project, stair: Stair, lances: readonly LanceEscada[], plano: NoPlano, lang: NonNullable<OpcoesDetalhe['lang']>, distribuicoes: Segmento[], negativa: boolean): Rotulo[] {
  const rotulos: Rotulo[] = [];
  const todas = barrasDoElemento(project, stair.id).filter((b) => !!b.negativaApoio === negativa);
  const posicoes = posicoesComBarrasDoElemento(project, stair.id);
  // Contagem única: lances em linha não podem pôr duas barras compridas na mesma posição da largura.
  let longas = 0;
  for (const l of lances) {
    let atravessadas = 0;
    // Na planta negativa, saída e chegada podem dividir a posição: cada apoio mostra a sua.
    for (const [posicao, apoio] of posicoes.flatMap(({ posicao }) => (negativa ? (['saida', 'chegada'] as const) : [undefined]).map((a) => [posicao, a] as const))) {
      const daqui = todas.filter((b) => b.lanceIndice === l.indice && b.negativaApoio === apoio && chavePosicaoBarra(b) === posicao.chave);
      if (daqui.length === 0) continue;
      const local = (b: ArmaduraBarra) => b.pontos.map((q) => ({ s: (q[0] - l.origem.x) * l.eixo.x + (q[1] - l.origem.y) * l.eixo.y, n: -(q[0] - l.origem.x) * l.eixo.y + (q[1] - l.origem.y) * l.eixo.x }));
      const pts = local(daqui[0]!);
      const atravessada = Math.max(...pts.map((q) => q.n)) - Math.min(...pts.map((q) => q.n)) > Math.max(...pts.map((q) => q.s)) - Math.min(...pts.map((q) => q.s));
      const meio = (b: ArmaduraBarra): number => {
        const q = local(b);
        return atravessada ? (q[0]!.s + q[q.length - 1]!.s) / 2 : (q[0]!.n + q[q.length - 1]!.n) / 2;
      };
      const ordem = [...daqui].sort((a, b) => meio(a) - meio(b));
      // Longitudinais espalhadas pela largura; transversais perto do início do lance.
      const fracao = atravessada ? 0.3 + 0.25 * atravessadas++ : 0.16 + 0.24 * (longas++ % 2);
      // No apoio, a transversal chamada é a mais para dentro do lance, com o texto do lado dele: fora da viga.
      const dentro = negativa && atravessada ? (apoio === 'saida' ? 1 : -1) : 0;
      const b = dentro ? ordem[dentro > 0 ? ordem.length - 1 : 0]! : ordem[Math.min(ordem.length - 1, Math.floor(ordem.length * (fracao % 1)))]!;
      const caminho: Vec2[] = [];
      for (const q of b.pontos) {
        const w = plano({ x: q[0], y: q[1] });
        const ult = caminho[caminho.length - 1];
        if (!ult || Math.hypot(w.x - ult.x, w.y - ult.y) > 1e-6) caminho.push(w);
      }
      if (caminho.length < 2) continue;
      const { desenho, a, b: fim } = atravessada ? rebatida(b, plano, l.eixo) : { desenho: caminho, a: caminho[0]!, b: caminho[caminho.length - 1]! };
      p.linha(b.face === 'superior' ? 'barra-negativa' : 'barra', desenho);
      if (posicao.variaveis) distribuicoes.push(...distribuicao(p, daqui.map((x) => x.pontos.map((q) => plano({ x: q[0], y: q[1] }))), a, fim));
      rotulos.push({ a, b: fim, texto: chamadaDaPosicao(posicao, lang, daqui.length), lado: dentro ? ladoPara(a, fim, { x: l.eixo.x * dentro, y: l.eixo.y * dentro }) : 1, fontMm: E.texto.notaMm });
    }
  }
  return rotulos;
}

/** Linha de distribuição da primeira à última barra da posição, atravessando a representativa. */
function distribuicao(p: Pincel, barras: readonly Vec2[][], a: Vec2, b: Vec2): Segmento[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const n = { x: -u.y, y: u.x };
  // Afastamento de cada barra, na normal da representativa, pelo trecho mais longo dela.
  const afastamentos = barras.map((pts) => {
    const segs = pts.slice(1).map((q, i) => [pts[i]!, q] as const);
    const [c, d] = segs.sort((x, y) => Math.hypot(y[1].x - y[0].x, y[1].y - y[0].y) - Math.hypot(x[1].x - x[0].x, x[1].y - x[0].y))[0]!;
    return ((c.x + d.x) / 2 - a.x) * n.x + ((c.y + d.y) / 2 - a.y) * n.y;
  });
  const meio = { x: a.x + u.x * len * 0.35, y: a.y + u.y * len * 0.35 };
  const em = (d: number): Vec2 => ({ x: meio.x + n.x * d, y: meio.y + n.y * d });
  const [de, ate] = [em(Math.min(...afastamentos)), em(Math.max(...afastamentos))];
  if (Math.hypot(ate.x - de.x, ate.y - de.y) < 0.02) return [];
  p.seg('cota', de, ate);
  p.tique(de);
  p.tique(ate);
  return [[de, ate]];
}

/** Transversal na planta com as pernas deitadas no sentido do lance, no comprimento delas, para a dobra aparecer. */
function rebatida(barra: ArmaduraBarra, plano: NoPlano, eixo: Vec2): { desenho: Vec2[]; a: Vec2; b: Vec2 } {
  const segs = barra.pontos.slice(1).map((q, i) => [barra.pontos[i]!, q] as const);
  const emPlanta = ([u, v]: (typeof segs)[number]): number => Math.hypot(v[0] - u[0], v[1] - u[1]);
  const tamanho = ([u, v]: (typeof segs)[number]): number => Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]);
  const meio = segs.reduce((m, s, i) => (emPlanta(s) > emPlanta(segs[m]!) ? i : m), 0);
  const a = plano({ x: segs[meio]![0][0], y: segs[meio]![0][1] });
  const b = plano({ x: segs[meio]![1][0], y: segs[meio]![1][1] });
  const perna = (q: Vec2, trechos: typeof segs): Vec2[] => {
    const c = trechos.reduce((s, t) => s + tamanho(t), 0);
    return c > 1e-3 ? [{ x: q.x + eixo.x * c, y: q.y + eixo.y * c }] : [];
  };
  return { desenho: [...perna(a, segs.slice(0, meio)), a, b, ...perna(b, segs.slice(meio + 1))], a, b };
}

/** Seta de subida no meio de cada lance, com o nome e a espessura do lance acima e o sentido abaixo. */
function setas(p: Pincel, lances: readonly LanceEscada[], plano: NoPlano, lang: NonNullable<OpcoesDetalhe['lang']>): Rotulo[] {
  return lances.flatMap((l): Rotulo[] => {
    const a = plano(l.ponto(l.L * 0.45, 0.72));
    const b = plano(l.ponto(l.L * 0.92, 0.72));
    p.seg('cota', a, b);
    p.seta(b, l.eixo);
    return [
      { a, b, texto: `${tx(lang, 'lanceSigla')}${l.ci + 1} h=${textoCotaDecimal(l.esp, lang)}`, lado: 1, fontMm: E.texto.corpoMm },
      { a, b, texto: tx(lang, 'sobe'), lado: -1, fontMm: E.texto.notaMm },
    ];
  });
}

/** Patamar com o círculo dividido (nome e espessura) e o nível dele; os níveis de saída e de chegada. */
function niveis(
  p: Pincel,
  project: Project,
  stair: Stair,
  lances: readonly LanceEscada[],
  patamares: readonly { ci: number; poly: Vec2[] }[],
  plano: NoPlano,
  lang: NonNullable<OpcoesDetalhe['lang']>,
  distribuicoes: readonly Segmento[],
  viz: VizinhosEscada,
): Nivel[] {
  const saida: Nivel[] = [];
  const espessura = project.stairTypes[stair.typeId]?.landingThickness || lances[0]?.esp || 0.15;
  for (const q of patamares) {
    const h = `h=${textoCotaDecimal(espessura, lang)}`;
    const r = p.m(Math.max(larguraTextoMm(h, E.texto.notaMm) / 2 + 1.2, 4.5));
    const c = lugarLivre(p, q.poly.map(plano), r, distribuicoes);
    p.linha('cota', p.pontosArco(c, r, 0, 360, 40));
    p.seg('cota', { x: c.x - r, y: c.y }, { x: c.x + r, y: c.y });
    p.texto({ x: c.x, y: c.y + p.m(1) }, `${tx(lang, 'lanceSigla')}${q.ci + 1}`, { center: true, fontMm: E.texto.notaMm });
    p.texto({ x: c.x, y: c.y - p.m(E.texto.notaMm * 0.8 + 0.6) }, h, { center: true, fontMm: E.texto.notaMm });
    const antes = lances.filter((l) => l.ci < q.ci).pop();
    const anel = q.poly.map(plano);
    const perto = [2, 6, 10].flatMap((d) => [0, -10, 10, -18, 18].flatMap((dx) => [{ x: c.x + p.m(dx), y: c.y + r + p.m(d) }, { x: c.x + p.m(dx), y: c.y - r - p.m(d + 4) }]));
    if (antes) saida.push({ texto: textoCotaDecimal(antes.zb, lang), candidatos: [...perto.filter((v) => dentro(v, anel)), ...perto] });
  }
  const primeiro = lances[0];
  const ultimo = lances[lances.length - 1];
  const tipo = project.stairTypes[stair.typeId];
  for (const [l, s, sentido, lado] of [[primeiro, 0, -1, 'ini'], [ultimo, ultimo?.L ?? 0, 1, 'fim']] as const) {
    if (!l || !tipo) continue;
    const z = nivelDaPonta(encontroDoLance(stair, tipo, lances, viz, l, lado), l);
    // Do lado de fora da ponta primeiro; depois para dentro do lance.
    const candidatos = [0.25, 0.4, 0.6, 0.85, -0.3, -0.55, -0.8].flatMap((d) => [0.3, 0.55, 0.8, 0.1, 0.95].map((f) => plano(l.ponto(s + sentido * d, f))));
    saida.push({ texto: textoCotaDecimal(z, lang), candidatos });
  }
  return saida;
}

interface Nivel {
  texto: string;
  candidatos: Vec2[];
}

const dentro = (q: Vec2, anel: readonly Vec2[]): boolean =>
  anel.reduce((n, a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    return a.y > q.y !== b.y > q.y && q.x < a.x + ((q.y - a.y) * (b.x - a.x)) / (b.y - a.y) ? !n : n;
  }, false);

function nivelEmLugarLivre(p: Pincel, candidatos: readonly Vec2[], texto: string, apoios: readonly Vec2[][]): void {
  const linhas = tracosDesenhados(p);
  const largura = p.m(2.4 + larguraTextoMm(texto, E.texto.notaMm));
  const altura = p.m(2.4 + E.texto.notaMm + 1);
  const livre = (q: Vec2): boolean => {
    const c = { x0: q.x - p.m(1.6), y0: q.y - p.m(0.3), x1: q.x + largura, y1: q.y + altura };
    return !linhas.some((s) => cruzaCaixa(s, c)) && !p.colideTexto(c, p.m(0.3)) && !apoios.some((a) => dentro(q, a));
  };
  const q = candidatos.find(livre) ?? candidatos[0]!;
  cotaDeNivel(p, q.x, q.y, texto);
}

/** Ponto do patamar mais longe das barras já desenhadas, para o círculo não cair sobre elas. */
function lugarLivre(p: Pincel, poly: readonly Vec2[], r: number, distribuicoes: readonly Segmento[]): Vec2 {
  const meio = { x: poly.reduce((s, v) => s + v.x, 0) / poly.length, y: poly.reduce((s, v) => s + v.y, 0) / poly.length };
  const barras = p.lista().strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => s.pts.slice(1).map((b, i) => [s.pts[i]!, b] as const));
  const folga = (c: Vec2): number =>
    Math.min(
      Infinity,
      ...[...barras, ...distribuicoes].map(([a, b]) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(c.x - a.x - dx * t, c.y - a.y - dy * t);
      }),
    );
  // Do meio para os cantos, em passos, só dentro do patamar.
  const candidatos = [meio, ...[0.5, 0.3, 0.7, 0.85].flatMap((t) => poly.flatMap((v, i) => {
    const w = poly[(i + 1) % poly.length]!;
    return [v, { x: (v.x + w.x) / 2, y: (v.y + w.y) / 2 }].map((q) => ({ x: meio.x + (q.x - meio.x) * t, y: meio.y + (q.y - meio.y) * t }));
  }))];
  return candidatos.find((c) => folga(c) > r + p.m(4)) ?? candidatos.find((c) => folga(c) > r + p.m(1)) ?? candidatos.sort((a, b) => folga(b) - folga(a))[0]!;
}

/** Letras dos cortes fora do desenho, nas duas pontas de cada lance, cada corte numa linha própria da largura. */
function marcasDeCorte(p: Pincel, lances: readonly LanceEscada[], plano: NoPlano, escada: readonly Vec2[], apoiosNoPlano: readonly Vec2[]): void {
  // Junto da escada e dos apoios, na linha do próprio lance (a caixa do desenho afastaria a letra num lance em viés).
  const cantos = [...escada, ...apoiosNoPlano.filter((q) => escada.some((e) => Math.hypot(q.x - e.x, q.y - e.y) < 1))];
  for (const l of lances) {
    const letra = String.fromCharCode(65 + (l.indice % 26));
    // Lances alinhados usam alturas diferentes da largura, para as letras não caírem no mesmo lugar.
    const f = 0.25 + 0.5 * (l.indice % 2);
    const meio = plano(l.ponto(l.L / 2, f));
    // Uma barra que sai da escada na linha da letra também conta: a letra fica além da ponta dela.
    const naLinha = p.lista().strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => s.pts).filter((q) => Math.abs((q.x - meio.x) * -l.eixo.y + (q.y - meio.y) * l.eixo.x) < p.m(5));
    const projecoes = [...cantos, ...naLinha].map((q) => (q.x - meio.x) * l.eixo.x + (q.y - meio.y) * l.eixo.y);
    const seta = { x: -l.eixo.y, y: l.eixo.x };
    for (const [d, sinal] of [[Math.min(...projecoes), -1], [Math.max(...projecoes), 1]] as const) {
      const fora = { x: l.eixo.x * sinal, y: l.eixo.y * sinal };
      const base = { x: meio.x + l.eixo.x * d + fora.x * p.m(8), y: meio.y + l.eixo.y * d + fora.y * p.m(8) };
      marcaCorteGen(p, base, fora, seta, letra);
    }
  }
}
