/* eslint-disable max-lines -- distribuidor puro de vistas: escala, grupos, tabelas em colunas, selo e folhas no mesmo módulo. */
import { SHEET_PAPER_MM, type SheetOrientation, type SheetSize } from '@hestia/model';

/*
 * Distribuidor único e puro das vistas de detalhamento na folha (mm de papel, origem no canto inferior esquerdo e y para
 * cima, como a prancha): agrupa por elemento e por tipo, reserva as legendas junto ao selo, empacota as tabelas em
 * colunas à direita (ou abaixo) e os desenhos em linhas de uma grade, escolhe a maior escala padrão em que tudo cabe e,
 * quando nem a menor escala padrão cabe, divide em folhas. Sem navegador, sem cálculo estrutural e determinístico.
 */

/** Escalas padrão de detalhamento, do maior desenho (1:5) ao menor (1:100). */
export const ESCALAS_PADRAO_DISTRIBUICAO = [5, 10, 20, 25, 50, 100] as const;
/** Folga uniforme entre vistas e entre vista e selo/obstáculo (mm de papel). */
export const FOLGA_DISTRIBUICAO_MM = 8;
/** Altura mínima legível do texto do desenho na folha (mm de papel). */
export const TEXTO_MINIMO_DISTRIBUICAO_MM = 1.8;

export type TipoVistaDistribuida =
  | 'elevacao'
  | 'corte'
  | 'planta'
  | 'tabela'
  | 'legenda'
  | 'gancho'
  | 'forma'
  | 'detalhe'
  | 'simbologia'
  | 'outra';

