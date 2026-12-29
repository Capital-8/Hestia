import { emptyParts, type SheetPoint, type ViewportParts } from '../types.ts';

/*
 * Pincel dos detalhes do preventivo: desenha em milímetros REAIS (y para cima, piso em y = 0) e converte para o papel pela
 * escala. A geometria acompanha a escala; texto, espessura de traço, setas de cota e hachuras ficam em milímetros de PAPEL,
 * para o desenho continuar legível em qualquer escala. Tudo sai nas listas comuns da prancha (preenchimento, traço e texto),
 * então tela, PDF e DXF são o mesmo desenho.
 */

export const TINTA = '#16181c';
export const CINZA = '#6b737d';
export const CINZA_CLARO = '#cfd4da';
export const VERMELHO = '#c0281d';
export const VERMELHO_CLARO = '#f1b9b3';
export const VERDE = '#14783a';
export const AZUL = '#1f5fa8';
export const AMARELO = '#f2c200';
export const PAPEL = '#ffffff';

/** Espessuras (mm de papel). */
export const TRACO_CORTE = 0.4;
export const TRACO = 0.25;
export const TRACO_FINO = 0.13;
/** Alturas de texto (mm de papel). */
export const TEXTO = 2.2;
export const TEXTO_GRANDE = 3;
export const TEXTO_PEQUENO = 1.7;

export interface Caixa {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface OpcoesTraco {
  w?: number;
  cor?: string;
  tracejado?: [number, number];
}

export interface OpcoesTexto {
  tamanho?: number;
  cor?: string;
  /** Alinhamento horizontal: 'c' centro, 'e' esquerda (padrão), 'd' direita. */
  alinhar?: 'c' | 'e' | 'd';
  rotacao?: number;
  /** Fundo retangular atrás do texto (cor; nas chamadas fica só no papel, sem contorno). */
  fundo?: string;
}

/** Largura estimada de um texto Helvetica (mm de papel): maiúsculas e dígitos mais largos que minúsculas. */
export function larguraTexto(texto: string, tamanho: number): number {
  let w = 0;
  for (const ch of texto) {
    if (ch === ' ') w += 0.28;
    else if ('il.,:;!|\'`'.includes(ch)) w += 0.26;
    else if ('mwMW@'.includes(ch)) w += 0.85;
    else if (ch >= 'A' && ch <= 'Z') w += 0.68;
    else if ((ch >= '0' && ch <= '9') || 'xkvyzsnu'.includes(ch)) w += 0.56;
    else w += 0.54;
  }
  return w * tamanho;
}

const SEGMENTOS_CIRCULO = 40;

/** Formata uma cota em mm: "1,60 m" a partir de 1 m, "25 cm" abaixo disso, "8 mm" para o muito pequeno. */
export function formatarCota(mm: number, dec: ',' | '.'): string {
  const troca = (s: string): string => (dec === ',' ? s.replace('.', ',') : s); // units-ok: texto desenhado no papel (formatação própria do detalhe)
  if (mm >= 1000) return `${troca((mm / 1000).toFixed(2))} m`; // units-ok: texto desenhado no papel (formatação própria do detalhe)
  if (mm >= 100) return `${troca(String(Math.round(mm) / 10))} cm`;
  if (mm >= 10) return `${troca(String(Math.round(mm * 10) / 100))} cm`;
  return `${troca(String(Math.round(mm * 10) / 10))} mm`;
}

/** Altura em metros com duas casas ("1,20"), no separador do projeto. */
export function formatarMetros(mm: number, dec: ',' | '.'): string {
  const s = (mm / 1000).toFixed(2); // units-ok: texto desenhado no papel (formatação própria do detalhe)
  return dec === ',' ? s.replace('.', ',') : s; // units-ok: texto desenhado no papel (formatação própria do detalhe)
}

export class Desenho {
  readonly out: ViewportParts = emptyParts();
  /** Caixa do desenho em mm reais (geometria) mais o que o texto ocupa no papel convertido de volta. */
  readonly caixa: Caixa = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  /**
   * @param k mm de papel por mm real (1 / escala)
   * @param origem posição do ponto local (0, 0) no papel
   */
  constructor(readonly k: number, readonly dec: ',' | '.' = ',', readonly origem: SheetPoint = { x: 0, y: 0 }) {}

