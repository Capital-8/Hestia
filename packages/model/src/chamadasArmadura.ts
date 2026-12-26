/**
 * Detalhamento de armaduras (apresentação, sem cálculo nem verificação): geometria da barra desdobrada, chamadas de
 * posição (N) e cotas de cobrimento/espaçamento geradas a partir das armaduras que o usuário já montou. Tudo puro e
 * determinístico; não altera o projeto e não inventa armadura nenhuma.
 */
import { elementoDoDetalhe } from './rampaEscada.ts';
import type { Vec2 } from '@hestia/geom';
import type { ArmaduraBarra } from './armadura.ts';
import { isElementoEstrutural, type ElementoEstrutural } from './camposEstruturais.ts';
import { isStair, type Element } from './types.ts';
import { posicoesComBarrasDoElemento, type FormaBarra, type PosicaoBarra } from './tabelaFerros.ts';
import { ESTILO_DETALHAMENTO } from './estiloDetalhamento.ts';
import type { Id, Project } from './types.ts';

// ---------------------------------------------------------------------------------------------------------------------
// Forma desdobrada (barra isolada, coordenadas locais em mm)
// ---------------------------------------------------------------------------------------------------------------------

/** Segmento reto desdobrado em mm locais (eixo x para a direita, y para cima). */
export interface FormaDesenhoSegmento {
  a: Vec2;
  b: Vec2;
}

/** Cota de um trecho da forma: os pontos do trecho e o valor em mm (o rótulo é a letra A, B, C…). */
export interface FormaDesenhoCota {
  rotulo: string;
  valorMm: number;
  a: Vec2;
  b: Vec2;
}

/** Gancho/dobra identificado no desenho: 90°/180° em barras e 135° somente em estribos. */
export interface FormaDesenhoGancho {
  angulo: 90 | 135 | 180;
  at: Vec2;
}

export interface FormaDesenho {
  segmentos: FormaDesenhoSegmento[];
  cotas: FormaDesenhoCota[];
  ganchos: FormaDesenhoGancho[];
  /** Caixa da forma em mm locais (origem no canto inferior esquerdo). */
  minX: number;
  minY: number;
  larguraMm: number;
  alturaMm: number;
}

/** Verdadeiro para papéis de estribo (os únicos que podem mostrar gancho de 135°). */
export function ehEstriboPorPapel(papel: ArmaduraBarra['papel']): boolean {
  return papel === 'estribo' || papel === 'estriboVertical';
}

const cotaDe = (rotulo: string, a: Vec2, b: Vec2, valorMm: number): FormaDesenhoCota => ({
  rotulo,
  valorMm: Math.max(0, Math.round(valorMm)),
  a,
  b,
});

/**
 * Geometria normalizada da barra desdobrada a partir de `FormaBarra` (código + cotas em mm). Não usa bitola, norma nem
 * cálculo de dobra: desenha os trechos com as cotas que a tabela de ferros mediu. O gancho de 135° só aparece quando
 * `ehEstribo` é verdadeiro (ou quando o próprio código é de estribo e não foi desautorizado).
 */
