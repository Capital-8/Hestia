import type { Parametro } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, CampoNumero, Dica, LinhaCampo, Lista } from '../kit/index.ts';
import { agruparParametros, controlesDeFlex, lerEntrada, rotuloDoValor, valorEfetivo, type TipoControle } from './acoes.ts';
import { parametrosDaPrevia } from './familiaPrevia.ts';
import { useFamilia } from './familiaStore.ts';

/** Prévia gerada dos parâmetros da família: cada mudança vai para `valores` (fora do histórico, não salva) e reavalia a resolução. L, A e P não entram: são editados em Medidas finais. */

const MEDIDAS = ['L', 'A', 'P'] as const;

function ControleFlex({ param, controle }: { param: Parametro; controle: TipoControle }): ReactElement {
  const { t } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const tipoId = useFamilia((s) => s.tipoId);
  const valores = useFamilia((s) => s.valores);
  const setValor = useFamilia((s) => s.setValor);
  const limparValor = useFamilia((s) => s.limparValor);
  const valor = valorEfetivo(familia, tipoId, valores, param);
  const id = `fx-${param.id}`;
  const entrada = (texto: string): void => {
    const v = lerEntrada(param, texto);
    if (v !== null) setValor(param.id, v);
  };
  const botao = <button className="fam-reset" title={t('fam_ui_reset_titulo')} aria-label={t('fam_ui_limpar', { nome: param.nome })} onClick={() => limparValor(param.id)}>↺</button>;

  if (controle === 'slider') {
    return (
      <div className="fam-ctl-reset">
        <div className="fam-slider"><label htmlFor={id}>{param.nome}</label>
          <input id={id} type="range" min={param.min} max={param.max} step={param.passo ?? 1} value={Number(valor)} onChange={(e) => setValor(param.id, Number(e.target.value))} />
          <output>{String(valor)}</output>
        </div>
        {botao}
      </div>
    );
  }
  if (controle === 'select') {
    return (
      <div className="fam-ctl-reset">
        <LinhaCampo id={id} rotulo={param.nome}>
          {(lid) => (
            <Lista id={lid} value={String(valor)} opcoes={(param.opcoes ?? []).map((o) => ({ valor: String(o.valor), rotulo: rotuloDoValor(param, o.valor) }))} onChange={(v) => entrada(v)} />
          )}
        </LinhaCampo>
        {botao}
      </div>
    );
  }
  if (controle === 'check') {
    return (
      <div className="fam-ctl-reset">
        <LinhaCampo id={id} rotulo={param.nome}>
          {() => <Alternar id={id} checked={Boolean(valor)} onChange={(v) => setValor(param.id, v)} />}
        </LinhaCampo>
        {botao}
      </div>
    );
  }
  if (controle === 'numero') {
    return (
      <div className="fam-ctl-reset">
        <LinhaCampo id={id} rotulo={param.nome}>
          {(lid, desc) => (
            <CampoNumero id={lid} describedBy={desc} decimals={param.tipo === 'inteiro' ? 0 : 2} min={param.min} max={param.max} strictRange value={Number(valor)} onCommit={(n) => entrada(String(n))} />
          )}
        </LinhaCampo>
        {botao}
      </div>
    );
  }
  return (
    <div className="fam-ctl-reset">
      <div className="fam-row"><label htmlFor={id}>{param.nome}</label>
        <input id={id} className="fam-f" value={String(valor)} onChange={(e) => entrada(e.target.value)} />
      </div>
      {botao}
    </div>
  );
}

export function Flexionar(): ReactElement | null {
  const familia = useFamilia((s) => s.historico.atual);
  const editaveis = new Set(parametrosDaPrevia(familia));
  const controles = controlesDeFlex(familia).filter((c) => editaveis.has(c.param.id));
  if (controles.length === 0) return null;
  const grupos = agruparParametros(controles.map((c) => c.param));
  const porId = new Map(controles.map((c) => [c.param.id, c.controle]));
  const medidas = MEDIDAS.map((id) => familia.parametros.find((p) => p.id === id)).filter((p): p is Parametro => p !== undefined);
  return (
    <div className="fam-grp"><div className="fam-gh">Prévia</div>
      <Dica>Valores de teste: não vão para o projeto</Dica>
      {medidas.length > 0 && (
        <div>
          <div className="fam-gh">Dimensões</div>
          {medidas.map((p) => (
            <div key={p.id} className="fam-ctl-reset">
              <div className="fam-row"><span>{p.nome} (mm)</span><output>{String(p.padrao)}</output></div>
              <Dica>edite em Medidas finais</Dica>
            </div>
          ))}
        </div>
      )}
      {grupos.map((g) => (
        <div key={g.grupo}>
          <div className="fam-gh">{g.grupo}</div>
          {g.params.map((p) => <ControleFlex key={p.id} param={p} controle={porId.get(p.id)!} />)}
        </div>
      ))}
      <Dica>Cada movimento reavalia as fórmulas e valida: peça fora da caixa, dimensão ≤ 0, atravessamento.</Dica>
    </div>
  );
}
