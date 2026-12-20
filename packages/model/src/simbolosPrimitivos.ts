import {
  ALTURA_MINIMA_TEXTO_PAPEL_MM, CORES_SIMBOLO, LIMITES_CONJUNTO_SIMBOLOS, PALETA_SIMBOLOS,
  type CorSimbolo, type EstiloPrimitivoSimbolo, type PontosAncoraSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo,
} from './conjuntosSimbolos.ts';

/*
 * Normalização, caixa e hachura dos primitivos do desenho do símbolo (mm de papel). Tudo puro e sem estado: o editor,
 * o importador e o motor usam as mesmas funções. Campos de estilo são opcionais e só aparecem quando informados.
 */

export const LIMITE_TRACO_PAPEL_MM = 10;
export const LIMITE_HACHURA_LINHAS = 256;

const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function pontoValido(x: unknown): x is PontoSimbolo {
  return Array.isArray(x) && x.length === 2 && finito(x[0]) && finito(x[1]);
}

function copiarPonto(p: PontoSimbolo): PontoSimbolo {
  return [p[0], p[1]];
}

function listaDePontos(bruto: unknown, minimo: number): PontoSimbolo[] | null {
  if (!Array.isArray(bruto) || bruto.length < minimo || bruto.length > LIMITES_CONJUNTO_SIMBOLOS.primitivos) return null;
  const out: PontoSimbolo[] = [];
  for (const item of bruto) {
    if (!pontoValido(item)) return null;
    out.push(copiarPonto(item));
  }
  return out;
}

function estiloDe(bruto: Record<string, unknown>, out: EstiloPrimitivoSimbolo): boolean {
  if (bruto.tracejado !== undefined) {
    if (typeof bruto.tracejado !== 'boolean') return false;
    out.tracejado = bruto.tracejado;
  }
  if (bruto.traco !== undefined) {
    if (!finito(bruto.traco) || bruto.traco <= 0 || bruto.traco > LIMITE_TRACO_PAPEL_MM) return false;
    out.traco = bruto.traco;
  }
  if (bruto.cor !== undefined) {
    if (typeof bruto.cor !== 'string' || !(CORES_SIMBOLO as readonly string[]).includes(bruto.cor)) return false;
    out.cor = bruto.cor as CorSimbolo;
  }
  if (bruto.camada !== undefined) {
    if (!finito(bruto.camada)) return false;
    out.camada = bruto.camada;
  }
  if (bruto.grupo !== undefined) {
    if (typeof bruto.grupo !== 'string' || bruto.grupo.trim() === '' || bruto.grupo.length > 80) return false;
    out.grupo = bruto.grupo;
  }
  return true;
}

function base(tipo: PrimitivoDesenhoSimbolo['tipo']): { tipo: PrimitivoDesenhoSimbolo['tipo'] } {
  return { tipo };
}

