import { LIMITES_CONJUNTO_SIMBOLOS, normalizarDesenho, type DesenhoSimbolo } from './conjuntosSimbolos.ts';

/*
 * Arquivo de UM símbolo em JSON próprio (`hestia.simbolo`): exportar, importar com limite de tamanho, varredura de
 * chaves proibidas e validação rígida de campos (nada de campo desconhecido, script ou protótipo poluído).
 */

export const FORMATO_SIMBOLO = 'hestia.simbolo';
export const VERSAO_SIMBOLO = 1;
export const LIMITE_CARACTERES_SIMBOLO = 300_000;

export interface ArquivoSimbolo {
  formato: typeof FORMATO_SIMBOLO;
  versao: typeof VERSAO_SIMBOLO;
  simbolo: DesenhoSimbolo;
}

export type ErroImportacaoSimbolo = 'json' | 'formato' | 'versao' | 'conteudo' | 'tamanho' | 'proibido';
export type ResultadoImportacaoSimbolo =
  | { ok: true; simbolo: DesenhoSimbolo }
  | { ok: false; erro: ErroImportacaoSimbolo };

/** JSON próprio do símbolo, com a validação aplicada antes de sair. */
export function exportarSimboloJSON(simbolo: DesenhoSimbolo): string {
  const normalizado = normalizarDesenho(simbolo, simbolo.id || 'simbolo');
  if (!normalizado) throw new Error('símbolo inválido para exportar');
  const arquivo: ArquivoSimbolo = { formato: FORMATO_SIMBOLO, versao: VERSAO_SIMBOLO, simbolo: normalizado };
  return `${JSON.stringify(arquivo, null, 2)}\n`;
}

const CHAVES_PROIBIDAS = new Set(['__proto__', 'constructor', 'prototype']);
const CHAVES_SIMBOLO = new Set(['id', 'nome', 'vistas', 'plano', 'primitivos', 'ancora', 'substituiGeometria', 'ancoras', 'vinculos']);
const CHAVES_ANCORA = new Set(['insercao', 'ligacao', 'etiqueta']);
const CHAVES_VINCULO = new Set(['familiaId', 'tipoId']);
const CHAVES_ESTILO = ['tracejado', 'traco', 'cor', 'camada', 'grupo'];
const CHAVES_PRIMITIVO: Readonly<Record<string, readonly string[]>> = {
  linha: ['tipo', 'de', 'ate'],
  polilinha: ['tipo', 'pontos', 'fechada'],
  retangulo: ['tipo', 'de', 'ate'],
  circulo: ['tipo', 'centro', 'raio'],
  arco: ['tipo', 'centro', 'raio', 'deGraus', 'ateGraus'],
  elipse: ['tipo', 'centro', 'raioX', 'raioY', 'rotacaoGraus'],
  poligono: ['tipo', 'pontos', 'borda'],
  texto: ['tipo', 'posicao', 'texto', 'altura'],
  preenchimento: ['tipo', 'pontos', 'borda', 'preenchimento'],
  hachura: ['tipo', 'pontos', 'espacamento', 'anguloGraus'],
};

function objeto(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Procura chave proibida em qualquer nível, com teto de profundidade. */
function chaveProibida(v: unknown, profundidade = 0): boolean {
  if (profundidade > 32) return true;
  if (Array.isArray(v)) return v.some((x) => chaveProibida(x, profundidade + 1));
  if (!objeto(v)) return false;
  for (const k of Object.keys(v)) {
    if (CHAVES_PROIBIDAS.has(k)) return true;
    if (chaveProibida(v[k], profundidade + 1)) return true;
  }
  return false;
}

function chavesDesconhecidas(obj: Record<string, unknown>, permitidas: ReadonlySet<string> | readonly string[]): boolean {
  const ok: ReadonlySet<string> = Array.isArray(permitidas)
    ? new Set<string>(permitidas as readonly string[])
    : (permitidas as ReadonlySet<string>);
  return Object.keys(obj).some((k) => !ok.has(k));
}

/** Valida os campos do símbolo contra esquema fechado (sem chave desconhecida). */
function simboloSchemaFechado(bruto: unknown): boolean {
  if (!objeto(bruto) || chavesDesconhecidas(bruto, CHAVES_SIMBOLO)) return false;
  if (bruto.ancoras !== undefined) {
    if (!objeto(bruto.ancoras) || chavesDesconhecidas(bruto.ancoras, CHAVES_ANCORA)) return false;
    const lig = bruto.ancoras.ligacao;
    if (lig !== undefined && (!objeto(lig) || chavesDesconhecidas(lig, ['ponto', 'direcaoGraus']))) return false;
  }
  if (bruto.vinculos !== undefined) {
    if (!Array.isArray(bruto.vinculos)) return false;
    for (const v of bruto.vinculos) if (!objeto(v) || chavesDesconhecidas(v, CHAVES_VINCULO)) return false;
  }
  if (!Array.isArray(bruto.primitivos) || bruto.primitivos.length === 0 || bruto.primitivos.length > LIMITES_CONJUNTO_SIMBOLOS.primitivos) return false;
  for (const item of bruto.primitivos) {
    if (!objeto(item) || typeof item.tipo !== 'string') return false;
    const base = CHAVES_PRIMITIVO[item.tipo];
    if (!base) return false;
    if (chavesDesconhecidas(item, [...base, ...CHAVES_ESTILO])) return false;
  }
  return true;
}

/** Lê o JSON próprio do símbolo. Recusa tamanho excessivo, JSON quebrado, formato/versão errados, chave proibida e conteúdo inválido. */
export function importarSimboloJSON(texto: string): ResultadoImportacaoSimbolo {
  if (typeof texto !== 'string') return { ok: false, erro: 'json' };
  if (texto.length > LIMITE_CARACTERES_SIMBOLO) return { ok: false, erro: 'tamanho' };
  let bruto: unknown;
  try {
    bruto = JSON.parse(texto);
  } catch {
    return { ok: false, erro: 'json' };
  }
  if (chaveProibida(bruto)) return { ok: false, erro: 'proibido' };
  if (!objeto(bruto) || chavesDesconhecidas(bruto, ['formato', 'versao', 'simbolo'])) return { ok: false, erro: 'conteudo' };
  if (bruto.formato !== FORMATO_SIMBOLO) return { ok: false, erro: 'formato' };
  if (bruto.versao !== VERSAO_SIMBOLO) return { ok: false, erro: 'versao' };
  if (!simboloSchemaFechado(bruto.simbolo)) return { ok: false, erro: 'conteudo' };
  const simbolo = normalizarDesenho(bruto.simbolo, 'simbolo_importado');
  if (!simbolo) return { ok: false, erro: 'conteudo' };
  return { ok: true, simbolo };
}
