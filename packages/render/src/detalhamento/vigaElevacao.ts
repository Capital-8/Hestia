import type { Vec2 } from '@hestia/geom';
import { corDoPapel, ESTILO_DESENHO_DETALHAMENTO, textoCota, textoEspacamento, textoSecao, larguraTextoMm, textoTrecho } from './estilo.ts';
import { chamadaDaPosicao } from './chamadas.ts';
import { Pincel } from './pincel.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { Lang } from '../i18n.ts';
import type { AlcaDetalhe, DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga, LinhaBarra } from './vigaContexto.ts';
import { espacamentoNominalCm } from './vigaDados.ts';
import { posicionarRotulos } from './vigaRotulos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Espaço vertical de cada linha de barra (chamada + traço + cota), em mm de papel. */
const PASSO_LINHA_MM = 9;
const FOLGA_CORPO_MM = 14;
const FOLGA_COTAS_MM = 8.5;
const PROLONGAMENTO_PILAR_MM = 5;
/** Folga entre o texto do trecho/chamada e o eixo do apoio (mm de papel). */
const FOLGA_EIXO_MM = 1.5;

interface ApoioNaElevacao {
  s: number;
  w: number;
  nome: string;
  /** Pilar ou viga de apoio: a viga de apoio é desenhada sem o prolongamento acima e abaixo. */
  tipo: 'pilar' | 'viga';
  ponta: boolean;
  alturaM?: number;
  fundoM?: number;
}

/** Todos os apoios do desenho, do ponto A ao B: pontas com pilar, apoios intermediários. */
function apoiosDoDesenho(c: ContextoViga): ApoioNaElevacao[] {
  const out: ApoioNaElevacao[] = [];
  const copiar = (a: ContextoViga['apoios'][number], ponta: boolean): ApoioNaElevacao => ({
    s: a.s,
    w: a.larguraM,
    nome: a.nome,
    tipo: a.tipo ?? 'pilar',
    ponta,
    ...(a.alturaM !== undefined ? { alturaM: a.alturaM } : {}),
    ...(a.fundoM !== undefined ? { fundoM: a.fundoM } : {}),
  });
  for (const a of c.apoios) out.push(copiar(a, true));
  for (const a of c.intermediarios) out.push(copiar(a, false));
  return out.sort((x, y) => x.s - y.s);
}

/** Faces livres dos vãos: do lado direito do apoio i ao lado esquerdo do apoio i+1 (as pontas sem apoio usam a ponta da viga). */
function faceDoVao(c: ContextoViga, apoios: readonly ApoioNaElevacao[]): { a: number; b: number }[] {
  const L = c.q.L;
  const pontaA = apoios.find((x) => x.ponta && x.s === 0);
  const pontaB = apoios.find((x) => x.ponta && x.s !== 0);
  const cortes = [pontaA ? pontaA.w / 2 : 0, ...c.intermediarios.flatMap((i) => [i.s - i.larguraM / 2, i.s + i.larguraM / 2]), pontaB ? L - pontaB.w / 2 : L];
  const out: { a: number; b: number }[] = [];
  for (let i = 0; i + 1 < cortes.length; i += 2) out.push({ a: cortes[i]!, b: cortes[i + 1]! });
  return out;
}

