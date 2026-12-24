import { barrasDoElemento, cosSenDirecao, gerarArmaduraEstrutural, isBeam, isColumn, isSlab, levelElevation, type Beam, type Project, type Slab } from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import { chaveOpcoes, comCache } from './cacheDetalhe.ts';
import { chamadaDaPosicao, corDaMalha } from './chamadas.ts';
import { extensao, type BarraLocal, type GrupoBarras } from './baseElemento.ts';
import { blocoDe, comporBlocosEmLinhas } from './compor.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoCota, textoCotaMm, textoTrecho } from './estilo.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import { montarContextoLaje, type ContextoLaje } from './laje.ts';
import { pontoDentroDaLaje, rotuloDoVao, centroDaLaje } from './lajePano.ts';
import { Pincel } from './pincel.ts';
import { direcaoDoGrupo, malhasPorDirecao } from './sapataContexto.ts';
import { textoEscalaImpresso, tx } from './textos.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
import { opcoesComEscalasDoProjeto } from './escalasDetalhamento.ts';
import { marcaDaPeca } from './iguais.ts';
import { apoiosDasLajes, desenharPecasDeApoio, rotularApoios, type ApoioLaje } from './lajeApoios.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Trecho de uma posição: as barras de mesmo comprimento que se sucedem lado a lado (uma faixa da laje). */
interface Trecho {
  grupo: GrupoBarras;
  barras: BarraLocal[];
  dir: 'u' | 'v';
}

const cruzDe = (dir: 'u' | 'v'): 'u' | 'v' => (dir === 'u' ? 'v' : 'u');

/** Divide as barras de um grupo em faixas contínuas: mesmo começo e fim ao longo da barra e sem vão maior que o espaçamento. */
function faixasDoGrupo(g: GrupoBarras): Trecho[] {
  const dir = direcaoDoGrupo(g);
  const cruz = cruzDe(dir);
  const porExtensao = new Map<string, BarraLocal[]>();
  for (const b of g.barras) {
    const e = extensao(b, dir);
    const k = `${Math.round(e.min * 10)}|${Math.round(e.max * 10)}`;
    const l = porExtensao.get(k);
    if (l) l.push(b);
    else porExtensao.set(k, [b]);
  }
  const passo = (g.posicao.espacamentoCm ?? 20) / 100;
  const out: Trecho[] = [];
  for (const lista of porExtensao.values()) {
    const ord = [...lista].sort((a, b) => extensao(a, cruz).min - extensao(b, cruz).min);
    let atual: BarraLocal[] = [];
    for (const b of ord) {
      const ant = atual[atual.length - 1];
      if (ant && extensao(b, cruz).min - extensao(ant, cruz).min > passo * 1.6) {
        out.push({ grupo: g, barras: atual, dir });
        atual = [];
      }
      atual.push(b);
    }
    if (atual.length) out.push({ grupo: g, barras: atual, dir });
  }
  return out;
}

/** Retângulo no quadro girado `giro` graus em torno da origem do projeto (0 ou ausente: nos eixos do projeto). */
interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  giro?: number;
}

/** Leva um ponto do quadro girado para o projeto. */
const doQuadro = (giro: number, q: Vec2): Vec2 => {
  if (giro === 0) return q;
  const { cos, sen } = cosSenDirecao(giro);
  return { x: q.x * cos - q.y * sen, y: q.x * sen + q.y * cos };
};

/** Envolvente da caixa `c` no quadro girado `giro`. */
function noQuadro(c: Caixa, giro: number): Caixa {
  const cantos = [{ x: c.x0, y: c.y0 }, { x: c.x1, y: c.y0 }, { x: c.x1, y: c.y1 }, { x: c.x0, y: c.y1 }].map((q) => doQuadro((c.giro ?? 0) - giro, q));
  const xs = cantos.map((q) => q.x);
  const ys = cantos.map((q) => q.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), giro };
}

const cruzaNoMesmo = (a: Caixa, b: Caixa): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/** Os retângulos se cruzam? Em quadros diferentes, só quando nenhum eixo de nenhum dos dois os separa. */
const cruza = (a: Caixa, b: Caixa): boolean => {
  const [ga, gb] = [a.giro ?? 0, b.giro ?? 0];
  return ga === gb ? cruzaNoMesmo(a, b) : cruzaNoMesmo(a, noQuadro(b, ga)) && cruzaNoMesmo(noQuadro(a, gb), b);
};