export interface RetanguloMm {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VistaDistribuivel {
  id: string;
  tipo: TipoVistaDistribuida;
  /** Agrupamento por elemento (marca/id); vistas do mesmo elemento ficam juntas, com a elevação ao lado dos cortes. */
  elemento?: string;
  /** Largura e altura naturais em mm de papel na escala `escala` (padrão 1). */
  w: number;
  h: number;
  /** Denominador da escala em que `w`/`h` foram medidos (padrão 1). */
  escala?: number;
  /** `false` = desenho em papel (tabela/legenda): tamanho não varia com a escala escolhida. */
  escalavel?: boolean;
  /** Altura do texto do desenho em mm de papel na escala `escala` (opcional; usada no limite de legibilidade). */
  textoMm?: number;
  /** Tamanhos já medidos em cada escala padrão (opcional; vence a conversão linear). */
  dimensoes?: Partial<Record<number, { w: number; h: number }>>;
  /** Dados do chamador preservados no resultado (não participam do cálculo). */
  meta?: unknown;
}

export interface SeloEntrada {
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  width?: number;
  height?: number;
}

export interface FolhaEntrada {
  formato?: SheetSize;
  size?: SheetSize;
  orientacao?: SheetOrientation;
  orientation?: SheetOrientation;
  margem?: number;
  margin?: number;
  /** Margem por lado; vence `margem`/`margin`. */
  margens?: { left: number; right: number; top: number; bottom: number };
  paperMm?: { w: number; h: number };
  /** Tamanho final já orientado (mm); vence `formato`/`paperMm`. */
  larguraMm?: number;
  alturaMm?: number;
  w?: number;
  h?: number;
  /** Selo/carimbo (mm de papel); ausente = padrão 120×44 no canto inferior direito; `null` = sem selo. */
  selo?: SeloEntrada | null;
  stamp?: SeloEntrada | null;
  /** Retângulos já ocupados na folha (vistas existentes), a preservar. */
  obstaculos?: readonly RetanguloMm[];
}

export interface OpcoesDistribuicao {
  folgaMm?: number;
  escalas?: readonly number[];
  textoMinMm?: number;
  maxFolhas?: number;
  /** Largura máxima do bloco de um elemento (mm): as vistas dele quebram em linhas e os blocos ficam lado a lado. */
  larguraUnidadeMm?: number;
  /**
   * Encaixa os blocos pelos cantos livres (o mais alto e mais à esquerda), em toda a área útil, em vez de linhas e de
   * uma região reservada às tabelas: aproveita melhor a folha quando os blocos têm alturas muito diferentes.
   */
  porCantos?: boolean;
  /**
   * Cada elemento vira um bloco compacto: as vistas dele, na ordem de leitura, encaixadas pelos cantos na largura que
   * gasta menos papel. Nenhuma vista de outro elemento entra no meio, e o bloco fica junto da sua tabela. Implica o
   * encaixe por cantos.
   */
  blocosCompactos?: boolean;
  /**
   * Alinha os blocos compactos em linhas a partir da margem esquerda (topo-alinhados na linha, sem escadinha),
   * reservando as tabelas nos espaços livres. Ausente/falso mantém o encaixe compacto por contorno.
   */
  linhasAlinhadas?: boolean;
}

export interface VistaDistribuida {
  id: string;
  tipo: TipoVistaDistribuida;
  elemento?: string;
  /** Índice da folha (0 = primeira). */
  folha: number;
  x: number;
  y: number;
  w: number;
  h: number;
  escala: number;
  /** Índice de entrada (ordem estável). */
  ordem: number;
  meta?: unknown;
}

export interface FolhaDistribuida {
  indice: number;
  /** Numeração sequencial da folha (A-101, A-102, ...). */
  numero: string;
  vistas: VistaDistribuida[];
  /** Soma das áreas das vistas (mm²). */ // units-ok: comentário do código, não é texto de interface
  areaVistasMm2: number;
  /** Ocupação da área útil livre (fora do selo e dos obstáculos): área das vistas / área livre. */
  ocupacao: number;
}

export interface ResultadoDistribuicao {
  folhas: FolhaDistribuida[];
  vistas: VistaDistribuida[];
  /** Escala global escolhida para as vistas escaláveis (denominador). */
  escala: number;
  areaUtilMm2: number;
  ocupacao: number;
}

interface Caixa {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Medida {
  vista: VistaDistribuivel;
  idx: number;
  w: number;
  h: number;
  escala: number;
  fixa: boolean;
}

interface Colocado {
  idx: number;
  x: number;
  y: number;
  w: number;
  h: number;
  escala: number;
}

interface Bloco {
  vistas: { medida: Medida; x: number; y: number }[];
  w: number;
  h: number;
}

interface ContextoFolha {
  inner: Caixa;
  selo: RetanguloMm | null;
  obstaculos: RetanguloMm[];
  folga: number;
  areaLivre: number;
  larguraUnidade: number;
  porCantos: boolean;
  blocosCompactos: boolean;
  linhasAlinhadas: boolean;
}

const EPS = 1e-6;

const fixaPorTipo = (v: VistaDistribuivel): boolean =>
  v.escalavel === false || (v.escalavel === undefined && (v.tipo === 'tabela' || v.tipo === 'legenda'));

function normalizarFolha(folha: FolhaEntrada): { inner: Caixa; selo: RetanguloMm | null; obstaculos: RetanguloMm[] } {
  const formato: SheetSize = folha.formato ?? folha.size ?? 'A1';
  const orientacao: SheetOrientation = folha.orientacao ?? folha.orientation ?? 'landscape';
  let largura: number;
  let altura: number;
  if (Number.isFinite(folha.larguraMm) && Number.isFinite(folha.alturaMm) && (folha.larguraMm ?? 0) > 0 && (folha.alturaMm ?? 0) > 0) {
    largura = folha.larguraMm!;
    altura = folha.alturaMm!;
  } else if (Number.isFinite(folha.w) && Number.isFinite(folha.h) && (folha.w ?? 0) > 0 && (folha.h ?? 0) > 0) {
    largura = folha.w!;
    altura = folha.h!;
  } else {
    const base = folha.paperMm ?? SHEET_PAPER_MM[formato] ?? SHEET_PAPER_MM.A1;
    largura = orientacao === 'landscape' ? base.h : base.w;
    altura = orientacao === 'landscape' ? base.w : base.h;
  }
  const margem = Number.isFinite(folha.margem) ? Math.max(0, folha.margem!) : Number.isFinite(folha.margin) ? Math.max(0, folha.margin!) : 10;
  const lados = folha.margens ?? { left: margem, right: margem, top: margem, bottom: margem };
  const inner: Caixa = { x0: lados.left, y0: lados.bottom, x1: largura - lados.right, y1: altura - lados.top };
  const seloEntrada = folha.selo === undefined ? folha.stamp : folha.selo;
  let selo: RetanguloMm | null;
  if (seloEntrada === null) {
    selo = null;
  } else if (seloEntrada === undefined) {
    // Selo clássico no canto inferior direito.
    const w = Math.min(120, Math.max(1, inner.x1 - inner.x0));
    const h = Math.min(44, Math.max(1, inner.y1 - inner.y0));
    selo = { x: inner.x1 - w, y: inner.y0, w, h };
  } else {
    const w = seloEntrada.w ?? seloEntrada.width ?? 120;
    const h = seloEntrada.h ?? seloEntrada.height ?? 44;
    const x = seloEntrada.x ?? inner.x1 - w;
    const y = seloEntrada.y ?? inner.y0;
    selo = { x, y, w, h };
  }
  const obstaculos = Array.isArray(folha.obstaculos)
    ? folha.obstaculos.filter((o) => Number.isFinite(o.x + o.y + o.w + o.h) && o.w > 0 && o.h > 0).map((o) => ({ ...o }))
    : [];
  return { inner, selo, obstaculos };
}

const sobrepoe = (a: { x: number; y: number; w: number; h: number }, b: RetanguloMm): boolean =>
  a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;

const colideCom = (a: { x: number; y: number; w: number; h: number }, b: RetanguloMm, folga: number): boolean =>
  a.x < b.x + b.w + folga - EPS && b.x - folga < a.x + a.w - EPS
  && a.y < b.y + b.h + folga - EPS && b.y - folga < a.y + a.h - EPS;

function dentro(r: { x: number; y: number; w: number; h: number }, c: Caixa): boolean {
  return r.x >= c.x0 - EPS && r.y >= c.y0 - EPS && r.x + r.w <= c.x1 + EPS && r.y + r.h <= c.y1 + EPS;
}

function dimensoesEm(v: VistaDistribuivel, escalaAlvo: number): { w: number; h: number; escala: number; fixa: boolean } {
  if (fixaPorTipo(v)) return { w: Math.max(0.1, v.w), h: Math.max(0.1, v.h), escala: v.escala ?? 100, fixa: true };
  const base = Number.isFinite(v.escala) && (v.escala ?? 0) > 0 ? v.escala! : 1;
  const medida = v.dimensoes?.[escalaAlvo];
  if (medida && Number.isFinite(medida.w) && Number.isFinite(medida.h) && medida.w > 0 && medida.h > 0) {
    return { w: medida.w, h: medida.h, escala: escalaAlvo, fixa: false };
  }
  const k = base / escalaAlvo;
  return { w: Math.max(0.1, v.w * k), h: Math.max(0.1, v.h * k), escala: escalaAlvo, fixa: false };
}

function medidasComEscalas(vistas: readonly VistaDistribuivel[], escalas: readonly number[]): Medida[] {
  return vistas.map((vista, idx) => {
    const d = dimensoesEm(vista, escalas[idx] ?? 100);
    return { vista, idx, w: d.w, h: d.h, escala: d.escala, fixa: d.fixa };
  });
}

function medidasNaEscala(vistas: readonly VistaDistribuivel[], escala: number): Medida[] {
  return medidasComEscalas(vistas, vistas.map(() => escala));
}

function legivel(v: VistaDistribuivel, escala: number, minimo: number): boolean {
  if (fixaPorTipo(v)) return true;
  if (!Number.isFinite(v.textoMm) || (v.textoMm ?? 0) <= 0) return true;
  const base = Number.isFinite(v.escala) && (v.escala ?? 0) > 0 ? v.escala! : 1;
  return (v.textoMm! * base) / escala >= minimo - 1e-9;
}

const prioridadeTipo = (tipo: TipoVistaDistribuida): number => {
  switch (tipo) {
    case 'elevacao':
    case 'planta':
      return 0;
    case 'corte':
      return 1;
    case 'detalhe':
      return 2;
    case 'gancho':
      return 3;
    case 'forma':
      return 4;
    case 'simbologia':
      return 5;
    default:
      return 6;
  }
};

interface Unidade {
  chave: string;
  medidas: Medida[];
}

/** Agrupa por elemento (primeira aparição) e, dentro do elemento, põe a vista principal ao lado dos cortes. */
function montarUnidades(medidas: readonly Medida[]): Unidade[] {
  const porElemento = new Map<string, Medida[]>();
  const unidades: Unidade[] = [];
  for (const m of medidas) {
    const el = typeof m.vista.elemento === 'string' && m.vista.elemento.trim() !== '' ? m.vista.elemento : null;
    if (el === null) {
      unidades.push({ chave: `#${m.idx}`, medidas: [m] });
      continue;
    }
    let lista = porElemento.get(el);
    if (!lista) {
      lista = [];
      porElemento.set(el, lista);
      unidades.push({ chave: el, medidas: lista });
    }
    lista.push(m);
  }
  for (const u of unidades) {
    if (u.medidas.length > 1) {
      u.medidas.sort((a, b) => prioridadeTipo(a.vista.tipo) - prioridadeTipo(b.vista.tipo) || a.idx - b.idx);
    }
  }
  return unidades;
}

function posicionarLegendas(
  legendas: readonly Medida[],
  ctx: ContextoFolha,
  obstaculos: readonly RetanguloMm[],
): Colocado[] | null {
  const out: Colocado[] = [];
  const { inner, selo, folga } = ctx;
  if (legendas.length === 0) return out;
  const ordenadas = [...legendas].sort((a, b) => a.idx - b.idx);
  const livres = [...obstaculos];
  let acimaY = selo ? selo.y + selo.h + folga : inner.y0;
  let esquerdaX = selo ? selo.x - folga : inner.x1;
  for (const m of ordenadas) {
    let pos: { x: number; y: number } | null = null;
    // 1) empilhada acima do selo, alinhada à direita da folha.
    const xAcima = inner.x1 - m.w;
    const yAcima = acimaY;
    if (xAcima >= inner.x0 - EPS && yAcima + m.h <= inner.y1 + EPS) {
      const r = { x: xAcima, y: yAcima, w: m.w, h: m.h };
      if (!livres.some((o) => colideCom(r, o, folga))) {
        pos = { x: xAcima, y: yAcima };
        acimaY = yAcima + m.h + folga;
      }
    }
    // 2) à esquerda do selo, alinhada à base da área útil.
    if (!pos) {
      const xEsq = esquerdaX - m.w;
      const yEsq = inner.y0;
      if (xEsq >= inner.x0 - EPS && yEsq + m.h <= inner.y1 + EPS) {
        const r = { x: xEsq, y: yEsq, w: m.w, h: m.h };
        if (!livres.some((o) => colideCom(r, o, folga))) {
          pos = { x: xEsq, y: yEsq };
          esquerdaX = xEsq - folga;
        }
      }
    }
    if (!pos) return null;
    const r = { x: pos.x, y: pos.y, w: m.w, h: m.h };
    if (!dentro(r, inner) || (selo && sobrepoe(r, selo))) return null;
    out.push({ idx: m.idx, x: pos.x, y: pos.y, w: m.w, h: m.h, escala: m.escala });
    livres.push(r);
  }
  return out;
}

/** Vistas de um elemento em linhas internas de até `limite` (principal + cortes na primeira), com folga. */
function blocoEmLinhas(medidas: readonly Medida[], limite: number, folga: number): Bloco {
  const linhas: Medida[][] = [];
  let linha: Medida[] = [];
  let largura = 0;
  for (const m of medidas) {
    const precisa = linha.length === 0 ? m.w : largura + folga + m.w;
    if (linha.length > 0 && precisa > limite + EPS) {
      linhas.push(linha);
      linha = [];
      largura = 0;
    }
    linha.push(m);
    largura = linha.length === 1 ? m.w : largura + folga + m.w;
  }
  if (linha.length > 0) linhas.push(linha);
  const alturas = linhas.map((l) => Math.max(...l.map((m) => m.h)));
  const w = Math.max(...linhas.map((l) => l.reduce((s, m, i) => s + m.w + (i > 0 ? folga : 0), 0)));
  const h = alturas.reduce((s, a) => s + a, 0) + Math.max(0, linhas.length - 1) * folga;
  const vistas: Bloco['vistas'] = [];
  let yTopo = h;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i]!;
    const linhaH = alturas[i]!;
    let x = 0;
    for (const m of l) {
      vistas.push({ medida: m, x, y: yTopo - m.h });
      x += m.w + folga;
    }
    yTopo -= linhaH + folga;
  }
  return { vistas, w, h };
}

