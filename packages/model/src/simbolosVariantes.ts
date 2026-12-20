import type { Id } from './types.ts';
import type { ConjuntoSimbolos, RegraVarianteSimbolo, SituacaoSimbolo, VinculoSimbolo } from './conjuntosSimbolos.ts';

/*
 * Regras de variante e vínculos do desenho (situação, tipo e altura de instalação). Aditivo ao conjunto: sem regra o
 * programa continua escolhendo a variante pela altura/tipo como antes. Tudo puro.
 */

const SITUACOES: readonly SituacaoSimbolo[] = ['teto', 'parede', 'piso', 'emergencia', 'um-tecla', 'duas-teclas', 'tres-teclas'];
const LIMITE_REGRAS = 512;
const LIMITE_VINCULOS = 64;

const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const textoOk = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= 120;

/** Normaliza a lista de regras; `null` = malformada. Lista vazia é válida. */
export function normalizarRegrasVariantes(bruto: unknown): RegraVarianteSimbolo[] | null {
  if (!Array.isArray(bruto) || bruto.length > LIMITE_REGRAS) return null;
  const out: RegraVarianteSimbolo[] = [];
  const ids = new Set<string>();
  for (const item of bruto) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return null;
    const r = item as Record<string, unknown>;
    if (!textoOk(r.id) || !textoOk(r.familiaId) || !textoOk(r.variante)) return null;
    const id = r.id.trim();
    if (ids.has(id)) return null;
    ids.add(id);
    const regra: RegraVarianteSimbolo = { id, familiaId: r.familiaId.trim(), variante: r.variante.trim() };
    if (r.situacao !== undefined) {
      if (!SITUACOES.includes(r.situacao as SituacaoSimbolo)) return null;
      regra.situacao = r.situacao as SituacaoSimbolo;
    }
    if (r.tipoId !== undefined) {
      if (!textoOk(r.tipoId)) return null;
      regra.tipoId = r.tipoId.trim();
    }
    if (r.alturaMinMm !== undefined) {
      if (!finito(r.alturaMinMm) || r.alturaMinMm < 0) return null;
      regra.alturaMinMm = r.alturaMinMm;
    }
    if (r.alturaMaxMm !== undefined) {
      if (!finito(r.alturaMaxMm) || r.alturaMaxMm < 0) return null;
      regra.alturaMaxMm = r.alturaMaxMm;
    }
    if (regra.alturaMinMm !== undefined && regra.alturaMaxMm !== undefined && regra.alturaMinMm > regra.alturaMaxMm) return null;
    out.push(regra);
  }
  return out;
}

/** Normaliza os vínculos do desenho; `null` = malformado. */
export function normalizarVinculos(bruto: unknown): VinculoSimbolo[] | null {
  if (!Array.isArray(bruto) || bruto.length > LIMITE_VINCULOS) return null;
  const out: VinculoSimbolo[] = [];
  const vistos = new Set<string>();
  for (const item of bruto) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return null;
    const v = item as Record<string, unknown>;
    if (!textoOk(v.familiaId)) return null;
    if (v.tipoId !== undefined && !textoOk(v.tipoId)) return null;
    const familiaId = v.familiaId.trim();
    const tipoId = v.tipoId === undefined ? undefined : v.tipoId.trim();
    const chave = `${familiaId}#${tipoId ?? ''}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    out.push(tipoId === undefined ? { familiaId } : { familiaId, tipoId });
  }
  return out;
}

export interface ContextoVarianteSimbolo {
  situacao?: SituacaoSimbolo;
  tipoId?: Id | null;
  alturaMm?: number;
}

/** A regra combina com o contexto? Regra sem condição escolhe sempre; condições informadas precisam bater. */
export function regraVarianteCombina(r: RegraVarianteSimbolo, familiaId: Id, contexto: ContextoVarianteSimbolo): boolean {
  if (r.familiaId !== familiaId) return false;
  if (r.situacao !== undefined && r.situacao !== contexto.situacao) return false;
  if (r.tipoId !== undefined && r.tipoId !== (contexto.tipoId ?? undefined)) return false;
  if (r.alturaMinMm !== undefined || r.alturaMaxMm !== undefined) {
    if (!finito(contexto.alturaMm)) return false;
    if (r.alturaMinMm !== undefined && contexto.alturaMm < r.alturaMinMm) return false;
    if (r.alturaMaxMm !== undefined && contexto.alturaMm > r.alturaMaxMm) return false;
  }
  return true;
}

/** Primeira variante cuja regra combina (ordem da lista), ou `undefined` para usar a regra padrão do programa. */
export function varianteDaRegra(regras: readonly RegraVarianteSimbolo[] | undefined, familiaId: Id, contexto: ContextoVarianteSimbolo): string | undefined {
  if (!regras) return undefined;
  for (const r of regras) {
    if (regraVarianteCombina(r, familiaId, contexto)) return r.variante;
  }
  return undefined;
}

/** Regras do conjunto informado; se ele não as tiver, procura na cadeia de fallback do projeto. */
export function varianteDoConjunto(
  p: { conjuntosSimbolos?: ConjuntoSimbolos[] },
  conjuntoInicial: ConjuntoSimbolos,
  familiaId: Id,
  contexto: ContextoVarianteSimbolo,
): string | undefined {
  const vistos = new Set<Id>();
  let atual: ConjuntoSimbolos | undefined = conjuntoInicial;
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id);
    const v = varianteDaRegra(atual.regrasVariantes, familiaId, contexto);
    if (v !== undefined) return v;
    if (!atual.fallbackId || atual.fallbackId === atual.id) break;
    atual = p.conjuntosSimbolos?.find((c) => c.id === atual!.fallbackId);
  }
  return undefined;
}

/** Cria/atualiza uma regra por id, validando; `null` = regra inválida. Devolve o conjunto novo. */
export function comRegraDeVariante(c: ConjuntoSimbolos, regra: RegraVarianteSimbolo): ConjuntoSimbolos | null {
  const normalizada = normalizarRegrasVariantes([regra]);
  if (!normalizada || normalizada.length !== 1) return null;
  const atuais = c.regrasVariantes ?? [];
  const i = atuais.findIndex((r) => r.id === regra.id);
  const regras = i < 0 ? [...atuais, normalizada[0]!] : atuais.map((r, k) => (k === i ? normalizada[0]! : r));
  return { ...c, regrasVariantes: regras };
}

/** Remove a regra pelo id; devolve o mesmo conjunto quando não existe. */
export function semRegraDeVariante(c: ConjuntoSimbolos, id: string): ConjuntoSimbolos {
  const atuais = c.regrasVariantes ?? [];
  if (!atuais.some((r) => r.id === id)) return c;
  const regras = atuais.filter((r) => r.id !== id);
  const copia = { ...c };
  if (regras.length === 0) delete copia.regrasVariantes;
  else copia.regrasVariantes = regras;
  return copia;
}
