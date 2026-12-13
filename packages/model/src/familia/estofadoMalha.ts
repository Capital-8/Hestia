import type { Corpo, GeracaoEstofado } from './tiposCorpo.ts';
import type { Familia, Valor } from './tipos.ts';
import { tentar } from './expressao.ts';

/*
 * Estofado congelado (0.2.9): a malha de uma almofada/colchão é gerada aqui, por uma superelipsoide com expoente de
 * "fofo", e guardada em `Corpo.forma` (tipo `malha`). O editor mostra L/P/A esticáveis; o botão "Refazer estofado"
 * chama `refazerEstofado`, que reconstrói a malha com os parâmetros atuais (fofo, costura e segmentos). Nada é
 * recalculado ao vivo: a malha fica congelada no corpo até o botão ser usado.
 */

export interface MalhaEstofada {
  /** Metros, no espaço [0, largura] × [0, profundidade] × [0, altura]. */
  posicoes: number[];
  indices: number[];
  dimensaoBase: [number, number, number];
}

export interface OpcoesEstofado {
  /** Medidas em metros (saída do resolvedor). */
  larguraM: number;
  profundidadeM: number;
  alturaM: number;
  /** 0 = mais reto/quadrado, 1 = mais fofo/redondo. */
  fofo: number;
  segmentos?: number;
  /** Groove de costura no equador (a "costura" do vivo). */
  costura?: boolean;
}

export const MIN_ESTOFADO_M = 0.001;

const limiar = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

/** `sign(v) · |v|^p` (0 para 0), usado pela superelipsoide. */
function potencia(v: number, p: number): number {
  if (v === 0) return 0;
  return Math.sign(v) * Math.pow(Math.abs(v), p);
}

/**
 * Gera a malha fechada de uma almofada. Determinística, sem aleatoriedade: mesmos valores geram os mesmos arrays.
 * As medidas são congeladas na base (`dimensaoBase`); o motor estica a malha ao mudar L/P/A.
 */
export function gerarMalhaEstofado(o: OpcoesEstofado): MalhaEstofada {
  const largura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.larguraM) ? o.larguraM : 0.5);
  const profundidade = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.profundidadeM) ? o.profundidadeM : 0.5);
  const altura = Math.max(MIN_ESTOFADO_M, Number.isFinite(o.alturaM) ? o.alturaM : 0.1);
  const fofo = limiar(Number.isFinite(o.fofo) ? o.fofo : 0.6, 0, 1);
  const segmentos = Math.round(limiar(Number.isFinite(o.segmentos ?? 12) ? (o.segmentos ?? 12) : 12, 6, 32));
  const nLat = segmentos;
  const nLon = Math.min(64, Math.max(8, segmentos * 2));
  const p = 0.42 + 0.58 * fofo;
  const a = largura / 2;
  const b = profundidade / 2;
  const c = altura / 2;
  const posicoes: number[] = [];
  const indices: number[] = [];
  const vertice = (lat: number, lon: number): number => {
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    let x = potencia(cl, p) * potencia(Math.cos(lon), p);
    let y = potencia(cl, p) * potencia(Math.sin(lon), p);
    const z = potencia(sl, p);
    // Costura: uma cava estreita no equador (z = 0), sem fechar a malha.
    if (o.costura === true) {
      const k = 1 - 0.055 * Math.exp(-((z / 0.16) ** 2));
      x *= k;
      y *= k;
    }
    posicoes.push(a + a * x, b + b * y, c + c * z);
    return posicoes.length / 3 - 1;
  };

  // Polos sul e norte (vértices únicos) e anéis intermediários.
  const sul = vertice(-Math.PI / 2, 0);
  const aneis: number[][] = [];
  for (let i = 1; i < nLat; i++) {
    const lat = -Math.PI / 2 + (Math.PI * i) / nLat;
    const anel: number[] = [];
    for (let j = 0; j < nLon; j++) anel.push(vertice(lat, (2 * Math.PI * j) / nLon));
    aneis.push(anel);
  }
  const norte = vertice(Math.PI / 2, 0);

  for (let i = 0; i + 1 < aneis.length; i++) {
    const atual = aneis[i]!;
    const seguinte = aneis[i + 1]!;
    for (let j = 0; j < nLon; j++) {
      const k = (j + 1) % nLon;
      indices.push(atual[j]!, atual[k]!, seguinte[k]!);
      indices.push(atual[j]!, seguinte[k]!, seguinte[j]!);
    }
  }
  const primeiro = aneis[0]!;
  const ultimo = aneis[aneis.length - 1]!;
  for (let j = 0; j < nLon; j++) {
    const k = (j + 1) % nLon;
    indices.push(sul, primeiro[k]!, primeiro[j]!);
    indices.push(norte, ultimo[j]!, ultimo[k]!);
  }
  return { posicoes, indices, dimensaoBase: [largura, profundidade, altura] };
}

