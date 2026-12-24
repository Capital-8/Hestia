import type { Vec2 } from '@hestia/geom';
import type { FillOp, LabelOp, PlanDrawList, StrokeOp } from '../plan/types.ts';
import {
  corDoPapel,
  ESTILO_DESENHO_DETALHAMENTO,
  larguraTextoMm,
  ORDEM_CAMADAS,
  PALETAS,
  type PaletaDetalhe,
  type PapelTraco,
  type PerfilCor,
} from './estilo.ts';
import type { CaixaDesenho } from './tipos.ts';

const E = ESTILO_DESENHO_DETALHAMENTO;

export interface OpcoesTexto {
  fontMm?: number;
  center?: boolean;
  cor?: string;
}

export interface CaixaTextoMm {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Caixa aproximada de um texto em coordenadas do desenho (mesma largura estimada de `Pincel.texto`). */
export function caixaDoTexto(p: Pincel, at: Vec2, texto: string, opts: OpcoesTexto = {}): CaixaTextoMm {
  const fontMm = opts.fontMm ?? ESTILO_DESENHO_DETALHAMENTO.texto.corpoMm;
  const lw = p.m(larguraTextoMm(texto, fontMm));
  const x0 = opts.center ? at.x - lw / 2 : at.x;
  const linhas = texto.split('\n').length;
  return { x0, y0: at.y, x1: x0 + lw, y1: at.y + p.m(fontMm * 0.8 * linhas) };
}

export function caixasSeCruzam(a: CaixaTextoMm, b: CaixaTextoMm, folga = 0): boolean {
  return a.x0 - folga < b.x1 && b.x0 - folga < a.x1 && a.y0 - folga < b.y1 && b.y0 - folga < a.y1;
}

/**
 * Construtor de desenho em coordenadas do elemento (metros reais, y para cima) com as medidas de apresentação em mm de
 * papel da escala do desenho. Acumula fills/strokes/labels no formato `PlanDrawList` e calcula a caixa do conteúdo.
 * O texto fica com a linha de base em `at` (a convenção da prancha); `center` centra na horizontal.
 */
export class Pincel {
  readonly paleta: PaletaDetalhe;
  private readonly fills: FillOp[] = [];
  private readonly strokes: StrokeOp[] = [];
  private readonly labels: LabelOp[] = [];
  private readonly caixas: CaixaTextoMm[] = [];
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;

  constructor(
    readonly escala: number,
    readonly perfil: PerfilCor = 'mono',
  ) {
    this.paleta = PALETAS[perfil];
  }

  /** Milímetros de papel para a unidade do desenho (m reais): 1 mm de papel em 1:50 = 0,05 m. */
  m(mm: number): number {
    return (mm * this.escala) / 1000;
  }

  /** Unidade do desenho (m) para mm de papel. */
  mm(m: number): number {
    return (m * 1000) / this.escala;
  }

  private cresce(p: Vec2, folga = 0): void {
    this.minX = Math.min(this.minX, p.x - folga);
    this.minY = Math.min(this.minY, p.y - folga);
    this.maxX = Math.max(this.maxX, p.x + folga);
    this.maxY = Math.max(this.maxY, p.y + folga);
  }

  /** Garante que o ponto fique dentro da caixa do desenho (reserva espaço sem desenhar nada). */
  reservar(p: Vec2): void {
    this.cresce(p);
  }

  /** Traço de um papel (espessura e cor do estilo único). `mm` sobrescreve só a espessura. */
  linha(papel: PapelTraco, pts: readonly Vec2[], opts: { closed?: boolean; mm?: number; cor?: string } = {}): void {
    if (pts.length < 2) return;
    // Na tinta preta única as famílias de armadura se diferenciam pela espessura (arranque grosso).
    const mmFamilia = this.perfil === 'mono' ? (papel === 'barra-arranque' ? 1.05 : papel === 'barra-tirante' ? 1.4 : papel === 'barra-negativa' ? 0.45 : undefined) : undefined;
    const mm = opts.mm ?? mmFamilia ?? E.linhaMm[papel];
    for (const p of pts) this.cresce(p);
    this.strokes.push({
      pts: pts.map((p) => ({ x: p.x, y: p.y })),
      closed: opts.closed === true,
      widthPx: 1,
      papel: { mm, escala: this.escala },
      color: opts.cor ?? corDoPapel(this.paleta, papel),
      alpha: 1,
      role: papel,
    });
  }