export function geometriaDaForma(
  forma: FormaBarra,
  opts: { ehEstribo?: boolean } = {},
): FormaDesenho {
  const c = forma.cotasMm.length > 0 ? forma.cotasMm.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)) : [0];
  const segmentos: FormaDesenhoSegmento[] = [];
  const cotas: FormaDesenhoCota[] = [];
  const ganchos: FormaDesenhoGancho[] = [];
  const addSeg = (ax: number, ay: number, bx: number, by: number): void => {
    if (Math.hypot(bx - ax, by - ay) <= 1e-6) return;
    segmentos.push({ a: { x: ax, y: ay }, b: { x: bx, y: by } });
  };
  const addCota = (i: number, a: Vec2, b: Vec2): void => {
    const v = c[i] ?? 0;
    cotas.push(cotaDe(forma.cotas[i]?.rotulo ?? String.fromCharCode(65 + (i % 26)), a, b, v));
  };
  /** Arco (polilinha curta) de um gancho: centro, raio, ângulo inicial e final em radianos. */
  const addArco = (cx: number, cy: number, r: number, a0: number, a1: number, passos = 8): void => {
    let px = cx + r * Math.cos(a0);
    let py = cy + r * Math.sin(a0);
    for (let i = 1; i <= passos; i++) {
      const a = a0 + ((a1 - a0) * i) / passos;
      const nx = cx + r * Math.cos(a);
      const ny = cy + r * Math.sin(a);
      addSeg(px, py, nx, ny);
      px = nx;
      py = ny;
    }
  };
  const estriboPorCodigo = forma.codigo === 'estriboRetangular' || forma.codigo === 'estriboCircular';
  const pode135 = opts.ehEstribo ?? estriboPorCodigo;

  switch (forma.codigo) {
    case 'reta': {
      const L = c[0] ?? 0;
      addSeg(0, 0, L, 0);
      addCota(0, { x: 0, y: 0 }, { x: L, y: 0 });
      break;
    }
    case 'L': {
      const a = c[0] ?? 0, b = c[1] ?? 0;
      addSeg(0, 0, a, 0);
      addSeg(a, 0, a, b);
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: 0 }, { x: a, y: b });
      ganchos.push({ angulo: 90, at: { x: a, y: 0 } });
      break;
    }
    case 'U': {
      const a = c[0] ?? 0, b = c[1] ?? 0, d = c[2] ?? 0;
      addSeg(0, a, 0, 0);
      addSeg(0, 0, b, 0);
      addSeg(b, 0, b, d);
      addCota(0, { x: 0, y: 0 }, { x: 0, y: a });
      addCota(1, { x: 0, y: 0 }, { x: b, y: 0 });
      addCota(2, { x: b, y: 0 }, { x: b, y: d });
      ganchos.push({ angulo: 90, at: { x: 0, y: 0 } }, { angulo: 90, at: { x: b, y: 0 } });
      break;
    }
    case 'gancho90': {
      // Barra reta com gancho de 90° numa ponta: cota A é o gancho e a B é o trecho reto.
      const hook = c[0] ?? 0, main = c[1] ?? 0;
      const r = Math.min(main * 0.08, Math.max(hook * 0.15, 1));
      addSeg(0, 0, main - r, 0);
      addArco(main - r, r, r, -Math.PI / 2, 0, 5);
      addSeg(main, r, main, hook);
      addCota(0, { x: main, y: 0 }, { x: main, y: hook });
      addCota(1, { x: 0, y: 0 }, { x: main, y: 0 });
      ganchos.push({ angulo: 90, at: { x: main, y: 0 } });
      break;
    }
    case 'gancho180': {
      // Barra reta com retorno de 180° numa ponta (U deitado com curva).
      const main = c[0] ?? 0, hook = c[1] ?? 0;
      const r = Math.min(Math.max(hook * 0.12, 4), Math.max(main * 0.05, 1));
      addSeg(0, 0, main, 0);
      addArco(main, -r, r, Math.PI / 2, -Math.PI / 2, 8);
      addSeg(main, -2 * r, main - hook, -2 * r);
      addCota(0, { x: 0, y: 0 }, { x: main, y: 0 });
      addCota(1, { x: main - hook, y: -2 * r }, { x: main, y: -2 * r });
      ganchos.push({ angulo: 180, at: { x: main, y: 0 } });
      break;
    }
    case 'gancho135': {
      const a = c[0] ?? 0, b = c[1] ?? 0;
      const ang = (135 * Math.PI) / 180;
      const bx = a + Math.cos(ang) * b;
      const by = Math.sin(ang) * b;
      addSeg(0, 0, a, 0);
      addSeg(a, 0, bx, by);
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: 0 }, { x: bx, y: by });
      // 135° só é gancho de estribo: em barra comum o ângulo não é marcado.
      if (pode135) ganchos.push({ angulo: 135, at: { x: a, y: 0 } });
      break;
    }
    case 'estriboRetangular': {
      // Estribo fechado retangular com gancho de 135° no canto superior direito (duas pontas paralelas para dentro).
      const a = c[0] ?? 0, b = c[1] ?? 0;
      addSeg(0, 0, a, 0);
      addSeg(a, 0, a, b);
      addSeg(a, b, 0, b);
      addSeg(0, b, 0, 0);
      const t = Math.min(a, b) * 0.22;
      if (pode135 && t > 0) {
        const d = Math.SQRT1_2;
        addSeg(a, b, a - t * d, b - t * d);
        const off = t * 0.18;
        addSeg(a - off, b, a - off - t * d, b - t * d);
        ganchos.push({ angulo: 135, at: { x: a, y: b } });
      }
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: 0 }, { x: a, y: b });
      break;
    }
    case 'estriboCircular': {
      const d = c[0] ?? 0;
      const r = d / 2;
      const n = 28;
      for (let i = 0; i < n; i++) {
        const a0 = (2 * Math.PI * i) / n;
        const a1 = (2 * Math.PI * (i + 1)) / n;
        addSeg(r + r * Math.cos(a0), r + r * Math.sin(a0), r + r * Math.cos(a1), r + r * Math.sin(a1));
      }
      if (pode135 && r > 0) {
        // fecho em U: duas pontas a 90° para dentro, paralelas, uma de cada lado da barra abraçada
        const t = r * 0.55;
        const b = r * 0.16;
        for (const lado of [1, -1]) {
          addArco(d - b, r, b, 0, (lado * Math.PI) / 2, 3);
          addSeg(d - b, r + lado * b, d - t, r + lado * b);
        }
        ganchos.push({ angulo: 90, at: { x: d, y: r } });
      }
      addCota(0, { x: 0, y: r }, { x: d, y: r });
      break;
    }
    case 'espiral': {
      const d = c[0] ?? 0, h = c[1] ?? 0;
      const r = d / 2;
      const passos = 48;
      const voltas = 3;
      for (let i = 0; i < passos; i++) {
        const t0 = i / passos, t1 = (i + 1) / passos;
        const a0 = 2 * Math.PI * voltas * t0, a1 = 2 * Math.PI * voltas * t1;
        addSeg(r + r * Math.cos(a0), h * t0 + r * Math.sin(a0), r + r * Math.cos(a1), h * t1 + r * Math.sin(a1));
      }
      addCota(0, { x: 0, y: h }, { x: d, y: h });
      addCota(1, { x: 0, y: 0 }, { x: 0, y: h });
      break;
    }
    default: {
      // Poligonal: encadeia os trechos alternando 45° para cima e para baixo, com as cotas de cada trecho.
      let x = 0, y = 0, dy = 0;
      for (let i = 0; i < c.length; i++) {
        const L = c[i] ?? 0;
        const nx = x + L;
        const ny = i === 0 ? y : y + dy;
        addSeg(x, y, nx, ny);
        addCota(i, { x, y }, { x: nx, y: ny });
        x = nx; y = ny; dy = i % 2 === 0 ? (c[0] ?? 0) * 0.2 : 0;
      }
      if (c.length === 0) addSeg(0, 0, 0, 0);
      break;
    }
  }

  // Caixa da forma (inclui a espessura ilustrativa do gancho/retorno).
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of segmentos) {
    minX = Math.min(minX, s.a.x, s.b.x); maxX = Math.max(maxX, s.a.x, s.b.x);
    minY = Math.min(minY, s.a.y, s.b.y); maxY = Math.max(maxY, s.a.y, s.b.y);
  }
  if (!Number.isFinite(minX)) { minX = 0; minY = 0; maxX = 0; maxY = 0; }
  return { segmentos, cotas, ganchos, minX, minY, larguraMm: maxX - minX, alturaMm: maxY - minY };
}

