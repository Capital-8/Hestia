import { LIMITES_CONJUNTO_SIMBOLOS, type DesenhoSimbolo, type PontoSimbolo, type PrimitivoDesenhoSimbolo } from './conjuntosSimbolos.ts';
import { caixaDoPrimitivoDesenho, pontosDoPrimitivoDesenho } from './simbolosPrimitivos.ts';

/*
 * Operações gerais sobre os primitivos do desenho (mm de papel): mover, copiar, girar, espelhar, alinhar, distribuir,
 * agrupar, reordenar, estilizar e apagar. Puras: sempre devolvem um DesenhoSimbolo novo, sem mutar o original.
 */

const r6 = (v: number): number => {
  const x = Math.round(v * 1e6) / 1e6;
  return x === 0 ? 0 : x;
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function indicesValidos(d: DesenhoSimbolo, indices: readonly number[]): number[] {
  const vistos = new Set<number>();
  const out: number[] = [];
  for (const i of indices) {
    if (Number.isInteger(i) && i >= 0 && i < d.primitivos.length && !vistos.has(i)) {
      vistos.add(i);
      out.push(i);
    }
  }
  return out;
}

type PontoTransformado = (p: PontoSimbolo) => PontoSimbolo;

/** Aplica a transformação geométrica a TODOS os pontos/campos de um primitivo (cópia). */
function transformarPrimitivo(origem: PrimitivoDesenhoSimbolo, pt: PontoTransformado, extra?: (p: PrimitivoDesenhoSimbolo) => void): PrimitivoDesenhoSimbolo {
  const p = clone(origem);
  switch (p.tipo) {
    case 'linha':
      p.de = pt(p.de); p.ate = pt(p.ate);
      break;
    case 'retangulo':
      p.de = pt(p.de); p.ate = pt(p.ate);
      break;
    case 'polilinha':
    case 'poligono':
    case 'preenchimento':
    case 'hachura':
      p.pontos = p.pontos.map(pt);
      break;
    case 'circulo':
    case 'arco':
    case 'elipse':
    case 'texto':
      if (p.tipo === 'texto') p.posicao = pt(p.posicao);
      else p.centro = pt(p.centro);
      break;
  }
  extra?.(p);
  return p;
}

function deslocarPrimitivo(p: PrimitivoDesenhoSimbolo, dx: number, dy: number): PrimitivoDesenhoSimbolo {
  return transformarPrimitivo(p, ([x, y]) => [r6(x + dx), r6(y + dy)]);
}

/** Move os primitivos selecionados por (dx, dy) em mm de papel. */
export function moverPrimitivos(d: DesenhoSimbolo, indices: readonly number[], dx: number, dy: number): DesenhoSimbolo {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return d;
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  return { ...d, primitivos: d.primitivos.map((p, i) => (alvo.has(i) ? deslocarPrimitivo(p, dx, dy) : p)) };
}

/** Copia os primitivos selecionados deslocados por (dx, dy), acrescentando as cópias ao fim. */
export function copiarPrimitivos(d: DesenhoSimbolo, indices: readonly number[], dx: number, dy: number): DesenhoSimbolo {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return d;
  const alvo = indicesValidos(d, indices);
  if (alvo.length === 0) return d;
  const espaco = LIMITES_CONJUNTO_SIMBOLOS.primitivos - d.primitivos.length;
  if (espaco <= 0) return d;
  const copias = alvo.slice(0, espaco).map((i) => {
    const p = deslocarPrimitivo(d.primitivos[i]!, dx, dy);
    delete p.grupo;
    return p;
  });
  return { ...d, primitivos: [...d.primitivos, ...copias] };
}

/** Apaga os primitivos selecionados; o desenho precisa de ao menos um primitivo (não apaga o último). */
export function excluirPrimitivos(d: DesenhoSimbolo, indices: readonly number[]): DesenhoSimbolo {
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  const restantes = d.primitivos.filter((_, i) => !alvo.has(i));
  if (restantes.length === 0) return d;
  return { ...d, primitivos: restantes };
}

export type EixoEspelho = 'x' | 'y';

function espelharPrimitivo(origem: PrimitivoDesenhoSimbolo, eixo: EixoEspelho, posicao: number): PrimitivoDesenhoSimbolo {
  const espelharAngulo = (g: number): number => {
    if (eixo === 'x') return r6(180 - g);
    return r6(-g);
  };
  const pt: PontoTransformado = ([x, y]) => (eixo === 'x' ? [r6(2 * posicao - x), y] : [x, r6(2 * posicao - y)]);
  if (origem.tipo === 'arco') {
    const p = clone(origem);
    p.centro = pt(p.centro);
    const inicio = p.deGraus;
    const fim = p.ateGraus;
    p.deGraus = espelharAngulo(fim);
    p.ateGraus = espelharAngulo(inicio);
    return p;
  }
  if (origem.tipo === 'elipse') {
    const p = clone(origem);
    p.centro = pt(p.centro);
    const rot = p.rotacaoGraus ?? 0;
    p.rotacaoGraus = r6(eixo === 'x' ? 180 - rot : -rot);
    return p;
  }
  if (origem.tipo === 'hachura') {
    const p = transformarPrimitivo(origem, pt);
    if (p.tipo === 'hachura') p.anguloGraus = r6(eixo === 'x' ? 180 - (p.anguloGraus ?? 45) : -(p.anguloGraus ?? 45));
    return p;
  }
  return transformarPrimitivo(origem, pt);
}

/** Espelha os primitivos selecionados em `posicao` mm (eixo `x` inverte X numa linha vertical; `y`, Y numa horizontal). */
export function espelharPrimitivos(d: DesenhoSimbolo, indices: readonly number[], eixo: EixoEspelho, posicao = 0): DesenhoSimbolo {
  if (!Number.isFinite(posicao)) return d;
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  return { ...d, primitivos: d.primitivos.map((p, i) => (alvo.has(i) ? espelharPrimitivo(p, eixo, posicao) : p)) };
}

/** Centro da caixa dos primitivos selecionados (ou da origem quando vazios). */
export function centroDosPrimitivos(primitivos: readonly PrimitivoDesenhoSimbolo[], indices?: readonly number[]): PontoSimbolo {
  const lista = indices === undefined ? [...primitivos] : indices.map((i) => primitivos[i]).filter((p): p is PrimitivoDesenhoSimbolo => p !== undefined);
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const p of lista) {
    const b = caixaDoPrimitivoDesenho(p);
    if (!Number.isFinite(b.minX)) continue;
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  }
  if (!Number.isFinite(minX)) return [0, 0];
  return [r6((minX + maxX) / 2), r6((minY + maxY) / 2)];
}