/**
 * Blocos por elemento. Com `larguraUnidade`, o bloco quebra nela; se assim ficar mais alto que a folha, volta a usar a
 * largura toda (para o elemento não se partir em vistas soltas).
 */
function montarBlocos(desenhos: readonly Medida[], maxLargura: number, folga: number, larguraUnidade = Infinity, alturaMax = Infinity): Bloco[] {
  return montarUnidades(desenhos).map((u) => {
    if (u.medidas.length === 1) {
      const m = u.medidas[0]!;
      return { vistas: [{ medida: m, x: 0, y: 0 }], w: m.w, h: m.h };
    }
    const toda = Math.max(maxLargura, 0.1);
    const limite = Math.max(Math.min(toda, Math.max(larguraUnidade, ...u.medidas.map((m) => m.w))), 0.1);
    const bloco = blocoEmLinhas(u.medidas, limite, folga);
    return bloco.h > alturaMax + EPS && limite < toda ? blocoEmLinhas(u.medidas, toda, folga) : bloco;
  });
}

/** Empacota blocos em linhas de cima para baixo, alinhados pelas bordas, desviando de selo/legendas/obstáculos. */
function empacotarBlocos(
  blocos: readonly Bloco[],
  regiao: Caixa,
  obstaculos: readonly RetanguloMm[],
  folga: number,
): Colocado[] | null {
  const out: Colocado[] = [];
  const larguraRegiao = regiao.x1 - regiao.x0;
  const alturaRegiao = regiao.y1 - regiao.y0;
  if (larguraRegiao <= EPS || alturaRegiao <= EPS) {
    return blocos.length === 0 ? out : null;
  }
  let topo = regiao.y1;
  let alturaLinha = 0;
  let cursorX = regiao.x0;
  let temNaLinha = false;

  const lugarLivre = (xInicial: number, y: number, w: number, h: number): number | null => {
    let x = xInicial;
    for (let passo = 0; passo < obstaculos.length + 2; passo++) {
      if (x + w > regiao.x1 + EPS) return null;
      const r = { x, y, w, h };
      const bat = obstaculos.find((o) => colideCom(r, o, folga));
      if (!bat) return x;
      const próximo = bat.x + bat.w + folga;
      if (próximo <= x + EPS) return null;
      x = próximo;
    }
    return null;
  };

  const fechaLinha = (): boolean => {
    if (!temNaLinha) return false;
    topo -= alturaLinha + folga;
    alturaLinha = 0;
    cursorX = regiao.x0;
    temNaLinha = false;
    return true;
  };

  for (const bloco of blocos) {
    if (bloco.w > larguraRegiao + EPS || bloco.h > alturaRegiao + EPS) return null;
    let x = lugarLivre(cursorX, topo - bloco.h, bloco.w, bloco.h);
    if (x === null) {
      if (temNaLinha) {
        fechaLinha();
        x = lugarLivre(regiao.x0, topo - bloco.h, bloco.w, bloco.h);
      }
    }
    // Linha vazia que não cabe ao lado de um obstáculo (vista já na folha): desce até abaixo dele e tenta de novo.
    for (let passo = 0; x === null && passo < obstaculos.length + 2; passo++) {
      const r = { x: regiao.x0, y: topo - bloco.h, w: bloco.w, h: bloco.h };
      const bat = obstaculos.filter((o) => colideCom(r, o, folga)).sort((a, b) => b.y + b.h - (a.y + a.h))[0];
      if (!bat) break;
      const novoTopo = bat.y - folga;
      if (!(novoTopo < topo - EPS)) break;
      topo = novoTopo;
      alturaLinha = 0;
      cursorX = regiao.x0;
      temNaLinha = false;
      x = lugarLivre(regiao.x0, topo - bloco.h, bloco.w, bloco.h);
    }
    if (x === null) return null;
    if (topo - bloco.h < regiao.y0 - EPS) return null;
    const alturaNecessaria = Math.max(alturaLinha, bloco.h);
    if (topo - alturaNecessaria < regiao.y0 - EPS) return null;
    for (const v of bloco.vistas) {
      const c: Colocado = {
        idx: v.medida.idx,
        x: x + v.x,
        y: topo - bloco.h + v.y,
        w: v.medida.w,
        h: v.medida.h,
        escala: v.medida.escala,
      };
      const r = { x: c.x, y: c.y, w: c.w, h: c.h };
      if (!dentro(r, regiao) || obstaculos.some((o) => sobrepoe(r, o))) return null;
      out.push(c);
    }
    cursorX = x + bloco.w + folga;
    alturaLinha = Math.max(alturaLinha, bloco.h);
    temNaLinha = true;
  }
  return out;
}

/** Coloca cada bloco no canto livre mais alto (e, empatando, mais à esquerda), desviando do que já está na folha. */
function empacotarPorCantos(blocos: readonly Bloco[], regiao: Caixa, obstaculos: readonly RetanguloMm[], folga: number): Colocado[] | null {
  const ocupados: RetanguloMm[] = [...obstaculos];
  const out: Colocado[] = [];
  for (const bloco of blocos) {
    const xs = [regiao.x0, ...ocupados.map((o) => o.x + o.w + folga)].filter((x) => x + bloco.w <= regiao.x1 + EPS).sort((a, b) => a - b);
    const topos = [regiao.y1, ...ocupados.map((o) => o.y - folga)].filter((y) => y - bloco.h >= regiao.y0 - EPS).sort((a, b) => b - a);
    let lugar: { x: number; y: number } | null = null;
    for (const topo of topos) {
      for (const x of xs) {
        const r = { x, y: topo - bloco.h, w: bloco.w, h: bloco.h };
        if (!ocupados.some((o) => colideCom(r, o, folga))) {
          lugar = { x, y: r.y };
          break;
        }
      }
      if (lugar) break;
    }
    if (!lugar) return null;
    ocupados.push({ x: lugar.x, y: lugar.y, w: bloco.w, h: bloco.h });
    for (const v of bloco.vistas) out.push({ idx: v.medida.idx, x: lugar.x + v.x, y: lugar.y + v.y, w: v.medida.w, h: v.medida.h, escala: v.medida.escala });
  }
  return out;
}

/** Passo de largura testado para o bloco compacto (mm). */
const PASSO_BLOCO_MM = 10;
/** Folga entre as vistas do mesmo bloco: menor que a da folha, para o grupo se ler junto. */
const FOLGA_NO_BLOCO_MM = 3;

/** Vistas de um elemento, na ordem de leitura, encaixadas pelos cantos numa largura; `null` quando passam da altura. */
function blocoNaLargura(medidas: readonly Medida[], largura: number, altura: number, folga: number): Bloco | null {
  const regiao = { x0: 0, y0: -altura, x1: largura, y1: 0 };
  const postas: Colocado[] = [];
  for (const m of medidas) {
    const [posta] = empacotarPorContorno({ vistas: [{ medida: m, x: 0, y: 0 }], w: m.w, h: m.h }, regiao, postas, folga, -Infinity) ?? [];
    if (!posta) return null;
    postas.push(posta);
  }
  const base = Math.min(...postas.map((c) => c.y));
  const porIdx = new Map(medidas.map((m) => [m.idx, m]));
  return {
    vistas: postas.map((c) => ({ medida: porIdx.get(c.idx)!, x: c.x, y: c.y - base })),
    w: Math.max(...postas.map((c) => c.x + c.w)),
    h: -base,
  };
}

