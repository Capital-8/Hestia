import {
  ALTURA_MINIMA_TEXTO_PAPEL_MM, ESPESSURA_PADRAO_SIMBOLO_MM, LIMITES_CONJUNTO_SIMBOLOS,
  type DesenhoSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo,
} from './conjuntosSimbolos.ts';
import { caixaDoPrimitivoDesenho, normalizarPrimitivoSimbolo, pontosDoPrimitivoDesenho } from './simbolosPrimitivos.ts';

/*
 * Apoio do editor de símbolos: criação pela ferramenta, captura em grade/ortogonal/ponto, acerto de clique e pontos de
 * ancoragem (inserção, ligação com direção e etiqueta). Tudo puro, em mm de papel.
 */

export const PASSO_GRADE_PADRAO_MM = 0.25;

export type FerramentaDesenho =
  | 'selecionar' | 'linha' | 'polilinha' | 'retangulo' | 'circulo' | 'arco'
  | 'elipse' | 'poligono' | 'texto' | 'hachura';

export const FERRAMENTAS_DESENHO: readonly FerramentaDesenho[] = [
  'selecionar', 'linha', 'polilinha', 'retangulo', 'circulo', 'arco', 'elipse', 'poligono', 'texto', 'hachura',
];

const r6 = (v: number): number => {
  const x = Math.round(v * 1e6) / 1e6;
  return x === 0 ? 0 : x;
};

export interface EstiloNovoPrimitivo {
  traco?: number;
  cor?: PrimitivoDesenhoSimbolo['cor'];
  tracejado?: boolean;
}