  /** Segmento simples. */
  seg(papel: PapelTraco, a: Vec2, b: Vec2, opts: { mm?: number; cor?: string } = {}): void {
    this.linha(papel, [a, b], opts);
  }

  /** Preenchimento sólido de um polígono (sem hachura). */
  preencher(pts: readonly Vec2[], cor: string): void {
    for (const p of pts) this.cresce(p);
    this.fills.push({ polygons: [[pts.map((p) => ({ x: p.x, y: p.y }))]], color: cor, alpha: 1 });
  }

  /** Círculo cheio (barra em corte); o raio sai em mm de papel quando a barra real seria menor que o mínimo legível. */
  ponto(c: Vec2, raioRealM: number, cor: string): void {
    const r = Math.max(raioRealM, this.m(E.simbolo.pontoMinMm));
    const pts: Vec2[] = [];
    const n = 14;
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      pts.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    this.preencher(pts, cor);
  }

  /** Pontos de um arco (graus, anti-horário), do ângulo `a0` ao `a1`. */
  pontosArco(c: Vec2, r: number, a0: number, a1: number, passos = Math.max(4, Math.ceil(Math.abs(a1 - a0) / 15))): Vec2[] {
    const out: Vec2[] = [];
    for (let i = 0; i <= passos; i++) {
      const a = ((a0 + ((a1 - a0) * i) / passos) * Math.PI) / 180;
      out.push({ x: c.x + r * Math.cos(a), y: c.y + r * Math.sin(a) });
    }
    return out;
  }

  /** Arco de ângulo (cota angular) com seta no fim: do ângulo `a0` ao `a1` (graus, anti-horário), raio em mm de papel. */
  arcoAngular(c: Vec2, raioMm: number, a0: number, a1: number): void {
    const r = this.m(raioMm);
    this.linha('cota', this.pontosArco(c, r, a0, a1));
    const fim = (a1 * Math.PI) / 180;
    const sentido = a1 >= a0 ? 1 : -1;
    const ponta = { x: c.x + r * Math.cos(fim), y: c.y + r * Math.sin(fim) };
    this.seta(ponta, { x: -Math.sin(fim) * sentido, y: Math.cos(fim) * sentido }, 'cota', E.simbolo.setaMm * 0.8);
  }

  /** Seta cheia com a ponta em `ponta` apontando para `dir` (vetor unitário). */
  seta(ponta: Vec2, dir: Vec2, papel: PapelTraco = 'cota', tamMm: number = E.simbolo.setaMm): void {
    const t = this.m(tamMm);
    const nx = -dir.y;
    const ny = dir.x;
    const base = { x: ponta.x - dir.x * t, y: ponta.y - dir.y * t };
    this.preencher(
      [ponta, { x: base.x + nx * t * 0.28, y: base.y + ny * t * 0.28 }, { x: base.x - nx * t * 0.28, y: base.y - ny * t * 0.28 }],
      corDoPapel(this.paleta, papel),
    );
  }

  /** Legenda de famílias: uma amostra de traço (na cor/espessura do papel) e o nome, em coluna a partir de (x0, yTopo). */
  legenda(x0: number, yTopo: number, itens: readonly { papel: PapelTraco; nome: string }[]): void {
    itens.forEach((f, k) => {
      const y = yTopo - this.m(2 + k * (E.texto.notaMm + 1.8));
      this.seg(f.papel, { x: x0, y }, { x: x0 + this.m(8), y });
      this.texto({ x: x0 + this.m(10), y: y - this.m(E.texto.notaMm * 0.35) }, f.nome, { fontMm: E.texto.notaMm });
    });
  }