/** No máximo estes formatos por bloco entram na escolha da folha (amostra do mais estreito ao mais largo). */
const MAX_FORMATOS = 12;

/** Arranjo de um bloco só pelas medidas (índices locais): a mesma peça é medida muitas vezes até a folha fechar. */
interface Arranjo {
  w: number;
  h: number;
  vistas: { i: number; x: number; y: number }[];
}
const ARRANJOS = new Map<string, Arranjo[]>();

function arranjosDoBloco(medidas: readonly Medida[], larguraTotal: number, alturaTotal: number, folga: number): Arranjo[] {
  const locais: Medida[] = medidas.map((m, i) => ({ ...m, idx: i }));
  const todos: Bloco[] = [];
  // Ordem de leitura e, para fechar os vazios, a vista principal seguida das demais da mais alta à mais baixa.
  const [principal, ...demais] = locais;
  const cmpTamanho = (a: number, b: number): number => (Math.abs(a - b) > 1e-6 ? b - a : 0);
  const ordens = [locais, [principal!, ...demais.sort((a, b) => cmpTamanho(a.h, b.h) || cmpTamanho(a.w, b.w) || a.idx - b.idx)]];
  for (let largura = Math.max(...locais.map((m) => m.w)); largura <= larguraTotal + EPS; largura += PASSO_BLOCO_MM) {
    for (const ordem of ordens) {
      const b = blocoNaLargura(ordem, largura, alturaTotal, folga);
      if (b) todos.push(b);
    }
  }
  const area = (b: Bloco): number => b.w * b.h;
  todos.sort((a, b) => area(a) - area(b) || a.h - b.h);
  const bons = todos.filter(
    (b, i) => area(b) <= area(todos[0]!) * 1.34 && !todos.slice(0, i).some((o) => o.w <= b.w + EPS && o.h <= b.h + EPS),
  );
  const [menor, ...outros] = bons;
  outros.sort((a, b) => a.w - b.w);
  const passo = Math.max(1, (outros.length - 1) / (MAX_FORMATOS - 2));
  const amostra = outros.length < MAX_FORMATOS ? outros : Array.from({ length: MAX_FORMATOS - 1 }, (_, k) => outros[Math.round(k * passo)]!);
  return (menor ? [menor, ...amostra] : []).map((b) => ({ w: b.w, h: b.h, vistas: b.vistas.map((v) => ({ i: v.medida.idx, x: v.x, y: v.y })) }));
}

/**
 * Formatos possíveis do bloco de um elemento: entre os que gastam até um terço a mais de papel que o menor, só os que
 * nenhum outro vence em largura e altura ao mesmo tempo. O primeiro é o de menor área.
 */
function formatosDoBloco(u: Unidade, ctx: ContextoFolha): Bloco[] {
  const larguraTotal = ctx.inner.x1 - ctx.inner.x0;
  const alturaTotal = ctx.inner.y1 - ctx.inner.y0;
  const folga = Math.min(FOLGA_NO_BLOCO_MM, ctx.folga);
  const chave = `${larguraTotal}x${alturaTotal}/${folga}:${u.medidas.map((m) => `${m.w},${m.h}`).join(';')}`;
  let arranjos = ARRANJOS.get(chave);
  if (!arranjos) {
    arranjos = arranjosDoBloco(u.medidas, larguraTotal, alturaTotal, folga);
    if (ARRANJOS.size >= 500) ARRANJOS.clear();
    ARRANJOS.set(chave, arranjos);
  }
  return arranjos.map((a) => ({ w: a.w, h: a.h, vistas: a.vistas.map((v) => ({ medida: u.medidas[v.i]!, x: v.x, y: v.y })) }));
}

/** X mais à esquerda (a partir de `xStart`) livre de obstáculos para a caixa `w×h` em `y`, respeitando a margem. */
function xLivreEmLinha(xStart: number, y: number, w: number, h: number, obstaculos: readonly RetanguloMm[], inner: Caixa, folga: number): number | null {
  let x = Math.max(inner.x0, xStart);
  for (let passo = 0; passo < obstaculos.length + 2; passo++) {
    if (x + w > inner.x1 + EPS) return null;
    const r = { x, y, w, h };
    const bat = obstaculos.find((o) => colideCom(r, o, folga));
    if (!bat) return x;
    const proximo = bat.x + bat.w + folga;
    if (proximo <= x + EPS) return null;
    x = proximo;
  }
  return null;
}

/**
 * O formato do bloco que cabe na linha de topo `yTop`, a partir de `xStart` e desviando dos obstáculos: o de menor altura
 * (no empate, menor largura). Um formato baixo e largo que bate num obstáculo cede a vez a um mais estreito.
 */
function blocoNaLinha(
  opcoes: readonly Bloco[],
  xStart: number,
  yTop: number,
  obstaculos: readonly RetanguloMm[],
  inner: Caixa,
  folga: number,
): { bloco: Bloco; x: number; y: number } | null {
  for (const bloco of [...opcoes].sort((a, b) => a.h - b.h || a.w - b.w)) {
    if (bloco.w > inner.x1 - xStart + EPS || bloco.h > yTop - inner.y0 + EPS) continue;
    const y = yTop - bloco.h;
    const x = xLivreEmLinha(xStart, y, bloco.w, bloco.h, obstaculos, inner, folga);
    if (x !== null) return { bloco, x, y };
  }
  return null;
}

/**
 * Põe os blocos compactos dos elementos em LINHAS a partir da margem esquerda (sem escadinha): cada linha fica
 * topo-alinhada e os blocos seguintes só entram à direita na mesma linha; quando não cabem, abrem a linha de baixo
 * na margem. A altura da linha é a do bloco mais alto. Evita selo, legendas e vistas já existentes.
 */
function empacotarCompactosEmLinhas(unidades: readonly Unidade[], ocupados: readonly RetanguloMm[], ctx: ContextoFolha): Colocado[] | null {
  const total = unidades.reduce((n, u) => n + u.medidas.length, 0);
  if (total === 0) return [];
  const papel = unidades.reduce((s, u) => s + u.medidas.reduce((a, m) => a + m.w * m.h, 0), 0);
  if (papel > (ctx.inner.x1 - ctx.inner.x0) * (ctx.inner.y1 - ctx.inner.y0)) return null;
  const formatos = unidades.map((u) => formatosDoBloco(u, ctx));
  if (formatos.some((f) => f.length === 0)) return null;
  const { inner, folga } = ctx;
  const out: Colocado[] = [];
  const blocosPostos: RetanguloMm[] = [];
  const todos = () => [...ocupados, ...blocosPostos];
  let rowTop = inner.y1;
  let rowHeight = 0;
  let xCursor = inner.x0;
  let rowUsed = false;
  for (const opcoes of formatos) {
    let escolhido: { bloco: Bloco; x: number; y: number } | null = null;
    if (rowUsed) {
      escolhido = blocoNaLinha(opcoes, xCursor, rowTop, todos(), inner, folga);
      if (!escolhido) {
        rowTop = rowTop - rowHeight - folga;
        rowHeight = 0;
        xCursor = inner.x0;
        rowUsed = false;
      }
    }
    if (!escolhido) {
      const ys = [...new Set([rowTop, ...todos().map((o) => o.y - folga)])]
        .filter((y) => y <= rowTop + EPS)
        .sort((a, b) => b - a);
      for (const yTop of ys) {
        escolhido = blocoNaLinha(opcoes, inner.x0, yTop, todos(), inner, folga);
        if (escolhido) {
          rowTop = yTop;
          break;
        }
      }
      if (!escolhido) return null;
    }
    const { bloco, x, y } = escolhido;
    for (const v of bloco.vistas) {
      out.push({ idx: v.medida.idx, x: x + v.x, y: y + v.y, w: v.medida.w, h: v.medida.h, escala: v.medida.escala });
    }
    blocosPostos.push({ x, y, w: bloco.w, h: bloco.h });
    xCursor = x + bloco.w + folga;
    rowHeight = Math.max(rowHeight, bloco.h);
    rowUsed = true;
  }
  return out;
}

