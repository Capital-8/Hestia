import { barrasDoElemento, chavePosicaoBarra, formatarNumeroTabelaFerros, posicoesComBarrasDoElemento, posicoesDoElemento, tabelaFerrosDoProjeto, type ArmaduraBarra, type Id, type PosicaoBarra, type Project, defaultUnits, formatQuantity, unitsOf, type ResolvedUnits } from '@hestia/model';
import { ehBloco, papelDaPosicao } from './chamadas.ts';
import { alturaDaForma, desenharFormaNaCelula } from './formaCelula.ts';
import { type FormaTrechos } from './formaTrechos.ts';
import type { Lang } from '../i18n.ts';
import { t } from '../i18n.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm, textoBitola, type PapelTraco, type PerfilCor } from './estilo.ts';
import { desenharGanchosDe } from './ganchos.ts';
import { desenharGrade, type LinhaGrade } from './grade.ts';
import { formaDaBarraDaPosicao } from './formaVariavel.ts';
import { Pincel } from './pincel.ts';
import { tx } from './textos.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

/** Dados da tabela de ferros de um elemento, tirados da tabela de ferros do app (posições, volume e fôrma já calculados). */
export interface SecaoTabelaFerros {
  titulo: string;
  posicoes: PosicaoBarra[];
  barras?: ReadonlyMap<string, ArmaduraBarra>;
  negativas?: ReadonlySet<string>;
  bloco?: boolean;
}

export interface DadosTabelaElemento {
  marca: string;
  pecas: number;
  posicoes: PosicaoBarra[];
  volumeM3: number | null;
  areaFormaM2: number | null;
  /** Unidades do projeto para volume e área de forma; ausente = padrão do idioma. */
  unidades?: ResolvedUnits;
  /** Barra representativa de cada posição (chave), de onde sai a forma desdobrada com os trechos. */
  barras?: ReadonlyMap<string, ArmaduraBarra>;
  /** Posições (chave) que são armadura negativa (vigas e apoios da escada). */
  negativas?: ReadonlySet<string>;
  /** Elemento é um bloco sobre estacas: a malha é o tirante e aparece na cor dele, como na planta. */
  bloco?: boolean;
  /** Título do quadro quando ele é de uma parte do elemento (a gaiola das estacas). */
  subtitulo?: string;
  /** Tabela do pavimento: uma seção por pano, todas somadas nos totais por bitola. */
  secoes?: readonly SecaoTabelaFerros[];
}

/** Cor (papel de traço) da posição na tabela: a mesma dos desenhos do elemento. */
function papelNaTabela(d: DadosTabelaElemento, q: PosicaoBarra, barra: ArmaduraBarra | undefined): PapelTraco {
  if (d.bloco && q.papel === 'malha') return 'barra-tirante';
  return papelDaPosicao(q, barra, d.negativas?.has(q.chave));
}

function papelNaSecao(s: SecaoTabelaFerros, q: PosicaoBarra, barra: ArmaduraBarra | undefined): PapelTraco {
  if (s.bloco && q.papel === 'malha') return 'barra-tirante';
  return papelDaPosicao(q, barra, s.negativas?.has(q.chave));
}

/**
 * Separa as posições do bloco das posições da gaiola das estacas (quantidade, comprimento e peso proporcionais às barras de
 * cada parte), para o peso das estacas não se misturar no do bloco.
 */
export function separarEstacas(project: Project, elementoId: Id, posicoes: readonly PosicaoBarra[]): { proprias: PosicaoBarra[]; estacas: PosicaoBarra[] } {
  const contagem = new Map<string, { total: number; estaca: number }>();
  for (const b of barrasDoElemento(project, elementoId)) {
    const k = chavePosicaoBarra(b);
    const c = contagem.get(k) ?? { total: 0, estaca: 0 };
    c.total += 1;
    if (b.estacaIndice !== undefined) c.estaca += 1;
    contagem.set(k, c);
  }
  const parte = (q: PosicaoBarra, f: number): PosicaoBarra => {
    const n = Math.round(q.quantidadeTotal * f);
    return { ...q, quantidadeTotal: n, comprimentoTotalM: q.comprimentoTotalM * f, pesoTotalKg: q.pesoTotalKg * f };
  };
  const proprias: PosicaoBarra[] = [];
  const estacas: PosicaoBarra[] = [];
  for (const q of posicoes) {
    const c = contagem.get(q.chave);
    const f = c && c.total > 0 ? c.estaca / c.total : 0;
    if (f < 1) proprias.push(f > 0 ? parte(q, 1 - f) : q);
    if (f > 0) estacas.push(f < 1 ? parte(q, f) : q);
  }
  return { proprias, estacas };
}