// ---------------------------------------------------------------------------------------------------------------------
// Chamadas de armadura
// ---------------------------------------------------------------------------------------------------------------------

/** Uma chamada pronta para o desenho da vista: texto N, posição e barra representativa (âncora/forma). */
export interface ChamadaArmaduraItem {
  chave: string;
  posicao: PosicaoBarra;
  chamada: string;
  barra: ArmaduraBarra | undefined;
}

/** Chamadas (posições N) de um elemento estrutural, na ordem da tabela de ferros; vazio se não tem armadura. */
export function chamadasDoElemento(project: Project, elemento: ElementoEstrutural | Id): ChamadaArmaduraItem[] {
  const { project: visto, element } = elementoDoDetalhe<ElementoEstrutural>(project, elemento);
  project = visto;
  if (!element || (!isElementoEstrutural(element as Element) && !isStair(element as Element))) return [];
  return posicoesComBarrasDoElemento(project, element as ElementoEstrutural).map(({ posicao, barra }) => ({
    chave: posicao.chave,
    posicao,
    chamada: posicao.chamada,
    barra,
  }));
}

/** Caixa aproximada da chamada em mm de papel: largura pelo número de caracteres e altura de uma linha. */
export function caixaChamadaMm(texto: string, fontMm: number): { w: number; h: number } {
  const chars = Math.max(1, ...texto.split('\n').map((l) => l.length));
  return { w: chars * fontMm * 0.62 + fontMm * 0.6, h: fontMm * 1.35 };
}

