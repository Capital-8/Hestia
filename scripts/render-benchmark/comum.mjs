// W6 — utilitários comuns da bancada de comparação com o ConstructCraft.
//
// Tudo aqui é determinístico: nada de data/hora, aleatoriedade ou ordem de `Map` que
// dependa de hash. A ordem de iteração de `Map`/`Set` no JavaScript é a de inserção,
// então ela é estável para a mesma entrada.

import { mkdirSync, readFileSync } from 'node:fs';

/** Erro de uso/entrada: o CLI imprime a mensagem e sai com código 1. */
export class ErroDeUso extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'ErroDeUso';
  }
}

/**
 * Lê `--flag valor` e `--flag=valor`. `comValor` lista as flags que exigem valor;
 * `booleanas` lista as que não exigem. Devolve um objeto com as chaves sem `--`.
 */
export function lerArgumentos(argv, { comValor = [], booleanas = [] } = {}) {
  const comValorSet = new Set(comValor);
  const booleanasSet = new Set(booleanas);
  const saida = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      saida.ajuda = true;
      continue;
    }
    if (!arg.startsWith('--')) throw new ErroDeUso(`argumento inesperado: ${arg}`);
    const igual = arg.indexOf('=');
    const nome = igual >= 0 ? arg.slice(2, igual) : arg.slice(2);
    const embutido = igual >= 0 ? arg.slice(igual + 1) : null;
    if (booleanasSet.has(nome)) {
      if (embutido !== null) throw new ErroDeUso(`--${nome} não aceita valor`);
      saida[nome] = true;
    } else if (comValorSet.has(nome)) {
      const valor = embutido !== null ? embutido : argv[++i];
      if (valor === undefined) throw new ErroDeUso(`--${nome} precisa de um valor`);
      saida[nome] = valor;
    } else {
      throw new ErroDeUso(`opção desconhecida: ${arg}`);
    }
  }
  return saida;
}

/** Lê e valida um JSON com mensagem de erro que diz qual arquivo falhou. */
export function lerJson(caminho, rotulo) {
  let texto;
  try {
    texto = readFileSync(caminho, 'utf8');
  } catch (err) {
    throw new ErroDeUso(`não consegui ler ${rotulo} "${caminho}": ${err.message}`);
  }
  try {
    return JSON.parse(texto);
  } catch (err) {
    throw new ErroDeUso(`${rotulo} "${caminho}" não é JSON válido: ${err.message}`);
  }
}

export function garantirPasta(caminho) {
  mkdirSync(caminho, { recursive: true });
  return caminho;
}

/** Número com no máximo `casas` decimais, sem zeros à direita e sem `-0`. */
export function formatarNumero(valor, casas = 6) {
  if (!Number.isFinite(valor)) throw new ErroDeUso(`número inválido: ${valor}`);
  const arredondado = Number(valor.toFixed(casas));
  return Object.is(arredondado, -0) ? '0' : String(arredondado);
}

/** Número fixo com `casas` decimais (para Kd/Ks/d do MTL, que pedem largura estável). */
export function numeroFixo(valor, casas) {
  if (!Number.isFinite(valor)) throw new ErroDeUso(`número inválido: ${valor}`);
  return valor.toFixed(casas);
}

/** Nome seguro para OBJ/MTL: sem espaços, barras ou acentos problemáticos. */
export function sanitizarNome(texto, alternativa = 'item') {
  const limpo = String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return limpo.length > 0 ? limpo : alternativa;
}

/** Identificador curto de arquivo: mantém letras, números, ponto, hífen e sublinhado. */
export function slug(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'shot';
}

/** `[x, y, z]` finito, aceitando também `{x, y, z}` (SceneCamera) ou `undefined`. */
export function vetor3(valor, rotulo) {
  if (valor && typeof valor === 'object' && !Array.isArray(valor)) {
    const v = [valor.x, valor.y, valor.z];
    if (v.every(Number.isFinite)) return v;
  }
  if (Array.isArray(valor) && valor.length === 3 && valor.every(Number.isFinite)) {
    return [valor[0], valor[1], valor[2]];
  }
  throw new ErroDeUso(`${rotulo} precisa de três números [x, y, z]`);
}

/** Lê a cena no formato do repositório: envelope `{ snapshot }` ou um `SceneSnapshot` puro. */
export function extrairCena(doc, rotulo = 'cena') {
  const snapshot = doc && typeof doc === 'object' && doc.snapshot ? doc.snapshot : doc;
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.entities)) {
    throw new ErroDeUso(`${rotulo} não tem "entities": esperava um SceneSnapshot ou um envelope { snapshot }`);
  }
  if (snapshot.axes && snapshot.axes.up !== 'z') {
    throw new ErroDeUso(`${rotulo}: eixos com up="${snapshot.axes.up}"; a bancada só converte cenas Z para cima`);
  }
  if (snapshot.units && snapshot.units.length && snapshot.units.length !== 'm') {
    throw new ErroDeUso(`${rotulo}: unidade "${snapshot.units.length}"; a bancada só converte cenas em metros`);
  }
  return snapshot;
}

/** Mensagem de ajuda no fim de um erro de uso. */
export function comUso(mensagem, uso) {
  return `${mensagem}\n${uso}`;
}