export function dadosTabelaElemento(project: Project, elementoId: Id, marca: string, lang: Lang, elementoIds?: readonly Id[]): DadosTabelaElemento {
  const escopo = elementoIds && elementoIds.length > 1 ? elementoIds : [elementoId];
  const tf = tabelaFerrosDoProjeto(project, { lang, elementoIds: escopo });
  const g = tf.grupos[0];
  const barras = new Map<string, ArmaduraBarra>();
  for (const { posicao, barra } of posicoesComBarrasDoElemento(project, elementoId)) if (barra) barras.set(posicao.chave, barra);
  if (g) {
    // Peça sem marca própria: vale a marca exibida (nunca o id interno), com o nível quando a marca se repete.
    const rotuloG = g.rotulo ?? g.marca;
    const exibida = rotuloG && rotuloG !== elementoId ? rotuloG : marca;
    if (tf.grupos.length === 1) return { unidades: unitsOf(project, lang), marca: exibida, pecas: g.pecas, posicoes: g.posicoes, volumeM3: g.volumeConcretoM3 > 0 ? g.volumeConcretoM3 : null, areaFormaM2: g.areaFormaM2 > 0 ? g.areaFormaM2 : null, barras };
    // Peças iguais com marcas diferentes dividem o mesmo desenho: a tabela soma as peças na mesma posição.
    const porChave = new Map<string, PosicaoBarra>();
    const ordem: string[] = [];
    let pecas = 0;
    let volume = 0;
    let area = 0;
    for (const grupo of tf.grupos) {
      pecas += grupo.pecas;
      volume += grupo.volumeConcretoM3;
      area += grupo.areaFormaM2;
      for (const p of grupo.posicoes) {
        const atual = porChave.get(p.chave);
        if (!atual) {
          porChave.set(p.chave, { ...p });
          ordem.push(p.chave);
        } else {
          porChave.set(p.chave, {
            ...atual,
            quantidadeTotal: atual.quantidadeTotal + p.quantidadeTotal,
            comprimentoTotalM: atual.comprimentoTotalM + p.comprimentoTotalM,
            pesoTotalKg: atual.pesoTotalKg + p.pesoTotalKg,
          });
        }
      }
    }
    return {
      unidades: unitsOf(project, lang),
      marca: exibida,
      pecas,
      posicoes: ordem.map((k) => porChave.get(k)!),
      volumeM3: volume > 0 ? volume : null,
      areaFormaM2: area > 0 ? area : null,
      barras,
    };
  }
  return { unidades: unitsOf(project, lang), marca, pecas: 1, posicoes: posicoesDoElemento(project, elementoId), volumeM3: null, areaFormaM2: null, barras };
}

/** Texto do material (classe do aço) como o app o guarda; vazio vira traço. */
const classe = (q: PosicaoBarra): string => (q.material && q.material.trim() !== '' ? q.material.trim() : '-');

interface TotalBitola {
  material: string;
  bitolaMm: number;
  n: number;
  m: number;
  kg: number;
}

function totaisPorBitola(posicoes: readonly PosicaoBarra[]): TotalBitola[] {
  const mapa = new Map<string, TotalBitola>();
  for (const q of posicoes) {
    const k = `${classe(q)}|${q.bitolaMm}`;
    const e = mapa.get(k) ?? { material: classe(q), bitolaMm: q.bitolaMm, n: 0, m: 0, kg: 0 };
    e.n += q.quantidadeTotal;
    e.m += q.comprimentoTotalM;
    e.kg += q.pesoTotalKg;
    mapa.set(k, e);
  }
  return [...mapa.values()].sort((a, b) => a.bitolaMm - b.bitolaMm || (a.material < b.material ? -1 : 1));
}

const caixaTitulo = (texto: string, nCol: number): LinhaGrade => ({ alturaMm: 7, celulas: [{ texto, col: 0, span: nCol, fonteMm: E.texto.tituloMm * 0.8 }] });

