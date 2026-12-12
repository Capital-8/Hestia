import { useMemo, type ReactElement } from 'react';
import { resumoDoSistema, type Classe, type Diagnostico, type ResumoSistema } from '@hestia/engine';
import { useProject } from '../../editor/controller.ts';
import { goToIssue } from '../../editor/goToIssue.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { fecharResumoSistema } from '../../editor/edicaoSistema.ts';
import { acrescentarSelecionadasAoSistema, alternarEscolhaDePecas, concluirModoDoSistema, removerSelecionadasDoSistema } from '../../editor/edicaoSistemaAcoes.ts';
import { useUi } from '../../editor/state.ts';
import { Botao, Dica } from '../kit/index.ts';
import { comoAviso, textoDoDiagnostico } from '../RedeDiagnostico.tsx';

/*
 * Painel do modo de edição do sistema, mostrado no navegador de sistemas. Enquanto o modo está ligado, a barra lembra a regra e
 * oferece acrescentar/remover peças e "Concluir"; depois de sair, o resumo do sistema fica na mesma janela, com "Ir para" em cada
 * ponta aberta e em cada problema. Só o kit da interface é usado nos controles.
 */

const CHAVE_CLASSE: Record<Classe, keyof Dict> = {
  tubo: 'sis_resumo_classe_tubo',
  peca: 'sis_resumo_classe_peca',
  terminal: 'sis_resumo_classe_terminal',
};

/** Resumo do sistema em forma de lista, com "Ir para" nas pontas abertas e nos problemas. */
export function ResumoDoSistemaView({ resumo, onIrPara, onFechar }: { resumo: ResumoSistema; onIrPara: (d: Diagnostico) => void; onFechar: () => void }): ReactElement {
  const { t, lang } = useT();
  const lista = (titulo: string, itens: readonly Diagnostico[], vazio?: string): ReactElement => (
    <div className="sis-resumo-grupo">
      <h4>{titulo}</h4>
      {itens.length === 0 ? (
        vazio ? (
          <p className="sis-resumo">{vazio}</p>
        ) : null
      ) : (
        <ul className="sis-resumo-lista">
          {itens.map((d, i) => {
            const texto = textoDoDiagnostico(d, t, lang);
            return (
              <li key={`${d.codigo}-${d.elementId}-${d.ligacaoId ?? ''}-${i}`}>
                <span>{texto}</span>
                <Botao variante="small" onClick={() => onIrPara(d)} aria-label={`${t('sis_resumo_ir')}: ${texto}`}>
                  {t('sis_resumo_ir')}
                </Botao>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
  return (
    <section className="sis-resumo-sistema" aria-label={t('sis_resumo_titulo', { nome: resumo.nome })}>
      <h3>{t('sis_resumo_titulo', { nome: resumo.nome })}</h3>
      <p className="sis-resumo">
        {t('sis_resumo_contagem_pecas', { n: resumo.pecas })} · {t('sis_resumo_contagem_conexoes', { n: resumo.conexoes })}
      </p>
      <div className="sis-resumo-grupo">
        <h4>{t('sis_resumo_por_tipo')}</h4>
        <ul className="sis-resumo-lista">
          {resumo.porTipo.map((tipo) => (
            <li key={`${tipo.classe}-${tipo.nome}`}>
              <span>{t(CHAVE_CLASSE[tipo.classe])}: {tipo.nome}</span>
              <strong>{tipo.quantidade}</strong>
            </li>
          ))}
        </ul>
      </div>
      {lista(t('sis_resumo_pontas'), resumo.pontas)}
      {lista(t('sis_resumo_problemas'), resumo.problemas, t('sis_resumo_sem_problemas'))}
      <div className="sis-modo-acoes">
        <Botao variante="small" onClick={onFechar}>
          {t('sis_resumo_fechar')}
        </Botao>
      </div>
    </section>
  );
}

/** Resumo do último "Concluir" (já fora do modo), lido do estado da sessão. */
export function EdicaoSistemaResumo(): ReactElement | null {
  const resumo = useUi((s) => s.resumoSistema);
  if (!resumo) return null;
  return <ResumoDoSistemaView resumo={resumo} onIrPara={(d) => goToIssue(comoAviso(d, ''))} onFechar={fecharResumoSistema} />;
}

/** Barra do modo de edição: título, dica, acrescentar/remover peças e "Concluir". */
export function EdicaoSistemaPainel(): ReactElement | null {
  const project = useProject();
  const { t } = useT();
  const sessao = useUi((s) => s.edicaoSistema);
  // O resumo vivo confirma as contagens sem esperar o "Concluir"; o diagnóstico é memorizado por projeto no motor.
  const resumo = useMemo(() => (sessao ? resumoDoSistema(project, sessao.sistemaId) : null), [project, sessao]);
  if (!sessao || !resumo) return null;
  const sistema = project.sistemasMep?.[sessao.sistemaId];
  if (!sistema) return null;
  return (
    <section className="sis-modo" aria-label={t('sis_modo_titulo', { nome: sistema.nome })}>
      <h3>{t('sis_modo_titulo', { nome: sistema.nome })}</h3>
      <Dica>{t('sis_modo_dica')}</Dica>
      <p className="sis-resumo">
        {t('sis_resumo_contagem_pecas', { n: resumo.pecas })} · {t('sis_resumo_contagem_conexoes', { n: resumo.conexoes })}
      </p>
      <div className="sis-modo-acoes">
        <Botao variante="small" ligado={sessao.adicionando} onClick={alternarEscolhaDePecas}>
          {t(sessao.adicionando ? 'sis_modo_escolhendo' : 'sis_modo_adicionar')}
        </Botao>
        {sessao.adicionando ? (
          <Botao variante="small" onClick={acrescentarSelecionadasAoSistema}>
            {t('sis_modo_confirmar_adicionar')}
          </Botao>
        ) : null}
        <Botao variante="small" onClick={removerSelecionadasDoSistema}>
          {t('sis_modo_remover')}
        </Botao>
        <Botao variante="primary" onClick={concluirModoDoSistema}>
          {t('sis_modo_concluir')}
        </Botao>
      </div>
    </section>
  );
}
