import { useMemo, type ReactElement } from 'react';
import {
  ANGULO_PORTA_QUADRO_MAX,
  ID_QUADRO_ELETRICO,
  colisaoDaPortaDoQuadro,
  conferirQuadro,
  listarQuadros,
  valoresDaPortaDoQuadro,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { useT } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Alternar, Aviso, Botao, CampoTexto, Deslizante, Dica, LinhaCampo, Lista, Secao } from './kit/index.ts';
import { Group, Row } from './fields.tsx';
import { aplicarValorDeParametro, alternarPortaDoQuadro } from './componentPropAcoes.ts';
import { verLigacoesDoQuadro } from './quadroVerLigacoes.ts';
import { aumentarQuadroParaProximoDoQuadro } from './quadroInteriorAcoes.ts';
import { renomearQuadro } from './circuitos/circuitosAcoes.ts';
import { abrirMontagemDoQuadro } from './quadroJanela/abrir.ts';
import { dimensionamentoDoQuadro } from './quadroJanela/acoes.ts';
import './quadroPropriedades.css';
import { UsoDoQuadro } from './quadroJanela/UsoDoQuadro.tsx';

/*
 * Painel do quadro de distribuição: só o básico (nome, porta e o resumo das pendências). A montagem é feita na janela
 * "Montar quadro".
 */

interface Props {
  familia: Familia;
  components: readonly Component[];
}

const SESSAO_PORTA = { chave: 'quadro-porta-angulo' } as const;

export function ComponentePropriedadesQuadro({ familia, components }: Props): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const unica = components.length === 1 ? components[0] : undefined;
  const pendencias = useMemo(() => (unica ? conferirQuadro(p, unica, dimensionamentoDoQuadro(p)) : []), [p, unica]);

  if (familia.id !== ID_QUADRO_ELETRICO) return null;
  const porta = unica ? valoresDaPortaDoQuadro(p, unica) : null;
  const colisao = unica ? colisaoDaPortaDoQuadro(p, unica) : null;
  const erros = pendencias.filter((x) => x.severidade === 'erro').length;
  const nome = unica ? listarQuadros(p).find((q) => q.id === unica.id)?.nome ?? '' : '';

  const falhou = (msg: string): void => useUi.setState({ status: msg });
  const executar = (acao: () => void): void => {
    try {
      acao();
    } catch (e) {
      falhou(e instanceof Error ? e.message : String(e));
    }
  };
  const gravarParametro = (paramId: string, valor: string | number | boolean, sessao?: object): void => {
    if (!unica) return;
    const r = aplicarValorDeParametro(editor.store, [unica.id], paramId, valor, sessao);
    if (!r.ok) falhou(r.erro);
  };

  return (
    <div className="qp-quadro">
    <Secao titulo={t('qx_grp_montagem')} recolhivel aberta estadoId="quadro.montagem">
      {!unica ? (
        <Dica>{t('qx_uma_instancia')}</Dica>
      ) : (
        <>
          <LinhaCampo rotulo={t('qmj_nome')}>
            {(id) => <CampoTexto id={id} value={nome} onCommit={(v) => { if (v.trim() !== '' && v.trim() !== nome) executar(() => renomearQuadro(editor.store, unica.id, v.trim())); }} />}
          </LinhaCampo>
          <UsoDoQuadro store={editor.store} projeto={p} componente={unica} onErro={(m) => { if (m) falhou(m); }} />
          {(unica.modulos ?? []).length === 0 ? (
            <Dica>{t('qmj_quadro_vazio')}</Dica>
          ) : (
            <Aviso nivel={erros > 0 ? 'erro' : pendencias.length > 0 ? 'aviso' : 'info'}>
              {pendencias.length === 0 ? t('qmj_sem_pendencias') : t('qmj_pendencias', { erros, avisos: pendencias.length - erros })}
            </Aviso>
          )}
          <div className="qp-acoes">
            <Botao variante="primary" onClick={() => abrirMontagemDoQuadro(unica.id)}>{t('qmj_montar')}</Botao>
            <Botao variante="secondary" onClick={() => { const r = aumentarQuadroParaProximoDoQuadro(editor.store, unica.id); if (!r.ok) falhou(r.erro); }}>
              {t('qtr_aumentar_quadro')}
            </Botao>
          </div>
        </>
      )}
    </Secao>
    <Group title={t('qx_grp_porta')} stateKey="quadro.porta">
      {!unica || !porta ? (
        <Dica>{t('qx_uma_instancia')}</Dica>
      ) : (
        <>
          <div className="qp-acoes">
            <Botao variante="secondary" ligado={porta.anguloPorta > 0 || porta.mostrarInterior} onClick={() => executar(() => alternarPortaDoQuadro(editor.store, [unica.id]))}>
              {porta.anguloPorta > 0 || porta.mostrarInterior ? t('qx_fechar_porta') : t('qx_abrir_porta')}
            </Botao>
            <Botao variante="secondary" onClick={() => executar(() => verLigacoesDoQuadro(editor.store, unica.id))}>
              {t('qx_ver_ligacoes')}
            </Botao>
          </div>
          <Row label={t('qx_angulo_porta')} htmlFor="p-quadro-angulo-porta">
            <Deslizante
              id="p-quadro-angulo-porta"
              className="qp-range"
              min={0}
              max={ANGULO_PORTA_QUADRO_MAX}
              step={1}
              value={porta.anguloPorta}
              ariaLabel={t('qx_angulo_porta')}
              onChange={(v) => gravarParametro('anguloPorta', v, SESSAO_PORTA)}
            />
            <span className="unit">{`${Math.round(porta.anguloPorta)}°`}</span>
          </Row>
          <Row label={t('qx_lado_dobradica')} htmlFor="p-quadro-lado-dobradica">
            <Lista
              id="p-quadro-lado-dobradica"
              value={porta.ladoDobradica}
              opcoes={[
                { valor: 'esquerda', rotulo: t('qx_lado_esquerda') },
                { valor: 'direita', rotulo: t('qx_lado_direita') },
              ]}
              onChange={(v) => gravarParametro('ladoDobradica', v === 'direita' ? 'direita' : 'esquerda')}
            />
          </Row>
          <Row label={t('qx_porta_transparente')} htmlFor="p-quadro-porta-transparente">
            <Alternar id="p-quadro-porta-transparente" checked={porta.portaTransparente} ariaLabel={t('qx_porta_transparente')} onChange={(v) => gravarParametro('portaTransparente', v)} />
          </Row>
          {colisao?.colide && <Aviso nivel="aviso">{t('qx_colisao_porta')}</Aviso>}
        </>
      )}
    </Group>
    </div>
  );
}
