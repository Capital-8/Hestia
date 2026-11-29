import type { Caixaria, PreenchimentoVao, Vao } from './tiposCaixaria.ts';

/*
 * Regra de preenchimento em vão dividido (A3, docs/analise-editor-moveis-promob.md §5.3):
 * gavetas, cabideiro, ripado e sapateira pertencem a vãos FOLHA (a caixa deles usa a largura inteira do vão); quando o vão é
 * dividido, o preenchimento é copiado para cada filho e o pai fica sem ele. Porta é a exceção: pode cobrir vários vãos e fica no pai.
 */

type PreenchimentoDeFolha = Exclude<PreenchimentoVao, { tipo: 'nenhum' | 'porta' }>;

/** True para os preenchimentos que só fazem sentido em vão sem divisão. */
export function ehPreenchimentoDeFolha(p: PreenchimentoVao | undefined): p is PreenchimentoDeFolha {
  return p !== undefined && (p.tipo === 'gavetas' || p.tipo === 'cabideiro' || p.tipo === 'ripado' || p.tipo === 'sapateira');
}

/** Vão com divisão utilizável (a mesma condição que a compilação usa para descer aos filhos). */
export function estaDividido(vao: Vao): boolean {
  const d = vao.divisao;
  return !!d && d.itens.length > 0 && Array.isArray(vao.filhos) && vao.filhos.length === d.itens.length + 1;
}

/**
 * Se `vao` está dividido e tem preenchimento de folha, copia (structuredClone) para cada filho que ainda não tem
 * preenchimento próprio e limpa o pai. Devolve true quando mudou algo.
 */
export function empurrarPreenchimentoParaFilhos(vao: Vao): boolean {
  if (!estaDividido(vao) || !ehPreenchimentoDeFolha(vao.preenchimento)) return false;
  for (const filho of vao.filhos ?? []) {
    if (!filho.preenchimento || filho.preenchimento.tipo === 'nenhum') filho.preenchimento = structuredClone(vao.preenchimento);
  }
  delete vao.preenchimento;
  return true;
}

/**
 * Migração de famílias salvas antes da regra: aplica `empurrarPreenchimentoParaFilhos` em toda a árvore (de cima para baixo,
 * então um filho que já estava dividido repassa adiante). Pura sobre `cx` e idempotente: a segunda chamada devolve false.
 */
export function normalizarPreenchimentosDivididos(cx: Caixaria): boolean {
  let mudou = false;
  const visitar = (v: Vao): void => {
    if (empurrarPreenchimentoParaFilhos(v)) mudou = true;
    for (const f of v.filhos ?? []) if (f) visitar(f);
  };
  if (cx?.raiz) visitar(cx.raiz);
  return mudou;
}
