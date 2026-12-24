import { useMemo, useState, type ReactElement } from 'react';
import {
  APARELHOS_HIDRAULICOS,
  LIMITES_UD_ESGOTO,
  NOTAS_HIDRAULICAS,
  chaveDoAparelho,
  chavesDaTabelaHidraulica,
  dimensionamentoHidraulicoDoProjeto,
  notaHidraulicaDe,
  pesoDe,
  unidadeDescargaDe,
  valorHidraulico,
  type DominioHidraulico,
  type LinhaDimensionamentoHidraulico,
} from '@hestia/engine';
import { aplicarBitolasHidraulicas } from '@hestia/tools';
import type { Command, Project } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT, type Dict, type Lang } from '../../editor/i18n.ts';
import { inserirTabelaDimensionamentoHidraulico } from '../../editor/sheetInsert.ts';
import { Aviso, Botao, CampoNumero, Dica, Secao, Vazio } from '../kit/index.ts';
import './dimensionamentoHidraulico.css';

/*
 * Painel do dimensionamento hidráulico simplificado (frente c-dimens): resultado por trecho, tabela editável de unidades de
 * descarga e pesos do projeto, "Aplicar bitola" (uma transação), inserção da tabela na prancha e o aviso fixo de conferência
 * do responsável técnico. UI só com o kit.
 */

const CHAVE_APARELHO: Record<string, keyof Dict> = {
  vaso: 'cdim_ap_vaso',
  lavatorio: 'cdim_ap_lavatorio',
  pia: 'cdim_ap_pia',
  tanque: 'cdim_ap_tanque',
  maquina: 'cdim_ap_maquina',
  chuveiro: 'cdim_ap_chuveiro',
  torneira: 'cdim_ap_torneira',
  ralo: 'cdim_ap_ralo',
  mictorio: 'cdim_ap_mictorio',
  bide: 'cdim_ap_bide',
};

const CHAVE_NOTA: Record<string, keyof Dict> = {
  'hidro.esgoto.vazaoPorUd': 'cdim_nota_vazao_por_ud',
  'hidro.esgoto.dnMinimo': 'cdim_nota_dn_min_esgoto',
  'hidro.agua.coeficienteVazao': 'cdim_nota_coeficiente',
  'hidro.agua.velocidadeMax': 'cdim_nota_velocidade',
  'hidro.agua.dnMinimo': 'cdim_nota_dn_min_agua',
};

const rotuloAparelho = (id: string, t: ReturnType<typeof useT>['t']): string => t(CHAVE_APARELHO[id] ?? 'cdim_ap_outro');

const dom = (d: DominioHidraulico, t: ReturnType<typeof useT>['t']): string =>
  d === 'esgoto' ? t('cdim_dom_esgoto') : d === 'agua_fria' ? t('cdim_dom_agua_fria') : t('cdim_dom_agua_quente');

/** Número com uma casa no idioma ativo (vazão, velocidade, comprimento). */
// units-ok: formata o número no idioma ativo do painel; a unidade vai no cabeçalho da tabela.
const numero = (v: number, lang: Lang, casas = 2): string => new Intl.NumberFormat(lang, { maximumFractionDigits: casas, minimumFractionDigits: casas }).format(v);

/** Texto do status de uma linha do resultado. */
function textoStatus(l: LinhaDimensionamentoHidraulico, t: ReturnType<typeof useT>['t']): string {
  if (l.status === 'dn_menor') return t('cdim_status_menor');
  if (l.status === 'velocidade') return t('cdim_status_velocidade');
  if (l.status === 'sem_dn') return t('cdim_status_sem_dn');
  return t('cdim_status_ok');
}

/** Linhas de aparelho e de notas gerais para a tabela editável. */
interface LinhaTabela {
  chave: string;
  rotulo: string;
  padrao: number;
  valor: number;
  casas: number;
  unidade: string;
}