/**
 * Tabelas ancoradas ao próprio grupo: cada tabela de peça procura o lugar livre mais próximo do retângulo dos desenhos
 * daquela peça (ao lado ou abaixo, inclusive nos vãos livres do próprio grupo), sem se soltar na folha.
 */
function empacotarTabelasJuntoDoGrupo(
  tabelas: readonly Medida[],
  colocadosDes: readonly Colocado[],
  medidasPorIndice: ReadonlyMap<number, Medida>,
  ocupadosBase: readonly RetanguloMm[],
  ctx: ContextoFolha,
): Colocado[] | null {
  const { inner, folga } = ctx;
  const grupos = new Map<string, RetanguloMm>();
  for (const c of colocadosDes) {
    const el = medidasPorIndice.get(c.idx)?.vista.elemento;
    if (!el) continue;
    const g = grupos.get(el);
    if (!g) grupos.set(el, { x: c.x, y: c.y, w: c.w, h: c.h });
    else {
      const x1 = Math.max(g.x + g.w, c.x + c.w);
      const y1 = Math.max(g.y + g.h, c.y + c.h);
      g.x = Math.min(g.x, c.x);
      g.y = Math.min(g.y, c.y);
      g.w = x1 - g.x;
      g.h = y1 - g.y;
    }
  }
  const postos: RetanguloMm[] = [...ocupadosBase, ...colocadosDes.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }))];
  const out: Colocado[] = [];
  for (const m of [...tabelas].sort((a, b) => a.idx - b.idx)) {
    const grupo = m.vista.elemento ? grupos.get(m.vista.elemento) : undefined;
    if (!grupo) return null;
    const xs = new Set<number>([
      inner.x0,
      inner.x1 - m.w,
      grupo.x,
      grupo.x + grupo.w - m.w,
      grupo.x + grupo.w + folga,
      grupo.x - m.w - folga,
    ]);
    const ys = new Set<number>([
      inner.y0,
      inner.y1 - m.h,
      grupo.y,
      grupo.y + grupo.h - m.h,
      grupo.y - m.h - folga,
      grupo.y + grupo.h + folga,
    ]);
    for (const o of postos) {
      xs.add(o.x);
      xs.add(o.x + o.w + folga);
      xs.add(o.x - m.w - folga);
      ys.add(o.y);
      ys.add(o.y - m.h - folga);
      ys.add(o.y + o.h + folga);
    }
    let melhor: { x: number; y: number; score: number } | null = null;
    for (const y of ys) {
      if (y < inner.y0 - EPS || y + m.h > inner.y1 + EPS) continue;
      for (const x of xs) {
        if (x < inner.x0 - EPS || x + m.w > inner.x1 + EPS) continue;
        const r = { x, y, w: m.w, h: m.h };
        if (postos.some((o) => colideCom(r, o, folga))) continue;
        const dx = Math.max(0, r.x - (grupo.x + grupo.w), grupo.x - (r.x + r.w));
        const dy = Math.max(0, r.y - (grupo.y + grupo.h), grupo.y - (r.y + r.h));
        const acima = r.y >= grupo.y + grupo.h - EPS ? 1.5 : 0;
        const score = Math.hypot(dx, dy) + acima;
        if (!melhor || score < melhor.score - EPS || (Math.abs(score - melhor.score) <= EPS && (y > melhor.y + EPS || (Math.abs(y - melhor.y) <= EPS && x < melhor.x - EPS)))) {
          melhor = { x, y, score };
        }
      }
    }
    if (!melhor) return null;
    out.push({ idx: m.idx, x: melhor.x, y: melhor.y, w: m.w, h: m.h, escala: m.escala });
    postos.push({ x: melhor.x, y: melhor.y, w: m.w, h: m.h });
  }
  return out;
}

/** Põe o bloco compacto de cada elemento na folha (encaixe por contorno; formato clássico). */
function empacotarCompactos(unidades: readonly Unidade[], ocupados: readonly RetanguloMm[], ctx: ContextoFolha): Colocado[] | null {
  const total = unidades.reduce((n, u) => n + u.medidas.length, 0);
  const papel = unidades.reduce((s, u) => s + u.medidas.reduce((a, m) => a + m.w * m.h, 0), 0);
  if (papel > (ctx.inner.x1 - ctx.inner.x0) * (ctx.inner.y1 - ctx.inner.y0)) return null;
  const formatos = unidades.map((u) => formatosDoBloco(u, ctx));
  if (formatos.some((f) => f.length === 0)) return null;
  const maiorPrimeiro = (medida: (b: Bloco) => number): Bloco[][] => [...formatos].sort((a, b) => medida(b[0]!) - medida(a[0]!));
  for (const ordem of [formatos, maiorPrimeiro((b) => b.h)]) {
    const ocupadosAgora: RetanguloMm[] = [...ocupados];
    const out: Colocado[] = [];
    for (const opcoes of ordem) {
      let melhor: { postos: Colocado[]; base: number } | null = null;
      for (const bloco of opcoes) {
        const postos = empacotarPorContorno(bloco, ctx.inner, ocupadosAgora, ctx.folga, melhor?.base ?? -Infinity);
        if (!postos) continue;
        // Não deixa o bloco empurrado para o meio com vazio à esquerda: ou encosta na margem esquerda, ou tem
        // uma vista encostada à sua esquerda (na mesma faixa vertical). Sem isso, a folha quebra e o bloco começa à esquerda.
        const minX = Math.min(...postos.map((c) => c.x));
        const y0 = Math.min(...postos.map((c) => c.y));
        const y1 = Math.max(...postos.map((c) => c.y + c.h));
        const naMargem = minX <= ctx.inner.x0 + 0.01;
        const encostado = ocupadosAgora.some((o) => {
          const ox1 = o.x + o.w;
          return ox1 <= minX + 0.01 && ox1 >= minX - 16 && o.y < y1 - 0.01 && o.y + o.h > y0 + 0.01;
        });
        if (!naMargem && !encostado) continue;
        melhor = { postos, base: Math.min(...postos.map((c) => c.y)) };
      }
      if (!melhor) break;
      out.push(...melhor.postos);
      ocupadosAgora.push(...melhor.postos);
    }
    if (out.length === total) return out;
  }
  return null;
}

/**
 * Coloca as vistas do bloco, sem mudar o arranjo entre elas, no lugar livre mais alto e mais à esquerda, desde que a
 * base fique acima de `baseMinima` (o melhor formato já achado).
 */
function empacotarPorContorno(bloco: Bloco, regiao: Caixa, ocupados: readonly RetanguloMm[], folga: number, baseMinima: number, toleranciaMm?: number): Colocado[] | null {
  const xs = [...new Set([regiao.x0, ...ocupados.flatMap((o) => bloco.vistas.map((v) => o.x + o.w + folga - v.x))])]
    .filter((x) => x >= regiao.x0 - EPS && x + bloco.w <= regiao.x1 + EPS)
    .sort((a, b) => a - b);
  const piso = Math.max(regiao.y0 - EPS, baseMinima + EPS);
  const candidatos: { x: number; y: number }[] = [];
  for (const x of xs) {
    // Desce do topo da folha até livrar tudo o que já está posto.
    let y = regiao.y1 - bloco.h;
    let desceu = true;
    while (desceu && y >= piso) {
      desceu = false;
      for (const v of bloco.vistas) {
        for (const o of ocupados) {
          if (!colideCom({ x: x + v.x, y: y + v.y, w: v.medida.w, h: v.medida.h }, o, folga)) continue;
          y = o.y - folga - v.y - v.medida.h;
          desceu = true;
        }
      }
    }
    if (y >= piso) candidatos.push({ x, y });
  }
  if (candidatos.length === 0) return null;
  // Alinhamento à esquerda sem perder aproveitamento: entre os cantos livres, descarta os que ficam mais de
  // `TOLERANCIA_ESQUERDA` abaixo do melhor topo e fica com o menor x (no empate, o mais alto).
  const melhorY = Math.max(...candidatos.map((c) => c.y));
  const tolerancia = toleranciaMm ?? Math.min(40, Math.max(12, bloco.h * 0.2));
  const bons = candidatos.filter((c) => c.y >= melhorY - tolerancia - EPS);
  bons.sort((a, b) => a.x - b.x || b.y - a.y);
  const { x, y } = bons[0]!;
  return bloco.vistas.map((v) => ({ idx: v.medida.idx, x: x + v.x, y: y + v.y, w: v.medida.w, h: v.medida.h, escala: v.medida.escala }));
}