/** Monta o corpo de estofado congelado (malha já gerada, receita guardada para "Refazer estofado"). */
export function corpoEstofado(
  id: string,
  nome: string,
  medidas: { largura: string; profundidade: string; altura: string; fofo: string; segmentos?: string; costura?: string },
  iniciais: { larguraM: number; profundidadeM: number; alturaM: number; fofo: number; segmentos?: number; costura?: boolean },
  extra: Partial<Omit<Corpo, 'id' | 'nome' | 'forma' | 'quadro'>> = {},
): Corpo {
  const malha = gerarMalhaEstofado(iniciais);
  const estofado: GeracaoEstofado = {
    largura: medidas.largura,
    profundidade: medidas.profundidade,
    altura: medidas.altura,
    fofo: medidas.fofo,
    ...(medidas.segmentos === undefined ? {} : { segmentos: medidas.segmentos }),
    ...(medidas.costura === undefined ? {} : { costura: medidas.costura }),
  };
  return {
    id,
    nome,
    papel: 'corpo',
    quadro: { origem: ['0', '0', '0'] },
    forma: {
      tipo: 'malha',
      largura: medidas.largura,
      profundidade: medidas.profundidade,
      altura: medidas.altura,
      posicoes: malha.posicoes,
      indices: malha.indices,
      dimensaoBase: malha.dimensaoBase,
      ancoras: { xMin: 0, xMax: 1, yMin: 0, yMax: 1, zMin: 0, zMax: 1 },
    },
    estofado,
    material: 'mat_estofado',
    ...extra,
  };
}

/** Ambiente dos parâmetros no tipo padrão, com as fórmulas calculadas até estabilizar. Não lança. */
function ambientePadrao(f: Familia): Record<string, Valor> {
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao);
  const env: Record<string, Valor> = {};
  for (const p of f.parametros) env[p.id] = tipo?.valores[p.id] ?? p.padrao;
  for (let rodada = 0; rodada <= f.parametros.length; rodada++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const r = tentar(p.formula, env);
      if (r.ok) env[p.id] = r.valor;
    }
  }
  return env;
}

function numero(src: string, env: Record<string, Valor>): number | null {
  const r = tentar(src, env);
  if (!r.ok || typeof r.valor !== 'number' || !Number.isFinite(r.valor)) return null;
  return r.valor;
}

function verdadeiro(src: string | undefined, env: Record<string, Valor>): boolean {
  if (src === undefined) return false;
  const r = tentar(src, env);
  if (!r.ok) return false;
  return typeof r.valor === 'string' ? r.valor !== '' : Boolean(r.valor);
}

/**
 * Reconstrói as malhas de todos os corpos com receita de estofado. Devolve `null` ou o motivo da recusa; com recusa,
 * a família fica intacta.
 */
export function refazerEstofado(f: Familia): string | null {
  const corpos = f.corpos;
  if (corpos === undefined) return 'a família não tem corpos';
  const alvos = corpos.filter((c) => c.estofado !== undefined);
  if (alvos.length === 0) return 'não há estofado gerado nesta família';
  const env = ambientePadrao(f);
  const novos: Array<{ corpo: Corpo; estofado: GeracaoEstofado; malha: MalhaEstofada }> = [];
  for (const corpo of alvos) {
    const e = corpo.estofado!;
    const largura = numero(e.largura, env);
    const profundidade = numero(e.profundidade, env);
    const altura = numero(e.altura, env);
    const fofo = numero(e.fofo, env);
    const segmentos = e.segmentos === undefined ? undefined : numero(e.segmentos, env);
    if (largura === null || profundidade === null || altura === null || fofo === null || (e.segmentos !== undefined && segmentos === null)) {
      return `não foi possível avaliar o estofado do corpo “${corpo.nome}”`;
    }
    const malha = gerarMalhaEstofado({
      larguraM: largura / 1000,
      profundidadeM: profundidade / 1000,
      alturaM: altura / 1000,
      fofo,
      ...(segmentos === null || segmentos === undefined ? {} : { segmentos }),
      costura: verdadeiro(e.costura, env),
    });
    novos.push({ corpo, estofado: e, malha });
  }
  for (const { corpo, estofado, malha } of novos) {
    if (corpo.forma.tipo !== 'malha') continue;
    corpo.forma = {
      ...corpo.forma,
      largura: estofado.largura,
      profundidade: estofado.profundidade,
      altura: estofado.altura,
      posicoes: malha.posicoes,
      indices: malha.indices,
      dimensaoBase: malha.dimensaoBase,
    };
  }
  return null;
}