  /** Ponto local (mm reais) → papel. */
  P(x: number, y: number): SheetPoint {
    return { x: this.origem.x + x * this.k, y: this.origem.y + y * this.k };
  }

  private cobrir(x: number, y: number): void {
    this.caixa.minX = Math.min(this.caixa.minX, x);
    this.caixa.minY = Math.min(this.caixa.minY, y);
    this.caixa.maxX = Math.max(this.caixa.maxX, x);
    this.caixa.maxY = Math.max(this.caixa.maxY, y);
  }

  linha(x0: number, y0: number, x1: number, y1: number, o: OpcoesTraco = {}): void {
    this.poli([[x0, y0], [x1, y1]], false, o);
  }

  poli(pts: ReadonlyArray<readonly [number, number]>, fechada: boolean, o: OpcoesTraco = {}): void {
    for (const [x, y] of pts) this.cobrir(x, y);
    this.out.paths.push({
      pts: pts.map(([x, y]) => this.P(x, y)),
      closed: fechada,
      widthMm: o.w ?? TRACO,
      color: o.cor ?? TINTA,
      ...(o.tracejado ? { dashMm: o.tracejado } : {}),
    });
  }

  /** Polígono preenchido, com contorno opcional (`borda: false` = sem contorno). */
  area(pts: ReadonlyArray<readonly [number, number]>, cor: string, borda: OpcoesTraco | false = {}): void {
    for (const [x, y] of pts) this.cobrir(x, y);
    this.out.fills.push({ polygons: [[pts.map(([x, y]) => this.P(x, y))]], color: cor });
    if (borda !== false) this.poli(pts, true, borda);
  }

  /** Retângulo de canto (x, y) com largura `w` e altura `h`. */
  ret(x: number, y: number, w: number, h: number, cor?: string, borda: OpcoesTraco | false = {}): void {
    const pts: Array<[number, number]> = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    if (cor) this.area(pts, cor, borda);
    else this.poli(pts, true, borda === false ? {} : borda);
  }