/** Tabelas à direita, em colunas de mesma largura preenchidas de cima para baixo; quebram a coluna sozinhas. */
function empacotarTabelasDireita(
  tabelas: readonly Medida[],
  ctx: ContextoFolha,
  obstaculos: readonly RetanguloMm[],
): Colocado[] | null {
  if (tabelas.length === 0) return [];
  const { inner, folga } = ctx;
  const colW = Math.max(...tabelas.map((t) => t.w));
  const larguraUtil = inner.x1 - inner.x0;
  if (colW > larguraUtil + EPS) return null;
  const out: Colocado[] = [];
  const ordenadas = [...tabelas].sort((a, b) => a.idx - b.idx);
  let coluna = 0;
  let cursorY = inner.y1;
  const inicioColuna = (k: number): { x: number; y: number } => ({
    x: inner.x1 - (k + 1) * colW - k * folga,
    y: inner.y1,
  });
  let atual = inicioColuna(0);
  for (const m of ordenadas) {
    let colocado: { x: number; y: number } | null = null;
    const maxColunas = Math.max(1, Math.floor((larguraUtil + folga + EPS) / (colW + folga)));
    for (let tentativa = 0; tentativa <= maxColunas && !colocado; tentativa++) {
      if (atual.x < inner.x0 - EPS) return null;
      const x = atual.x + colW - m.w;
      let y = cursorY - m.h;
      // Desce na mesma coluna desviando dos obstáculos (vistas já na folha), em vez de desistir da coluna inteira.
      for (let passo = 0; passo < obstaculos.length + 2 && y >= inner.y0 - EPS; passo++) {
        const r = { x, y, w: m.w, h: m.h };
        const bat = obstaculos.filter((o) => colideCom(r, o, folga)).sort((a, b) => b.y - a.y)[0];
        if (!bat) {
          if (dentro(r, inner)) {
            colocado = { x, y };
            break;
          }
          break;
        }
        const abaixo = bat.y - folga - m.h;
        if (!(abaixo < y - EPS)) break;
        y = abaixo;
      }
      if (colocado) break;
      coluna += 1;
      atual = inicioColuna(coluna);
      cursorY = inner.y1;
    }
    if (!colocado) return null;
    out.push({ idx: m.idx, x: colocado.x, y: colocado.y, w: m.w, h: m.h, escala: m.escala });
    cursorY = colocado.y - folga;
  }
  return out;
}

/** Tabelas abaixo dos desenhos: colunas lado a lado com altura máxima `alturaFaixa`. */
function empacotarTabelasFaixa(
  tabelas: readonly Medida[],
  alturaFaixa: number,
  ctx: ContextoFolha,
  obstaculos: readonly RetanguloMm[],
): { colocados: Colocado[]; topo: number } | null {
  if (tabelas.length === 0) return { colocados: [], topo: ctx.inner.y0 };
  const { inner, folga } = ctx;
  const colW = Math.max(...tabelas.map((t) => t.w));
  const maxCols = Math.floor((inner.x1 - inner.x0 + folga + EPS) / (colW + folga));
  if (maxCols < 1) return null;
  const topo = inner.y0 + alturaFaixa;
  if (topo > inner.y1 + EPS) return null;
  const ordenadas = [...tabelas].sort((a, b) => a.idx - b.idx);
  const out: Colocado[] = [];
  let coluna = 0;
  let cursorY = topo;
  for (const m of ordenadas) {
    let colocado: { x: number; y: number } | null = null;
    for (let tentativa = 0; tentativa < maxCols + 1; tentativa++) {
      if (coluna >= maxCols) return null;
      const x = inner.x0 + coluna * (colW + folga);
      const y = cursorY - m.h;
      if (y >= inner.y0 - EPS) {
        const r = { x, y, w: m.w, h: m.h };
        if (dentro(r, inner) && !obstaculos.some((o) => colideCom(r, o, folga))) {
          colocado = { x, y };
          break;
        }
      }
      coluna += 1;
      cursorY = topo;
    }
    if (!colocado) return null;
    out.push({ idx: m.idx, x: colocado.x, y: colocado.y, w: m.w, h: m.h, escala: m.escala });
    cursorY = colocado.y - folga;
  }
  return { colocados: out, topo };
}

interface LayoutUmaFolha {
  colocados: Colocado[];
}

function empacotarUmaFolha(
  medidas: readonly Medida[],
  ctx: ContextoFolha,
): LayoutUmaFolha | null {
  const { inner, selo, folga } = ctx;
  if (medidas.length === 0) return { colocados: [] };
  const legendas = medidas.filter((m) => m.vista.tipo === 'legenda');
  const tabelas = medidas.filter((m) => m.vista.tipo === 'tabela');
  const desenhos = medidas.filter((m) => m.vista.tipo !== 'legenda' && m.vista.tipo !== 'tabela');
  const baseObst: RetanguloMm[] = [...ctx.obstaculos, ...(selo ? [selo] : [])];
  const colocadosLegendas = posicionarLegendas(legendas, ctx, baseObst);
  if (!colocadosLegendas) return null;
  const obstaculos: RetanguloMm[] = [...baseObst, ...colocadosLegendas.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }))];
  for (const c of colocadosLegendas) {
    if (!dentro(c, inner) || (selo && sobrepoe(c, selo))) return null;
  }
  const larguraTotal = inner.x1 - inner.x0;
  const alturaTotal = inner.y1 - inner.y0;

  if (ctx.porCantos) {
    if (ctx.blocosCompactos && ctx.linhasAlinhadas) {
      // O resumo da folha (tabela sem peça) entra primeiro, no canto superior direito; as linhas desviam dele e as
      // tabelas de cada peça ficam nos espaços que sobram.
      const daFolha = empacotarTabelasDireita(tabelas.filter((t) => !t.vista.elemento), ctx, obstaculos);
      if (!daFolha) return null;
      const comResumo = [...obstaculos, ...daFolha.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }))];
      const colocadosDes = empacotarCompactosEmLinhas(montarUnidades(desenhos), comResumo, ctx);
      if (!colocadosDes) return null;
      const porIndice = new Map(medidas.map((m) => [m.idx, m]));
      const dasPecas = empacotarTabelasJuntoDoGrupo(tabelas.filter((t) => t.vista.elemento), colocadosDes, porIndice, comResumo, ctx);
      if (!dasPecas) return null;
      const colocados = [...colocadosLegendas, ...daFolha, ...dasPecas, ...colocadosDes];
      return validarLayout(colocados, medidas, ctx) ? { colocados } : null;
    }
    const colocadosTabelas = empacotarTabelasDireita(tabelas, ctx, obstaculos);
    if (!colocadosTabelas) return null;
    const ocupados = [...obstaculos, ...colocadosTabelas.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h }))];
    const colocadosDes = ctx.blocosCompactos
      ? empacotarCompactos(montarUnidades(desenhos), ocupados, ctx)
      : empacotarPorCantos(montarBlocos(desenhos, larguraTotal, folga, ctx.larguraUnidade, alturaTotal), inner, ocupados, folga);
    if (!colocadosDes) return null;
    const colocados = [...colocadosLegendas, ...colocadosTabelas, ...colocadosDes];
    return validarLayout(colocados, medidas, ctx) ? { colocados } : null;
  }

  if (tabelas.length === 0) {
    if (desenhos.some((d) => d.w > larguraTotal + EPS || d.h > alturaTotal + EPS)) return null;
    const blocos = montarBlocos(desenhos, larguraTotal, folga, ctx.larguraUnidade);
    const colocados = empacotarBlocos(blocos, inner, obstaculos, folga);
    if (!colocados) return null;
    return { colocados: [...colocadosLegendas, ...colocados] };
  }
  if (desenhos.length === 0) {
    const colocadosTabelas = empacotarTabelasDireita(tabelas, ctx, obstaculos);
    if (!colocadosTabelas) return null;
    return { colocados: [...colocadosLegendas, ...colocadosTabelas] };
  }

  // Modo 1: tabelas à direita, desenhos na região restante à esquerda.
  const colocadosTabelas = empacotarTabelasDireita(tabelas, ctx, obstaculos);
  if (colocadosTabelas) {
    const limiteEsq = Math.min(...colocadosTabelas.map((c) => c.x)) - folga;
    const regiaoDesenhos: Caixa = { x0: inner.x0, y0: inner.y0, x1: limiteEsq, y1: inner.y1 };
    if (regiaoDesenhos.x1 - regiaoDesenhos.x0 > EPS) {
      const larguraReg = regiaoDesenhos.x1 - regiaoDesenhos.x0;
      if (!desenhos.some((d) => d.w > larguraReg + EPS || d.h > alturaTotal + EPS)) {
        const blocos = montarBlocos(desenhos, larguraReg, folga, ctx.larguraUnidade);
        const colocadosDes = empacotarBlocos(blocos, regiaoDesenhos, obstaculos, folga);
        if (colocadosDes) {
          const colocados = [...colocadosLegendas, ...colocadosTabelas, ...colocadosDes];
          return validarLayout(colocados, medidas, ctx) ? { colocados } : null;
        }
      }
    }
  }

  // Modo 2: tabelas abaixo dos desenhos, ocupando a faixa inferior em colunas; busca a menor faixa possível.
  const buscaFaixa = (altura: number): { colocados: Colocado[]; topo: number } | null =>
    empacotarTabelasFaixa(tabelas, altura, ctx, obstaculos);
  let baixo = 0;
  let alto = alturaTotal;
  if (!buscaFaixa(alto)) return null;
  for (let i = 0; i < 28; i++) {
    const meio = (baixo + alto) / 2;
    if (buscaFaixa(meio)) alto = meio;
    else baixo = meio;
  }
  const tab = buscaFaixa(alto + 1e-4);
  if (!tab) return null;
  const topoDesenhos = tab.topo + (tab.colocados.length > 0 ? folga : 0);
  const regiaoDesenhos: Caixa = { x0: inner.x0, y0: topoDesenhos, x1: inner.x1, y1: inner.y1 };
  if (regiaoDesenhos.y1 - regiaoDesenhos.y0 <= EPS) return null;
  const blocos = montarBlocos(desenhos, larguraTotal, folga, ctx.larguraUnidade);
  const colocadosDes = empacotarBlocos(blocos, regiaoDesenhos, obstaculos, folga);
  if (!colocadosDes) return null;
  const colocados = [...colocadosLegendas, ...tab.colocados, ...colocadosDes];
  return validarLayout(colocados, medidas, ctx) ? { colocados } : null;
}