  /** Texto com a linha de base em `at`. */
  texto(at: Vec2, texto: string, opts: OpcoesTexto = {}): void {
    const fontMm = opts.fontMm ?? E.texto.corpoMm;
    const lw = this.m(larguraTextoMm(texto, fontMm));
    const x0 = opts.center ? at.x - lw / 2 : at.x;
    this.cresce({ x: x0, y: at.y });
    this.cresce({ x: x0 + lw, y: at.y + this.m(fontMm * 0.8 * texto.split('\n').length) });
    this.caixas.push(caixaDoTexto(this, at, texto, { ...opts, fontMm }));
    this.labels.push({
      at: { x: at.x, y: at.y },
      text: texto,
      center: opts.center === true,
      color: opts.cor ?? this.paleta.texto,
      papel: { escala: this.escala, fontMm },
    });
  }

  /** Texto centrado ou à esquerda logo ACIMA de uma linha horizontal em `y`. */
  textoSobre(x: number, y: number, texto: string, opts: OpcoesTexto = {}): void {
    this.texto({ x, y: y + this.m(0.9) }, texto, opts);
  }

  /** Texto logo ABAIXO de uma linha horizontal em `y`. */
  textoSob(x: number, y: number, texto: string, opts: OpcoesTexto = {}): void {
    const f = opts.fontMm ?? E.texto.corpoMm;
    this.texto({ x, y: y - this.m(0.9 + f * 0.75) }, texto, opts);
  }

  /** Eixo traço-ponto (fino) entre dois pontos. */
  tracoPonto(a: Vec2, b: Vec2): void {
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    if (d < 1e-9) return;
    const ux = (b.x - a.x) / d;
    const uy = (b.y - a.y) / d;
    const { traco, vao, ponto } = E.tracoPontoMm;
    const passo = traco + vao + ponto + vao;
    let t = 0;
    const em = (s: number): Vec2 => ({ x: a.x + ux * this.m(s), y: a.y + uy * this.m(s) });
    const dmm = this.mm(d);
    while (t < dmm) {
      this.seg('eixo', em(t), em(Math.min(dmm, t + traco)));
      const p0 = t + traco + vao;
      if (p0 < dmm) this.seg('eixo', em(p0), em(Math.min(dmm, p0 + ponto)));
      t += passo;
    }
  }

  /** Tique de cota (barra inclinada a 45°) em `p`. */
  tique(p: Vec2): void {
    const h = this.m(E.simbolo.tiqueCotaMm) / 2;
    this.seg('cota', { x: p.x - h, y: p.y - h }, { x: p.x + h, y: p.y + h });
  }

  /**
   * Cota horizontal em cm entre `x0` e `x1` na altura `y`, com o valor SOBRE a linha. Linhas de extensão opcionais até
   * `yRef` (altura da geometria cotada).
   */
  cotaH(x0: number, x1: number, y: number, texto: string, opts: { yRef?: number; abaixo?: boolean } = {}): void {
    this.seg('cota', { x: x0, y }, { x: x1, y });
    this.tique({ x: x0, y });
    this.tique({ x: x1, y });
    if (opts.yRef !== undefined) {
      const ext = this.m(E.simbolo.extensaoCotaMm) * (Math.sign(y - opts.yRef) || 1);
      this.seg('cota', { x: x0, y: opts.yRef }, { x: x0, y: y + ext });
      this.seg('cota', { x: x1, y: opts.yRef }, { x: x1, y: y + ext });
    }
    const xm = (x0 + x1) / 2;
    if (opts.abaixo) this.textoSob(xm, y, texto, { center: true });
    else this.textoSobre(xm, y, texto, { center: true });
  }

