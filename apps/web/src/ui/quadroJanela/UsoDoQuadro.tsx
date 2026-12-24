import type { ReactElement } from 'react';
import { listarQuadros, nomeSugeridoDoQuadro, type Component, type Project, type ProjectStore, type UsoQuadroEletrico } from '@hestia/model';
import { useT, type Dict } from '../../editor/i18n.ts';
import { renomearQuadro } from '../circuitos/circuitosAcoes.ts';
import { Botao, Dica, LinhaCampo, Lista } from '../kit/index.ts';

/* Uso do quadro (geral ou de distribuição): o mesmo controle nas propriedades e na janela Montar quadro. */

/** Título da alimentação: o quadro de distribuição vem de outro quadro, não do medidor. */
export const chaveDaChegada = (p: Project, quadroId: string): keyof Dict =>
  p.quadrosEletricos?.[quadroId]?.uso === 'distribuicao' ? 'qmj_chegada_outro' : 'qmj_chegada_titulo';

interface Props { store: ProjectStore; projeto: Project; componente: Component; onErro: (mensagem: string | null) => void }

export function UsoDoQuadro({ store, projeto, componente, onErro }: Props): ReactElement {
  const { t } = useT();
  const uso = projeto.quadrosEletricos?.[componente.id]?.uso;
  const nome = listarQuadros(projeto).find((q) => q.id === componente.id)?.nome ?? '';
  const prefixo = uso === 'geral' ? 'QG' : 'QD';
  const sugerido = uso && !nome.replace(/\s+/g, '').startsWith(prefixo) ? nomeSugeridoDoQuadro(projeto, componente.id, uso) : null;
  const executar = (acao: () => void): void => {
    try {
      acao();
      onErro(null);
    } catch (e) {
      onErro(e instanceof Error ? e.message : String(e));
    }
  };
  const opcoes = [
    { valor: '', rotulo: t('qmj_uso_nao_informado') },
    { valor: 'geral', rotulo: t('qmj_uso_geral') },
    { valor: 'distribuicao', rotulo: t('qmj_uso_distribuicao') },
  ];
  return (
    <>
      <LinhaCampo rotulo={t('qmj_uso')}>
        {(id) => <Lista id={id} value={uso ?? ''} opcoes={opcoes} onChange={(v) => executar(() => store.exec({ type: 'setUsoQuadroEletrico', id: componente.id, ...(v ? { uso: v as UsoQuadroEletrico } : {}) }))} />}
      </LinhaCampo>
      {uso && <Dica>{t(uso === 'geral' ? 'qmj_uso_geral_ajuda' : 'qmj_uso_distribuicao_ajuda')}</Dica>}
      {sugerido && (
        <div className="qp-acoes">
          <Botao onClick={() => executar(() => renomearQuadro(store, componente.id, sugerido))}>{t('qmj_uso_usar_nome', { nome: sugerido })}</Botao>
        </div>
      )}
    </>
  );
}