  /** Pontos de um círculo ou arco (graus, anti-horário). */
  arco(cx: number, cy: number, r: number, a0 = 0, a1 = 360, passos = SEGMENTOS_CIRCULO): Array<[number, number]> {
    const pts: Array<[number, number]> = [];
    const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) / 360) * passos));
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  circulo(cx: number, cy: number, r: number, cor?: string, borda: OpcoesTraco | false = {}): void {
    const pts = this.arco(cx, cy, r).slice(0, -1);
    if (cor) this.area(pts, cor, borda);
    else this.poli(pts, true, borda === false ? {} : borda);
  }

  /** Retângulo com cantos arredondados (raio `r` em mm reais). */
  retArredondado(x: number, y: number, w: number, h: number, r: number, cor?: string, borda: OpcoesTraco | false = {}): void {
    const rr = Math.min(r, w / 2, h / 2);
    const pts: Array<[number, number]> = [
      ...this.arco(x + w - rr, y + rr, rr, -90, 0, 10),
      ...this.arco(x + w - rr, y + h - rr, rr, 0, 90, 10),
      ...this.arco(x + rr, y + h - rr, rr, 90, 180, 10),
      ...this.arco(x + rr, y + rr, rr, 180, 270, 10),
    ];
    if (cor) this.area(pts, cor, borda);
    else this.poli(pts, true, borda === false ? {} : borda);
  }

  texto(x: number, y: number, txt: string, o: OpcoesTexto = {}): void {
    if (txt === '') return;
    const tamanho = o.tamanho ?? TEXTO;
    const w = larguraTexto(txt, tamanho);
    const alinhar = o.alinhar ?? 'e';
    const rot = o.rotacao ?? 0;
    const rad = (rot * Math.PI) / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    // 'd' recua a largura inteira ao longo do texto; 'c' usa o `center` da lista (que centraliza ao desenhar).
    const recuo = alinhar === 'd' ? w : 0;
    const at = this.P(x, y);
    const base = { x: at.x - recuo * ux, y: at.y - recuo * uy };
    this.out.texts.push({ at: base, text: txt, sizeMm: tamanho, rotation: rot, center: alinhar === 'c', color: o.cor ?? TINTA });
    // Caixa que o texto ocupa (papel → mm reais): início e fim da linha de base e a altura da letra perpendicular.
    const ini = alinhar === 'c' ? -w / 2 : 0;
    const pts: Array<[number, number]> = [[ini, 0], [ini + w, 0], [ini, tamanho], [ini + w, tamanho]];
    for (const [a, b] of pts) {
      const px = base.x + (alinhar === 'c' ? 0 : 0) + a * ux - b * uy;
      const py = base.y + a * uy + b * ux;
      this.cobrir((px - this.origem.x) / this.k, (py - this.origem.y) / this.k);
    }
  }

  /** Texto em várias linhas (separadas por \n), de cima para baixo, a partir de (x, y) em mm reais. */
  bloco(x: number, y: number, txt: string, o: OpcoesTexto = {}): number {
    const tamanho = o.tamanho ?? TEXTO;
    const linhas = txt.split('\n');
    linhas.forEach((l, i) => this.texto(x, y - (i * tamanho * 1.35) / this.k, l, o));
    return linhas.length;
  }

  /**
   * Texto numa posição em PAPEL relativa a um ponto real: o `rotulo` acompanha o ponto (que muda com a escala) mas mantém
   * a distância e o tamanho do texto no papel.
   */
  rotulo(x: number, y: number, dxPapel: number, dyPapel: number, txt: string, o: OpcoesTexto = {}): void {
    this.texto(x + dxPapel / this.k, y + dyPapel / this.k, txt, o);
  }

  /** Linha de chamada: do ponto real (x, y) até o texto, deslocado em papel; o texto fica no fim da linha. */
  chamada(x: number, y: number, dxPapel: number, dyPapel: number, txt: string, o: OpcoesTexto = {}): void {
    const tx = x + dxPapel / this.k;
    const ty = y + dyPapel / this.k;
    this.linha(x, y, tx, ty, { w: TRACO_FINO });
    this.ponto(x, y);
    const { fundo, ...opcoes } = o;
    const tamanho = opcoes.tamanho ?? TEXTO;
    const alinhar = opcoes.alinhar ?? (dxPapel < 0 ? 'd' : 'e');
    const desvio = (alinhar === 'd' ? -0.8 : alinhar === 'e' ? 0.8 : 0) / this.k;
    const linhas = txt.split('\n');
    const passo = (tamanho * 1.35) / this.k;
    const baseY = ty - (tamanho * 0.35) / this.k + ((linhas.length - 1) * passo) / 2;
    linhas.forEach((l, i) => {
      const by = baseY - i * passo;
      if (fundo !== undefined) {
        const w = larguraTexto(l, tamanho) / this.k;
        const padX = 0.35 / this.k;
        const padY = 0.3 / this.k;
        const x0 = alinhar === 'd' ? tx + desvio - w - padX : alinhar === 'c' ? tx - w / 2 - padX : tx + desvio - padX;
        const x1 = x0 + w + 2 * padX;
        const y0 = by - (tamanho * 0.25) / this.k - padY;
        const y1 = by + tamanho / this.k + padY;
        this.area([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], fundo, false);
      }
      this.texto(tx + desvio, by, l, { ...opcoes, alinhar });
    });
  }

  /** Pontinho de chamada (círculo cheio de 0,5 mm de papel). */
  ponto(x: number, y: number): void {
    const r = 0.5 / this.k;
    this.area(this.arco(x, y, r, 0, 360, 10).slice(0, -1), TINTA, false);
  }

  /** Seta cheia: ponta em (x, y), apontando na direção `ang` (graus), comprimento e abertura em mm de papel. */
  seta(x: number, y: number, ang: number, cor = TINTA, comp = 2.2, larg = 0.8): void {
    const rad = (ang * Math.PI) / 180;
    const bx = x - (Math.cos(rad) * comp) / this.k;
    const by = y - (Math.sin(rad) * comp) / this.k;
    const nx = (-Math.sin(rad) * larg) / this.k;
    const ny = (Math.cos(rad) * larg) / this.k;
    this.area([[x, y], [bx + nx, by + ny], [bx - nx, by - ny]], cor, false);
  }

  /**
   * Cota horizontal entre x0 e x1, com a linha em y e o texto acima dela. `ext` (mm reais) leva as linhas de chamada até o
   * objeto (de `yObj` até y), quando dado. O texto é a medida (ou o texto dado) e fica a 0,9 mm de papel da linha.
   */
  cotaH(x0: number, x1: number, y: number, o: { texto?: string; yObj0?: number; yObj1?: number; lado?: 1 | -1; tamanho?: number } = {}): void {
    const lado = o.lado ?? 1;
    const a = Math.min(x0, x1);
    const b = Math.max(x0, x1);
    const extra = (1.2 / this.k) * lado;
    if (o.yObj0 !== undefined) this.linha(a, o.yObj0, a, y + extra, { w: TRACO_FINO });
    if (o.yObj1 !== undefined) this.linha(b, o.yObj1, b, y + extra, { w: TRACO_FINO });
    this.linha(a, y, b, y, { w: TRACO_FINO });
    const largTotal = (b - a) * this.k;
    if (largTotal > 5) {
      this.seta(a, y, 180);
      this.seta(b, y, 0);
    } else {
      this.seta(a, y, 0);
      this.seta(b, y, 180);
    }
    const txt = o.texto ?? formatarCota(b - a, this.dec);
    const tam = o.tamanho ?? TEXTO_PEQUENO + 0.2;
    this.texto((a + b) / 2, y + (lado > 0 ? 0.9 : -0.9 - tam) / this.k, txt, { alinhar: 'c', tamanho: tam });
  }

  /** Cota vertical entre y0 e y1, com a linha em x e o texto girado ao lado dela (`lado` 1 = texto à direita da linha, -1 = à esquerda). */
  cotaV(y0: number, y1: number, x: number, o: { texto?: string; xObj0?: number; xObj1?: number; lado?: 1 | -1; tamanho?: number } = {}): void {
    const lado = o.lado ?? -1;
    const a = Math.min(y0, y1);
    const b = Math.max(y0, y1);
    const extra = (1.2 / this.k) * -lado;
    if (o.xObj0 !== undefined) this.linha(o.xObj0, a, x + extra, a, { w: TRACO_FINO });
    if (o.xObj1 !== undefined) this.linha(o.xObj1, b, x + extra, b, { w: TRACO_FINO });
    this.linha(x, a, x, b, { w: TRACO_FINO });
    const altTotal = (b - a) * this.k;
    if (altTotal > 5) {
      this.seta(x, a, -90);
      this.seta(x, b, 90);
    } else {
      this.seta(x, a, 90);
      this.seta(x, b, -90);
    }
    const txt = o.texto ?? formatarCota(b - a, this.dec);
    const tam = o.tamanho ?? TEXTO_PEQUENO + 0.2;
    const w = larguraTexto(txt, tam);
    if (w + 3 <= altTotal) {
      // Texto girado 90° ao lado da linha: a letra sobe à esquerda da linha de base.
      const tx = lado > 0 ? x + (0.9 + tam * 0.75) / this.k : x - 0.9 / this.k;
      this.texto(tx, (a + b) / 2, txt, { alinhar: 'c', tamanho: tam, rotacao: 90 });
    } else {
      // Trecho curto: texto na horizontal, ao lado da linha, no meio do trecho.
      const tx = x + (lado > 0 ? 1.2 : -1.2) / this.k;
      this.texto(tx, (a + b) / 2 - (tam * 0.35) / this.k, txt, { alinhar: lado > 0 ? 'e' : 'd', tamanho: tam });
    }
  }

  /** Hachura de 45° no retângulo (x, y, w, h), com `passo` em mm de papel. */
  hachuraRet(x: number, y: number, w: number, h: number, passo = 1.6, cor = CINZA, espessura = TRACO_FINO, inverso = false): void {
    const d = passo / this.k;
    const diag = w + h;
    for (let s = d; s < diag; s += d) {
      // Reta x + y = s (ou x - y para a inversa) recortada ao retângulo.
      const pts: Array<[number, number]> = [];
      if (!inverso) {
        const x0 = Math.max(0, s - h);
        const x1 = Math.min(w, s);
        pts.push([x + x0, y + s - x0], [x + x1, y + s - x1]);
      } else {
        const x0 = Math.max(0, s - h);
        const x1 = Math.min(w, s);
        pts.push([x + w - x0, y + s - x0], [x + w - x1, y + s - x1]);
      }
      this.linha(pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1], { w: espessura, cor });
    }
  }

  /** Retângulo hachurado (corte de alvenaria): fundo branco, contorno e hachura. */
  corteAlvenaria(x: number, y: number, w: number, h: number): void {
    this.ret(x, y, w, h, PAPEL, false);
    this.hachuraRet(x, y, w, h, 1.5, CINZA);
    this.ret(x, y, w, h, undefined, { w: TRACO_CORTE });
  }

  /** Retângulo de concreto: pontos esparsos em grade deslocada (corte de concreto). */
  corteConcreto(x: number, y: number, w: number, h: number): void {
    this.ret(x, y, w, h, '#eceeef', false);
    const d = 2.4 / this.k;
    const r = 0.18 / this.k;
    let linha = 0;
    for (let yy = y + d / 2; yy < y + h; yy += d, linha++) {
      for (let xx = x + (linha % 2 === 0 ? d / 2 : d); xx < x + w; xx += d) {
        this.area(this.arco(xx, yy, r, 0, 360, 6).slice(0, -1), CINZA, false);
      }
    }
    this.ret(x, y, w, h, undefined, { w: TRACO_CORTE });
  }

  /** Brita: círculos pequenos deterministas em retângulo. */
  corteBrita(x: number, y: number, w: number, h: number): void {
    this.ret(x, y, w, h, PAPEL, false);
    const d = 2.2 / this.k;
    let n = 0;
    for (let yy = y + d / 2; yy < y + h; yy += d) {
      for (let xx = x + d / 2; xx < x + w; xx += d) {
        n++;
        const dx = (((n * 37) % 11) - 5) / 11 * d * 0.3;
        const dy = (((n * 53) % 13) - 6) / 13 * d * 0.3;
        const rr = (0.28 + ((n * 17) % 5) * 0.06) / this.k;
        this.poli(this.arco(xx + dx, yy + dy, rr, 0, 360, 8).slice(0, -1), true, { w: TRACO_FINO, cor: CINZA });
      }
    }
    this.ret(x, y, w, h, undefined, { w: TRACO });
  }

  /** Solo natural: traços diagonais curtos num retângulo (sem contorno). */
  corteSolo(x: number, y: number, w: number, h: number): void {
    this.hachuraRet(x, y, w, h, 3.2, CINZA_CLARO, TRACO_FINO, true);
  }

  /** Linha do piso acabado com o símbolo de terreno (traços oblíquos abaixo). */
  piso(x0: number, x1: number, y = 0): void {
    this.linha(x0, y, x1, y, { w: TRACO_CORTE });
    const d = 2 / this.k;
    for (let xx = x0 + d; xx <= x1; xx += d) this.linha(xx, y, xx - 1.2 / this.k, y - 1.4 / this.k, { w: TRACO_FINO, cor: CINZA });
  }

  /** Eixo (traço e ponto) de x0 a x1 / y0 a y1. */
  eixo(x0: number, y0: number, x1: number, y1: number): void {
    this.linha(x0, y0, x1, y1, { w: TRACO_FINO, cor: CINZA, tracejado: [4, 0.8] });
  }

  /** Notas em lista, abaixo do desenho (posição em papel: 5 mm abaixo da caixa), alinhadas à esquerda da caixa. */
  notas(linhas: readonly string[], tamanho = TEXTO_PEQUENO + 0.2): void {
    if (this.vazio) return;
    const x = this.caixa.minX;
    let y = this.caixa.minY - 5 / this.k;
    for (const l of linhas) {
      this.texto(x, y, l, { tamanho });
      y -= (tamanho * 1.5) / this.k;
    }
  }

  /** Título do quadro (em papel) logo acima do ponto: texto grande e traço sob ele. */
  titulo(x: number, y: number, txt: string): void {
    this.texto(x, y, txt, { tamanho: TEXTO, alinhar: 'c', cor: TINTA });
  }

  /** Caixa do desenho vazia (nada desenhado)? */
  get vazio(): boolean {
    return !Number.isFinite(this.caixa.minX);
  }
}