/**
 * Depois que as folhas estão fechadas, corrige um bloco compacto que ficou empurrado ao meio com vazio à esquerda
 * (apoiado à esquerda só por uma tira fina de outra vista): tenta colocá-lo na margem esquerda, mantendo o arranjo
 * interno e a mesma folha, se houver lugar livre. Não mexe no que já está na margem nem nos blocos apoiados por
 * uma vista inteira à esquerda (duas colunas de propósito).
 */
function alinharBlocosNaMargem(colocados: readonly Colocado[], medidasPorIndice: ReadonlyMap<number, Medida>, ctx: ContextoFolha): Colocado[] {
  if (!ctx.blocosCompactos || ctx.linhasAlinhadas) return [...colocados];
  const grupos = new Map<string, number[]>();
  for (let i = 0; i < colocados.length; i++) {
    const m = medidasPorIndice.get(colocados[i]!.idx);
    if (!m || (m.vista.tipo === 'tabela' || m.vista.tipo === 'legenda') || !m.vista.elemento) continue;
    const l = grupos.get(m.vista.elemento);
    if (l) l.push(i);
    else grupos.set(m.vista.elemento, [i]);
  }
  let out = colocados.map((c) => ({ ...c }));
  for (const indices of grupos.values()) {
    const bloco = indices.map((i) => out[i]!);
    const minX = Math.min(...bloco.map((c) => c.x));
    if (minX <= ctx.inner.x0 + 0.01) continue;
    const minY = Math.min(...bloco.map((c) => c.y));
    const maxX = Math.max(...bloco.map((c) => c.x + c.w));
    const maxY = Math.max(...bloco.map((c) => c.y + c.h));
    const altura = maxY - minY;
    const apoio = Math.max(0, ...out
      .filter((_, i) => !indices.includes(i))
      .map((o) => ({ o, ox1: o.x + o.w }))
      .filter(({ o, ox1 }) => ox1 <= minX + 0.01 && ox1 >= minX - 16 && o.y < maxY - 0.01 && o.y + o.h > minY + 0.01)
      .map(({ o }) => Math.min(o.y + o.h, maxY) - Math.max(o.y, minY)));
    if (apoio >= altura * 0.3) continue;
    const pseudo: Bloco = {
      w: maxX - minX,
      h: altura,
      vistas: bloco.map((c) => ({ medida: medidasPorIndice.get(c.idx)!, x: c.x - minX, y: c.y - minY })),
    };
    const outros: RetanguloMm[] = [
      ...ctx.obstaculos,
      ...(ctx.selo ? [ctx.selo] : []),
      ...out.filter((_, i) => !indices.includes(i)).map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h })),
    ];
    const postos = empacotarPorContorno(pseudo, ctx.inner, outros, ctx.folga, -Infinity, 1e9);
    if (!postos) continue;
    const novoMinX = Math.min(...postos.map((c) => c.x));
    if (novoMinX > ctx.inner.x0 + 0.01) continue;
    const novoMinY = Math.min(...postos.map((c) => c.y));
    const dx = novoMinX - minX;
    const dy = novoMinY - minY;
    for (const i of indices) out[i] = { ...out[i]!, x: out[i]!.x + dx, y: out[i]!.y + dy };
    out = out.map((c) => ({ ...c }));
  }
  return out;
}

function validarLayout(colocados: readonly Colocado[], medidas: readonly Medida[], ctx: ContextoFolha): boolean {
  if (colocados.length !== medidas.length) return false;
  const { inner, selo } = ctx;
  for (let i = 0; i < colocados.length; i++) {
    const a = colocados[i]!;
    if (!dentro(a, inner)) return false;
    if (selo && sobrepoe(a, selo)) return false;
    if (ctx.obstaculos.some((o) => sobrepoe(a, o))) return false;
    for (let j = i + 1; j < colocados.length; j++) {
      if (sobrepoe(a, colocados[j]!)) return false;
    }
  }
  return true;
}

function areaLivreDe(inner: Caixa, selo: RetanguloMm | null, obstaculos: readonly RetanguloMm[]): number {
  const total = Math.max(0, inner.x1 - inner.x0) * Math.max(0, inner.y1 - inner.y0);
  let ocupada = selo ? selo.w * selo.h : 0;
  for (const o of obstaculos) ocupada += o.w * o.h;
  return Math.max(1, total - ocupada);
}

function folhaDeColocados(
  colocados: readonly Colocado[],
  medidasPorIndice: ReadonlyMap<number, Medida>,
  indiceFolha: number,
  areaLivre: number,
): FolhaDistribuida {
  const vistas: VistaDistribuida[] = colocados.map((c) => {
    const m = medidasPorIndice.get(c.idx)!;
    return {
      id: m.vista.id,
      tipo: m.vista.tipo,
      ...(m.vista.elemento !== undefined ? { elemento: m.vista.elemento } : {}),
      folha: indiceFolha,
      x: c.x,
      y: c.y,
      w: c.w,
      h: c.h,
      escala: c.escala,
      ordem: m.idx,
      ...(m.vista.meta !== undefined ? { meta: m.vista.meta } : {}),
    };
  });
  vistas.sort((a, b) => a.ordem - b.ordem);
  const area = vistas.reduce((s, v) => s + v.w * v.h, 0);
  return {
    indice: indiceFolha,
    numero: `A-${101 + indiceFolha}`,
    vistas,
    areaVistasMm2: area,
    ocupacao: areaLivre > 0 ? area / areaLivre : 0,
  };
}