interface LajeDoNivel {
  c: ContextoLaje;
  /** Deslocamento do quadro local da laje para o quadro do projeto girado `c.giro`. */
  origem: Vec2;
}

const marcaDe = (project: Project, e: Parameters<typeof marcaDaPeca>[0]): string => marcaDaPeca(e, project);

const ehSuperior = (b: BarraLocal): boolean => b.barra.face === 'superior' || (b.barra.face !== 'inferior' && b.pts.reduce((a, q) => a + q.z, 0) / b.pts.length > 0.06);

/** Quanto a barra `a0..a1` sobrepõe uma já posta, quando é emenda (sobreposição curta nas pontas, não barras paralelas). */
function sobreposicao(o: { a0: number; a1: number }, a0: number, a1: number): number {
  const s = Math.min(a1, o.a1) - Math.max(a0, o.a0);
  return s > 0.05 && s < 1.6 && (a0 > o.a0 + 1) === (a1 > o.a1 + 1) && Math.abs(a0 - o.a0) > 1 ? s : 0;
}

/** Quanto além das lajes uma viga ainda aparece na planta. */
const FOLGA_VIGAS_M = 0.6;

/** Planta de uma face com todas as lajes do nível: uma barra representativa por faixa, cotada, com a faixa que ela cobre. */
function desenharFace(project: Project, lajes: readonly LajeDoNivel[], apoios: readonly ApoioLaje[], face: 'inf' | 'sup', nomeNivel: string, base: Vec2, lang: ContextoLaje['base']['lang'], perfil: ContextoLaje['base']['perfil'], escala: number): DesenhoDetalhe | null {
  const trechos = lajes.map((l) => ({
    l,
    faixas: malhasPorDirecao(l.c.base.grupos)
      .filter((g) => ehSuperior(g.barras[0]!) === (face === 'sup'))
      .flatMap(faixasDoGrupo),
  }));
  if (trechos.every((t) => t.faixas.length === 0)) return null;
  const p = new Pincel(escala, perfil);
  const loc = (q: Vec2): Vec2 => ({ x: q.x - base.x, y: q.y - base.y });
  // Só o que encosta nas lajes desta folha: peça longe delas não informa nada e toma o papel. O que sai da janela
  // é recortado com linha de ruptura, nunca cortado em silêncio.
  const cantos = lajes.flatMap((l) => l.c.slab.boundary.map(loc));
  const janela: Caixa = { x0: Math.min(...cantos.map((q) => q.x)) - FOLGA_VIGAS_M, x1: Math.max(...cantos.map((q) => q.x)) + FOLGA_VIGAS_M, y0: Math.min(...cantos.map((q) => q.y)) - FOLGA_VIGAS_M, y1: Math.max(...cantos.map((q) => q.y)) + FOLGA_VIGAS_M };
  const pecasDesenhadas = desenharPecasDeApoio(p, apoios, loc, janela);
  for (const l of lajes) {
    p.linha('contorno-concreto', l.c.slab.boundary.map(loc), { closed: true });
    for (const furo of l.c.slab.holes ?? []) {
      p.linha('contorno-concreto', furo.map(loc), { closed: true });
      const local = furo.map((q) => l.c.local(q));
      const texto = rotuloDoVao(project, l.c, local, lang);
      const q = loc(furo.reduce((a, z) => ({ x: a.x + z.x / furo.length, y: a.y + z.y / furo.length }), { x: 0, y: 0 }));
      p.texto({ x: q.x, y: q.y - p.m(E.texto.notaMm * 0.3) }, texto, { center: true, fontMm: E.texto.notaMm });
    }
  }

  const ocupadas: Caixa[] = [];
  const livre = (c: Caixa): boolean => !ocupadas.some((o) => cruza(c, o));
  /** Barras representativas já postas (quadro da planta): para os rótulos desviarem e para achar as emendas. */
  const postas: { giro: number; dir: 'u' | 'v'; a0: number; a1: number; k: number; k0: number; k1: number; bitola: number; laje: Slab }[] = [];

  const noGiro = (giro: number) => (dir: 'u' | 'v', ao: number, cr: number): Vec2 => loc(doQuadro(giro, dir === 'u' ? { x: ao, y: cr } : { x: cr, y: ao }));
  /** Linhas já desenhadas (barras e faixas cobertas), como caixas sem espessura: nenhum texto deve ficar sobre elas. */
  const linhas: Caixa[] = [];
  const linha = (giro: number, dir: 'u' | 'v', de: number, ate: number, cr: number): Caixa =>
    dir === 'u' ? { x0: de, x1: ate, y0: cr, y1: cr, giro } : { x0: cr, x1: cr, y0: de, y1: ate, giro };
  /** Texto deitado na direção da barra, `acima` metros para fora dela; na laje girada acompanha o giro. */
  const aoLongo = (giro: number, q: Vec2, desvioM: number, texto: string, fontMm?: number): void => {
    if (giro === 0) {
      p.texto({ x: q.x, y: q.y + desvioM }, texto, { center: true, ...(fontMm ? { fontMm } : {}) });
      return;
    }
    const { cos, sen } = cosSenDirecao(giro);
    const d = desvioM + p.m((fontMm ?? E.texto.corpoMm) * 0.37);
    p.textoGirado({ x: q.x - sen * d, y: q.y + cos * d }, giro, texto, fontMm ? { fontMm } : {});
  };
  /** Texto atravessado (lê de baixo para cima), `desvioM` metros ao lado do ponto. */
  const atravessado = (giro: number, q: Vec2, desvioM: number, texto: string, fontMm?: number): void => {
    const { cos, sen } = cosSenDirecao(giro);
    if (giro === 0) p.textoVertical(q.x + desvioM, q.y, texto, fontMm ? { fontMm } : {});
    else p.textoGirado({ x: q.x + cos * desvioM, y: q.y + sen * desvioM }, 90 + giro, texto, fontMm ? { fontMm } : {});
  };
  /** Posição ao longo da faixa coberta onde passa a linha da largura. */
  const aoDaFaixa = (dir: 'u' | 'v', a0: number, a1: number): number => a0 + (a1 - a0) * (dir === 'u' ? 0.12 : 0.88);

  // 1a passada: a barra representativa de cada faixa, o transpasse e a linha da largura. Só depois de todas as linhas
  // postas os textos escolhem lugar.
  const faixasPostas = trechos.flatMap(({ l, faixas }) =>
    faixas.map((t) => {
      const giro = l.c.giro;
      const P = noGiro(giro);
      const cruz = cruzDe(t.dir);
      const ks = t.barras.map((b) => extensao(b, cruz).min).sort((a, b) => a - b);
      const eixoBarra = t.dir === 'u' ? l.origem.x : l.origem.y;
      const eixoCruz = t.dir === 'u' ? l.origem.y : l.origem.x;
      const e = extensao(t.barras[0]!, t.dir);
      const a0 = e.min + eixoBarra;
      const a1 = e.max + eixoBarra;
      const k0 = ks[0]! + eixoCruz;
      const k1 = ks[ks.length - 1]! + eixoCruz;
      // Barra que emenda numa já posta: representada logo ao lado dela, para o transpasse aparecer e ser cotado.
      const bitola = t.grupo.posicao.bitolaMm;
      const emendada = postas.find((o) => o.dir === t.dir && o.laje === l.c.slab && o.bitola === bitola && o.k0 < k1 + 0.05 && o.k1 > k0 - 0.05 && sobreposicao(o, a0, a1) > 0);
      // Barra representativa dentro da faixa: longe das paralelas já postas, para os textos das duas caberem.
      const meio = t.dir === 'u' ? 0.42 : 0.58;
      const candidatas = [meio, 0.5, 0.3, 0.7, 0.18, 0.82, 0.06, 0.94].map((f) => ks[Math.round(f * (ks.length - 1))]! + eixoCruz);
      const afastada = (k: number): boolean => !postas.some((o) => o.giro === giro && o.dir === t.dir && Math.abs(o.k - k) < p.m(7) && o.a0 < a1 && o.a1 > a0);
      const k = emendada ? Math.min(k1, Math.max(k0, emendada.k + p.m(2.4))) : (candidatas.find(afastada) ?? candidatas[0]!);
      const barraRep = t.barras[0]!;
      const cotas = cotasComPernas(formaDaPosicao(barraRep.barra, t.grupo.posicao.comprimentoUnitarioCm));
      const papel = corDaMalha(t.grupo);
      p.linha(papel, [P(t.dir, a0, k), P(t.dir, a1, k)]);
      // Dobra nas pontas, rebatida no plano (só a marca da perna; o valor está no texto). A ponta é a do caminho
      // 3D da barra: `inicio` fica no primeiro ponto e `fim` no último, independentemente do sentido dos eixos.
      const eixo = extensao(barraRep, t.dir);
      const coordIni = barraRep.pts[0]?.[t.dir] ?? eixo.min;
      const coordFim = barraRep.pts[barraRep.pts.length - 1]?.[t.dir] ?? eixo.max;
      const inicioEmA0 = Math.abs(coordIni - eixo.min) <= Math.abs(coordIni - eixo.max);
      const fimEmA0 = Math.abs(coordFim - eixo.min) < Math.abs(coordFim - eixo.max);
      if (cotas?.inicio !== undefined) {
        const ao = inicioEmA0 ? a0 : a1;
        p.linha(papel, [P(t.dir, ao, k), P(t.dir, ao, k - p.m(2))]);
      }
      if (cotas?.fim !== undefined) {
        const ao = fimEmA0 ? a0 : a1;
        p.linha(papel, [P(t.dir, ao, k), P(t.dir, ao, k - p.m(2))]);
      }
      const propria = linha(giro, t.dir, a0, a1, k);
      linhas.push(propria);
      // Transpasse com a barra em que emenda: os limites do trecho sobreposto e o comprimento.
      if (emendada) {
        const de = Math.max(a0, emendada.a0);
        const ate = Math.min(a1, emendada.a1);
        const alto = Math.max(k, emendada.k) + p.m(1.4);
        p.linha('cota', [P(t.dir, de, alto), P(t.dir, ate, alto)]);
        for (const x of [de, ate]) {
          p.linha('cota', [P(t.dir, x, Math.min(k, emendada.k) - p.m(0.8)), P(t.dir, x, alto + p.m(0.8))]);
          p.tique(P(t.dir, x, alto));
        }
        const rotulo = `${tx(lang, 'emenda')} ${textoCota(ate - de)}`;
        const meia = p.m(larguraTextoMm(rotulo, E.texto.notaMm)) / 2;
        const alt = p.m(E.texto.notaMm + 1);
        const centro = (de + ate) / 2;
        if (t.dir === 'u') {
          const c = P(t.dir, centro, alto);
          aoLongo(giro, c, p.m(0.7), rotulo, E.texto.notaMm);
          ocupadas.push({ x0: centro - meia, x1: centro + meia, y0: alto, y1: alto + alt, giro });
        } else {
          const c = P(t.dir, centro, alto);
          atravessado(giro, c, p.m(E.texto.notaMm * 0.8 + 0.4), rotulo, E.texto.notaMm);
          ocupadas.push({ x0: alto, x1: alto + alt + p.m(0.6), y0: centro - meia, y1: centro + meia, giro });
        }
      }
      postas.push({ giro, dir: t.dir, a0, a1, k, k0, k1, bitola, laje: l.c.slab });
      // Faixa coberta pela posição: linha fina atravessada, com os limites e o ponto na barra representada.
      if (ks.length > 1) {
        const ao = aoDaFaixa(t.dir, a0, a1);
        p.linha('cota', [P(t.dir, ao, k0), P(t.dir, ao, k1)]);
        p.tique(P(t.dir, ao, k0));
        p.tique(P(t.dir, ao, k1));
        p.ponto(P(t.dir, ao, k), 0, p.paleta.cota);
        linhas.push(linha(giro, cruzDe(t.dir), k0, k1, ao));
      }
      return { l, t, ks, a0, a1, k, k0, k1, cotas, propria };
    }),
  );

  // As cotas totais da planta (postas no fim, à esquerda e abaixo) também ocupam lugar: nenhum rótulo de barra vai até elas.
  const todosNoProjeto = lajes.flatMap((l) => l.c.slab.boundary);
  const oeste = Math.min(...todosNoProjeto.map((q) => q.x)) - p.m(7);
  const sul = Math.min(...todosNoProjeto.map((q) => q.y)) - p.m(7);
  ocupadas.push({ x0: oeste - p.m(60), x1: oeste, y0: sul - p.m(30), y1: Math.max(...todosNoProjeto.map((q) => q.y)) });
  ocupadas.push({ x0: oeste, x1: Math.max(...todosNoProjeto.map((q) => q.x)), y0: sul - p.m(30), y1: sul });

  // 2a passada: chamada e comprimentos de cada barra no ponto dela em que nenhuma outra linha passa por baixo.
  const passos = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8, 0.15, 0.85, 0.1, 0.9, 0.05, 0.95];
  for (const { l, t, ks, a0, a1, k, k0, k1, cotas, propria } of faixasPostas) {
    const giro = l.c.giro;
    const P = noGiro(giro);
    const txt = chamadaDaPosicao(t.grupo.posicao, lang, t.barras.length);
    const somaTrechos = cotas
      ? [cotas.inicio, cotas.principal, cotas.fim].filter((v): v is number => v !== undefined).map((v) => textoTrecho(v, lang)).join(' + ')
      : '';
    // A numeração é a de cada laje (a das tabelas dela): com mais de uma laje na planta, o trecho diz de qual é.
    const trechoTxt = lajes.length > 1 ? [somaTrechos, marcaDe(project, l.c.slab)].filter(Boolean).join('  ·  ') : somaTrechos;
    const larg = p.m(Math.max(larguraTextoMm(txt, E.texto.corpoMm), larguraTextoMm(trechoTxt, E.texto.notaMm)));
    let escolhido: { s: number; caixa: Caixa; cruzadas: number } | null = null;
    // Barra curta ou toda atravessada: o texto pode sair pela ponta dela, na mesma linha.
    const fora = larg / 2 + p.m(1.2);
    for (const s of [...passos.map((g) => a0 + (a1 - a0) * g), a1 + fora, a0 - fora]) {
      const caixa: Caixa =
        t.dir === 'u'
          ? { x0: s - larg / 2, x1: s + larg / 2, y0: k - p.m(E.texto.notaMm + 1.4), y1: k + p.m(E.texto.corpoMm + 1), giro }
          : { x0: k - p.m(E.texto.corpoMm + 1), x1: k + p.m(E.texto.notaMm + 1.4), y0: s - larg / 2, y1: s + larg / 2, giro };
      // Texto sobre texto é o pior; depois, o menor número de linhas por baixo.
      const cruzadas = (livre(caixa) ? 0 : 1000) + linhas.reduce((n, o) => n + (o !== propria && cruza(caixa, o) ? 1 : 0), 0);
      if (!escolhido || cruzadas < escolhido.cruzadas) escolhido = { s, caixa, cruzadas };
      if (cruzadas === 0) break;
    }
    const { s, caixa } = escolhido!;
    ocupadas.push(caixa);
    const q = P(t.dir, s, k);
    if (t.dir === 'u') {
      aoLongo(giro, q, p.m(0.9), txt);
      if (trechoTxt) aoLongo(giro, q, -p.m(E.texto.notaMm + 0.4), trechoTxt, E.texto.notaMm);
    } else {
      atravessado(giro, q, -p.m(E.texto.corpoMm * 0.6 + 0.6), txt);
      if (trechoTxt) atravessado(giro, q, p.m(E.texto.notaMm * 0.6 + 0.6), trechoTxt, E.texto.notaMm);
    }
    // Largura da faixa coberta, ao lado da linha dela.
    if (ks.length > 1) {
      const ao = aoDaFaixa(t.dir, a0, a1);
      const largura = textoCota(k1 - k0);
      const meia = p.m(larguraTextoMm(largura, E.texto.notaMm)) / 2;
      const alt = p.m(E.texto.notaMm + 0.6);
      let melhor: { c: number; caixa: Caixa; cruzadas: number } | null = null;
      // Por último, além das pontas da linha (faixa estreita demais para o número ficar entre os limites).
      for (const f of [0.28, 0.72, 0.5, 0.12, 0.88, 0.2, 0.8, 0.4, 0.6, 1.8, -0.8]) {
        const c = k0 + (k1 - k0) * f;
        const alvo: Caixa = t.dir === 'u' ? { x0: ao - alt, x1: ao, y0: c - meia, y1: c + meia, giro } : { x0: c - meia, x1: c + meia, y0: ao, y1: ao + alt, giro };
        if (Math.abs(c - k) < p.m(3)) continue;
        // Com 1 mm de respiro: encostado num rótulo vizinho, os dois se leem como um só.
        const folga = p.m(1);
        const inflado: Caixa = { ...alvo, x0: alvo.x0 - folga, x1: alvo.x1 + folga, y0: alvo.y0 - folga, y1: alvo.y1 + folga };
        const cruzadas = (livre(inflado) ? 0 : 1000) + linhas.reduce((n, o) => n + (cruza(alvo, o) ? 1 : 0), 0);
        if (!melhor || cruzadas < melhor.cruzadas) melhor = { c, caixa: alvo, cruzadas };
        if (cruzadas === 0) break;
      }
      // Sem lugar livre de texto, a largura fica sem rótulo (a linha e os limites continuam).
      if (melhor && melhor.cruzadas < 1000) {
        ocupadas.push(melhor.caixa);
        const q2 = P(t.dir, ao, melhor.c);
        if (t.dir === 'u') atravessado(giro, q2, -p.m(E.texto.notaMm * 0.6), largura, E.texto.notaMm);
        else aoLongo(giro, q2, p.m(0.7), largura, E.texto.notaMm);
      }
    }
  }

  // Marca e espessura de cada laje num ponto sem barra, apoio nem texto.
  const caixasDasVigas: Caixa[] = pecasDesenhadas.map((q) => q.caixa);
  for (const l of lajes) {
    const xs = l.c.slab.boundary.map((q) => q.x);
    const ys = l.c.slab.boundary.map((q) => q.y);
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const meiaL = p.m(6);
    const acima = p.m(E.texto.corpoMm + 0.6);
    const abaixo = p.m(E.texto.corpoMm * 1.6);
    let lugar: Vec2 | null = null;
    for (const fy of [0.82, 0.68, 0.3, 0.18, 0.55, 0.9, 0.42]) {
      for (const fx of [0.18, 0.32, 0.68, 0.82, 0.5, 0.08, 0.92]) {
        const q = { x: minX + (maxX - minX) * fx, y: minY + (maxY - minY) * fy };
        if (!pontoDentroDaLaje(l.c, l.c.local(q))) continue;
        const caixa: Caixa = { x0: q.x - meiaL, x1: q.x + meiaL, y0: q.y - abaixo, y1: q.y + acima };
        const cortaBarra = postas.some((o) =>
          o.giro !== 0 ? cruza(caixa, linha(o.giro, o.dir, o.a0, o.a1, o.k)) : o.dir === 'u' ? o.k > caixa.y0 && o.k < caixa.y1 && o.a0 < caixa.x1 && o.a1 > caixa.x0 : o.k > caixa.x0 && o.k < caixa.x1 && o.a0 < caixa.y1 && o.a1 > caixa.y0,
        );
        if (!cortaBarra && livre(caixa) && !caixasDasVigas.some((v) => cruza(caixa, v))) {
          lugar = q;
          break;
        }
      }
      if (lugar) break;
    }
    const pos = lugar ?? loc(l.c.mundo(centroDaLaje(l.c)));
    p.texto(pos, marcaDe(project, l.c.slab), { center: true });
    p.texto({ x: pos.x, y: pos.y - p.m(E.texto.corpoMm * 1.2) }, `${tx(lang, 'espessura')}=${textoCotaMm(l.c.espessura * 1000, lang)}`, { center: true, fontMm: E.texto.notaMm });
  }
  if (pecasDesenhadas.length) rotularApoios(p, pecasDesenhadas, { fontMm: E.texto.notaMm, evitar: caixasDasVigas });

  const todos = lajes.flatMap((l) => l.c.slab.boundary.map(loc));
  const minX = Math.min(...todos.map((q) => q.x));
  const maxX = Math.max(...todos.map((q) => q.x));
  const minY = Math.min(...todos.map((q) => q.y));
  const maxY = Math.max(...todos.map((q) => q.y));
  p.cotaH(minX, maxX, minY - p.m(8), textoCota(maxX - minX), { abaixo: true });
  p.cotaV(minY, maxY, minX - p.m(8), textoCota(maxY - minY), { lado: 'esq' });
  const nome = `${tx(lang, face === 'inf' ? 'armacaoPositiva' : 'armacaoNegativa')} - ${nomeNivel.toUpperCase()}`;
  const cb = p.caixa();
  p.titulo({ x: cb.minX, y: cb.maxY + p.m(E.texto.tituloMm + 6) }, nome, textoEscalaImpresso(lang, escala), { elemento: true });
  return { id: face === 'inf' ? 'nivel-positiva' : 'nivel-negativa', tipo: 'elevacao', titulo: nome, escala, textoEscala: textoEscalaImpresso(lang, escala), lista: p.lista(), caixa: p.caixa() };
}