  /** Cota vertical em cm entre `y0` e `y1` na posição `x`, com o valor ao lado (texto horizontal). */
  cotaV(y0: number, y1: number, x: number, texto: string, opts: { lado?: 'esq' | 'dir'; xRef?: number } = {}): void {
    this.seg('cota', { x, y: y0 }, { x, y: y1 });
    this.tique({ x, y: y0 });
    this.tique({ x, y: y1 });
    if (opts.xRef !== undefined) {
      const ext = this.m(E.simbolo.extensaoCotaMm) * (Math.sign(x - opts.xRef) || 1);
      this.seg('cota', { x: opts.xRef, y: y0 }, { x: x + ext, y: y0 });
      this.seg('cota', { x: opts.xRef, y: y1 }, { x: x + ext, y: y1 });
    }
    const ym = (y0 + y1) / 2 - this.m(E.texto.corpoMm * 0.37);
    const gap = this.m(1);
    if (opts.lado === 'esq') {
      const w = this.m(larguraTextoMm(texto, E.texto.corpoMm));
      this.texto({ x: x - gap - w, y: ym }, texto);
    } else this.texto({ x: x + gap, y: ym }, texto);
  }

  /**
   * Texto girado 90 graus (lê de baixo para cima), centrado em `yMid` e com o corpo do texto centrado em `x` (+ `lado`
   * para afastar). Tela e folha ancoram o texto girado de modos diferentes (tela pelo centro, folha pela linha de base);
   * o ponto vai a meio caminho, então os dois ficam a menos de meio corpo do alvo. Rotação anti-horária, como nas duas.
   */
  textoVertical(x: number, yMid: number, texto: string, opts: { fontMm?: number; cor?: string } = {}): void {
    const fontMm = opts.fontMm ?? E.texto.corpoMm;
    const lw = this.m(larguraTextoMm(texto, fontMm));
    const at = { x: x + this.m(fontMm * 0.175), y: yMid };
    // A caixa acompanha a âncora real do rótulo girado (centro em `at`), não o eixo do chamador: senão o lado
    // direito do texto fica de fora da caixa e é cortado na prancha.
    const meiaCorda = this.m(fontMm * 0.5);
    const x0 = at.x - meiaCorda;
    const x1 = at.x + meiaCorda;
    const y0 = yMid - lw / 2;
    const y1 = yMid + lw / 2;
    this.cresce({ x: x0, y: y0 });
    this.cresce({ x: x1, y: y1 });
    this.caixas.push({ x0, y0, x1, y1 });
    this.labels.push({
      at,
      text: texto,
      center: true,
      rotation: 90,
      color: opts.cor ?? this.paleta.texto,
      papel: { escala: this.escala, fontMm },
    });
  }

  /** Texto girado `graus` (anti-horário), centrado em `c`. */
  textoGirado(c: Vec2, graus: number, texto: string, opts: { fontMm?: number; cor?: string } = {}): void {
    const fontMm = opts.fontMm ?? E.texto.corpoMm;
    const r = (graus * Math.PI) / 180;
    const comprimento = this.m(larguraTextoMm(texto, fontMm));
    const w = comprimento / 2;
    const h = this.m(fontMm * 0.5);
    const dx = Math.abs(Math.cos(r)) * w + Math.abs(Math.sin(r)) * h;
    const dy = Math.abs(Math.sin(r)) * w + Math.abs(Math.cos(r)) * h;
    // Mesma ancoragem do texto vertical: a meio caminho entre o centro (tela) e a linha de base (folha).
    const d = this.m(fontMm * 0.175);
    const at = { x: c.x + Math.sin(r) * d, y: c.y - Math.cos(r) * d };
    // Caixa centrada na âncora real (rotacionada), cobrindo também a caixa de linha de base do texto horizontal.
    const caixa = { x0: at.x - dx, y0: at.y - dy, x1: at.x + dx, y1: at.y + dy };
    if (Math.abs(Math.sin(r)) < 1e-6) {
      caixa.x0 = Math.min(caixa.x0, at.x - w);
      caixa.x1 = Math.max(caixa.x1, at.x + w);
      caixa.y0 = Math.min(caixa.y0, at.y);
      caixa.y1 = Math.max(caixa.y1, at.y + this.m(fontMm * 0.8 * texto.split('\n').length));
    }
    this.cresce({ x: caixa.x0, y: caixa.y0 });
    this.cresce({ x: caixa.x1, y: caixa.y1 });
    this.caixas.push(caixa);
    this.labels.push({
      at,
      text: texto,
      center: true,
      rotation: graus,
      color: opts.cor ?? this.paleta.texto,
      papel: { escala: this.escala, fontMm },
    });
  }