/**
 * Distribui as vistas na folha (ou em folhas, quando nem a menor escala padrão cabe). Puro e determinístico: a mesma
 * entrada devolve sempre a mesma saída, sem tocar em tela, projeto ou cache.
 */
export function distribuirVistas(
  vistas: readonly VistaDistribuivel[],
  folha: FolhaEntrada = {},
  opcoes: OpcoesDistribuicao = {},
): ResultadoDistribuicao {
  const { inner, selo, obstaculos } = normalizarFolha(folha);
  const folga = Number.isFinite(opcoes.folgaMm) && (opcoes.folgaMm ?? 0) >= 0 ? opcoes.folgaMm! : FOLGA_DISTRIBUICAO_MM;
  const textoMin = Number.isFinite(opcoes.textoMinMm) && (opcoes.textoMinMm ?? 0) >= 0 ? opcoes.textoMinMm! : TEXTO_MINIMO_DISTRIBUICAO_MM;
  const escalas = [...new Set((opcoes.escalas ?? ESCALAS_PADRAO_DISTRIBUICAO).filter((s) => Number.isFinite(s) && s > 0))].sort((a, b) => a - b);
  const listaEscalas = escalas.length > 0 ? escalas : [...ESCALAS_PADRAO_DISTRIBUICAO];
  const larguraUnidade = opcoes.larguraUnidadeMm !== undefined && opcoes.larguraUnidadeMm > 0 ? opcoes.larguraUnidadeMm : Infinity;
  const blocosCompactos = opcoes.blocosCompactos === true;
  const linhasAlinhadas = opcoes.linhasAlinhadas === true;
  const ctx: ContextoFolha = {
    inner,
    selo,
    obstaculos,
    folga,
    areaLivre: areaLivreDe(inner, selo, obstaculos),
    larguraUnidade,
    porCantos: opcoes.porCantos === true || blocosCompactos,
    blocosCompactos,
    linhasAlinhadas,
  };
  if (vistas.length === 0) {
    return { folhas: [], vistas: [], escala: listaEscalas[0]!, areaUtilMm2: ctx.areaLivre, ocupacao: 0 };
  }

  // 1) Maior escala padrão (menor denominador) em que todas as vistas cabem numa folha.
  let escalaEscolhida: number | null = null;
  let layoutUnico: LayoutUmaFolha | null = null;
  for (const s of listaEscalas) {
    if (!vistas.every((v) => legivel(v, s, textoMin))) continue;
    const medidas = medidasNaEscala(vistas, s);
    const layout = empacotarUmaFolha(medidas, ctx);
    if (layout) {
      escalaEscolhida = s;
      layoutUnico = layout;
      break;
    }
  }

  if (layoutUnico && escalaEscolhida !== null) {
    const medidas = medidasNaEscala(vistas, escalaEscolhida);
    const porIndice = new Map(medidas.map((m) => [m.idx, m]));
    const f = folhaDeColocados(alinharBlocosNaMargem(layoutUnico.colocados, porIndice, ctx), porIndice, 0, ctx.areaLivre);
    const resultadoVistas = f.vistas.map((v) => ({ ...v }));
    return {
      folhas: [f],
      vistas: resultadoVistas,
      escala: escalaEscolhida,
      areaUtilMm2: ctx.areaLivre,
      ocupacao: f.ocupacao,
    };
  }

  // 2) Não coube em nenhuma escala: mantém a menor escala legível e divide em folhas (A-101, A-102, ...).
  const legiveis = listaEscalas.filter((s) => vistas.every((v) => legivel(v, s, textoMin)));
  const escalaFallback = legiveis.length > 0 ? legiveis[legiveis.length - 1]! : listaEscalas[0]!;
  const medidas = medidasNaEscala(vistas, escalaFallback);
  const porIndice = new Map(medidas.map((m) => [m.idx, m]));
  const unidades = montarUnidades(medidas);
  const maxFolhas = Number.isFinite(opcoes.maxFolhas) && (opcoes.maxFolhas ?? 0) > 0 ? Math.floor(opcoes.maxFolhas!) : 10000;
  const paginas: Array<{ colocados: Colocado[]; medidas: Medida[] }> = [];
  let atual: Medida[] = [];
  // A mesma página é tentada mais de uma vez (ao olhar adiante e ao fechar).
  const paginasTentadas = new Map<string, LayoutUmaFolha | null>();
  const tentarPagina = (lista: readonly Medida[]): LayoutUmaFolha | null => {
    const chave = lista.map((m) => m.idx).join(',');
    let layout = paginasTentadas.get(chave);
    if (layout === undefined) {
      layout = empacotarUmaFolha(lista, ctx);
      paginasTentadas.set(chave, layout);
    }
    return layout;
  };
  const fila: Medida[][] = unidades.map((u) => [...u.medidas]);
  let guarda = 0;
  while (fila.length > 0) {
    if (++guarda > medidas.length * 4 + 100) throw new Error('Distribuição de vistas não convergiu.');
    const unidade = fila[0]!;
    const tentativa = [...atual, ...unidade];
    const layout = tentarPagina(tentativa);
    if (layout) {
      atual = tentativa;
      fila.shift();
      continue;
    }
    // Ainda cabe outro bloco inteiro do mesmo assunto nesta folha: aproveita antes de fechar a página. Não pula um
    // bloco que nem sozinho caberia numa folha vazia (ele precisa quebrar em vistas e ocupar o lugar que já tem).
    if (ctx.blocosCompactos && tentarPagina(unidade) !== null) {
      const proximo = fila.findIndex((u, i) => i > 0 && tentarPagina([...atual, ...u]) !== null);
      if (proximo > 0) {
        const [outro] = fila.splice(proximo, 1);
        atual = [...atual, ...outro!];
        continue;
      }
    }
    // Folha só com tabelas e legendas não se fecha: o bloco que não coube ao lado delas é quebrado em vistas.
    const soAuxiliares = ctx.porCantos && unidade.length > 1 && atual.every((m) => m.vista.tipo === 'tabela' || m.vista.tipo === 'legenda');
    if (atual.length > 0 && !soAuxiliares) {
      const fechado = tentarPagina(atual);
      if (!fechado) throw new Error('Falha ao fechar folha de vistas.');
      paginas.push({ colocados: fechado.colocados, medidas: atual });
      if (paginas.length >= maxFolhas) throw new Error('Limite de folhas excedido na distribuição de vistas.');
      atual = [];
      continue;
    }
    // A unidade sozinha não cabe: quebra em vistas individuais e tenta cada uma.
    if (unidade.length > 1) {
      fila.splice(0, 1, ...unidade.map((m) => [m]));
      continue;
    }
    const m = unidade[0]!;
    throw new Error(`A vista "${m.vista.id}" não cabe na folha na escala 1:${escalaFallback}.`);
  }
  if (atual.length > 0) {
    const fechado = tentarPagina(atual);
    if (!fechado) throw new Error('Falha ao fechar a última folha de vistas.');
    paginas.push({ colocados: fechado.colocados, medidas: atual });
  }
  const folhas = paginas.map((p, i) => folhaDeColocados(alinharBlocosNaMargem(p.colocados, porIndice, ctx), porIndice, i, ctx.areaLivre));
  const mediaOcup = folhas.length > 0 ? folhas.reduce((s, f) => s + f.ocupacao, 0) / folhas.length : 0;
  const vistasSaida = folhas.flatMap((f) => f.vistas.map((v) => ({ ...v }))).sort((a, b) => a.ordem - b.ordem || a.folha - b.folha);
  return {
    folhas,
    vistas: vistasSaida,
    escala: escalaFallback,
    areaUtilMm2: ctx.areaLivre,
    ocupacao: mediaOcup,
  };
}

/** Posição de uma vista já distribuída, em mm de papel (y para cima). */
export const retanguloDaVista = (v: Pick<VistaDistribuida, 'x' | 'y' | 'w' | 'h'>): RetanguloMm => ({
  x: v.x,
  y: v.y,
  w: v.w,
  h: v.h,
});