/** Normaliza um primitivo do desenho; `null` = inválido. Texto exige altura >= 1,4 mm de papel. */
export function normalizarPrimitivoSimbolo(bruto: unknown): PrimitivoDesenhoSimbolo | null {
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const p = bruto as Record<string, unknown>;
  const estilo: EstiloPrimitivoSimbolo = {};
  if (!estiloDe(p, estilo)) return null;
  switch (p.tipo) {
    case 'linha':
      if (!pontoValido(p.de) || !pontoValido(p.ate)) return null;
      return { ...base('linha'), de: copiarPonto(p.de), ate: copiarPonto(p.ate), ...estilo } as PrimitivoDesenhoSimbolo;
    case 'polilinha': {
      const pontos = listaDePontos(p.pontos, 2);
      if (!pontos) return null;
      const out = { tipo: 'polilinha' as const, pontos, ...estilo };
      if (p.fechada !== undefined) {
        if (typeof p.fechada !== 'boolean') return null;
        if (p.fechada) Object.assign(out, { fechada: true });
      }
      return out;
    }
    case 'retangulo':
      if (!pontoValido(p.de) || !pontoValido(p.ate)) return null;
      return { ...base('retangulo'), de: copiarPonto(p.de), ate: copiarPonto(p.ate), ...estilo } as PrimitivoDesenhoSimbolo;
    case 'circulo':
      if (!pontoValido(p.centro) || !finito(p.raio) || p.raio <= 0) return null;
      return { ...base('circulo'), centro: copiarPonto(p.centro), raio: p.raio, ...estilo } as PrimitivoDesenhoSimbolo;
    case 'arco':
      if (!pontoValido(p.centro) || !finito(p.raio) || p.raio <= 0 || !finito(p.deGraus) || !finito(p.ateGraus)) return null;
      return { ...base('arco'), centro: copiarPonto(p.centro), raio: p.raio, deGraus: p.deGraus, ateGraus: p.ateGraus, ...estilo } as PrimitivoDesenhoSimbolo;
    case 'elipse': {
      if (!pontoValido(p.centro) || !finito(p.raioX) || p.raioX <= 0 || !finito(p.raioY) || p.raioY <= 0) return null;
      const out: PrimitivoDesenhoSimbolo = { tipo: 'elipse', centro: copiarPonto(p.centro), raioX: p.raioX, raioY: p.raioY, ...estilo };
      if (p.rotacaoGraus !== undefined) {
        if (!finito(p.rotacaoGraus)) return null;
        if (p.rotacaoGraus !== 0) (out as Extract<PrimitivoDesenhoSimbolo, { tipo: 'elipse' }>).rotacaoGraus = p.rotacaoGraus;
      }
      return out;
    }
    case 'poligono': {
      const pontos = listaDePontos(p.pontos, 3);
      if (!pontos) return null;
      const out: PrimitivoDesenhoSimbolo = { tipo: 'poligono', pontos, ...estilo };
      if (p.borda !== undefined) {
        if (typeof p.borda !== 'boolean') return null;
        if (!p.borda) (out as Extract<PrimitivoDesenhoSimbolo, { tipo: 'poligono' }>).borda = false;
      }
      return out;
    }
    case 'texto': {
      if (!pontoValido(p.posicao) || typeof p.texto !== 'string' || p.texto.trim() === '' || p.texto.length > LIMITES_CONJUNTO_SIMBOLOS.texto) return null;
      if (!finito(p.altura) || p.altura < ALTURA_MINIMA_TEXTO_PAPEL_MM) return null;
      return { ...base('texto'), posicao: copiarPonto(p.posicao), texto: p.texto, altura: p.altura, ...estilo } as PrimitivoDesenhoSimbolo;
    }
    case 'preenchimento': {
      const pontos = listaDePontos(p.pontos, 3);
      if (!pontos) return null;
      const out: PrimitivoDesenhoSimbolo = { tipo: 'preenchimento', pontos, ...estilo };
      if (p.borda !== undefined) {
        if (typeof p.borda !== 'boolean') return null;
        out.borda = p.borda;
      }
      if (p.preenchimento !== undefined) {
        if (typeof p.preenchimento !== 'boolean') return null;
        out.preenchimento = p.preenchimento;
      }
      return out;
    }
    case 'hachura': {
      const pontos = listaDePontos(p.pontos, 3);
      if (!pontos) return null;
      const out: PrimitivoDesenhoSimbolo = { tipo: 'hachura', pontos, ...estilo };
      if (p.espacamento !== undefined) {
        if (!finito(p.espacamento) || p.espacamento <= 0) return null;
        out.espacamento = p.espacamento;
      }
      if (p.anguloGraus !== undefined) {
        if (!finito(p.anguloGraus)) return null;
        out.anguloGraus = p.anguloGraus;
      }
      return out;
    }
    default:
      return null;
  }
}