export interface CaixaObstaculo {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

export interface EntradaPosicaoChamada {
  id: Id;
  ancora: Vec2;
  texto: string;
  /** Fixa (arrastada pelo usuário): não é movida pelo afastamento; ainda é obstáculo para as automáticas. */
  fixa?: boolean;
  /** Posição atual (quando já existe): é mantida se estiver livre; senão o afastamento procura outra. */
  atual?: Vec2;
}

export interface OpcoesPosicionarChamadas {
  escala: number;
  fontMm: number;
  /** Obstáculos fixos (caixas de outros textos/desenhos) em coordenadas do modelo: `x`, `y`, meia largura e meia altura. */
  obstaculos?: ReadonlyArray<CaixaObstaculo>;
  /** Silhuetas do concreto: o posicionamento prefere lugar fora delas quando há espaço. */
  silhuetas?: ReadonlyArray<CaixaObstaculo>;
  /** Largura extra (mm de papel) reservada ao lado do texto para a forma desdobrada (0 = sem forma). */
  formaExtraMm?: number;
  /** Altura extra (mm de papel) reservada para a forma desdobrada ao lado do texto (0 = só a linha do texto). */
  formaExtraAlturaMm?: number;
  /** Passo vertical fixo entre chamadas empilhadas na mesma coluna (mm de papel); padrão: altura da linha + folga. */
  passoYMm?: number;
}

/** Largura reservada da forma desdobrada ao lado da chamada (mm de papel). */
export const FORMA_EXTRA_MM = 22;
/** Altura reservada da forma desdobrada (mm de papel). */
export const FORMA_ALTURA_MM = 16;

/** Caixa da chamada (texto + forma ao lado) em mm de papel, usada no posicionamento e no fundo opaco. */
export function caixaChamadaComFormaMm(texto: string, fontMm: number, formaExtraMm = 0, formaExtraAlturaMm = 0): { w: number; h: number } {
  const box = caixaChamadaMm(texto, fontMm);
  return { w: box.w + Math.max(0, formaExtraMm), h: Math.max(box.h, Math.max(0, formaExtraAlturaMm)) };
}

/**
 * Afastamento automático das chamadas de armadura: posiciona cada texto numa coluna alinhada ao lado da âncora,
 * empilhando em passos fixos de papel (mm) até não cobrir os já colocados, os obstáculos fixos nem as silhuetas do
 * concreto. Prefere lugar fora da silhueta quando existe; as fixas (arrastadas pelo usuário) ficam onde estão.
 * Determinístico e em coordenadas do modelo (m).
 */
export function posicionarChamadasArmadura(
  entradas: readonly EntradaPosicaoChamada[],
  opts: OpcoesPosicionarChamadas,
): Map<Id, Vec2> {
  const escala = Number.isFinite(opts.escala) && opts.escala > 0 ? opts.escala : 100;
  const fontMm = Number.isFinite(opts.fontMm) && opts.fontMm > 0 ? opts.fontMm : ESTILO_DETALHAMENTO.texto.corpoMm;
  const mPorMm = escala / 1000;
  const extra = Number.isFinite(opts.formaExtraMm) && (opts.formaExtraMm ?? 0) > 0 ? opts.formaExtraMm! : 0;
  const extraAlt = Number.isFinite(opts.formaExtraAlturaMm) && (opts.formaExtraAlturaMm ?? 0) > 0 ? opts.formaExtraAlturaMm! : 0;
  const passoY = (Number.isFinite(opts.passoYMm) && (opts.passoYMm ?? 0) > 0 ? opts.passoYMm! : Math.max(fontMm * 2.6, extraAlt + fontMm)) * mPorMm;
  const gap = fontMm * 0.35 * mPorMm;
  const gapX = fontMm * 2.2 * mPorMm;
  const silhuetas = opts.silhuetas ?? [];
  const caixas: CaixaObstaculo[] = [...(opts.obstaculos ?? [])];
  const saida = new Map<Id, Vec2>();
  const caixasTexto = entradas.map((e) => caixaChamadaMm(e.texto, fontMm));
  const maxTextW = caixasTexto.reduce((m, b) => Math.max(m, b.w), 0);
  const colW = maxTextW * mPorMm + extra * mPorMm + gapX;
  const offCentroX = (extra * mPorMm) / 2;
  const colide = (x: number, y: number, hw: number, hh: number, lista: ReadonlyArray<CaixaObstaculo>): boolean =>
    lista.some((b) => Math.abs(b.x - x) < b.hw + hw + gap && Math.abs(b.y - y) < b.hh + hh + gap);
  const colideChamada = (atX: number, atY: number, colHw: number, colHh: number, lista: ReadonlyArray<CaixaObstaculo>): boolean =>
    colide(atX + offCentroX, atY, colHw, colHh, lista);
  for (let iEntrada = 0; iEntrada < entradas.length; iEntrada++) {
    const e = entradas[iEntrada]!;
    const boxTexto = caixasTexto[iEntrada]!;
    const textoHw = (boxTexto.w / 2) * mPorMm;
    const textoHh = (boxTexto.h / 2) * mPorMm;
    const colHw = textoHw + (extra * mPorMm) / 2;
    const colHh = Math.max(textoHh, (extraAlt * mPorMm) / 2);
    const livre = (x: number, y: number): boolean =>
      !colideChamada(x, y, colHw, colHh, caixas) && !colideChamada(x, y, colHw, colHh, silhuetas);
    const dentroSilhueta = (x: number, y: number): boolean =>
      silhuetas.length > 0 && colideChamada(x, y, colHw, colHh, silhuetas);
    if (e.fixa && e.atual) {
      saida.set(e.id, { ...e.atual });
      caixas.push({ x: e.atual.x + offCentroX, y: e.atual.y, hw: colHw, hh: colHh });
      continue;
    }
    // A posição atual (salva) é mantida se estiver livre e fora da silhueta; senão procura-se a melhor vaga.
    if (e.atual && livre(e.atual.x, e.atual.y)) {
      saida.set(e.id, { ...e.atual });
      caixas.push({ x: e.atual.x + offCentroX, y: e.atual.y, hw: colHw, hh: colHh });
      continue;
    }
    const melhores: { fora: { p: Vec2; score: number } | null; dentro: { p: Vec2; score: number } | null } = { fora: null, dentro: null };
    const considerar = (p: Vec2, bonus = 0): void => {
      if (!livre(p.x, p.y)) return;
      const score = Math.abs(p.x - e.ancora.x) + Math.abs(p.y - e.ancora.y) + bonus;
      if (dentroSilhueta(p.x, p.y)) {
        if (!melhores.dentro || score < melhores.dentro.score) melhores.dentro = { p, score };
      } else if (!melhores.fora || score < melhores.fora.score) {
        melhores.fora = { p, score };
      }
    };
    const baseX = gapX + (maxTextW / 2) * mPorMm;
    const esquerdaX = gapX + extra * mPorMm + (maxTextW / 2) * mPorMm;
    for (let col = 0; col < 14; col++) {
      for (const lado of [1, -1] as const) {
        const x = e.ancora.x + (lado > 0 ? baseX + col * colW : -(esquerdaX + col * colW));
        // O lado direito é o preferido (a forma fica à direita do texto); o esquerdo só entra com vantagem clara.
        const bonus = lado < 0 ? colW * 0.55 : 0;
        for (let k = 0; k < 31; k++) {
          const linha = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2);
          considerar({ x, y: e.ancora.y + linha * passoY }, bonus);
        }
      }
    }
    // Sem vaga na grade: empilha abaixo de tudo (garante que nenhum par de textos se sobreponha).
    if (!melhores.fora && !melhores.dentro) {
      let maxY = -Infinity;
      for (const b of caixas) maxY = Math.max(maxY, b.y + b.hh);
      for (let k = 0; k < 256 && !melhores.dentro; k++) {
        const cand = { x: e.ancora.x + colW * (k % 8), y: (Number.isFinite(maxY) ? maxY + colHh + gap : e.ancora.y) + Math.floor(k / 8) * passoY };
        if (!colideChamada(cand.x, cand.y, colHw, colHh, caixas)) melhores.dentro = { p: cand, score: 0 };
      }
    }
    const pos = melhores.fora?.p ?? melhores.dentro?.p ?? { x: e.ancora.x + baseX, y: e.ancora.y };
    saida.set(e.id, pos);
    caixas.push({ x: pos.x + offCentroX, y: pos.y, hw: colHw, hh: colHh });
  }
  return saida;
}

export * from './cotasArmadura.ts';
