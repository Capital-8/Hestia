import { useState, type ReactElement } from 'react';
import { LotTool } from '@hestia/tools';
import { TOLERANCIA_FECHAMENTO } from '@hestia/engine';
import { formatQuantity, isLot, unitsOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { fmtNum, useT } from '../../editor/i18n.ts';
import { Alternar, Aviso, Botao, CampoNumero, Dica, LinhaCampo, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { avaliarRumos, aplicarRumos, formRumosVazio, norteEmGraus, type FormRumos, type LinhaRumoForm } from './loteRumosForm.ts';
import { escolherPontoNaPlanta, fecharLoteRumos, useEstadoLoteRumos, voltarDaEscolha } from './loteRumosAberto.ts';

/**
 * Diálogo "Por tabela…" das linhas de propriedade (painel Lote da aba Massa e terreno): linhas de azimute (graus) e distância, ponto inicial
 * (clique na planta ou coordenada digitada), erro de fechamento ao vivo e a regra de aceite de A.4 regra 19. A lógica está em `loteRumosForm.ts`.
 */
export function LoteRumosDialog(): ReactElement | null {
  return useEstadoLoteRumos() === 'fechado' ? null : <LoteRumosCorpo />;
}

function LoteRumosCorpo(): ReactElement | null {
  const { t, lang } = useT();
  // O projeto lido direto do editor (o diálogo é modal: não precisa reagir a mudanças; assim também renderiza nos testes).
  const p = editor.project;
  const escondido = useEstadoLoteRumos() === 'escolhendo';
  const [f, setF] = useState<FormRumos>(formRumosVazio);
  const [erro, setErro] = useState<string | null>(null);
  const a = avaliarRumos(f, p, lang);
  const u = unitsOf(p);
  const mude = (patch: Partial<FormRumos>): void => {
    setF((x) => ({ ...x, ...patch }));
    setErro(null);
  };
  const linha = (i: number, patch: Partial<LinhaRumoForm>): void => mude({ linhas: f.linhas.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  const escolher = (): void => {
    editor.setTool('lot');
    const ativa = editor.activeTool;
    if (!(ativa instanceof LotTool)) return;
    escolherPontoNaPlanta();
    ativa.escolherPonto((q) => {
      mude({ inicio: { x: q.x, y: q.y } });
      voltarDaEscolha();
    }, voltarDaEscolha);
  };
  const criar = (): void => {
    const n = Object.values(p.elements).filter(isLot).length + 1;
    const r = aplicarRumos(editor.store, f, useUi.getState().levelId, `${t('ui_lt_rumos_nome')} ${n}`, t('ui_lt_rumos_rotulo_undo'), lang);
    if ('problema' in r) {
      setErro(r.problema);
      return;
    }
    fecharLoteRumos();
    useUi.setState({ selection: [r.id], status: { key: 'ui_lt_rumos_status' } });
  };
  if (escondido) return null;
  const problema = a.problema ?? erro;
  const tol = formatQuantity(u, 'length', TOLERANCIA_FECHAMENTO);
  return (
    <Dialog
      title={t('ui_lt_rumos_titulo')}
      sub={t('ui_lt_rumos_sub')}
      size="mid"
      onClose={fecharLoteRumos}
      onSubmit={criar}
      footer={<Rodape onCancelar={fecharLoteRumos} onOk={criar} okDesabilitado={a.problema !== null} rotuloOk={t('ui_lt_rumos_criar')} />}
    >
      <LinhaCampo rotulo={t('ui_lt_rumos_inicio')} id="rumo-x">
        <span className="dlg-row">
          <label htmlFor="rumo-x">X</label>
          <CampoNumero id="rumo-x" quantity="length" value={f.inicio.x} onCommit={(v) => mude({ inicio: { ...f.inicio, x: v } })} />
          <label htmlFor="rumo-y">Y</label>
          <CampoNumero id="rumo-y" quantity="length" value={f.inicio.y} onCommit={(v) => mude({ inicio: { ...f.inicio, y: v } })} />
        </span>
      </LinhaCampo>
      <div className="dlg-mb">
        <Botao variante="small" onClick={escolher}>{t('ui_lt_rumos_escolher')}</Botao>
      </div>
      <table className="dlg-table dlg-mb-sm">
        <thead>
          <tr>
            <th>{t('ui_lt_rumos_col_lado')}</th>
            <th>{t('ui_lt_rumos_col_azimute')}</th>
            <th>{t('ui_lt_rumos_col_distancia')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {f.linhas.map((l, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td><CampoNumero id={`rumo-az-${i}`} suffix="°" decimals={4} value={l.azimute} onCommit={(v) => linha(i, { azimute: v })} /></td>
              <td><CampoNumero id={`rumo-d-${i}`} quantity="length" value={l.distancia} onCommit={(v) => linha(i, { distancia: v })} /></td>
              <td>
                <Botao variante="small" aria-label={t('ui_lt_rumos_remover', { n: i + 1 })} disabled={f.linhas.length <= 1} onClick={() => mude({ linhas: f.linhas.filter((_, k) => k !== i) })}>×</Botao>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Botao variante="small" onClick={() => mude({ linhas: [...f.linhas, { azimute: 0, distancia: 0 }] })}>{t('ui_lt_rumos_add')}</Botao>
      <p className="dlg-mt dlg-mb-sm dlg-muted">{t('ui_lt_rumos_norte', { graus: `${fmtNum(norteEmGraus(p), 4, lang)}°` })}</p>
      <p className="dlg-mt-sm" aria-live="polite"><strong>{t('ui_lt_rumos_fechamento', { erro: formatQuantity(u, 'length', a.erroFechamento) })}</strong></p>
      <Alternar id="rumo-fechar" checked={f.fecharNoPrimeiro} onChange={(v) => mude({ fecharNoPrimeiro: v })}>
        {t('ui_lt_rumos_fechar_primeiro')}
      </Alternar>
      <Dica>{t('ui_lt_rumos_fechar_ajuda', { max: tol })}</Dica>
      {problema ? <Aviso nivel="erro">{problema}</Aviso> : null}
    </Dialog>
  );
}