/** Prefixo do id virtual da planta de armação de um nível. */
export const PREFIXO_ARMACAO_NIVEL = 'nivel:';

/**
 * Planta de armação do pavimento: todas as lajes do nível numa planta só, uma para a armadura positiva e outra para a
 * negativa, cada posição cotada por trecho (chamada, comprimentos e faixa coberta). Os detalhes por laje continuam à parte.
 */
/** Nível a que a laje pertence de fato: o do topo estrutural (cota do nível + `heightOffset`), quando coincide com um nível. */
export function nivelEfetivoDaLaje(project: Project, slab: Slab): string {
  const cota = levelElevation(project, slab.levelId) + (slab.heightOffset ?? 0);
  const nivel = project.levels.find((l) => Math.abs(l.elevation - cota) < 1e-4);
  return nivel?.id ?? slab.levelId;
}

export function detalharArmacaoDoNivel(project: Project, levelId: string, opcoes: OpcoesDetalhe = {}): DetalheElemento {
  const id = `${PREFIXO_ARMACAO_NIVEL}${levelId}`;
  const nivel = project.levels.find((l) => l.id === levelId);
  const usarEfetivo = opcoes.nivelEfetivo === true;
  const slabs = Object.values(project.elements).filter((e): e is Slab => isSlab(e) && (usarEfetivo ? nivelEfetivoDaLaje(project, e) === levelId : e.levelId === levelId) && barrasDoElemento(project, e).length > 0);
  if (!nivel || slabs.length === 0) return { elementoId: id, marca: nivel?.name ?? levelId, desenhos: [], avisos: ['sem-armadura'] };
  opcoes = opcoesComEscalasDoProjeto(project, opcoes);
  const escala = opcoes.escalaPlanta ?? opcoes.escalaElevacao ?? 50;
  const vigas = Object.values(project.elements).filter((e): e is Beam => isBeam(e) && e.levelId === levelId);
  const pilares = Object.values(project.elements).filter((e) => isColumn(e) && e.levelId === levelId);
  const deps: unknown[] = [...vigas, ...pilares, project.levels, project.slabTypes, project.beamTypes, project.columnTypes, ...slabs.flatMap((s) => [s, gerarArmaduraEstrutural(project, s)])];
  return comCache(slabs[0]!, `nivel|${usarEfetivo ? 'ef' : 'br'}|${chaveOpcoes(opcoes, project)}`, deps, () => {
    const contextos = slabs.map((s) => montarContextoLaje(project, s.id, opcoes)!);
    const base = { x: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.x))), y: Math.min(...slabs.flatMap((s) => s.boundary.map((q) => q.y))) };
    const lajes: LajeDoNivel[] = contextos.map((c) => {
      const anel = c.slab.boundary.map((q) => doQuadro(-c.giro, q));
      return { c, origem: { x: Math.min(...anel.map((q) => q.x)), y: Math.min(...anel.map((q) => q.y)) } };
    });
    const { lang, perfil } = contextos[0]!.base;
    const apoios = apoiosDasLajes(project, slabs);
    const desenhos = (['inf', 'sup'] as const).map((f) => desenharFace(project, lajes, apoios, f, nivel.name, base, lang, perfil, escala)).filter((d): d is DesenhoDetalhe => d !== null);
    const { desenhos: postos, composicao } = comporBlocosEmLinhas([desenhos.map(blocoDe)]);
    return { elementoId: id, marca: nivel.name, desenhos: postos, composicao, avisos: [] };
  });
}
