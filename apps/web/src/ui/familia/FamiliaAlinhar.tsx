import type { ModoAlinhar, ReferenciaAlinhar } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { alinharAninhadosSelecionados, distribuirAninhadosSelecionados } from './aninhadoAlinhar.ts';
import { useFamilia } from './familiaStore.ts';
import './familiaAninhado.css';

/*
 * Bloco "Alinhar e distribuir" da seção de módulos aninhados (D2b). Aparece com dois ou mais módulos selecionados. A
 * referência Primeiro/Último segue a ordem de seleção (`aninhadosSel`). Sem atalhos de teclado.
 */

const GRUPOS: readonly { eixo: 'X' | 'Y' | 'Z'; itens: readonly { modo: ModoAlinhar; rotulo: string }[] }[] = [
  { eixo: 'X', itens: [{ modo: 'esquerda', rotulo: 'Esquerda' }, { modo: 'centro_x', rotulo: 'Centro' }, { modo: 'direita', rotulo: 'Direita' }] },
  { eixo: 'Y', itens: [{ modo: 'frente', rotulo: 'Frente' }, { modo: 'centro_y', rotulo: 'Centro' }, { modo: 'fundo', rotulo: 'Fundo' }] },
  { eixo: 'Z', itens: [{ modo: 'base', rotulo: 'Base' }, { modo: 'centro_z', rotulo: 'Centro' }, { modo: 'topo', rotulo: 'Topo' }] },
];

const REFERENCIAS: readonly { valor: ReferenciaAlinhar; rotulo: string }[] = [
  { valor: 'conjunto', rotulo: 'Conjunto' },
  { valor: 'primeiro', rotulo: 'Primeiro selecionado' },
  { valor: 'ultimo', rotulo: 'Último selecionado' },
];

/** Recusa guardada junto da seleção que a produziu: some quando a seleção muda (sem efeito colateral). */
interface Recusa {
  chave: string;
  motivo: string;
}

export function FamiliaAlinhar(): ReactElement | null {
  const ids = useFamilia((s) => s.aninhadosSel);
  const [referencia, setReferencia] = useState<ReferenciaAlinhar>('conjunto');
  const [recusa, setRecusa] = useState<Recusa | null>(null);
  if (ids.length < 2) return null;

  const chave = ids.join('|');
  const motivo = recusa !== null && recusa.chave === chave ? recusa.motivo : null;
  const registrar = (resultado: string | null): void => setRecusa(resultado === null ? null : { chave, motivo: resultado });

  return (
    <li className="l2 fam-alinhar">
      <div className="fam-alinhar-titulo">Alinhar e distribuir ({ids.length} módulos)</div>
      {GRUPOS.map((g) => (
        <div key={g.eixo} className="fam-alinhar-linha" role="group" aria-label={`Alinhar no eixo ${g.eixo}`}>
          <span className="fam-alinhar-eixo">{g.eixo}</span>
          {g.itens.map((it) => (
            <button
              key={it.modo}
              type="button"
              className="fam-alinhar-btn"
              title={`Alinhar ${it.rotulo.toLowerCase()} no eixo ${g.eixo}`}
              onClick={() => registrar(alinharAninhadosSelecionados(ids, it.modo, referencia))}
            >
              {it.rotulo}
            </button>
          ))}
        </div>
      ))}
      <label className="fam-alinhar-linha">
        <span className="fam-alinhar-eixo">Ref.</span>
        <select
          className="fam-alinhar-select"
          value={referencia}
          onChange={(e) => setReferencia(e.target.value as ReferenciaAlinhar)}
        >
          {REFERENCIAS.map((r) => <option key={r.valor} value={r.valor}>{r.rotulo}</option>)}
        </select>
      </label>
      <div className="fam-alinhar-linha">
        {(['X', 'Y', 'Z'] as const).map((eixo) => (
          <button
            key={eixo}
            type="button"
            className="fam-alinhar-btn"
            disabled={ids.length < 3}
            title={ids.length < 3 ? 'Distribuir exige três ou mais módulos' : `Distribuir em espaços iguais no eixo ${eixo}`}
            onClick={() => registrar(distribuirAninhadosSelecionados(ids, eixo.toLowerCase() as 'x' | 'y' | 'z', 'espacos_iguais'))}
          >
            Distribuir em {eixo}
          </button>
        ))}
      </div>
      {motivo !== null && <p role="alert" className="fam-alinhar-erro">{motivo}</p>}
    </li>
  );
}