/** Alarga as colunas que não comportam o texto da célula (cabeçalhos não se sobrepõem às colunas vizinhas). */
function cabemOsTextos(larguras: readonly number[], linhas: readonly LinhaGrade[]): number[] {
  const out = [...larguras];
  for (const l of linhas) {
    for (const c of l.celulas) {
      if ((c.span ?? 1) !== 1 || !c.texto) continue;
      out[c.col] = Math.max(out[c.col] ?? 0, larguraTextoMm(c.texto, c.fonteMm ?? E.texto.corpoMm) + 3);
    }
  }
  // Células que ocupam várias colunas (cabeçalho do grupo): se o texto não cabe na soma das colunas, alarga a última.
  for (const l of linhas) {
    for (const c of l.celulas) {
      const span = c.span ?? 1;
      if (span <= 1 || !c.texto) continue;
      const fim = Math.min(out.length, c.col + span);
      let soma = 0;
      for (let i = c.col; i < fim; i++) soma += out[i] ?? 0;
      const precisa = larguraTextoMm(c.texto, c.fonteMm ?? E.texto.corpoMm) + 3;
      if (precisa > soma && fim > c.col) out[fim - 1] = (out[fim - 1] ?? 0) + (precisa - soma);
    }
  }
  return out;
}

/**
 * Tabela de ferros do elemento em grade de desenho: título, cabeçalho em dois níveis (comprimento unitário em cm e total em
 * m), uma linha por posição agrupada por bitola e a linha TOTAL de cada bitola. Os números vêm da tabela de ferros do app.
 */