function retangulo(x0: number, x1: number, y0: number, y1: number): Vec2[] {
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

function corpoEPilares(p: Pincel, c: ContextoViga): void {
  const { q } = c;
  const H = q.altura;
  const ext = p.m(PROLONGAMENTO_PILAR_MM);
  const apoios = apoiosDoDesenho(c);
  const tinta = p.paleta.concreto;
  p.preencher(retangulo(0, q.L, 0, H), tinta);
  // Viga vizinha alinhada: o trecho que recebe a barra prolongada além da ponta.
  for (const v of c.vizinhos) {
    const x0 = Math.min(v.deM, v.ateM);
    const x1 = Math.max(v.deM, v.ateM);
    p.preencher(retangulo(x0, x1, v.fundoM, v.fundoM + v.alturaM), tinta);
  }
  for (const a of apoios) {
    const w = a.w / 2;
    const x0 = a.s - w;
    const x1 = a.s + w;
    if (a.tipo === 'pilar') p.preencher(retangulo(x0, x1, -ext, H + ext), tinta);
    else p.preencher(retangulo(x0, x1, a.fundoM ?? 0, (a.fundoM ?? 0) + (a.alturaM ?? H)), tinta);
  }
  for (const v of faceDoVao(c, apoios)) {
    p.seg('contorno-concreto', { x: v.a, y: H }, { x: v.b, y: H });
    p.seg('contorno-concreto', { x: v.a, y: 0 }, { x: v.b, y: 0 });
  }
  // Contorno e linha de interrupção da viga vizinha (para no pilar, desenhado por cima).
  for (const v of c.vizinhos) {
    const x0 = Math.min(v.deM, v.ateM);
    const x1 = Math.max(v.deM, v.ateM);
    const y0 = v.fundoM;
    const y1 = v.fundoM + v.alturaM;
    const sAlvo = v.lado === 'inicio' ? 0 : q.L;
    const sup = apoios.find((a) => Math.abs(a.s - sAlvo) < 0.02);
    const face = sup ? (v.lado === 'inicio' ? sup.s - sup.w / 2 : sup.s + sup.w / 2) : sAlvo;
    if (v.lado === 'inicio') {
      const fim = Math.min(x1, face);
      p.seg('contorno-concreto', { x: x0, y: y1 }, { x: fim, y: y1 });
      p.seg('contorno-concreto', { x: x0, y: y0 }, { x: fim, y: y0 });
      p.rupturaV(x0, y0, y1);
    } else {
      const ini = Math.max(x0, face);
      p.seg('contorno-concreto', { x: ini, y: y1 }, { x: x1, y: y1 });
      p.seg('contorno-concreto', { x: ini, y: y0 }, { x: x1, y: y0 });
      p.rupturaV(x1, y0, y1);
    }
  }
  for (const a of apoios) {
    const w = a.w / 2;
    const x0 = a.s - w;
    const x1 = a.s + w;
    if (a.tipo === 'pilar') {
      const lados: number[] = a.ponta ? (a.s === 0 ? [x0] : [x1]) : [x0, x1];
      for (const xl of lados) p.seg('contorno-concreto', { x: xl, y: -ext }, { x: xl, y: H + ext });
      for (const xl of a.ponta ? (a.s === 0 ? [x1] : [x0]) : []) {
        p.seg('contorno-concreto', { x: xl, y: H }, { x: xl, y: H + ext });
        p.seg('contorno-concreto', { x: xl, y: 0 }, { x: xl, y: -ext });
      }
      p.ruptura(x0, x1, H + ext);
      p.ruptura(x0, x1, -ext);
    } else {
      // Apoio em viga: a seção real da viga que apoia, preenchida como o concreto e com contorno fino (não é pilar).
      const y0 = a.fundoM ?? 0;
      const y1 = y0 + (a.alturaM ?? H);
      p.linha('contorno-concreto', retangulo(x0, x1, y0, y1), { closed: true });
    }
  }
  if (!apoios.some((x) => x.ponta && x.s === 0)) p.seg('contorno-concreto', { x: 0, y: 0 }, { x: 0, y: H });
  if (!apoios.some((x) => x.ponta && x.s !== 0)) p.seg('contorno-concreto', { x: q.L, y: 0 }, { x: q.L, y: H });
}

function armaduraInterna(p: Pincel, c: ContextoViga): void {
  for (const b of c.barras) {
    const pe = b.barra.papel;
    if (pe === 'estribo' || pe === 'estriboVertical') continue;
    p.linha(pe === 'pele' ? 'barra-pele' : 'barra-interna', b.pts.map((q) => ({ x: q.s, y: q.h })));
  }
  for (const e of c.estribos) {
    for (const z of e.zonas) {
      for (const b of z.barras) {
        const s = b.pts.reduce((a, q) => a + q.s, 0) / b.pts.length;
        const hs = b.pts.map((q) => q.h);
        p.seg('estribo', { x: s, y: Math.min(...hs) }, { x: s, y: Math.max(...hs) });
      }
    }
  }
}

/** Centro do texto mais perto do meio da barra em que nenhum eixo de apoio o cruza; sem vão que o caiba, o próprio meio. */
export function centroForaDosEixos(xm: number, meia: number, s0: number, s1: number, eixos: readonly number[]): number {
  if (!eixos.some((s) => Math.abs(s - xm) < meia)) return xm;
  const marcos = [s0, ...eixos.filter((s) => s > s0 && s < s1).sort((a, b) => a - b), s1];
  let melhor = xm;
  let dist = Infinity;
  for (let i = 1; i < marcos.length; i++) {
    const de = marcos[i - 1]! + meia;
    const ate = marcos[i]! - meia;
    if (de > ate) continue;
    const x = Math.max(de, Math.min(ate, xm));
    if (Math.abs(x - xm) < dist) {
      melhor = x;
      dist = Math.abs(x - xm);
    }
  }
  return melhor;
}

/** Uma linha de barra fora do corpo da viga: traço grosso com as pernas, chamada, cota reta e cotas das pernas. */
function linhaDeBarra(p: Pincel, l: LinhaBarra, y: number, acima: boolean, lang: Lang, L: number, neg?: { s: number }, emendas: readonly LinhaBarra[] = [], eixos: readonly number[] = []): void {
  const dir = acima ? -1 : 1;
  const s0 = l.sMin;
  const s1 = l.sMax;
  const pts: Vec2[] = [];
  if (l.perna0 > 0) pts.push({ x: s0, y: y + dir * l.perna0 });
  pts.push({ x: s0, y }, { x: s1, y });
  if (l.perna1 > 0) pts.push({ x: s1, y: y + dir * l.perna1 });
  p.linha(neg ? 'barra-negativa' : 'barra', pts);
  const xm = (s0 + s1) / 2;
  // Trechos escritos = os do detalhe de dobramento (somam o C da chamada); nunca a medida projetada do desenho.
  const reto = l.cotas ? textoTrecho(l.cotas.reto, lang) : '';
  const chamada = l.face === 'pele' ? `${chamadaDaPosicao(l.posicao, lang, l.quantidade)} (${tx(lang, 'pele')})` : chamadaDaPosicao(l.posicao, lang, l.quantidade);
  const xLivre = (texto: string): number => centroForaDosEixos(xm, p.m(larguraTextoMm(texto, E.texto.corpoMm)) / 2 + p.m(FOLGA_EIXO_MM), s0, s1, eixos);
  if (acima) {
    p.textoSobre(xLivre(chamada), y, chamada, { center: true });
    p.textoSob(xLivre(reto), y, reto, { center: true });
  } else {
    p.textoSobre(xLivre(reto), y, reto, { center: true });
    p.textoSob(xLivre(chamada), y, chamada, { center: true });
  }
  const gap = p.m(1);
  const meio = (perna: number): number => y + (dir * perna) / 2 - p.m(E.texto.corpoMm * 0.37);
  if (l.perna0 > 0 && l.cotas?.perna0 !== undefined) {
    const t = textoTrecho(l.cotas.perna0, lang);
    p.texto({ x: s0 - gap - p.m(larguraTextoMm(t, E.texto.corpoMm)), y: meio(l.perna0) }, t);
  }
  if (l.perna1 > 0 && l.cotas?.perna1 !== undefined) p.texto({ x: s1 + gap, y: meio(l.perna1) }, textoTrecho(l.cotas.perna1, lang));
  // Barra que não chega ao eixo do apoio: cota da distância do eixo até a ponta, do lado do texto do trecho reto.
  const yd = y + (acima ? -p.m(5.2) : p.m(5.2));
  if (neg) {
    // Negativa sobre o apoio: cota do comprimento para cada lado do eixo do apoio.
    const yc = y + (acima ? -p.m(6.2) : p.m(6.2));
    if (neg.s - l.sMin > 0.01) p.cotaH(l.sMin, neg.s, yc, textoCota(neg.s - l.sMin), { abaixo: acima });
    if (l.sMax - neg.s > 0.01) p.cotaH(neg.s, l.sMax, yc, textoCota(l.sMax - neg.s), { abaixo: acima });
    return;
  }
  // A ponta que transpassa com a peça vizinha é cotada pelo transpasse, não pela distância ao eixo.
  const emendada = (s: number): boolean => emendas.some((o) => o !== l && saoEmendadas(l, o) && s > o.sMin + 0.01 && s < o.sMax - 0.01);
  if (l.sMin > 0.06 && l.sMin < L / 3 && !emendada(l.sMin)) p.cotaH(0, l.sMin, yd, textoCota(l.sMin), { abaixo: acima });
  if (L - l.sMax > 0.06 && L - l.sMax < L / 3 && !emendada(l.sMax)) p.cotaH(l.sMax, L, yd, textoCota(L - l.sMax), { abaixo: acima });
}

/** Duas linhas são peças da mesma barra dividida, com as pontas sobrepostas. */
function saoEmendadas(a: LinhaBarra, b: LinhaBarra): boolean {
  const marca = a.barraProj.barra.emenda;
  return marca !== undefined && marca === b.barraProj.barra.emenda && a.face === b.face && Math.min(a.sMax, b.sMax) - Math.max(a.sMin, b.sMin) > 0.01;
}

/** Peças de uma mesma barra em linhas vizinhas (da ponta A para a B), sem mexer na ordem das demais. */
function juntarEmendadas(linhas: readonly LinhaBarra[]): LinhaBarra[] {
  const out: LinhaBarra[] = [];
  const postas = new Set<LinhaBarra>();
  for (const l of linhas) {
    if (postas.has(l)) continue;
    const marca = l.barraProj.barra.emenda;
    const grupo = marca === undefined ? [l] : linhas.filter((o) => !postas.has(o) && o.face === l.face && o.barraProj.barra.emenda === marca).sort((a, b) => a.sMin - b.sMin);
    for (const o of grupo) {
      postas.add(o);
      out.push(o);
    }
  }
  return out;
}

/** Cota de cada transpasse entre duas linhas já desenhadas: limites do trecho sobreposto e o comprimento. */
function cotasDeEmenda(p: Pincel, linhas: readonly { l: LinhaBarra; y: number }[], lang: Lang, eixos: readonly number[]): void {
  for (let i = 0; i < linhas.length; i++) {
    const a = linhas[i]!;
    for (const b of linhas.slice(i + 1)) {
      if (!saoEmendadas(a.l, b.l)) continue;
      const de = Math.max(a.l.sMin, b.l.sMin);
      const ate = Math.min(a.l.sMax, b.l.sMax);
      const y = (a.y + b.y) / 2;
      for (const x of [de, ate]) p.seg('cota', { x, y: Math.min(a.y, b.y) - p.m(0.8) }, { x, y: Math.max(a.y, b.y) + p.m(0.8) });
      p.seg('cota', { x: de, y }, { x: ate, y });
      p.tique({ x: de, y });
      p.tique({ x: ate, y });
      // Ao lado do trecho sobreposto (no meio dele costuma passar o eixo de um apoio), do lado em que nenhum eixo cruza o texto.
      const rotulo = `${tx(lang, 'emenda')} ${textoCota(ate - de)}`;
      const w = p.m(larguraTextoMm(rotulo, E.texto.notaMm));
      const direita = ate + p.m(1.5);
      const cruza = (x: number): boolean => eixos.some((s) => s > x - p.m(0.5) && s < x + w + p.m(0.5));
      const x = cruza(direita) && !cruza(de - p.m(1.5) - w) ? de - p.m(1.5) - w : direita;
      p.texto({ x, y: y - p.m(E.texto.notaMm * 0.37) }, rotulo, { fontMm: E.texto.notaMm });
    }
  }
}

function marcaDeCorte(p: Pincel, c: ContextoViga, id: string, s: number, y: number, para: 1 | -1): void {
  const L5 = p.m(E.simbolo.marcaCorteMm) * para;
  const topo = y + L5;
  p.seg('simbolo-corte', { x: s, y }, { x: s, y: topo });
  p.seg('simbolo-corte', { x: s, y: topo }, { x: s + p.m(3.2), y: topo });
  p.seta({ x: s + p.m(4.6), y: topo }, { x: 1, y: 0 }, 'simbolo-corte');
  p.texto({ x: s + p.m(6.2), y: topo - p.m(E.texto.corpoMm * 0.37) }, id);
  void c;
}

/** A linha é uma das negativas lançadas sobre apoio? Devolve a posição do eixo do apoio. */
function negativaDaLinha(c: ContextoViga, l: LinhaBarra): { s: number } | undefined {
  if (l.face !== 'sup') return undefined;
  for (const n of c.negativas) {
    const ini = Math.max(0, n.negativa.s - n.negativa.esquerdaM);
    const fim = Math.min(c.q.L, n.negativa.s + n.negativa.direitaM);
    if (Math.abs(l.sMin - ini) < 0.06 && Math.abs(l.sMax - fim) < 0.06 && l.posicao.bitolaMm === n.negativa.bitolaMm) return { s: n.apoio?.s ?? n.negativa.s };
  }
  return undefined;
}

/** Chaves das posições que são negativas (cor própria também na tabela e no dobramento). */
export const chavesNegativas = (c: ContextoViga): ReadonlySet<string> => new Set(c.linhas.filter((l) => negativaDaLinha(c, l)).map((l) => l.posicao.chave));

/** Elevação longitudinal da viga: corpo e pilares, barras e estribos nos lugares reais, chamadas e cotas. */
export function desenharElevacao(c: ContextoViga): DesenhoDetalhe {
  const p = new Pincel(c.escalaElevacao, c.perfil);
  const { q } = c;
  const H = q.altura;
  const ext = p.m(PROLONGAMENTO_PILAR_MM);
  corpoEPilares(p, c);
  armaduraInterna(p, c);

  // Cotas sob a viga: largura de cada apoio, vão livre com a seção, nome do vão e as faixas de estribo.
  const y1 = -ext - p.m(FOLGA_COTAS_MM);
  const apoios = apoiosDoDesenho(c);
  for (const a of apoios) if (a.nome && a.w > 0) p.cotaH(a.s - a.w / 2, a.s + a.w / 2, y1, textoCota(a.w));
  // Cota de quanto a barra prolongada entra na viga vizinha, depois da face do pilar.
  for (const v of c.vizinhos) {
    const sAlvo = v.lado === 'inicio' ? 0 : q.L;
    const apoio = apoios.find((a) => Math.abs(a.s - sAlvo) < 0.02);
    if (!apoio) continue;
    if (v.lado === 'inicio') {
      const face = apoio.s - apoio.w / 2;
      const ponta = Math.min(...c.linhas.map((l) => l.sMin));
      if (face - ponta > 0.01) p.cotaH(ponta, face, y1, textoCota(face - ponta));
    } else {
      const face = apoio.s + apoio.w / 2;
      const ponta = Math.max(...c.linhas.map((l) => l.sMax));
      if (ponta - face > 0.01) p.cotaH(face, ponta, y1, textoCota(ponta - face));
    }
  }
  const vaosLivres = faceDoVao(c, apoios);
  vaosLivres.forEach((v, i) => {
    p.cotaH(v.a, v.b, y1, textoCota(v.b - v.a));
    p.textoSob((v.a + v.b) / 2, y1, textoSecao(c.tipo.width, c.tipo.depth), { center: true });
    if (c.vaos.length > 1) p.textoSob((v.a + v.b) / 2, y1 - p.m(E.texto.corpoMm * 1.15), c.vaos[i]?.nome ?? '', { center: true, fontMm: E.texto.notaMm });
  });
  // Faixas de estribo: as zonas de todas as posições na mesma linha quando não se sobrepõem.
  const rotulos: { a: number; b: number; texto: string; n: number }[] = [];
  const nomeFaixa = (n: number, num: number, esp: number | undefined): string => `${n} N${num}${esp !== undefined ? ` c/${textoEspacamento(esp, c.lang)}` : ''}`;
  for (const e of c.estribos) {
    for (const z of e.zonas) {
      const esp = espacamentoNominalCm(z, e.posicao.espacamentoCm);
      if (c.vaos.length <= 1) {
        rotulos.push({ a: z.sIni, b: z.sFim, n: z.n, texto: nomeFaixa(z.n, e.posicao.numero, esp) });
        continue;
      }
      // Com apoios intermediários cada vão tem a sua faixa. Estribos dentro da largura de um apoio entram na faixa do vão
      // mais próximo: a soma das faixas é sempre o total da posição.
      const ss = z.barras.map((b) => b.pts.reduce((a, q) => a + q.s, 0) / Math.max(1, b.pts.length)).sort((x, y) => x - y);
      const porVao: number[][] = vaosLivres.map(() => []);
      for (const s of ss) {
        let melhor = 0;
        const dist = (v: { a: number; b: number }): number => (s < v.a ? v.a - s : s > v.b ? s - v.b : 0);
        vaosLivres.forEach((v, i) => {
          if (dist(v) < dist(vaosLivres[melhor]!)) melhor = i;
        });
        porVao[melhor]?.push(s);
      }
      for (const dentro of porVao) {
        if (dentro.length === 0) continue;
        rotulos.push({ a: dentro[0]!, b: dentro[dentro.length - 1]!, n: dentro.length, texto: nomeFaixa(dentro.length, e.posicao.numero, esp) });
      }
    }
  }
  rotulos.sort((x, y) => x.a - y.a);
  const linhasFaixa: number[] = [];
  const yIniFaixa = y1 - p.m(c.vaos.length > 1 ? 13 : 9.5);
  let yFaixa = yIniFaixa;
  for (const r of rotulos) {
    const meio = (r.a + r.b) / 2;
    const larg = p.m(larguraTextoMm(r.texto, E.texto.corpoMm));
    const x0 = Math.min(r.a, meio - larg / 2);
    const x1 = Math.max(r.b, meio + larg / 2);
    let linha = linhasFaixa.findIndex((fim) => fim < x0 - p.m(1));
    if (linha < 0) {
      linhasFaixa.push(x1);
      linha = linhasFaixa.length - 1;
    } else linhasFaixa[linha] = x1;
    const y = yIniFaixa - linha * p.m(9.5);
    if (r.n > 1) p.cotaH(r.a, r.b, y, textoCota(r.b - r.a));
    else p.tique({ x: r.a, y });
    p.textoSob(meio, y, r.texto, { center: true });
    yFaixa = Math.min(yFaixa, y - p.m(9.5));
  }
  if (rotulos.length === 0) yFaixa = yIniFaixa;

  // Linhas de barra: pele e superiores acima; inferiores abaixo (as mais compridas ficam mais longe da viga).
  const sup = c.linhas.filter((l) => l.face !== 'inf').sort((a, b) => (a.face === 'pele' ? -1 : 0) - (b.face === 'pele' ? -1 : 0) || a.retoM - b.retoM);
  const inf = c.linhas.filter((l) => l.face === 'inf').sort((a, b) => a.retoM - b.retoM);
  const apoiosS = [...c.apoios, ...c.intermediarios].map((a) => a.s);
  const postas: { l: LinhaBarra; y: number }[] = [];
  let yTopo = H + p.m(FOLGA_CORPO_MM) - p.m(1);
  const negDaLinha = (l: LinhaBarra): { s: number } | undefined => negativaDaLinha(c, l);
  const alcas: AlcaDetalhe[] = [];
  for (const l of juntarEmendadas(sup)) {
    const neg = negDaLinha(l);
    linhaDeBarra(p, l, yTopo, true, c.lang, q.L, neg, sup, apoiosS);
    postas.push({ l, y: yTopo });
    const conf = neg ? c.negativas.find((n) => (n.apoio?.s ?? n.negativa.s) === neg.s) : undefined;
    if (conf) {
      const ini = conf.negativa.s - conf.negativa.esquerdaM;
      const fim = conf.negativa.s + conf.negativa.direitaM;
      const apoioId = conf.negativa.apoioId ?? null;
      if (ini > 0.001) alcas.push({ x: l.sMin, y: yTopo, acao: { tipo: 'negativa', apoioId, s: conf.negativa.s, lado: 'esq', comprimentoM: conf.negativa.esquerdaM } });
      if (fim < q.L - 0.001) alcas.push({ x: l.sMax, y: yTopo, acao: { tipo: 'negativa', apoioId, s: conf.negativa.s, lado: 'dir', comprimentoM: conf.negativa.direitaM } });
    }
    yTopo += p.m(PASSO_LINHA_MM + (neg ? 6 : 0));
  }
  let yBase = yFaixa + p.m(1.5) - p.m(PASSO_LINHA_MM) * 0 - p.m(6);
  for (const l of juntarEmendadas(inf)) {
    linhaDeBarra(p, l, yBase, false, c.lang, q.L, undefined, inf, apoiosS);
    postas.push({ l, y: yBase });
    yBase -= p.m(PASSO_LINHA_MM);
  }
  cotasDeEmenda(p, postas, c.lang, apoiosS);
  // Marcas de corte (seta + letra) acima e abaixo da viga.
  for (const cr of c.cortes) {
    marcaDeCorte(p, c, cr.id, cr.s, H + p.m(1), 1);
    marcaDeCorte(p, c, cr.id, cr.s, -p.m(1) - (c.apoios.length > 0 ? 0 : 0), -1);
  }

  // Eixos de apoio em traço-ponto, de ponta a ponta do desenho.
  const cx = p.caixa();
  const eixos = c.apoios.length + c.intermediarios.length > 0 ? [...c.apoios, ...c.intermediarios].map((a) => a.s) : [0, q.L];
  for (const s of eixos) p.tracoPonto({ x: s, y: cx.maxY + p.m(2) }, { x: s, y: cx.minY - p.m(2) });

  // Legenda das famílias (positiva, negativa, estribo) abaixo do desenho, à esquerda. A cor de cada família é a que o
  // desenho usa (paleta ou pena escolhida pelo usuário): quando positiva e negativa ficam da mesma cor, uma linha só.
  {
    const cbL = p.caixa();
    const corDe = (papel: 'barra' | 'barra-negativa'): string => c.coresTraco?.[papel] ?? corDoPapel(p.paleta, papel);
    const temNeg = c.linhas.some((l) => l.face === 'sup' && negativaDaLinha(c, l) !== undefined);
    const temPos = c.linhas.some((l) => (l.face === 'sup' && negativaDaLinha(c, l) === undefined) || l.face === 'inf');
    const itens: { papel: 'barra' | 'barra-negativa' | 'estribo'; nome: string }[] = [];
    if (temPos && temNeg && corDe('barra') !== corDe('barra-negativa')) {
      itens.push({ papel: 'barra', nome: tx(c.lang, 'famPositiva') });
      itens.push({ papel: 'barra-negativa', nome: tx(c.lang, 'famNegativa') });
    } else if (temPos || temNeg) {
      itens.push({ papel: temPos ? 'barra' : 'barra-negativa', nome: tx(c.lang, 'famLongitudinal') });
    }
    itens.push({ papel: 'estribo', nome: tx(c.lang, 'famEstribo') });
    p.legenda(cbL.minX, cbL.minY - p.m(3), itens);
  }
  posicionarRotulos(p, c, apoios);
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(3) + p.m(E.texto.tituloMm + 9) }, c.tituloMarca, textoEscalaImpresso(c.lang, c.escalaElevacao), { elemento: true });
  p.texto({ x: cb.minX, y: cb.minY - p.m(4) }, tx(c.lang, 'cotasCm'), { fontMm: E.texto.notaMm });
  return {
    id: 'elevacao',
    tipo: 'elevacao',
    titulo: c.tituloMarca,
    escala: c.escalaElevacao,
    textoEscala: textoEscalaImpresso(c.lang, c.escalaElevacao),
    lista: p.lista(),
    caixa: p.caixa(),
    ...(alcas.length > 0 ? { alcas } : {}),
  };
}