function multiploDe90(graus: number): boolean {
  const m = ((graus % 90) + 90) % 90;
  return m < 1e-9 || m > 90 - 1e-9;
}

/** Gira os primitivos selecionados em torno de `centro` (padrão: centro da caixa deles), em graus anti-horários. */
export function rotacionarPrimitivos(d: DesenhoSimbolo, indices: readonly number[], graus: number, centro?: PontoSimbolo): DesenhoSimbolo {
  if (!Number.isFinite(graus)) return d;
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  const c = centro ?? centroDosPrimitivos(d.primitivos, [...alvo]);
  const rad = (graus * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sen = Math.sin(rad);
  const pt: PontoTransformado = ([x, y]) => {
    const dx = x - c[0];
    const dy = y - c[1];
    return [r6(c[0] + dx * cos - dy * sen), r6(c[1] + dx * sen + dy * cos)];
  };
  const transformados = d.primitivos.map((p, i) => {
    if (!alvo.has(i)) return p;
    if (p.tipo === 'retangulo') {
      const cantos = pontosDoPrimitivoDesenho(p).map(pt);
      if (multiploDe90(graus)) {
        const xs = cantos.map((q) => q[0]);
        const ys = cantos.map((q) => q[1]);
        return { ...p, de: [Math.min(...xs), Math.min(...ys)] as PontoSimbolo, ate: [Math.max(...xs), Math.max(...ys)] as PontoSimbolo };
      }
      return { tipo: 'polilinha', pontos: cantos, fechada: true, ...estiloDe(p) } as PrimitivoDesenhoSimbolo;
    }
    if (p.tipo === 'arco') {
      const q = clone(p);
      q.centro = pt(q.centro);
      q.deGraus = r6(q.deGraus + graus);
      q.ateGraus = r6(q.ateGraus + graus);
      return q;
    }
    if (p.tipo === 'elipse') {
      const q = clone(p);
      q.centro = pt(q.centro);
      q.rotacaoGraus = r6((q.rotacaoGraus ?? 0) + graus);
      return q;
    }
    if (p.tipo === 'hachura') {
      const q = transformarPrimitivo(p, pt);
      if (q.tipo === 'hachura') q.anguloGraus = r6((q.anguloGraus ?? 45) + graus);
      return q;
    }
    return transformarPrimitivo(p, pt);
  });
  return { ...d, primitivos: transformados };
}

function estiloDe(p: PrimitivoDesenhoSimbolo): Partial<PrimitivoDesenhoSimbolo> {
  const out: Record<string, unknown> = {};
  for (const k of ['tracejado', 'traco', 'cor', 'camada', 'grupo'] as const) {
    if (p[k] !== undefined) out[k] = p[k];
  }
  return out as Partial<PrimitivoDesenhoSimbolo>;
}

export type AlinhamentoSimbolo = 'esquerda' | 'centro' | 'direita' | 'topo' | 'meio' | 'base';

/** Alinha os primitivos selecionados pela caixa deles (referência: a caixa do conjunto selecionado). */
export function alinharPrimitivos(d: DesenhoSimbolo, indices: readonly number[], modo: AlinhamentoSimbolo): DesenhoSimbolo {
  const alvo = indicesValidos(d, indices);
  if (alvo.length < 2) return d;
  const caixas = alvo.map((i) => ({ i, b: caixaDoPrimitivoDesenho(d.primitivos[i]!) }));
  const minX = Math.min(...caixas.map((c) => c.b.minX));
  const maxX = Math.max(...caixas.map((c) => c.b.maxX));
  const minY = Math.min(...caixas.map((c) => c.b.minY));
  const maxY = Math.max(...caixas.map((c) => c.b.maxY));
  const desloc: Record<number, [number, number]> = {};
  for (const { i, b } of caixas) {
    let dx = 0; let dy = 0;
    if (modo === 'esquerda') dx = minX - b.minX;
    else if (modo === 'direita') dx = maxX - b.maxX;
    else if (modo === 'centro') dx = (minX + maxX) / 2 - (b.minX + b.maxX) / 2;
    else if (modo === 'base') dy = minY - b.minY;
    else if (modo === 'topo') dy = maxY - b.maxY;
    else if (modo === 'meio') dy = (minY + maxY) / 2 - (b.minY + b.maxY) / 2;
    desloc[i] = [dx, dy];
  }
  return { ...d, primitivos: d.primitivos.map((p, i) => (desloc[i] ? deslocarPrimitivo(p, desloc[i]![0], desloc[i]![1]) : p)) };
}

/** Distribui os primitivos selecionados com centros igualmente espaçados entre o primeiro e o último (eixo x ou y). */
export function distribuirPrimitivos(d: DesenhoSimbolo, indices: readonly number[], eixo: 'x' | 'y'): DesenhoSimbolo {
  const alvo = indicesValidos(d, indices);
  if (alvo.length < 3) return d;
  const itens = alvo.map((i) => {
    const b = caixaDoPrimitivoDesenho(d.primitivos[i]!);
    return { i, centro: eixo === 'x' ? (b.minX + b.maxX) / 2 : (b.minY + b.maxY) / 2 };
  });
  itens.sort((a, b) => a.centro - b.centro || a.i - b.i);
  const inicio = itens[0]!.centro;
  const fim = itens[itens.length - 1]!.centro;
  const passo = (fim - inicio) / (itens.length - 1);
  const desloc = new Map<number, number>();
  itens.forEach((item, k) => desloc.set(item.i, inicio + passo * k - item.centro));
  return {
    ...d,
    primitivos: d.primitivos.map((p, i) => {
      const delta = desloc.get(i);
      if (delta === undefined) return p;
      return eixo === 'x' ? deslocarPrimitivo(p, delta, 0) : deslocarPrimitivo(p, 0, delta);
    }),
  };
}

function proximoGrupo(d: DesenhoSimbolo): string {
  const usados = new Set(d.primitivos.map((p) => p.grupo).filter((g): g is string => g !== undefined));
  let n = 1;
  while (usados.has(`g${n}`)) n += 1;
  return `g${n}`;
}

/** Agrupa os primitivos selecionados num grupo novo; um único primitivo não cria grupo. */
export function agruparPrimitivos(d: DesenhoSimbolo, indices: readonly number[], grupo?: string): DesenhoSimbolo {
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size < (grupo === undefined ? 2 : 1)) return d;
  const id = grupo ?? proximoGrupo(d);
  return { ...d, primitivos: d.primitivos.map((p, i) => (alvo.has(i) ? { ...p, grupo: id } : p)) };
}

