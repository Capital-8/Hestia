/**
 * Detalhamento de armaduras (apresentação, sem cálculo nem verificação): geometria da barra desdobrada, chamadas de
 * posição (N) e cotas de cobrimento/espaçamento geradas a partir das armaduras que o usuário já montou. Tudo puro e
 * determinístico; não altera o projeto e não inventa armadura nenhuma.
 */
import type { Vec2 } from '@hestia/geom';
import { armaduraEfetiva, recobrimentoEfetivo, type ArmaduraBarra, type ArmaduraElemento, type ArmaduraTipo } from './armadura.ts';
import { isElementoEstrutural, type ElementoEstrutural } from './camposEstruturais.ts';
import { barrasDoElemento, posicoesComBarrasDoElemento, type FormaBarra, type PosicaoBarra } from './tabelaFerros.ts';
import type { Dimension, Id, Project } from './types.ts';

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
      const a = c[0] ?? 0, b = c[1] ?? 0;
      addSeg(0, 0, a, 0);
      addSeg(a, 0, a, b);
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: 0 }, { x: a, y: b });
      ganchos.push({ angulo: 90, at: { x: a, y: 0 } });
      break;
    }
    case 'gancho180': {
      const a = c[0] ?? 0, b = c[1] ?? 0;
      const gap = Math.max(16, Math.min(a * 0.25, 48));
      addSeg(0, 0, a, 0);
      addSeg(a, 0, a, -gap);
      addSeg(a, -gap, a - b, -gap);
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: -gap }, { x: a - b, y: -gap });
      ganchos.push({ angulo: 180, at: { x: a, y: 0 } });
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
      const a = c[0] ?? 0, b = c[1] ?? 0;
      addSeg(0, 0, a, 0);
      addSeg(a, 0, a, b);
      addSeg(a, b, 0, b);
      addSeg(0, b, 0, 0);
      addCota(0, { x: 0, y: 0 }, { x: a, y: 0 });
      addCota(1, { x: a, y: 0 }, { x: a, y: b });
      if (pode135) ganchos.push({ angulo: 135, at: { x: a, y: 0 } });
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
      addCota(0, { x: 0, y: r }, { x: d, y: r });
      if (pode135) ganchos.push({ angulo: 135, at: { x: d, y: r } });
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
  const element = typeof elemento === 'string' ? project.elements[elemento] : elemento;
  if (!element || !isElementoEstrutural(element)) return [];
  return posicoesComBarrasDoElemento(project, element).map(({ posicao, barra }) => ({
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

export interface EntradaPosicaoChamada {
  id: Id;
  ancora: Vec2;
  texto: string;
  /** Fixa (arrastada pelo usuário): não é movida pelo afastamento; ainda é obstáculo para as automáticas. */
  fixa?: boolean;
  /** Posição atual (quando já existe): é mantida para fixa e usada como base para automática. */
  atual?: Vec2;
}

export interface OpcoesPosicionarChamadas {
  escala: number;
  fontMm: number;
  /** Obstáculos fixos (caixas de outros textos) em coordenadas do modelo: `x`, `y`, meia largura e meia altura. */
  obstaculos?: ReadonlyArray<{ x: number; y: number; hw: number; hh: number }>;
}

/**
 * Afastamento automático das chamadas de armadura: posiciona cada texto ao lado da âncora e o empurra em passos de
 * papel (mm) até não cobrir os já colocados nem os obstáculos. As fixas ficam onde estão. Determinístico.
 */
export function posicionarChamadasArmadura(
  entradas: readonly EntradaPosicaoChamada[],
  opts: OpcoesPosicionarChamadas,
): Map<Id, Vec2> {
  const escala = Number.isFinite(opts.escala) && opts.escala > 0 ? opts.escala : 100;
  const fontMm = Number.isFinite(opts.fontMm) && opts.fontMm > 0 ? opts.fontMm : 1.6;
  const mPorMm = escala / 1000;
  const caixas: Array<{ x: number; y: number; hw: number; hh: number }> = [...(opts.obstaculos ?? [])];
  const saida = new Map<Id, Vec2>();
  const dxBase = fontMm * 9 * mPorMm;
  const dyBase = fontMm * 2.5 * mPorMm;
  const passoX = fontMm * 8 * mPorMm;
  const passoY = fontMm * 2.2 * mPorMm;
  const colide = (x: number, y: number, hw: number, hh: number): boolean =>
    caixas.some((b) => Math.abs(b.x - x) < b.hw + hw + fontMm * 0.4 * mPorMm && Math.abs(b.y - y) < b.hh + hh + fontMm * 0.2 * mPorMm);
  for (const e of entradas) {
    const box = caixaChamadaMm(e.texto, fontMm);
    const hw = (box.w / 2) * mPorMm;
    const hh = (box.h / 2) * mPorMm;
    if (e.fixa && e.atual) {
      saida.set(e.id, { ...e.atual });
      caixas.push({ x: e.atual.x, y: e.atual.y, hw, hh });
      continue;
    }
    const base = e.atual ?? { x: e.ancora.x + dxBase, y: e.ancora.y + dyBase };
    let escolhida: Vec2 | null = null;
    // Coluna à direita da âncora, subindo/descendo em passos; depois colunas mais afastadas.
    for (let col = 0; col < 4 && !escolhida; col++) {
      for (let k = 0; k < 24 && !escolhida; k++) {
        const linha = k === 0 ? 0 : (k % 2 === 1 ? 1 : -1) * Math.ceil(k / 2);
        const cand = { x: base.x + col * passoX, y: base.y + linha * passoY };
        if (!colide(cand.x, cand.y, hw, hh)) escolhida = cand;
      }
    }
    const pos = escolhida ?? base;
    saida.set(e.id, pos);
    caixas.push({ x: pos.x, y: pos.y, hw, hh });
  }
  return saida;
}

// ---------------------------------------------------------------------------------------------------------------------
// Cotas de cobrimento e espaçamento
// ---------------------------------------------------------------------------------------------------------------------

export interface OpcoesCotasArmadura {
  /** Modo da vista: seção horizontal do pilar (planta) ou corte/elevação vertical. */
  modo: 'secaoPilar' | 'corte' | 'planta';
  /** Projeção de um ponto 3D do modelo para as coordenadas da vista; ausente usa (x, y) da planta. */
  projetar?: (p: readonly [number, number, number]) => Vec2 | null;
  /** Prefixo dos ids das cotas (para não colidir com cotas do usuário). */
  prefixoId?: string;
}

function tipoDoElemento(project: Project, element: ElementoEstrutural): ArmaduraTipo | undefined {
  switch (element.kind) {
    case 'column': return project.columnTypes?.[element.typeId];
    case 'beam': return project.beamTypes?.[element.typeId];
    case 'footing': return project.footingTypes?.[element.typeId];
    case 'wall': return project.wallTypes[element.typeId] as ArmaduraTipo | undefined;
    case 'slab': return project.slabTypes[element.typeId] as ArmaduraTipo | undefined;
    case 'floor': return project.floorTypes[element.typeId] as ArmaduraTipo | undefined;
  }
}

const cotaArmadura = (
  id: Id, a: Vec2, b: Vec2, offset: number, mode: Dimension['mode'] = 'aligned',
): Dimension => ({
  id,
  a,
  b,
  offset,
  mode,
  unit: 'cm',
  precision: 1,
  showUnit: false,
  textHeight: 1.8,
  leader: false,
});

/**
 * Cotas de cobrimento e espaçamento de um elemento estrutural, prontas para entrar como anotações da vista (o mesmo
 * tipo `Dimension` das cotas comuns, com unidade em cm e sem sufixo). Sem armadura gerada no elemento, devolve vazio.
 * Cobrimento = distância da face do concreto à superfície da barra mais externa; espaçamento = entre os eixos das
 * barras nos dois sentidos (no corte, o espaçamento vertical usa o da regra de estribo quando não há dois níveis).
 */
export function cotasArmaduraDoElemento(
  project: Project,
  elementoId: Id,
  opts: OpcoesCotasArmadura,
): Dimension[] {
  const element = project.elements[elementoId];
  if (!element || !isElementoEstrutural(element)) return [];
  const barras = barrasDoElemento(project, element);
  if (barras.length === 0) return [];
  const projetar = opts.projetar ?? ((p: readonly [number, number, number]) => ({ x: p[0], y: p[1] }));
  const tipo = tipoDoElemento(project, element);
  const regras = armaduraEfetiva(element as unknown as ArmaduraElemento, tipo as ArmaduraElemento | undefined);
  const recRaw = recobrimentoEfetivo(element as unknown as ArmaduraElemento, tipo as ArmaduraElemento | undefined);
  const rec = typeof recRaw === 'number' && Number.isFinite(recRaw) && recRaw > 0
    ? Math.min(0.1, recRaw / 1000)
    : (() => {
        const r = regras.find((x) => typeof x.recobrimentoMm === 'number' && Number.isFinite(x.recobrimentoMm) && x.recobrimentoMm > 0)?.recobrimentoMm;
        return typeof r === 'number' ? Math.min(0.1, r / 1000) : 0.025;
      })();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let raioMax = 0;
  for (const barra of barras) {
    const raio = Number.isFinite(barra.bitolaMm) && barra.bitolaMm > 0 ? barra.bitolaMm / 2000 : 0;
    raioMax = Math.max(raioMax, raio);
    for (const p of barra.pontos) {
      const q = projetar(p);
      if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      minX = Math.min(minX, q.x); maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y); maxY = Math.max(maxY, q.y);
    }
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return [];
  const faceMinX = minX - raioMax - rec;
  const faceMaxX = maxX + raioMax + rec;
  const faceMinY = minY - raioMax - rec;
  const faceMaxY = maxY + raioMax + rec;
  const barraMinX = minX - raioMax;
  const barraMinY = minY - raioMax;
  const barraMaxY = maxY + raioMax;
  const prefixo = opts.prefixoId ?? `arm_${elementoId}`;
  const out: Dimension[] = [];
  const minDim = 0.005;
  const off = Math.max(0.02, Math.min(0.06, rec * 1.5));
  const meioY = (faceMinY + faceMaxY) / 2;
  const meioX = (faceMinX + faceMaxX) / 2;
  // Cobrimento horizontal (face esquerda até a superfície da barra externa).
  if (barraMinX - faceMinX >= minDim) {
    out.push(cotaArmadura(`${prefixo}:cobX`, { x: faceMinX, y: meioY }, { x: barraMinX, y: meioY }, -off, 'horizontal'));
  }
  // Cobrimento vertical: em seção/planta, na face inferior; no corte, também na face superior.
  const modoCorte = opts.modo === 'corte';
  if (!modoCorte && barraMinY - faceMinY >= minDim) {
    out.push(cotaArmadura(`${prefixo}:cobY`, { x: meioX, y: faceMinY }, { x: meioX, y: barraMinY }, -off, 'vertical'));
  } else if (modoCorte) {
    if (barraMinY - faceMinY >= minDim) {
      out.push(cotaArmadura(`${prefixo}:cobY`, { x: meioX, y: faceMinY }, { x: meioX, y: barraMinY }, off, 'vertical'));
    }
    if (faceMaxY - barraMaxY >= minDim) {
      out.push(cotaArmadura(`${prefixo}:cobYT`, { x: meioX, y: barraMaxY }, { x: meioX, y: faceMaxY }, -off, 'vertical'));
    }
  }
  // Espaçamento horizontal entre os eixos das barras externas.
  if (maxX - minX >= minDim) {
    const y = Math.min(barraMaxY, meioY);
    out.push(cotaArmadura(`${prefixo}:espX`, { x: minX, y }, { x: maxX, y }, off, 'horizontal'));
  }
  // Espaçamento vertical: entre eixos na seção/planta; no corte, o da regra de estribo (ou entre níveis de barras).
  if (!modoCorte && maxY - minY >= minDim) {
    out.push(cotaArmadura(`${prefixo}:espY`, { x: meioX, y: minY }, { x: meioX, y: maxY }, off, 'vertical'));
  } else if (modoCorte) {
    const espCm = regras.find((r) => typeof r.espacamentoCm === 'number' && Number.isFinite(r.espacamentoCm) && r.espacamentoCm > 0)?.espacamentoCm;
    if (typeof espCm === 'number' && espCm >= 1) {
      const passo = espCm / 100;
      const x = meioX;
      const y0 = Math.min(barraMinY + rec, meioY);
      const y1 = y0 + passo;
      if (y1 - y0 >= minDim && y1 <= faceMaxY + passo) {
        out.push(cotaArmadura(`${prefixo}:espY`, { x, y: y0 }, { x, y: y1 }, off, 'vertical'));
      }
    } else if (maxY - minY >= minDim && maxY - minY <= 1.5) {
      out.push(cotaArmadura(`${prefixo}:espY`, { x: meioX, y: minY }, { x: meioX, y: maxY }, off, 'vertical'));
    }
  }
  return out;
}

/** Posições geradas no elemento: útil para testes e para o botão "Etiquetar armaduras" conferir o que já existe. */
export function idsDeCotasArmadura(elementoId: Id): { cobX: string; cobY: string; cobYT: string; espX: string; espY: string } {
  const prefixo = `arm_${elementoId}`;
  return {
    cobX: `${prefixo}:cobX`,
    cobY: `${prefixo}:cobY`,
    cobYT: `${prefixo}:cobYT`,
    espX: `${prefixo}:espX`,
    espY: `${prefixo}:espY`,
  };
}
