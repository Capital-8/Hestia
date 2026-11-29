import {
  definirFrente, definirLinhaExtra, mesclarCelulas, removerFrente, removerLinhaExtra, type Caixaria, type MedidasFrentes,
} from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { executarNaCaixaria } from './frentesEscrita.ts';
import {
  celulasDaArea, erroValorLinha, frenteDoTipo, novoIdLinha, ROTULO_TIPO_FRENTE, rotuloDaArea, type UnidadeTela,
} from './frentesTela.ts';

/* Linhas extras da grade (adicionar e remover) e mesclar células em uma área. Só a leitura e a escrita; sem regras novas. */

function CampoNovaLinha({ id, rotulo, eixo, limite, medidas }: {
  id: string; rotulo: string; eixo: 'x' | 'z'; limite: number; medidas: MedidasFrentes;
}): ReactElement {
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const adicionar = (): void => {
    const valor = texto.trim() === '' ? Number.NaN : Number(texto);
    const motivo = erroValorLinha(valor, limite);
    if (motivo !== null) { setErro(motivo); return; }
    const recusa = executarNaCaixaria('Adicionar linha da grade', (cx) => definirLinhaExtra(cx, {
      id: novoIdLinha(eixo, (cx.frentes?.linhasExtras ?? []).map((l) => l.id)),
      eixo,
      modo: 'fixo_inicio',
      valor,
    }, medidas));
    setErro(recusa);
    if (recusa === null) setTexto('');
  };
  return (
    <>
      <div className="fam-row">
        <label htmlFor={id}>{rotulo}</label>
        <input id={id} type="number" min={0} step={1} className="fam-f mono" value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') adicionar(); }} />
      </div>
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" onClick={adicionar}>Adicionar</button>
      </div>
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Linhas extras: os campos de vertical e horizontal, e a lista das existentes com Remover. */
export function SecaoLinhas({ cx, limiteX, limiteZ, medidas }: {
  cx: Caixaria; limiteX: number; limiteZ: number; medidas: MedidasFrentes;
}): ReactElement {
  const [erro, setErro] = useState<string | null>(null);
  const linhas = cx.frentes?.linhasExtras ?? [];
  const remover = (id: string): void => {
    setErro(executarNaCaixaria('Remover linha da grade', (c) => removerLinhaExtra(c, id, medidas)));
  };
  return (
    <>
      <div className="fam-cx-sub">Linhas da grade</div>
      <div className="fam-hint">Medida a partir da esquerda (vertical) ou de baixo (horizontal), em mm.</div>
      <CampoNovaLinha id="fr-linha-x" rotulo="Nova linha vertical em (mm)" eixo="x" limite={limiteX} medidas={medidas} />
      <CampoNovaLinha id="fr-linha-z" rotulo="Nova linha horizontal em (mm)" eixo="z" limite={limiteZ} medidas={medidas} />
      <div className="fam-hint">
        Com frentes, a linha nova divide a área que a atravessa; as áreas à direita ou acima dela são deslocadas.
        Remover só recusa se as áreas ficarem sobrepostas.
      </div>
      {linhas.length === 0 && <div className="fam-hint">Sem linhas extras.</div>}
      {linhas.map((l) => (
        <div className="fam-row" key={l.id}>
          <label>{l.eixo === 'x' ? `Vertical: ${l.valor} mm` : `Horizontal: ${l.valor} mm`}</label>
          <button type="button" className="fam-bt" onClick={() => remover(l.id)}>Remover</button>
        </div>
      ))}
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}

/** Mesclar: marca as áreas e junta em uma só, com o tipo da primeira marcada. Recusa de forma aparece abaixo. */
export function SecaoMesclar({ unidades, numCol, numLin, onJuntou }: {
  unidades: UnidadeTela[]; numCol: number; numLin: number; onJuntou: (areaId: string) => void;
}): ReactElement {
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const alternar = (id: string, marcado: boolean): void => {
    setMarcadas((atuais) => (marcado ? [...atuais.filter((x) => x !== id), id] : atuais.filter((x) => x !== id)));
  };
  const juntar = (): void => {
    const escolhidas = unidades.filter((u) => marcadas.includes(u.area.id));
    if (escolhidas.length < 2) { setErro('marque pelo menos duas áreas'); return; }
    const area = mesclarCelulas(escolhidas.flatMap((u) => celulasDaArea(u.area)));
    if (typeof area === 'string') { setErro(area); return; }
    const tipo = escolhidas[0]?.frente?.tipo ?? 'nenhuma';
    const recusa = executarNaCaixaria('Juntar células', (cx) => {
      for (const u of escolhidas) {
        if (u.frente === undefined) continue;
        const motivo = removerFrente(cx, u.frente.id);
        if (motivo !== null) return motivo;
      }
      return definirFrente(cx, frenteDoTipo(area, tipo), numCol, numLin);
    });
    setErro(recusa);
    if (recusa === null) {
      setMarcadas([]);
      onJuntou(area.id);
    }
  };
  return (
    <>
      <div className="fam-cx-sub">Mesclar células</div>
      <div className="fam-cx-checks">
        {unidades.map((u) => (
          <label key={u.area.id} className="fam-cx-check">
            <input type="checkbox" checked={marcadas.includes(u.area.id)}
              onChange={(e) => alternar(u.area.id, e.target.checked)} />
            <span>{rotuloDaArea(u.area, numCol, numLin)}{u.frente ? `: ${ROTULO_TIPO_FRENTE[u.frente.tipo]}` : ''}</span>
          </label>
        ))}
      </div>
      <div className="fam-cx-acoes-lin">
        <button type="button" className="fam-bt" disabled={marcadas.length < 2} onClick={juntar}>Juntar</button>
      </div>
      {erro !== null && <div className="fam-msg erro" role="alert">{erro}</div>}
    </>
  );
}