/** Desagrupa os primitivos selecionados. */
export function desagruparPrimitivos(d: DesenhoSimbolo, indices: readonly number[]): DesenhoSimbolo {
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  return {
    ...d,
    primitivos: d.primitivos.map((p, i) => {
      if (!alvo.has(i) || p.grupo === undefined) return p;
      const copia = { ...p };
      delete copia.grupo;
      return copia;
    }),
  };
}

/** Índices do grupo do primitivo clicado (ou só ele, quando não está agrupado). */
export function indicesDoGrupo(primitivos: readonly PrimitivoDesenhoSimbolo[], indice: number): number[] {
  const p = primitivos[indice];
  if (!p) return [];
  if (p.grupo === undefined) return [indice];
  const out: number[] = [];
  primitivos.forEach((q, i) => { if (q.grupo === p.grupo) out.push(i); });
  return out;
}

/** Move os selecionados para a frente (fim da lista) ou para trás (início), preservando a ordem relativa. */
export function reordenarPrimitivos(d: DesenhoSimbolo, indices: readonly number[], direcao: 'frente' | 'tras'): DesenhoSimbolo {
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0 || alvo.size === d.primitivos.length) return d;
  const sel = d.primitivos.filter((_, i) => alvo.has(i));
  const resto = d.primitivos.filter((_, i) => !alvo.has(i));
  const ordenados = direcao === 'frente' ? [...resto, ...sel] : [...sel, ...resto];
  // Com camada explícita, a ordem nova precisa aparecer nela; senão o motor voltaria a ordenar pela camada antiga.
  if (d.primitivos.some((p) => p.camada !== undefined)) {
    return { ...d, primitivos: ordenados.map((p, i) => ({ ...p, camada: i })) };
  }
  return { ...d, primitivos: ordenados };
}

