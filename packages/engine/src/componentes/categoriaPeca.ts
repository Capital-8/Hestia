import { CATALOGO_DAS_SERIES } from './catalogoConexoes.ts';
import { CONEXOES_POR_DOMINIO } from './conexoesAutomaticas.ts';
import type { CategoriaPeca } from './conformidadeConexoes.ts';
import { TIPOS_TUBULACAO, type TipoTubulacao } from './tiposTubulacao.ts';

/*
 * Categoria de peça de tubulação a partir do id da família (ficha F1): procura o id nas regras de cada tipo de tubulação e nas regras
 * fixas dos domínios. Família que não é conexão de nenhuma regra (tubo, caixa, dispositivo, quadro) não tem categoria.
 */

const CHAVES: readonly CategoriaPeca[] = ['curva90', 'curva45', 'te', 'juncao45', 'luva', 'reducao', 'tampao'];
const CATEGORIA_POR_FAMILIA = new Map<string, { categoria: CategoriaPeca; tipo?: TipoTubulacao } | null>();

/** Categoria da família `familyId` e o tipo de tubulação a que pertence (`undefined` nas regras fixas do domínio); `null` se não é conexão. */
export function categoriaDaFamilia(familyId: string): { categoria: CategoriaPeca; tipo?: TipoTubulacao } | null {
  if (CATEGORIA_POR_FAMILIA.has(familyId)) return CATEGORIA_POR_FAMILIA.get(familyId) ?? null;
  let resultado: { categoria: CategoriaPeca; tipo?: TipoTubulacao } | null = null;
  for (const tipo of TIPOS_TUBULACAO) {
    const c = CHAVES.find((k) => tipo.regras[k] === familyId) ?? (tipo.regrasRigidas ? CHAVES.find((k) => tipo.regrasRigidas?.[k] === familyId) : undefined);
    if (c) {
      resultado = { categoria: c, tipo };
      break;
    }
  }
  if (resultado === null) {
    for (const [tubo, catalogo] of Object.entries(CATALOGO_DAS_SERIES)) {
      if (Object.values(catalogo.reducaoPorPar ?? {}).includes(familyId)) {
        resultado = { categoria: 'reducao', tipo: TIPOS_TUBULACAO.find((t) => t.regras.tubo === tubo) };
        break;
      }
      for (const k of CHAVES) {
        if (catalogo.pecas[k]?.alternativas?.some((a) => a.familiaId === familyId)) {
          resultado = { categoria: k, tipo: TIPOS_TUBULACAO.find((t) => t.regras.tubo === tubo) };
          break;
        }
      }
      if (resultado !== null) break;
    }
  }
  if (resultado === null) {
    for (const regras of Object.values(CONEXOES_POR_DOMINIO)) {
      const c = CHAVES.find((k) => regras[k] === familyId);
      if (c) {
        resultado = { categoria: c };
        break;
      }
    }
  }
  CATEGORIA_POR_FAMILIA.set(familyId, resultado);
  return resultado;
}
