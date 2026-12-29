import { CONJUNTO_PADRAO_ID, normalizarConjunto, type ConjuntoSimbolos } from './conjuntosSimbolos.ts';

/*
 * Migração/leitura dos conjuntos de símbolos do arquivo `.hestia`: campo opcional e aditivo (não muda SCHEMA_VERSION).
 * Projeto antigo sem o campo volta idêntico; campos novos (primitivas, âncoras, vínculos, regras) são saneados na
 * abertura e dados malformados não quebram o arquivo.
 */
export function migrarConjuntosSimbolosDoArquivo(bruto: Record<string, unknown>): Record<string, unknown> {
  if (!Object.prototype.hasOwnProperty.call(bruto, 'conjuntosSimbolos')) return bruto;
  const atual = bruto.conjuntosSimbolos;
  if (!Array.isArray(atual)) {
    const copia = { ...bruto };
    delete copia.conjuntosSimbolos;
    return copia;
  }
  const lista: ConjuntoSimbolos[] = [];
  const vistos = new Set<string>();
  let mudou = false;
  for (const item of atual) {
    const normalizado = normalizarConjunto(item);
    if (!normalizado || normalizado.origem !== 'escritorio' || normalizado.id === CONJUNTO_PADRAO_ID || vistos.has(normalizado.id)) {
      mudou = true;
      continue;
    }
    vistos.add(normalizado.id);
    lista.push(normalizado);
    if (JSON.stringify(normalizado) !== JSON.stringify(item)) mudou = true;
  }
  if (!mudou) return bruto;
  const copia = { ...bruto };
  if (lista.length === 0) delete copia.conjuntosSimbolos;
  else copia.conjuntosSimbolos = lista;
  return copia;
}
