import { avisoFaixaMedida, usarPreviaComoPadrao, type Parametro } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { agruparParametros, controlesDeFlex, lerEntrada, rotuloDoValor, valorEfetivo, type TipoControle } from './acoes.ts';
import { useFamilia } from './familiaStore.ts';

/** Prévia gerada dos parâmetros da família: cada mudança vai para `valores` (fora do histórico, não salva) e reavalia a resolução. */

const MEDIDAS = ['L', 'A', 'P'] as const;
const ehMedida = (id: string): id is (typeof MEDIDAS)[number] => (MEDIDAS as readonly string[]).includes(id);

function ControleFlex({ param, controle }: { param: Parametro; controle: TipoControle }): ReactElement {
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
  const num = typeof valor === 'number' ? valor : Number(valor);
  const aviso = ehMedida(param.id) ? avisoFaixaMedida(familia, param.id, num) : null;
  const marca = aviso === null ? undefined : { borderColor: 'var(--danger, #d33)' };
  const textoAviso = aviso === null ? null : <div className="fam-aviso-erro" role="alert">{aviso}</div>;
  const botao = <button className="fam-reset" title="Voltar ao valor do tipo (limpa o ajuste)" aria-label={`Limpar ${param.nome}`} onClick={() => limparValor(param.id)}>↺</button>;

  if (controle === 'slider') {
    return (
      <div className="fam-ctl">
        <div className="fam-slider"><label htmlFor={id}>{param.nome}</label>
          <input id={id} type="range" min={param.min} max={param.max} step={param.passo ?? 1} value={Number(valor)} onChange={(e) => setValor(param.id, Number(e.target.value))} />
          <output style={marca}>{String(valor)}</output>
        </div>
        {botao}
        {textoAviso}
      </div>
    );
  }
  if (controle === 'select') {
    return (
      <div className="fam-ctl">
        <div className="fam-row"><label htmlFor={id}>{param.nome}</label>
          <select id={id} className="fam-f" value={String(valor)} onChange={(e) => entrada(e.target.value)}>
            {(param.opcoes ?? []).map((o) => <option key={String(o.valor)} value={String(o.valor)}>{rotuloDoValor(param, o.valor)}</option>)}
          </select>
        </div>
        {botao}
      </div>
    );
  }
  if (controle === 'check') {
    return (
      <div className="fam-ctl">
        <div className="fam-row"><label htmlFor={id}>{param.nome}</label>
          <input id={id} type="checkbox" checked={Boolean(valor)} onChange={(e) => setValor(param.id, e.target.checked)} />
        </div>
        {botao}
      </div>
    );
  }
  if (controle === 'numero') {
    return (
      <div className="fam-ctl">
        <div className="fam-row"><label htmlFor={id}>{param.nome}</label>
          <input id={id} className="fam-f" type="number" min={param.min} max={param.max} step={param.passo ?? (param.tipo === 'inteiro' ? 1 : 'any')} value={Number(valor)} style={marca} onChange={(e) => entrada(e.target.value)} />
        </div>
        {botao}
        {textoAviso}
      </div>
    );
  }
  return (
    <div className="fam-ctl">
      <div className="fam-row"><label htmlFor={id}>{param.nome}</label>
        <input id={id} className="fam-f" value={String(valor)} onChange={(e) => entrada(e.target.value)} />
      </div>
      {botao}
    </div>
  );
}

export function Flexionar(): ReactElement {
  const familia = useFamilia((s) => s.historico.atual);
  const valores = useFamilia((s) => s.valores);
  const executar = useFamilia((s) => s.executar);
  const limparValor = useFamilia((s) => s.limparValor);
  const [erro, setErro] = useState<string | null>(null);
  const difere = MEDIDAS.some((id) => {
    const v = valores[id];
    const p = familia.parametros.find((x) => x.id === id);
    return typeof v === 'number' && p !== undefined && v !== p.padrao;
  });
  const usar = (): void => {
    const motivo = executar('Medidas finais', (f) => usarPreviaComoPadrao(f, valores));
    setErro(motivo);
    if (motivo === null) for (const id of MEDIDAS) limparValor(id);
  };
  const controles = controlesDeFlex(familia);
  const grupos = agruparParametros(controles.map((c) => c.param));
  const porId = new Map(controles.map((c) => [c.param.id, c.controle]));
  return (
    <div className="fam-grp"><div className="fam-gh">Prévia (não salva)</div>
      <div className="fam-hint">Valores de teste: não vão para o projeto</div>
      {grupos.length === 0
        ? <div className="fam-hint">Esta família não tem parâmetros livres para flexionar.</div>
        : grupos.map((g) => (
          <div key={g.grupo}>
            <div className="fam-gh">{g.grupo}</div>
            {g.params.map((p) => <ControleFlex key={p.id} param={p} controle={porId.get(p.id)!} />)}
          </div>
        ))}
      <button type="button" className="fam-bt" disabled={!difere} onClick={usar}>Usar estas medidas como padrão</button>
      {erro !== null && <div className="fam-aviso-erro" role="alert">{erro}</div>}
      <div className="fam-hint">Cada movimento reavalia as fórmulas e valida: peça fora da caixa, dimensão ≤ 0, atravessamento.</div>
    </div>
  );
}