function linhasDaTabela(p: Project, t: ReturnType<typeof useT>['t']): LinhaTabela[] {
  const linhas: LinhaTabela[] = [];
  for (const a of APARELHOS_HIDRAULICOS) {
    linhas.push({ chave: chaveDoAparelho(a.id, 'ud'), rotulo: rotuloAparelho(a.id, t), padrao: a.unidadeDescarga, valor: unidadeDescargaDe(p, a.id), casas: 0, unidade: t('cdim_unidade_ud') });
    linhas.push({ chave: chaveDoAparelho(a.id, 'peso'), rotulo: rotuloAparelho(a.id, t), padrao: a.peso, valor: pesoDe(p, a.id), casas: 2, unidade: t('cdim_unidade_peso') });
  }
  for (const n of NOTAS_HIDRAULICAS) {
    linhas.push({ chave: n.chave, rotulo: t(CHAVE_NOTA[n.chave] ?? 'cdim_col_nota'), padrao: n.padrao, valor: notaHidraulicaDe(p, n.chave), casas: 2, unidade: n.unidade });
  }
  for (const l of LIMITES_UD_ESGOTO) {
    linhas.push({ chave: l.chave, rotulo: t('cdim_limite_ud_dn', { dn: l.dn }), padrao: l.udMax, valor: valorHidraulico(p, l.chave, l.udMax), casas: 0, unidade: t('cdim_unidade_ud') });
  }
  return linhas;
}

function Ambiente() {
  return {
    project: () => editor.store.project,
    exec: (c: Command) => editor.store.exec(c),
    transaction: (rotulo: string, fn: () => void) => editor.store.transaction(rotulo, fn),
  };
}

