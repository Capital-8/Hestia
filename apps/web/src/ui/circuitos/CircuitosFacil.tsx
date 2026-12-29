import { limitesDoCircuito, textoDoAvisoLimite } from '@hestia/engine';
import { ehQuadro, ROTULO_TIPO_CIRCUITO, TIPOS_CIRCUITO, type Project, type TipoCircuito } from '@hestia/model';
import { useMemo, useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Lang } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, Botao, Lista, Secao, vars, type OpcaoSeletor } from '../kit/index.ts';
import { iniciarPintura, pararPintura, useCircuitoAtivo } from './circuitoAtivo.ts';
import * as acao from './circuitosAcoes.ts';
import { irParaElemento, ligarCircuitoAoQuadro, ligarTodosAoQuadro, type LinhaResumoLigacao } from './ligarQuadroAcoes.ts';

/*
 * Circuitos fáceis (ficha M52): "Novo circuito com a seleção", "Pintar" pontos num circuito, mover circuitos para um quadro e os
 * avisos de limite por circuito (limites vindos das notas de projeto). O programa só grava o que o usuário pede.
 */

const OPCOES_TIPO: readonly OpcaoSeletor[] = TIPOS_CIRCUITO.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_CIRCUITO[t] }));
const SEM_QUADRO = '';

/** Quadros do projeto como opções da lista, com "Sem quadro" primeiro. */
export function opcoesDeQuadro(p: Project, lang: Lang = 'pt'): OpcaoSeletor[] {
  const quadros = Object.values(p.elements).filter(ehQuadro).map((q) => ({ valor: q.id, rotulo: p.quadrosEletricos?.[q.id]?.nome || q.mark || q.id }));
  return [{ valor: SEM_QUADRO, rotulo: acao.textoDe('m52_sem_quadro', lang) }, ...quadros];
}

export function CircuitosFacil(): ReactElement {
  const project = useProject();
  const { t, lang } = useT();
  const selecao = useUi((s) => s.selection);
  const { ativo, pintando } = useCircuitoAtivo();
  const [tipo, setTipo] = useState<TipoCircuito>('iluminacao');
  const [quadro, setQuadro] = useState<string>(SEM_QUADRO);
  const [msg, setMsg] = useState<string | null>(null);
  const [resumo, setResumo] = useState<LinhaResumoLigacao[]>([]);
  const circuitos = useMemo(() => Object.values(project.circuitosEletricos ?? {}), [project]);
  const opcoesQuadro = useMemo(() => opcoesDeQuadro(project, lang), [project, lang]);

  const rodar = (fn: () => string): void => {
    let texto: string | null = null;
    const erro = acao.tentarAcao(() => { texto = fn(); });
    setMsg(erro ?? texto);
  };
  const novoComSelecao = (): void =>
    rodar(() => {
      const r = acao.novoCircuitoComSelecao(editor.store, tipo, selecao);
      return acao.mensagemDeAtribuicao(r, lang);
    });
  const moverTodos = (): void =>
    rodar(() => {
      acao.moverCircuitosParaQuadro(editor.store, circuitos.map((c) => c.id), quadro === SEM_QUADRO ? undefined : quadro);
      return t(quadro === SEM_QUADRO ? 'm52_msg_sem_quadro' : 'm52_msg_movidos');
    });

  const ligar = (fn: () => { linhas: LinhaResumoLigacao[] }): void => {
    const erro = acao.tentarAcao(() => { setResumo(fn().linhas); });
    setMsg(erro);
  };

  return (
    <Secao titulo={t('m52_titulo')} recolhivel estadoId="circuitos.facil">
      <div className="circ-linha">
        <Lista value={tipo} opcoes={OPCOES_TIPO} onChange={(v) => setTipo(v as TipoCircuito)} ariaLabel={t('m52_tipo_aria')} ajustar />
        <Botao variante="primary" disabled={selecao.length === 0} onClick={novoComSelecao}>{t('m52_novo_com_selecao')}</Botao>
      </div>
      {msg ? <Aviso nivel="info">{msg}</Aviso> : null}
      {circuitos.length > 0 ? (
        <>
          <ul className="circ-pontos" aria-label={t('m52_pintar_aria')}>
            {circuitos.map((c) => (
              <li key={c.id} className="circ-ponto" data-circuito-facil={c.id}>
                <span className="circ-ponto-nome circ-ponto-cor" style={vars({ '--cor': c.cor })}>{c.nome}: {t('m52_contagem_pt', { n: c.pontos.length })}</span>
                <Botao variante="small" ligado={pintando && ativo === c.id} onClick={() => (pintando && ativo === c.id ? pararPintura() : iniciarPintura(c.id))}>
                  {pintando && ativo === c.id ? t('m52_parar') : t('m52_pintar')}
                </Botao>
                <Botao variante="small" onClick={() => ligar(() => ligarCircuitoAoQuadro(c.id))}>{t('m52_ligar_ao_quadro')}</Botao>
                {limitesDoCircuito(project, c.id).map((a) => (
                  <Aviso key={a.codigo} nivel="aviso">{textoDoAvisoLimite(a)}</Aviso>
                ))}
              </li>
            ))}
          </ul>
          <div className="circ-linha">
            <Lista value={quadro} opcoes={opcoesQuadro} onChange={setQuadro} ariaLabel={t('m52_quadro_aria')} />
            <Botao onClick={moverTodos}>{t('m52_mover_para_quadro')}</Botao>
          </div>
          <div className="circ-linha">
            <Botao onClick={() => ligar(() => ligarTodosAoQuadro())}>{t('m52_ligar_todos')}</Botao>
          </div>
          {resumo.length > 0 ? (
            <ul className="circ-pontos" aria-label={t('m52_resumo_ligacao_aria')}>
              {resumo.map((l) => (
                <li key={l.circuitoId} className="circ-ponto" data-ligacao={l.circuitoId}>
                  <span className="circ-ponto-nome">{l.texto}</span>
                  {l.irPara !== undefined ? <Botao variante="small" onClick={() => irParaElemento(l.irPara!, l.texto)}>{t('m52_ir_para')}</Botao> : null}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </Secao>
  );
}
