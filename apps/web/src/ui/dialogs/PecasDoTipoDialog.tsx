import { TIPOS_TUBULACAO } from '@hestia/engine';
import { useState, type ReactElement } from 'react';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { Aviso, Botao, CampoNumero, Dica, Lista, Rodape, Secao } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import {
  camposDoTipo, campoEditado, colunasDoTipo, comandoAdicionarFaixa, comandoDaCelula, comandoDoCampo, comandoRemoverFaixa, comandoRestaurarTipo, FUNCOES_DA_TABELA, idDaCelula, motivoFaixaInvalida,
  opcoesDaFuncao, reaplicarNaRede, tipoDoProjeto, tipoEditado, valorDoCampo, type CampoDoTipo, type ColunaDaTabela,
} from './pecasDoTipoModelo.ts';
import './pecasDoTipo.css';

const TIPO_PADRAO = 'pvc_esgoto';

const ROTULO_FUNCAO: Record<string, keyof Dict> = {
  tubo: 'm31_fn_tubo', curva90: 'm31_fn_curva90', curva45: 'm31_fn_curva45', te: 'm31_fn_te', juncao45: 'm31_fn_juncao45', luva: 'm31_fn_luva', reducao: 'm31_fn_reducao', tampao: 'm31_fn_tampao', registro: 'm31_fn_registro', valvula: 'm31_fn_valvula',
};
const ROTULO_CAMPO: Record<CampoDoTipo, keyof Dict> = {
  declividadePadrao: 'm31_campo_declividade', comprimentoBarra: 'm31_campo_barra', emendaDeBarra: 'm31_campo_emenda', trechoMinimoEntreConexoes: 'm31_campo_trecho_minimo', alinhamentoExcentrica: 'm31_campo_alinhamento',
};
const MOTIVO_FAIXA: Record<string, keyof Dict> = { dn_invalido: 'm31_faixa_dn_invalido', dn_invertido: 'm31_faixa_dn_invertido', sobreposta: 'm31_faixa_sobreposta' };

/**
 * "Peças do tipo" (ficha M31): a tabela função x faixa de DN de um tipo de tubulação, as faixas e os campos do tipo, tudo editável e
 * tudo "conferir". Cada mudança é um comando (`setTipoTubulacaoEdicao`, 1 Ctrl+Z). Trocar a peça de uma função pergunta se reaplica na rede.
 */
