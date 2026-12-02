import type { QuadroDeCargas } from '@hestia/engine';
import type { ReactElement } from 'react';
import {
  CABECALHO_QUADRO_DE_CARGAS,
  descricaoDoCircuito,
  resumoDoQuadroDeCargas,
  textoAlertas,
  textoComprimentoDoCircuito,
} from './quadroDeCargasTexto.ts';
import { numeroMep } from '../orcamentoMep.ts';
import './circuitos.css';

/*
 * Tabela do diálogo "Quadro de cargas" (ficha F9): só apresentação. Uma linha por circuito do quadro escolhido, com o rodapé de
 * totais e posições. Mesmas linhas que o CSV. Texto fixo em português.
 */
export function QuadroDeCargasView({ quadro }: { quadro: QuadroDeCargas }): ReactElement {
  return (
    <div data-quadro-de-cargas={quadro.quadroId ?? 'sem-quadro'}>
      {quadro.linhas.length === 0 ? (
        <p className="circ-vazio">Nenhum circuito neste quadro.</p>
      ) : (
        <div className="circ-quant-wrap">
          <table className="circ-quant">
            <thead>
              <tr>
                {CABECALHO_QUADRO_DE_CARGAS.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {quadro.linhas.map((l) => (
                <tr key={l.circuitoId} data-circuito={l.nome}>
                  <td>{l.nome}</td>
                  <td>{descricaoDoCircuito(l)}</td>
                  <td>{l.tensao}</td>
                  <td>{l.pontos.tomadas}</td>
                  <td>{l.pontos.interruptores}</td>
                  <td>{l.pontos.luminarias}</td>
                  <td>{l.pontos.outros}</td>
                  <td>{`${numeroMep(l.potenciaVA, 0)} VA`}</td>
                  <td>{textoComprimentoDoCircuito(l)}</td>
                  <td>
                    <span className="circ-cor" style={{ display: 'inline-block', width: 12, height: 12, background: l.cor, borderRadius: 2, marginRight: 6, verticalAlign: 'middle' }} aria-hidden="true" />
                    {l.cor}
                  </td>
                  <td>{textoAlertas(l)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dl className="circ-resumo" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 20px', marginTop: 12 }}>
        {resumoDoQuadroDeCargas(quadro).map(([rotulo, valor]) => (
          <div key={rotulo}>
            <dt style={{ display: 'inline', opacity: 0.7 }}>{rotulo}: </dt>
            <dd style={{ display: 'inline', margin: 0, fontWeight: 600 }}>{valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