/** Primitivo da ferramenta entre o ponto inicial `a` e o final `b` (arraste); sem arraste, usa a forma de exemplo. */
export function primitivoDeFerramenta(ferramenta: FerramentaDesenho, a: PontoSimbolo, b: PontoSimbolo, estilo: EstiloNovoPrimitivo = {}): PrimitivoDesenhoSimbolo {
  const x0 = r6(a[0]); const y0 = r6(a[1]);
  const x1 = r6(b[0]); const y1 = r6(b[1]);
  const largura = Math.abs(x1 - x0); const altura = Math.abs(y1 - y0);
  const base = { ...(estilo.traco !== undefined ? { traco: estilo.traco } : {}), ...(estilo.cor !== undefined ? { cor: estilo.cor } : {}), ...(estilo.tracejado ? { tracejado: true } : {}) };
  switch (ferramenta) {
    case 'linha':
      return { tipo: 'linha', de: [x0, y0], ate: [x1, y1], ...base };
    case 'retangulo':
      return { tipo: 'retangulo', de: [x0, y0], ate: [x1, y1], ...base };
    case 'circulo':
      return { tipo: 'circulo', centro: [x0, y0], raio: r6(Math.max(PASSO_GRADE_PADRAO_MM, Math.hypot(x1 - x0, y1 - y0))), ...base };
    case 'arco': {
      const raio = r6(Math.max(PASSO_GRADE_PADRAO_MM, Math.hypot(x1 - x0, y1 - y0)));
      const fim = r6((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI);
      return { tipo: 'arco', centro: [x0, y0], raio, deGraus: 0, ateGraus: fim === 0 ? 90 : fim, ...base };
    }
    case 'elipse':
      return { tipo: 'elipse', centro: [x0, y0], raioX: r6(Math.max(PASSO_GRADE_PADRAO_MM, largura)), raioY: r6(Math.max(PASSO_GRADE_PADRAO_MM, altura)), ...base };
    case 'poligono': {
      if (largura < 1e-9 && altura < 1e-9) return { tipo: 'poligono', pontos: [[x0 - 2, y0 - 2], [x0 + 2, y0 - 2], [x0, y0 + 2]], ...base };
      const esq = Math.min(x0, x1); const dir = Math.max(x0, x1);
      const baixo = Math.min(y0, y1); const cima = Math.max(y0, y1);
      return { tipo: 'poligono', pontos: [[esq, baixo], [dir, baixo], [dir, cima], [esq, cima]], ...base };
    }
    case 'texto':
      return { tipo: 'texto', posicao: [x0, y0], texto: 'A', altura: 1.8, ...base };
    case 'hachura': {
      const esq = Math.min(x0, x1); const dir = Math.max(x0, x1);
      const baixo = Math.min(y0, y1); const cima = Math.max(y0, y1);
      const pontos: PontoSimbolo[] = largura < 1e-9 && altura < 1e-9
        ? [[x0 - 2, y0 - 2], [x0 + 2, y0 - 2], [x0 + 2, y0 + 2], [x0 - 2, y0 + 2]]
        : [[esq, baixo], [dir, baixo], [dir, cima], [esq, cima]];
      return { tipo: 'hachura', pontos, espacamento: 1.5, anguloGraus: 45, ...base };
    }
    case 'polilinha':
      return { tipo: 'polilinha', pontos: [[x0, y0], [x1, y1]], ...base };
    case 'selecionar':
      return { tipo: 'linha', de: [x0, y0], ate: [x1, y1], ...base };
  }
}

/** Cria uma polilinha a partir dos cliques (mínimo 2 pontos). */
export function polilinhaDePontos(pontos: readonly PontoSimbolo[], estilo: EstiloNovoPrimitivo = {}): PrimitivoDesenhoSimbolo | null {
  if (pontos.length < 2) return null;
  return {
    tipo: 'polilinha',
    pontos: pontos.map(([x, y]) => [r6(x), r6(y)] as PontoSimbolo),
    ...(estilo.traco !== undefined ? { traco: estilo.traco } : {}),
    ...(estilo.cor !== undefined ? { cor: estilo.cor } : {}),
    ...(estilo.tracejado ? { tracejado: true } : {}),
  };
}

export interface OpcoesSnapSimbolo {
  grade?: boolean;
  passoGrade?: number;
  ortogonal?: boolean;
  ponto?: boolean;
  origem?: PontoSimbolo;
  referencias?: readonly PontoSimbolo[];
  toleranciaPonto?: number;
}

function distancia(a: PontoSimbolo, b: PontoSimbolo): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/**
 * Captura do cursor: ponto de referência mais próximo (se dentro da tolerância), senão grade de 0,25 mm de papel e,
 * com origem, trava ortogonal (horizontal/vertical) em relação a ela.
 */
export function aplicarSnap(ponto: PontoSimbolo, opcoes: OpcoesSnapSimbolo = {}): PontoSimbolo {
  const [px, py] = ponto;
  if (!Number.isFinite(px) || !Number.isFinite(py)) return [0, 0];
  if (opcoes.ponto && opcoes.referencias && opcoes.referencias.length > 0) {
    const tol = opcoes.toleranciaPonto ?? 1.5;
    let melhor: PontoSimbolo | null = null;
    let menor = Infinity;
    for (const ref of opcoes.referencias) {
      const d = distancia(ponto, ref);
      if (d <= tol && d < menor) { menor = d; melhor = ref; }
    }
    if (melhor) return [r6(melhor[0]), r6(melhor[1])];
  }
  const passo = opcoes.passoGrade !== undefined && opcoes.passoGrade > 0 ? opcoes.passoGrade : PASSO_GRADE_PADRAO_MM;
  let x = px; let y = py;
  if (opcoes.grade !== false) {
    x = Math.round(x / passo) * passo;
    y = Math.round(y / passo) * passo;
  }
  if (opcoes.ortogonal && opcoes.origem) {
    const dx = x - opcoes.origem[0];
    const dy = y - opcoes.origem[1];
    if (Math.abs(dx) >= Math.abs(dy)) y = opcoes.origem[1];
    else x = opcoes.origem[0];
  }
  return [r6(x), r6(y)];
}

/** Índice do primitivo sob o ponto (o mais acima na ordem de desenho), com folga em mm de papel; `-1` = nada. */
export function acertarPrimitivo(primitivos: readonly PrimitivoDesenhoSimbolo[], ponto: PontoSimbolo, folga = 0.6): number {
  for (let i = primitivos.length - 1; i >= 0; i--) {
    const b = caixaDoPrimitivoDesenho(primitivos[i]!);
    if (!Number.isFinite(b.minX)) continue;
    if (ponto[0] >= b.minX - folga && ponto[0] <= b.maxX + folga && ponto[1] >= b.minY - folga && ponto[1] <= b.maxY + folga) return i;
  }
  return -1;
}

/** Pontos de captura do desenho: origem, vértices dos primitivos e âncoras. */
export function pontosDeSnapDoDesenho(d: DesenhoSimbolo): PontoSimbolo[] {
  const out: PontoSimbolo[] = [[0, 0]];
  for (const p of d.primitivos) out.push(...pontosDoPrimitivoDesenho(p));
  if (d.ancoras?.insercao) out.push(d.ancoras.insercao);
  if (d.ancoras?.etiqueta) out.push(d.ancoras.etiqueta);
  if (d.ancoras?.ligacao) out.push(d.ancoras.ligacao.ponto);
  return out;
}

export type TipoAncora = 'insercao' | 'ligacao' | 'etiqueta';

/** Define o ponto de ancoragem; em `ligacao` guarda também a direção em graus. */
export function definirAncora(d: DesenhoSimbolo, tipo: TipoAncora, ponto: PontoSimbolo, direcaoGraus = 0): DesenhoSimbolo {
  const x = r6(ponto[0]); const y = r6(ponto[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return d;
  const ancoras = { ...(d.ancoras ?? {}) };
  if (tipo === 'ligacao') ancoras.ligacao = { ponto: [x, y], direcaoGraus: r6(direcaoGraus) };
  else ancoras[tipo] = [x, y];
  return { ...d, ancoras };
}

/** Remove o ponto de ancoragem; devolve o mesmo desenho se não existia. */
export function removerAncora(d: DesenhoSimbolo, tipo: TipoAncora): DesenhoSimbolo {
  if (!d.ancoras || d.ancoras[tipo] === undefined) return d;
  const ancoras = { ...d.ancoras };
  delete ancoras[tipo];
  const copia = { ...d };
  if (Object.keys(ancoras).length === 0) delete copia.ancoras;
  else copia.ancoras = ancoras;
  return copia;
}

/** Normaliza um primitivo criado/importado para uso no editor; `null` = inválido. */
export function primitivoValido(p: unknown): PrimitivoDesenhoSimbolo | null {
  return normalizarPrimitivoSimbolo(p);
}

/** Estilo padrão de um primitivo novo (espessura de papel usual 0,18 mm; texto 1,8 mm). */
export function estiloPadraoPrimitivo(): { traco: number; texto: { altura: number } } {
  return { traco: ESPESSURA_PADRAO_SIMBOLO_MM, texto: { altura: Math.max(ALTURA_MINIMA_TEXTO_PAPEL_MM, 1.8) } };
}

/** Limite de primitivos por desenho (reexportado para o editor). */
export const MAX_PRIMITIVOS_SIMBOLO = LIMITES_CONJUNTO_SIMBOLOS.primitivos;