  /** Cota vertical em cm entre `y0` e `y1` na posição `x`, com o valor girado ao lado da linha (como a chamada vertical das barras). */
  cotaVTextoVertical(y0: number, y1: number, x: number, texto: string, opts: { lado?: 'esq' | 'dir'; fontMm?: number; limites?: [number, number] } = {}): void {
    this.seg('cota', { x, y: y0 }, { x, y: y1 });
    this.tique({ x, y: y0 });
    this.tique({ x, y: y1 });
    const f = opts.fontMm ?? E.texto.corpoMm;
    const gap = this.m(2.2 + f * 0.5) * (opts.lado === 'esq' ? -1 : 1);
    let ym = (y0 + y1) / 2;
    if (opts.limites) {
      // O texto pode ser mais comprido que o trecho: fica dentro dos limites do desenho (sem passar da base nem do topo).
      const meia = this.m(larguraTextoMm(texto, f)) / 2;
      ym = Math.min(Math.max(ym, opts.limites[0] + meia), Math.max(opts.limites[0] + meia, opts.limites[1] - meia));
    }
    this.textoVertical(x + gap, ym, texto, { fontMm: f });
  }

  /** Cota vertical com setas nas pontas (cota de lance/pé-direito): linha, setas cheias e o valor ao lado. */
  cotaVSetas(y0: number, y1: number, x: number, texto: string, opts: { lado?: 'esq' | 'dir' } = {}): void {
    this.seg('cota', { x, y: y0 }, { x, y: y1 });
    this.seta({ x, y: y0 }, { x: 0, y: -1 });
    this.seta({ x, y: y1 }, { x: 0, y: 1 });
    const ym = (y0 + y1) / 2 - this.m(E.texto.corpoMm * 0.37);
    const gap = this.m(1.2);
    if (opts.lado === 'esq') this.texto({ x: x - gap - this.m(larguraTextoMm(texto, E.texto.corpoMm)), y: ym }, texto);
    else this.texto({ x: x + gap, y: ym }, texto);
  }

  /**
   * Quebra do elemento (como nas referências): duas curtas linhas em zigue-zague cruzando a largura de `x0` a `x1`, com a
   * faixa entre elas aberta (o concreto não continua), sem linha horizontal longa.
   */
  quebra(x0: number, x1: number, y: number): void {
    const g = this.m(0.9);
    this.preencher([{ x: x0, y: y - g }, { x: x1, y: y - g }, { x: x1, y: y + g }, { x: x0, y: y + g }], '#ffffff');
    this.ruptura(x0, x1, y - g);
    this.ruptura(x0, x1, y + g);
  }

  /** Linha de ruptura horizontal em zigue-zague entre `x0` e `x1` na altura `y`. */
  ruptura(x0: number, x1: number, y: number, papel: PapelTraco = 'contorno-concreto'): Vec2[] {
    const h = this.m(E.simbolo.rupturaMm);
    const xm = (x0 + x1) / 2;
    const w = (x1 - x0) / 6;
    const pts: Vec2[] = [
      { x: x0, y },
      { x: xm - w, y },
      { x: xm - w * 0.4, y: y + h },
      { x: xm + w * 0.4, y: y - h },
      { x: xm + w, y },
      { x: x1, y },
    ];
    this.linha(papel, pts);
    return pts;
  }

  /** Linha de ruptura vertical em zigue-zague entre `y0` e `y1` na posição `x` (mesmo símbolo da horizontal). */
  rupturaV(x: number, y0: number, y1: number, papel: PapelTraco = 'contorno-concreto'): Vec2[] {
    const h = this.m(E.simbolo.rupturaMm);
    const ym = (y0 + y1) / 2;
    const w = (y1 - y0) / 6;
    const pts: Vec2[] = [
      { x, y: y0 },
      { x, y: ym - w },
      { x: x + h, y: ym - w * 0.4 },
      { x: x - h, y: ym + w * 0.4 },
      { x, y: ym + w },
      { x, y: y1 },
    ];
    this.linha(papel, pts);
    return pts;
  }