export function desenharTabelaFerros(d: DadosTabelaElemento, lang: Lang, perfil: PerfilCor): DesenhoDetalhe {
  const p = new Pincel(1, perfil);
  const fmt = (v: number, casas: number): string => formatarNumeroTabelaFerros(v, casas, lang);
  const larguras = [14, 12, 13, 13, 16, 18, 17, 52];
  const nF = E.texto.notaMm;
  const cab: LinhaGrade[] = [
    caixaTitulo(`${t(lang, 'rn_sheet_schedule_rebar').toUpperCase()}`, larguras.length),
    {
      celulas: [
        { texto: tx(lang, 'aco'), col: 0, linhas: 2 },
        { texto: tx(lang, 'posicaoCol'), col: 1, linhas: 2 },
        { texto: tx(lang, 'bitolaCol'), col: 2, linhas: 2, fonteMm: nF },
        { texto: tx(lang, 'quantCol'), col: 3, linhas: 2 },
        { texto: tx(lang, 'comprimento'), col: 4, span: 2 },
        { texto: `${tx(lang, 'pesoCol')} (kg)`, col: 6, linhas: 2, fonteMm: nF },
        { texto: `${tx(lang, 'formaCol')} (cm)`, col: 7, linhas: 2, fonteMm: nF },
      ],
    },
    { celulas: [{ texto: `${tx(lang, 'compUnitCol')} (cm)`, col: 4, fonteMm: nF }, { texto: `${tx(lang, 'compTotalCol')} (m)`, col: 5, fonteMm: nF }] },
  ];
  const marcaTxt = d.pecas > 1 ? `${d.marca} x ${d.pecas} ${t(lang, 'rn_rebar_pieces')}` : d.marca;
  const corpo: LinhaGrade[] = [{ celulas: [{ texto: d.subtitulo ? `${marcaTxt} — ${d.subtitulo}` : marcaTxt, col: 0, span: larguras.length, alinhar: 'esq' }] }];
  const linhaPosicao = (q: PosicaoBarra, barra: ArmaduraBarra | undefined, papel: PapelTraco): LinhaGrade => {
    const forma: FormaTrechos | null = barra ? formaDaBarraDaPosicao(barra, q, lang) : null;
    return {
      alturaMm: alturaDaForma(forma),
      celulas: [
        { texto: classe(q), col: 0, alinhar: 'dir' },
        {
          texto: q.posicao,
          col: 1,
          alinhar: 'dir',
          // Amostra da cor da família (pilar, arranque, estribo...) junto da posição, como nos desenhos.
          desenho: (pp, caixa) => {
            const ym = (caixa.y0 + caixa.y1) / 2;
            const f = E.texto.corpoMm;
            const texto = caixa.x1 - 2 - larguraTextoMm(q.posicao, f);
            // A amostra encolhe para não encostar nas posições de três caracteres ("N10").
            const fim = Math.min(caixa.x0 + 3.6, texto - 1);
            pp.seg(papel, { x: pp.m(Math.max(caixa.x0 + 0.6, fim - 2.4)), y: -pp.m(ym) }, { x: pp.m(fim), y: -pp.m(ym) }, { mm: 0.9 });
            pp.texto({ x: pp.m(texto), y: -pp.m(ym + f * 0.35) }, q.posicao, { fontMm: f });
          },
        },
        { texto: fmt(q.bitolaMm, 1), col: 2, alinhar: 'dir' },
        { texto: String(q.quantidadeTotal), col: 3, alinhar: 'dir' },
        { texto: q.faixaCm ? `${q.faixaCm[0]}-${q.faixaCm[1]}` : q.variaveis ? 'VAR' : String(q.comprimentoUnitarioCm), col: 4, alinhar: 'dir' },
        { texto: fmt(q.comprimentoTotalM, 2), col: 5, alinhar: 'dir' },
        { texto: fmt(q.pesoTotalKg, 2), col: 6, alinhar: 'dir' },
        { texto: '', col: 7, desenho: (pp, caixa) => desenharFormaNaCelula(pp, forma, caixa, papel, lang) },
      ],
    };
  };
  if (d.secoes && d.secoes.length > 0) {
    for (const sec of d.secoes) {
      corpo.push({ alturaMm: 5, celulas: [{ texto: sec.titulo, col: 0, span: larguras.length, alinhar: 'esq' }] });
      for (const tb of totaisPorBitola(sec.posicoes)) {
        const dela = sec.posicoes.filter((q) => classe(q) === tb.material && q.bitolaMm === tb.bitolaMm).sort((a, b) => a.numero - b.numero);
        for (const q of dela) {
          const mapa = sec.barras ?? d.barras;
          const barra = mapa?.get(q.chave);
          corpo.push(linhaPosicao(q, barra, papelNaSecao(sec, q, barra)));
        }
      }
    }
  } else {
    for (const tb of totaisPorBitola(d.posicoes)) {
      const dela = d.posicoes.filter((q) => classe(q) === tb.material && q.bitolaMm === tb.bitolaMm).sort((a, b) => a.numero - b.numero);
      for (const q of dela) {
        const barra = d.barras?.get(q.chave);
        corpo.push(linhaPosicao(q, barra, papelNaTabela(d, q, barra)));
      }
    }
  }
  for (const tb of totaisPorBitola(d.posicoes)) {
    corpo.push({
      celulas: [
        { texto: `${tx(lang, 'total')} ${textoBitola(tb.bitolaMm, lang)}`, col: 0, span: 4, alinhar: 'dir' },
        { texto: '', col: 4 },
        { texto: fmt(tb.m, 2), col: 5, alinhar: 'dir' },
        { texto: fmt(tb.kg, 2), col: 6, alinhar: 'dir' },
        { texto: '', col: 7 },
      ],
    });
  }
  desenharGrade(p, cabemOsTextos(larguras, [...cab, ...corpo]), [...cab, ...corpo], 4.6);
  return { id: 'tabela-ferros', tipo: 'tabela', titulo: t(lang, 'rn_sheet_schedule_rebar'), escala: 1, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}

/**
 * Tabela de pesos do elemento: uma linha por classe de aço e bitola (comprimento e peso, com o acréscimo percentual no
 * cabeçalho), a linha PESO TOTAL e, abaixo, o volume de concreto e a área de forma quando o app os calcula.
 */
export function desenharTabelaPesos(d: DadosTabelaElemento, lang: Lang, perfil: PerfilCor, perdaPct = 0, volumeAlternativoM3?: number): DesenhoDetalhe {
  const p = new Pincel(1, perfil);
  const fmt = (v: number, casas: number): string => formatarNumeroTabelaFerros(v, casas, lang);
  const fator = 1 + (perdaPct > 0 ? perdaPct : 0) / 100;
  const larguras = [16, 14, 30, 28];
  const nF = E.texto.notaMm;
  const pesoRot = perdaPct > 0 ? `${tx(lang, 'pesoCol')} + ${fmt(perdaPct, 0)} % (kg)` : `${tx(lang, 'pesoCol')} (kg)`;
  const linhas: LinhaGrade[] = [
    caixaTitulo(t(lang, 'rn_sheet_schedule_tabela_pesos').toUpperCase(), larguras.length),
    {
      alturaMm: 6,
      celulas: [
        { texto: tx(lang, 'aco'), col: 0 },
        { texto: tx(lang, 'bitolaCol'), col: 1, fonteMm: nF },
        { texto: `${tx(lang, 'comprimento')} ${tx(lang, 'total')} (m)`, col: 2, fonteMm: nF },
        { texto: pesoRot, col: 3, fonteMm: nF },
      ],
    },
  ];
  let kg = 0;
  for (const tb of totaisPorBitola(d.posicoes)) {
    kg += tb.kg * fator;
    linhas.push({
      celulas: [
        { texto: tb.material, col: 0 },
        { texto: fmt(tb.bitolaMm, 1), col: 1 },
        { texto: fmt(tb.m, 2), col: 2 },
        { texto: fmt(tb.kg * fator, 2), col: 3 },
      ],
    });
  }
  linhas.push({ celulas: [{ texto: tx(lang, 'pesoTotal'), col: 0, span: 3, alinhar: 'dir' }, { texto: fmt(kg, 2), col: 3 }] });
  if (d.subtitulo) linhas.splice(1, 0, { alturaMm: 6, celulas: [{ texto: d.subtitulo, col: 0, span: larguras.length, alinhar: 'esq' }] });
  const h = desenharGrade(p, cabemOsTextos(larguras, linhas), linhas, 4.6);
  const volume = d.volumeM3 ?? volumeAlternativoM3 ?? null;
  const u = d.unidades ?? defaultUnits(lang);
  let yy = -p.m(h + 4);
  if (volume !== null) {
    p.texto({ x: 0, y: yy }, `${tx(lang, 'volumeConcreto')} = ${formatQuantity(u, 'volume', volume, { decimals: 2 })}`, { fontMm: nF });
    yy -= p.m(nF + 1.5);
  }
  if (d.areaFormaM2 !== null) p.texto({ x: 0, y: yy }, `${tx(lang, 'areaForma')} = ${formatQuantity(u, 'area', d.areaFormaM2, { decimals: 2 })}`, { fontMm: nF });
  return { id: 'resumo', tipo: 'tabela', titulo: t(lang, 'rn_sheet_schedule_tabela_pesos'), escala: 1, textoEscala: '', lista: p.lista(), caixa: p.caixa() };
}

/** As tabelas do elemento (relação do aço e tabela de pesos) e o detalhe de ganchos por bitola, no fim do conjunto de desenhos. */
export function desenhosDasTabelas(project: Project, elementoId: Id, marca: string, lang: Lang, perfil: PerfilCor, perdaPct = 0, volumeAlternativoM3?: number, comGanchos = true, negativas?: ReadonlySet<string>, marcaQuadro?: string, escalaGanchos?: number, elementoIdsGrupo?: readonly Id[]): DesenhoDetalhe[] {
  const d: DadosTabelaElemento = { ...dadosTabelaElemento(project, elementoId, marca, lang, elementoIdsGrupo), ...(negativas ? { negativas } : {}), ...(ehBloco(project, elementoId) ? { bloco: true } : {}), ...(marcaQuadro ? { marca: marcaQuadro } : {}) };
  if (d.posicoes.length === 0) return [];
  const bitolas = [...new Set(d.posicoes.map((q) => q.bitolaMm))].sort((a, b) => a - b);
  const { proprias, estacas } = d.bloco ? separarEstacas(project, elementoId, d.posicoes) : { proprias: d.posicoes, estacas: [] };
  const dBloco = { ...d, posicoes: proprias };
  const out: DesenhoDetalhe[] = proprias.length > 0 ? [desenharTabelaFerros(dBloco, lang, perfil), desenharTabelaPesos(dBloco, lang, perfil, perdaPct, volumeAlternativoM3)] : [];
  if (estacas.length > 0) {
    // Gaiola das estacas: quadros próprios, sem volume nem fôrma do bloco.
    const dEst: DadosTabelaElemento = { ...d, posicoes: estacas, subtitulo: tx(lang, 'estacasDoBloco'), volumeM3: null, areaFormaM2: null };
    out.push({ ...desenharTabelaFerros(dEst, lang, perfil), id: 'tabela-ferros-estacas', titulo: tx(lang, 'estacasDoBloco') });
    out.push({ ...desenharTabelaPesos(dEst, lang, perfil, perdaPct), id: 'resumo-estacas', titulo: tx(lang, 'estacasDoBloco') });
  }
  if (comGanchos) out.push(desenharGanchosDe(bitolas, { lang, perfil, ...(escalaGanchos !== undefined ? { escala: escalaGanchos } : {}) }));
  return out;
}
