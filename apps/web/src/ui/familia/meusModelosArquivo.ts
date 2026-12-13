import { exportarFamilias, lerArquivo, serializar, type Familia, type FamiliaIgnorada, type ResultadoImportacao } from '@hestia/model';
import { lerMeusModelos, mesclarMeusModelos, type Armazenamento } from './meusModelos.ts';

/*
 * Arquivo de "Meus modelos" (o mesmo formato `hestia-familia` de Abrir e salvar): o texto que a tela baixa e a importação
 * validada que mescla por id — nunca duplica — devolvendo o que entrou e o que foi ignorado. Tudo puro: o download e a
 * escolha do arquivo ficam na tela.
 */

/** Nome do arquivo baixado por "Exportar meus modelos" (extensão dupla: `hestia-familia` em JSON). */
export const NOME_ARQUIVO_MEUS_MODELOS = 'meus-modelos.hestia-familia.json';

/** Texto do arquivo com todos os "Meus modelos"; `null` quando não há nada para exportar. */
export function textoDeExportacao(meus: readonly Familia[]): string | null {
  if (meus.length === 0) return null;
  return serializar(exportarFamilias(meus));
}

/** Motivo da recusa: arquivo inválido (com detalhe), sem família válida ou armazenamento bloqueado. */
export type FalhaImportacaoMeus = 'invalido' | 'vazio' | 'armazenamento';

export type ResultadoImportacaoMeus =
  | { ok: true; guardadas: number; ignoradas: readonly FamiliaIgnorada[]; lista: Familia[] }
  | { ok: false; motivo: FalhaImportacaoMeus; detalhe?: string };

/**
 * Lê o texto de um arquivo `hestia-familia` e mescla as famílias válidas em "Meus modelos": a de mesmo id é substituída
 * (nunca duplica) e acima do limite as mais antigas saem. JSON quebrado, formato estranho ou nenhuma família válida
 * voltam como falha com motivo. Só lê dados: nada do arquivo é executado.
 */
export function importarTextoEmMeus(storage: Armazenamento, texto: string): ResultadoImportacaoMeus {
  let lido: ResultadoImportacao;
  try {
    lido = lerArquivo(texto);
  } catch (falha) {
    return { ok: false, motivo: 'invalido', detalhe: falha instanceof Error ? falha.message : undefined };
  }
  if (lido.familias.length === 0) return { ok: false, motivo: 'vazio' };
  mesclarMeusModelos(storage, lido.familias);
  const lista = lerMeusModelos(storage);
  const guardadas = lido.familias.filter((f) => lista.some((x) => x.id === f.id)).length;
  // O armazenamento pode aceitar a lista e não gravar (cota ou bloqueio): nada entrou.
  if (guardadas === 0) return { ok: false, motivo: 'armazenamento' };
  return { ok: true, guardadas, ignoradas: lido.ignoradas, lista };
}