  /**
   * Título `NOME` com a escala logo abaixo, a partir do canto superior esquerdo em `at`. O título do ELEMENTO (`P1`, `V2`)
   * vai grande, em cor de título e sem sublinhado; o das vistas (`VISTA H`, `SEÇÃO A-A`) é menor e sublinhado.
   */
  titulo(at: Vec2, nome: string, textoEscala: string, opts: { center?: boolean; elemento?: boolean } = {}): void {
    const f = opts.elemento ? E.texto.tituloMm : E.texto.subtituloMm;
    const cor = this.paleta.titulo;
    const w = Math.max(larguraTextoMm(nome, f), larguraTextoMm(textoEscala, E.texto.corpoMm));
    const x0 = opts.center ? at.x - this.m(w) / 2 : at.x;
    const yBase = at.y - this.m(f * 0.8);
    this.texto({ x: x0 + (opts.center ? this.m(w) / 2 : 0), y: yBase }, nome, { fontMm: f, center: opts.center === true, cor });
    const yLinha = yBase - this.m(1);
    if (!opts.elemento) {
      const wn = this.m(larguraTextoMm(nome, f));
      const xu = opts.center ? at.x - wn / 2 : x0;
      this.seg('titulo', { x: xu, y: yLinha }, { x: xu + wn, y: yLinha }, { cor: this.paleta.texto });
    }
    if (textoEscala) {
      this.texto({ x: x0 + (opts.center ? this.m(w) / 2 : 0), y: yLinha - this.m(E.texto.corpoMm * 0.75 + 1) }, textoEscala, {
        center: opts.center === true,
      });
    }
  }

  caixa(): CaixaDesenho {
    if (!Number.isFinite(this.minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    return { minX: this.minX, minY: this.minY, maxX: this.maxX, maxY: this.maxY };
  }

  /** Lista de desenho com as camadas na ordem do estilo (concreto, eixos, estribos, barras, formas, cotas, chamadas). */
  /** Caixas de todos os textos já escritos (para os rótulos novos não se sobreporem). */
  caixasDeTexto(): readonly CaixaTextoMm[] {
    return this.caixas;
  }

  colideTexto(caixa: CaixaTextoMm, folga = 0): boolean {
    return this.caixas.some((c) => caixasSeCruzam(caixa, c, folga));
  }

  /**
   * Escreve o texto no primeiro candidato cuja caixa não cruza nenhum texto já posto (ou no de menos colisões,
   * quando nenhum está livre). Devolve a caixa escolhida. Útil para chamadas e rótulos de peças com muitos textos.
   */
  textoEmLugar(texto: string, candidatos: readonly Vec2[], opts: OpcoesTexto = {}, folga = 0): CaixaTextoMm {
    let melhor: { at: Vec2; caixa: CaixaTextoMm; colisoes: number } | null = null;
    for (const at of candidatos) {
      const caixa = caixaDoTexto(this, at, texto, opts);
      const colisoes = this.caixas.filter((c) => caixasSeCruzam(caixa, c, folga)).length;
      if (colisoes === 0) {
        this.texto(at, texto, opts);
        return caixa;
      }
      if (!melhor || colisoes < melhor.colisoes) melhor = { at, caixa, colisoes };
    }
    const escolhido = melhor!;
    this.texto(escolhido.at, texto, opts);
    return escolhido.caixa;
  }

  lista(): PlanDrawList {
    const rank = (s: StrokeOp): number => ORDEM_CAMADAS.indexOf((s.role ?? 'cota') as PapelTraco);
    const ordenados = this.strokes
      .map((s, i) => ({ s, i }))
      .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
      .map((x) => x.s);
    return { background: this.paleta.papel, fills: this.fills, strokes: ordenados, labels: this.labels };
  }
}