/** Troca campos de estilo/ordem dos selecionados; `undefined` remove o campo. */
export function estilizarPrimitivos(d: DesenhoSimbolo, indices: readonly number[], patch: Partial<Pick<PrimitivoDesenhoSimbolo, 'tracejado' | 'traco' | 'cor' | 'camada' | 'grupo'>>): DesenhoSimbolo {
  const alvo = new Set(indicesValidos(d, indices));
  if (alvo.size === 0) return d;
  return {
    ...d,
    primitivos: d.primitivos.map((p, i) => {
      if (!alvo.has(i)) return p;
      const copia = { ...p } as Record<string, unknown>;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete copia[k];
        else copia[k] = v;
      }
      return copia as unknown as PrimitivoDesenhoSimbolo;
    }),
  };
}

/** Acrescenta um primitivo ao fim (respeita o limite); devolve o mesmo desenho quando cheio. */
export function adicionarPrimitivoDesenho(d: DesenhoSimbolo, primitivo: PrimitivoDesenhoSimbolo): DesenhoSimbolo {
  if (d.primitivos.length >= LIMITES_CONJUNTO_SIMBOLOS.primitivos) return d;
  return { ...d, primitivos: [...d.primitivos, primitivo] };
}

/** Troca o primitivo de posição `indice`. */
export function substituirPrimitivoDesenho(d: DesenhoSimbolo, indice: number, primitivo: PrimitivoDesenhoSimbolo): DesenhoSimbolo {
  if (!Number.isInteger(indice) || indice < 0 || indice >= d.primitivos.length) return d;
  const primitivos = [...d.primitivos];
  primitivos[indice] = primitivo;
  return { ...d, primitivos };
}

/** Ordena pelos números de camada (estável; ausente = posição na lista). */
export function ordenarPorCamada(d: DesenhoSimbolo): DesenhoSimbolo {
  const indexado = d.primitivos.map((p, i) => ({ p, i, c: p.camada ?? i }));
  indexado.sort((a, b) => a.c - b.c || a.i - b.i);
  return { ...d, primitivos: indexado.map((x) => x.p) };
}