export function DimensionamentoHidraulico(): ReactElement {
  const { t, lang } = useT();
  const project = useProject();
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  const resultado = useMemo(() => dimensionamentoHidraulicoDoProjeto(project), [project]);
  const tabela = useMemo(() => linhasDaTabela(project, t), [project, t]);

  const editar = (linha: LinhaTabela, valor: number): void => {
    editor.store.transaction(t('cdim_undo_tabela'), () => {
      if (Math.abs(valor - linha.padrao) <= 1e-9) editor.store.exec({ type: 'resetNotaProjeto', chave: linha.chave });
      else editor.store.exec({ type: 'setNotaProjeto', chave: linha.chave, valor });
    });
    setErro('');
  };

  const restaurar = (): void => {
    const chaves = Object.keys(project.notasProjeto ?? {}).filter((k) => chavesDaTabelaHidraulica().includes(k));
    if (chaves.length === 0) {
      setMensagem(t('cdim_nada_restaurar'));
      return;
    }
    editor.store.transaction(t('cdim_undo_restaurar'), () => {
      for (const chave of chaves) editor.store.exec({ type: 'resetNotaProjeto', chave });
    });
    setMensagem(t('cdim_restaurado'));
  };

  const aplicar = (): void => {
    const r = aplicarBitolasHidraulicas(Ambiente());
    setErro(r.recusas.length === 0 ? '' : `${t('cdim_erro_aplicar')} ${r.recusas[0] ?? ''}`.trim());
    setMensagem(r.alterados === 0 ? t('cdim_status_nada') : t('cdim_status_aplicado', { n: r.alterados }));
  };

  const inserir = (): void => {
    try {
      inserirTabelaDimensionamentoHidraulico(editor.store);
      setMensagem(t('cdim_tabela_inserida'));
      setErro('');
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <>
      <Aviso nivel="aviso">{t('cdim_aviso')}</Aviso>
      <div className="cdim-acoes">
        <Botao variante="primary" disabled={resultado.subdimensionados === 0} onClick={aplicar}>{t('cdim_btn_aplicar')}</Botao>
        <Botao disabled={resultado.linhas.length === 0} onClick={inserir}>{t('cdim_btn_inserir')}</Botao>
        <Dica>{t('cdim_inserir_dica')}</Dica>
      </div>
      {erro !== '' ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {mensagem !== '' ? <p className="cdim-status" role="status">{mensagem}</p> : null}

      <Secao titulo={t('cdim_sec_resultado', { n: resultado.linhas.length, s: resultado.subdimensionados })} estadoId="cdim.resultado">
        {resultado.linhas.length === 0 ? <Vazio>{t('cdim_vazio')}</Vazio> : (
          <div className="cdim-wrap">
            <table className="cdim-tab" data-dimensionamento="hidraulico">
              <thead>
                <tr>
                  <th>{t('cdim_col_trecho')}</th>
                  <th>{t('cdim_col_sistema')}</th>
                  <th className="num">{t('cdim_col_comp')}</th>
                  <th className="num">{t('cdim_col_carga')}</th>
                  <th className="num">{t('cdim_col_vazao')}</th>
                  <th className="num">{t('cdim_col_vel')}</th>
                  <th className="num">{t('cdim_col_dncalc')}</th>
                  <th className="num">{t('cdim_col_dnatual')}</th>
                  <th className="num">{t('cdim_col_decl')}</th>
                  <th>{t('cdim_col_status')}</th>
                </tr>
              </thead>
              <tbody>
                {resultado.linhas.map((l) => (
                  <tr key={l.tuboId} data-tubo={l.tuboId} className={l.subdimensionado ? 'cdim-menor' : undefined}>
                    <td title={String(l.numero)}>{l.numero}</td>
                    <td>{dom(l.dominio, t)}</td>
                    <td className="num">{numero(l.comprimentoM, lang)}</td>
                    <td className="num">{l.dominio === 'esgoto' ? String(Math.round(l.acumulado)) : numero(l.acumulado, lang, 1)}</td>
                    <td className="num">{numero(l.vazaoLps, lang)}</td>
                    <td className="num">{numero(l.velocidadeMs, lang)}</td>
                    <td className="num">{l.dnCalculado === null ? '—' : l.dnCalculado}</td>
                    <td className={`num${l.subdimensionado ? ' cdim-alerta' : ''}`}>{l.dnAtual === null ? '—' : l.dnAtual}</td>
                    <td className="num">
                      {l.declividadeAtual === null ? '—' : `${numero(l.declividadeAtual, lang)}%`}
                      {l.declividadeSugerida === null ? '' : ` / ${numero(l.declividadeSugerida, lang)}%`}
                    </td>
                    <td>{textoStatus(l, t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Secao>

      <Secao titulo={t('cdim_sec_aparelhos')} estadoId="cdim.aparelhos">
        <Dica>{t('cdim_aparelhos_dica')}</Dica>
        <div className="cdim-wrap">
          <table className="cdim-tab" data-tabela-hidraulica="aparelhos">
            <thead>
              <tr>
                <th>{t('cdim_col_aparelho')}</th>
                <th className="num">{t('cdim_col_ud')}</th>
                <th className="num">{t('cdim_col_peso')}</th>
              </tr>
            </thead>
            <tbody>
              {APARELHOS_HIDRAULICOS.map((a) => {
                const ud = tabela.find((l) => l.chave === chaveDoAparelho(a.id, 'ud')) as LinhaTabela;
                const peso = tabela.find((l) => l.chave === chaveDoAparelho(a.id, 'peso')) as LinhaTabela;
                return (
                  <tr key={a.id} data-aparelho={a.id}>
                    <td>{rotuloAparelho(a.id, t)}</td>
                    <td className="num"><CampoNumero value={ud.valor} decimals={0} min={0} suffix={t('cdim_unidade_ud')} onCommit={(v) => editar(ud, v)} /></td>
                    <td className="num"><CampoNumero value={peso.valor} decimals={2} min={0} suffix={t('cdim_unidade_peso')} onCommit={(v) => editar(peso, v)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Secao>

      <Secao titulo={t('cdim_sec_notas')} estadoId="cdim.notas">
        <div className="cdim-wrap">
          <table className="cdim-tab" data-tabela-hidraulica="notas">
            <thead>
              <tr>
                <th>{t('cdim_col_nota')}</th>
                <th className="num">{t('cdim_col_valor')}</th>
                <th className="num">{t('cdim_col_padrao')}</th>
              </tr>
            </thead>
            <tbody>
              {tabela.filter((l) => !APARELHOS_HIDRAULICOS.some((a) => l.chave === chaveDoAparelho(a.id, 'ud') || l.chave === chaveDoAparelho(a.id, 'peso'))).map((l) => (
                <tr key={l.chave} data-nota={l.chave}>
                  <td>{l.rotulo}</td>
                  <td className="num"><CampoNumero value={l.valor} decimals={l.casas} min={0} suffix={l.unidade} onCommit={(v) => editar(l, v)} /></td>
                  <td className="num">{`${numero(l.padrao, lang, l.casas)} ${l.unidade}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cdim-acoes">
          <Botao onClick={restaurar}>{t('cdim_btn_restaurar')}</Botao>
        </div>
      </Secao>
    </>
  );
}
