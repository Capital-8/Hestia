import { encontrarDivisaoPorPecaId, encontrarVao } from './caixaria.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, definirTampoCaixaria, definirTamponamentosCaixaria, preencherVao } from './caixariaEstrutura.ts';
import { excluirPeca } from './edicaoPecas.ts';
import type { Familia } from './tipos.ts';
import type { TamponamentoCaixa, Vao } from './tiposCaixaria.ts';

/*
 * Remoção de peças geradas pela caixaria (A2). Excluir só a peça `cx_*` não adianta: `sincronizarCaixaria` a recria porque
 * a decisão que a gera (preenchimento, divisão, tampo...) continua na árvore. Aqui a decisão é que é removida.
 */

const MSG_ESTRUTURA = 'é a estrutura do módulo: não dá para apagar; altere as medidas do móvel';
/** `cx_sapata` (antiga) e `cx_sapata_frente|fundo|esq|dir` (por lados). */
const ehPecaSapata = (id: string): boolean => /^cx_sapata(_|$)/.test(id);
const FACES_TAMPONAMENTO: Record<string, keyof TamponamentoCaixa> = {
  cx_tamp_esq: 'esquerda',
  cx_tamp_dir: 'direita',
  cx_tamp_topo: 'topo',
  cx_tamp_base: 'base',
};

/**
 * Remove o item `itemId` da divisão do vão `vaoId` e funde os dois sub-vãos vizinhos (o de baixo/esquerda e o de cima/direita).
 * Regras: o fundido é o sub-vão esquerdo/inferior (mantém o id) e herda o preenchimento do primeiro que tiver (esquerdo/inferior
 * primeiro). Os filhos (divisões internas) do sub-vão descartado só passam ao fundido se ele não tiver divisão própria; se
 * tiver, os do descartado são DESCARTADOS. Sem itens restantes, o pai perde `divisao`/`filhos`; mantém o próprio preenchimento
 * (porta) se tiver, senão herda o do fundido, e adota a divisão interna do fundido, se houver. Mantém `filhos.length === itens.length + 1`.
 */
export function removerItemDivisao(f: Familia, vaoId: string, itemId: string): string | null {
  const cx = f.caixaria;
  if (!cx) return 'a família não tem caixaria';
  const achado = encontrarVao(cx.raiz, vaoId);
  if (!achado) return `vão “${vaoId}” não existe`;
  const vao = achado.vao;
  const itens = vao.divisao?.itens;
  const filhos = vao.filhos;
  if (!vao.divisao || !itens || !filhos) return `vão “${vaoId}” não possui divisão`;
  const k = itens.findIndex((it) => it.id === itemId);
  if (k < 0) return `item de divisão “${itemId}” não existe`;
  if (filhos.length !== itens.length + 1) return `divisão do vão “${vaoId}” inconsistente`;

  const mantido = filhos[k]!;
  const descartado = filhos[k + 1]!;
  if (!mantido.preenchimento && descartado.preenchimento) mantido.preenchimento = descartado.preenchimento;
  if (!mantido.divisao && descartado.divisao) {
    mantido.divisao = descartado.divisao;
    if (descartado.filhos) mantido.filhos = descartado.filhos;
  }
  itens.splice(k, 1);
  filhos.splice(k + 1, 1);

  if (itens.length === 0) {
    const unico: Vao = filhos[0]!;
    delete vao.divisao;
    delete vao.filhos;
    if (!vao.preenchimento && unico.preenchimento) vao.preenchimento = unico.preenchimento;
    if (unico.divisao && unico.filhos) {
      vao.divisao = unico.divisao;
      vao.filhos = unico.filhos;
    }
  }
  sincronizarCaixaria(f);
  return null;
}

/**
 * Remove a decisão da caixaria que gera a peça `pecaId`. Devolve `null` em sucesso ou o motivo da recusa (sem alterar nada).
 * Devolve `null` SEM FAZER NADA para peça sem prefixo `cx_` ou família sem `caixaria`: quem chama usa `excluirPeca`.
 */
export function removerPecaCaixaria(f: Familia, pecaId: string): string | null {
  if (!pecaId.startsWith('cx_') || !f.caixaria) return null;
  const cx = f.caixaria;

  // Sapata: a peça de um lado ou a antiga `cx_sapata` tiram a sapata INTEIRA (todos os lados).
  if (ehPecaSapata(pecaId)) {
    if (cx.pecasDesvinculadas) {
      const resto = cx.pecasDesvinculadas.filter((id) => !ehPecaSapata(id));
      if (resto.length === 0) delete cx.pecasDesvinculadas;
      else cx.pecasDesvinculadas = resto;
    }
    return alterarEstruturaCaixaria(f, { rodape: { tipo: 'nenhum' } });
  }

  if (cx.pecasDesvinculadas?.includes(pecaId)) {
    const erro = excluirPeca(f, pecaId);
    if (erro !== null) return erro;
    const resto = cx.pecasDesvinculadas.filter((id) => id !== pecaId);
    if (resto.length === 0) delete cx.pecasDesvinculadas;
    else cx.pecasDesvinculadas = resto;
    return null;
  }

  if (['cx_latE', 'cx_latD', 'cx_base', 'cx_topo'].includes(pecaId)) return MSG_ESTRUTURA;
  const desconhecida = `peça “${pecaId}” não é gerada pela caixaria`;
  const peca = f.pecas.find((p) => p.id === pecaId);
  if (!peca) return desconhecida;

  if (/^cx_(porta|gav|cabideiro|ripado|sapateira)_/.test(pecaId)) {
    return peca.grupo ? preencherVao(f, peca.grupo, { tipo: 'nenhum' }) : desconhecida;
  }
  // Ferragens com forma (E10): não são decisão própria — são atributo da porta/gaveta (apagar ou trocar o modelo).
  if (/^cx_(pux|cor)_/.test(pecaId)) return 'é ferragem da porta ou gaveta: apague a porta/gaveta ou escolha outro modelo';
  if (/^cx_(prat|div)_/.test(pecaId)) {
    const div = encontrarDivisaoPorPecaId(cx.raiz, pecaId);
    return div ? removerItemDivisao(f, div.vaoId, div.item.id) : desconhecida;
  }
  if (pecaId === 'cx_tampo') return definirTampoCaixaria(f, null);
  if (pecaId === 'cx_tampo_recorte' && cx.tampo) {
    const { recorte: _recorte, ...semRecorte } = cx.tampo;
    return definirTampoCaixaria(f, semRecorte);
  }
  const face = FACES_TAMPONAMENTO[pecaId];
  if (face && cx.tamponamentos) return definirTamponamentosCaixaria(f, { ...cx.tamponamentos, [face]: false });
  if (pecaId.startsWith('cx_rodape')) return alterarEstruturaCaixaria(f, { rodape: { tipo: 'nenhum' } });
  if (pecaId === 'cx_fundo') return alterarEstruturaCaixaria(f, { fundo: { tipo: 'nenhum' } });
  return desconhecida;
}
