import { notasGeraisPreventivo, type CampoEspecificacao, type EquipamentoEspecificacao, type Lang } from '@hestia/model';
import type { AlvoDeComandos } from '../circuitos/circuitosAcoes.ts';

/*
 * Lógica pura da edição das especificações e notas gerais do preventivo (0.3.0): cada alteração vira um comando do modelo
 * numa única transação (um passo de desfazer). Os padrões do idioma vêm do modelo; aqui só se monta a lista de notas.
 */

export function editarEspecificacaoPreventivo(alvo: AlvoDeComandos, equipamento: EquipamentoEspecificacao, campo: CampoEspecificacao, valor: string): void {
  alvo.transaction('Alterar especificação do preventivo', () => alvo.exec({ type: 'setPreventivoEspecificacao', equipamento, campo, valor }));
}

export function alterarNotaGeralPreventivo(alvo: AlvoDeComandos, indice: number, texto: string, lang: Lang = 'pt'): void {
  const atuais = notasGeraisPreventivo(alvo.project, lang);
  if (!Number.isInteger(indice) || indice < 0 || indice >= atuais.length) return;
  const linhas = atuais.map((x, i) => (i === indice ? texto : x));
  alvo.transaction('Alterar nota geral do preventivo', () => alvo.exec({ type: 'setPreventivoNotasGerais', linhas }));
}

export function adicionarNotaGeralPreventivo(alvo: AlvoDeComandos, lang: Lang = 'pt'): void {
  const linhas = [...notasGeraisPreventivo(alvo.project, lang), ''];
  alvo.transaction('Adicionar nota geral do preventivo', () => alvo.exec({ type: 'setPreventivoNotasGerais', linhas }));
}

export function removerNotaGeralPreventivo(alvo: AlvoDeComandos, indice: number, lang: Lang = 'pt'): void {
  const atuais = notasGeraisPreventivo(alvo.project, lang);
  if (!Number.isInteger(indice) || indice < 0 || indice >= atuais.length) return;
  alvo.transaction('Remover nota geral do preventivo', () => alvo.exec({ type: 'setPreventivoNotasGerais', linhas: atuais.filter((_, i) => i !== indice) }));
}

export function restaurarNotasGeraisPreventivo(alvo: AlvoDeComandos): void {
  if (alvo.project.preventivoNotasGerais === undefined) return;
  alvo.transaction('Restaurar notas gerais do preventivo', () => alvo.exec({ type: 'setPreventivoNotasGerais', linhas: undefined }));
}
