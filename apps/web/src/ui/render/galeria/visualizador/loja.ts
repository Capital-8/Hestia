/**
 * Loja externa do visualizador (W35c): `abrirVisualizador(itens, indice)` é a API imperativa que a
 * galeria (W35b) chama e a casca do app monta `VisualizadorTelaCheiaHost` uma única vez.
 *
 * Só estado de sessão mora aqui (aberto, lista, índice, comparação, informações). Zoom, pan e o
 * divisor são locais da tela, porque dependem da medida do palco. O store é determinístico: os
 * ouvintes notificam na ordem de inscrição e nenhum `HashMap`/tempo entra na saída.
 */

import { useSyncExternalStore } from 'react';
import {
  aplicarAcao,
  criarSessao,
  removerItemDaSessao,
  type AcaoVisualizador,
  type ItemVisualizador,
  type OpcoesVisualizador,
  type SessaoVisualizador,
} from './nucleo.ts';

const SESSAO_FECHADA: SessaoVisualizador = {
  aberto: false,
  itens: [],
  indice: 0,
  comparando: false,
  informacoes: false,
  host: null,
  confirmar: null,
  pasta: null,
  erro: null,
};

let sessaoAtual: SessaoVisualizador = SESSAO_FECHADA;
const ouvintes = new Set<() => void>();

function publicar(proxima: SessaoVisualizador): void {
  if (proxima === sessaoAtual) return;
  sessaoAtual = proxima;
  for (const ouvinte of [...ouvintes]) ouvinte();
}

/** Sessão atual (leitura síncrona; o React usa `useSessaoVisualizador`). */
export function obterSessaoVisualizador(): SessaoVisualizador {
  return sessaoAtual;
}

/** Assina mudanças da sessão; devolve a função de cancelamento. */
export function assinarSessaoVisualizador(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);
  return () => {
    ouvintes.delete(ouvinte);
  };
}

/** Hook da casca: re-renderiza quando a sessão muda (snapshot de servidor = atual). */
export function useSessaoVisualizador(): SessaoVisualizador {
  return useSyncExternalStore(assinarSessaoVisualizador, obterSessaoVisualizador, obterSessaoVisualizador);
}

/** API pública da ficha: abre a lista no índice pedido (índice fora da faixa é normalizado). */
export function abrirVisualizador(
  itens: readonly ItemVisualizador[],
  indice: number,
  opcoes: OpcoesVisualizador = {},
): void {
  if (itens.length === 0) return;
  publicar(criarSessao(itens, indice, opcoes));
}

/** Fecha a sessão (Esc, botão fechar ou fim da lista). */
export function fecharVisualizador(): void {
  if (!sessaoAtual.aberto) return;
  publicar({ ...sessaoAtual, aberto: false, erro: null });
}

/** Executa uma ação sem zoom (fechar, setas, informações, comparação). */
export function despacharVisualizador(acao: AcaoVisualizador): void {
  publicar(aplicarAcao(sessaoAtual, acao));
}

/** Remove o item atual depois da confirmação de exclusão. */
export function removerItemVisualizador(indice: number): void {
  publicar(removerItemDaSessao(sessaoAtual, indice));
}

/** Patch pontual (teste/SSR e mensagens de erro da pasta). */
export function atualizarSessaoVisualizador(patch: Partial<SessaoVisualizador>): void {
  publicar({ ...sessaoAtual, ...patch });
}

/** Mensagem de erro exibida no rodapé (ex.: "abrir pasta" indisponível). */
export function definirErroVisualizador(erro: string | null): void {
  publicar({ ...sessaoAtual, erro });
}

/** Só para os testes: volta a loja ao estado fechado sem tocar em DOM. */
export function reiniciarVisualizadorParaTeste(): void {
  sessaoAtual = SESSAO_FECHADA;
  for (const ouvinte of [...ouvintes]) ouvinte();
}