export function PecasDoTipoDialog(): ReactElement {
  const { t } = useT();
  const p = useProject();
  const arg = useUi((s) => s.dialogArg);
  const [tipoId, setTipoId] = useState<string>(() => (arg !== null && TIPOS_TUBULACAO.some((x) => x.id === arg) ? arg : TIPO_PADRAO));
  const [pergunta, setPergunta] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [faixaMin, setFaixaMin] = useState(0);
  const [faixaMax, setFaixaMax] = useState(0);
  const tipo = tipoDoProjeto(p, tipoId);
  const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
  if (!tipo) return <Dialog id="pecas-do-tipo" title={t('m31_titulo')} onClose={fechar} footer={<Rodape onFechar={fechar} />}><Aviso nivel="erro">{t('m31_sem_tipo')}</Aviso></Dialog>;

  const colunas = colunasDoTipo(tipo);
  const trocarCelula = (coluna: ColunaDaTabela, funcao: (typeof FUNCOES_DA_TABELA)[number], familia: string): void => {
    editor.store.exec(comandoDaCelula(p, tipoId, coluna, funcao, familia));
    setAviso(null);
    setPergunta(true);
  };
  const reaplicar = (): void => {
    const r = reaplicarNaRede(editor.store, tipoId);
    setPergunta(false);
    setAviso(r.ok ? t('m31_reaplicado', { n: r.trocas }) : r.motivo || t('m31_reaplicar_recusado'));
  };
  const motivoFaixa = faixaMin > 0 || faixaMax > 0 ? motivoFaixaInvalida(tipo.faixas ?? [], faixaMin, faixaMax) : null;
  const adicionar = (): void => {
    const c = comandoAdicionarFaixa(p, tipoId, faixaMin, faixaMax);
    if (c) editor.store.exec(c);
  };
  const campo = (c: CampoDoTipo): ReactElement => {
    const v = valorDoCampo(p, tipo, c);
    const editado = campoEditado(p, tipoId, c);
    const rotulo = `${t(ROTULO_CAMPO[c])} (${t('m31_conferir')})`;
    const voltar = editado ? <Botao variante="small" onClick={() => editor.store.exec(comandoDoCampo(p, tipoId, c, undefined))}>{t('m31_voltar_padrao')}</Botao> : null;
    let controle: ReactElement;
    if (c === 'emendaDeBarra' || c === 'alinhamentoExcentrica') {
      const opcoes = c === 'emendaDeBarra'
        ? [{ valor: '', rotulo: t('m31_emenda_padrao') }, { valor: 'bolsa_direta', rotulo: t('m31_emenda_bolsa') }, { valor: 'luva', rotulo: t('m31_emenda_luva') }, { valor: 'uniao', rotulo: t('m31_emenda_uniao') }]
        : [{ valor: 'fundo', rotulo: t('m31_alinha_fundo') }, { valor: 'topo', rotulo: t('m31_alinha_topo') }];
      controle = <Lista value={String(v ?? '')} opcoes={opcoes} ariaLabel={rotulo} onChange={(x) => editor.store.exec(comandoDoCampo(p, tipoId, c, x === '' ? undefined : x))} />;
    } else {
      const sufixo = c === 'declividadePadrao' ? '%' : 'mm';
      controle = <CampoNumero value={typeof v === 'number' ? v : 0} decimals={c === 'declividadePadrao' ? 2 : 0} suffix={sufixo} min={c === 'declividadePadrao' ? undefined : 0} onCommit={(x) => editor.store.exec(comandoDoCampo(p, tipoId, c, x))} />;
    }
    return (
      <div key={c} className="pdt-campo-linha" data-campo={c}>
        <span>{rotulo}</span>
        {controle}
        {voltar}
      </div>
    );
  };

  return (
    <Dialog
      id="pecas-do-tipo"
      title={t('m31_titulo')}
      sub={t('m31_sub')}
      size="G"
      onClose={fechar}
      footer={<Rodape esquerda={<Botao disabled={!tipoEditado(p, tipoId)} onClick={() => { editor.store.exec(comandoRestaurarTipo(tipoId)); setPergunta(false); }}>{t('m31_restaurar')}</Botao>} extras={<Botao onClick={reaplicar}>{t('m31_reaplicar')}</Botao>} onFechar={fechar} />}
    >
      <Aviso nivel="aviso">{t('m31_aviso')}</Aviso>
      <Lista value={tipoId} ariaLabel={t('m31_tipo')} opcoes={TIPOS_TUBULACAO.filter((x) => x.dominio !== 'eletroduto').map((x) => ({ valor: x.id, rotulo: x.rotulo }))} onChange={(x) => { setTipoId(x); setPergunta(false); setAviso(null); }} />
      {pergunta ? (
        <div className="pdt-pergunta" data-pergunta="reaplicar">
          <span>{t('m31_pergunta')}</span>
          <Botao variante="primary" onClick={reaplicar}>{t('m31_sim')}</Botao>
          <Botao onClick={() => setPergunta(false)}>{t('m31_nao')}</Botao>
        </div>
      ) : null}
      {aviso !== null ? <Dica>{aviso}</Dica> : null}
      <div className="pdt-rolagem">
        <table className="pdt-tab" data-tabela="pecas-do-tipo">
          <thead>
            <tr>
              <th>{t('m31_funcao')}</th>
              {colunas.map((c) => (
                <th key={c.faixa ?? 'padrao'}>
                  <span className="pdt-cab">
                    {c.faixa === null ? t('m31_col_padrao') : t('m31_col_faixa', { min: c.dnMin ?? 0, max: c.dnMax ?? 0 })}
                    {c.faixa !== null ? <Botao variante="small" onClick={() => { const r = comandoRemoverFaixa(p, tipoId, c.faixa ?? 0); if (r) editor.store.exec(r); }}>{t('m31_remover_faixa')}</Botao> : null}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FUNCOES_DA_TABELA.map((f) => {
              const opcoes = opcoesDaFuncao(p, tipo, f);
              return (
                <tr key={f} data-funcao={f}>
                  <th>{t(ROTULO_FUNCAO[f] ?? 'm31_fn_tubo')}</th>
                  {colunas.map((c) => {
                    const atual = idDaCelula(tipo, c, f);
                    const lista = [{ valor: '', rotulo: t('m31_nenhuma') }, ...opcoes.map((o) => ({ valor: o.id, rotulo: o.nome }))];
                    return (
                      <td key={c.faixa ?? 'padrao'} className="pdt-celula">
                        <Lista value={atual} opcoes={lista} ariaLabel={`${t(ROTULO_FUNCAO[f] ?? 'm31_fn_tubo')}`} onChange={(x) => trocarCelula(c, f, x)} />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Secao titulo={t('m31_faixas')}>
        <div className="pdt-faixa-nova">
          <span>{t('m31_dn_de')}</span>
          <CampoNumero value={faixaMin} decimals={0} min={0} suffix="mm" onCommit={setFaixaMin} />
          <span>{t('m31_dn_ate')}</span>
          <CampoNumero value={faixaMax} decimals={0} min={0} suffix="mm" onCommit={setFaixaMax} />
          <Botao disabled={motivoFaixa !== null || faixaMin <= 0} onClick={adicionar}>{t('m31_adicionar_faixa')}</Botao>
        </div>
        {motivoFaixa !== null ? <Aviso nivel="erro">{t(MOTIVO_FAIXA[motivoFaixa] ?? 'm31_faixa_dn_invalido')}</Aviso> : null}
      </Secao>
      <Secao titulo={t('m31_campos')}>
        <div className="pdt-campos">{camposDoTipo(tipo).map(campo)}</div>
      </Secao>
    </Dialog>
  );
}