/** Normaliza os pontos de ancoragem; campos omitidos ficam de fora. `null` = malformado. */
export function normalizarAncorasSimbolo(bruto: unknown): PontosAncoraSimbolo | null {
  if (bruto === null || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const a = bruto as Record<string, unknown>;
  const out: PontosAncoraSimbolo = {};
  if (a.insercao !== undefined) {
    if (!pontoValido(a.insercao)) return null;
    out.insercao = copiarPonto(a.insercao);
  }
  if (a.etiqueta !== undefined) {
    if (!pontoValido(a.etiqueta)) return null;
    out.etiqueta = copiarPonto(a.etiqueta);
  }
  if (a.ligacao !== undefined) {
    if (a.ligacao === null || typeof a.ligacao !== 'object' || Array.isArray(a.ligacao)) return null;
    const l = a.ligacao as Record<string, unknown>;
    if (!pontoValido(l.ponto) || !finito(l.direcaoGraus)) return null;
    out.ligacao = { ponto: copiarPonto(l.ponto), direcaoGraus: l.direcaoGraus };
  }
  return out;
}

/** Pontos de referência de um primitivo (alças do editor e captura no ponto). */
export function pontosDoPrimitivoDesenho(p: PrimitivoDesenhoSimbolo): PontoSimbolo[] {
  switch (p.tipo) {
    case 'linha': return [p.de, p.ate];
    case 'polilinha':
    case 'poligono':
    case 'preenchimento':
    case 'hachura': return p.pontos;
    case 'retangulo': return [p.de, [p.ate[0], p.de[1]], p.ate, [p.de[0], p.ate[1]]];
    case 'circulo':
    case 'arco': return [p.centro, [p.centro[0] + p.raio, p.centro[1]], [p.centro[0], p.centro[1] + p.raio]];
    case 'elipse': return [p.centro, [p.centro[0] + p.raioX, p.centro[1]], [p.centro[0], p.centro[1] + p.raioY]];
    case 'texto': return [p.posicao];
  }
}

export interface CaixaSimbolo { minX: number; minY: number; maxX: number; maxY: number; }

function incluir(cx: CaixaSimbolo, x: number, y: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  cx.minX = Math.min(cx.minX, x);
  cx.minY = Math.min(cx.minY, y);
  cx.maxX = Math.max(cx.maxX, x);
  cx.maxY = Math.max(cx.maxY, y);
}

/** Caixa (mm) de um primitivo; círculos, arcos e elipses entram pela caixa cheia (giro conservador). */
export function caixaDoPrimitivoDesenho(p: PrimitivoDesenhoSimbolo): CaixaSimbolo {
  const cx: CaixaSimbolo = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  if (p.tipo === 'circulo' || p.tipo === 'arco') {
    incluir(cx, p.centro[0] - p.raio, p.centro[1] - p.raio);
    incluir(cx, p.centro[0] + p.raio, p.centro[1] + p.raio);
    return cx;
  }
  if (p.tipo === 'elipse') {
    const maior = Math.max(p.raioX, p.raioY);
    incluir(cx, p.centro[0] - maior, p.centro[1] - maior);
    incluir(cx, p.centro[0] + maior, p.centro[1] + maior);
    return cx;
  }
  for (const [x, y] of pontosDoPrimitivoDesenho(p)) incluir(cx, x, y);
  if (p.tipo === 'texto') {
    const largura = p.texto.length * 0.6 * p.altura;
    incluir(cx, p.posicao[0] + largura, p.posicao[1] + p.altura);
  }
  return cx;
}

export function caixaDosPrimitivos(primitivos: readonly PrimitivoDesenhoSimbolo[]): CaixaSimbolo {
  const cx: CaixaSimbolo = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of primitivos) {
    const b = caixaDoPrimitivoDesenho(p);
    if (!Number.isFinite(b.minX)) continue;
    incluir(cx, b.minX, b.minY);
    incluir(cx, b.maxX, b.maxY);
  }
  return cx;
}

/** Cor efetiva de um token da paleta no render; ausente = a cor recebida pelo chamador. */
export function corDaPaletaSimbolo(cor: CorSimbolo | undefined, corPadrao: string): string {
  return cor === undefined ? corPadrao : (PALETA_SIMBOLOS[cor] ?? corPadrao);
}

/**
 * Hachura simples: linhas paralelas com o espaçamento e o ângulo pedidos, recortadas no polígono (regra par-ímpar,
 * aceita côncavo). Devolve pares de pontos em mm de papel, determinísticos.
 */
export function linhasDeHachura(pontos: readonly PontoSimbolo[], espacamento = 1.5, anguloGraus = 45): Array<[PontoSimbolo, PontoSimbolo]> {
  if (pontos.length < 3 || !Number.isFinite(espacamento) || espacamento <= 0) return [];
  const a = (-anguloGraus * Math.PI) / 180;
  const cos = Math.cos(a);
  const sen = Math.sin(a);
  const rot = ([x, y]: PontoSimbolo): PontoSimbolo => [x * cos - y * sen, x * sen + y * cos];
  const desrot = ([x, y]: PontoSimbolo): PontoSimbolo => [x * cos + y * sen, -x * sen + y * cos];
  const poly = pontos.map(rot);
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of poly) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minY) || !Number.isFinite(maxY)) return [];
  const total = Math.min(LIMITE_HACHURA_LINHAS, Math.ceil((maxY - minY) / espacamento) + 1);
  const out: Array<[PontoSimbolo, PontoSimbolo]> = [];
  const primeiro = Math.ceil(minY / espacamento) * espacamento;
  for (let k = 0; k < total; k++) {
    const y = primeiro + k * espacamento;
    if (y > maxY + 1e-9) break;
    if (y <= minY + 1e-9 || y >= maxY - 1e-9) continue;
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      if ((p[1] <= y && q[1] > y) || (q[1] <= y && p[1] > y)) {
        xs.push(p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]));
      }
    }
    xs.sort((u, v) => u - v);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x1 = xs[i]!;
      const x2 = xs[i + 1]!;
      if (x2 - x1 <= 1e-9) continue;
      out.push([desrot([x1, y]), desrot([x2, y])]);
    }
  }
  return out;
}
