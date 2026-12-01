import type { ModoAlinhar, ReferenciaAlinhar } from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, Lista, Secao } from '../kit/index.ts';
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
  const { t } = useT();
  const ids = useFamilia((s) => s.aninhadosSel);
  const [referencia, setReferencia] = useState<ReferenciaAlinhar>('conjunto');
  const [recusa, setRecusa] = useState<Recusa | null>(null);
  if (ids.length < 2) return null;

  const chave = ids.join('|');
  const motivo = recusa !== null && recusa.chave === chave ? recusa.motivo : null;
  const registrar = (resultado: string | null): void => setRecusa(resultado === null ? null : { chave, motivo: resultado });

  return (
    <li className="l2 fam-alinhar">
      <Secao titulo={t('fam_ui_alinhar_titulo', { n: ids.length })}>
        {GRUPOS.map((g) => (
          <div key={g.eixo} className="fam-alinhar-linha" role="group" aria-label={t('fam_ui_alinhar_eixo', { eixo: g.eixo })}>
            <span className="fam-alinhar-eixo">{g.eixo}</span>
            {g.itens.map((it) => (
              <Botao
                key={it.modo}
                variante="small"
                title={t('fam_ui_alinhar_eixo', { eixo: g.eixo })}
                onClick={() => registrar(alinharAninhadosSelecionados(ids, it.modo, referencia))}
              >
                {it.rotulo}
              </Botao>
            ))}
          </div>
        ))}
        <label className="fam-alinhar-linha">
          <span className="fam-alinhar-eixo">{t('fam_ui_ref')}</span>
          <Lista
            value={referencia}
            ariaLabel={t('fam_ui_ref')}
            opcoes={REFERENCIAS.map((r) => ({ valor: r.valor, rotulo: r.rotulo }))}
            onChange={(v) => setReferencia(v as ReferenciaAlinhar)}
          />
        </label>
        <div className="fam-alinhar-linha">
          {(['X', 'Y', 'Z'] as const).map((eixo) => (
            <Botao
              key={eixo}
              variante="small"
              disabled={ids.length < 3}
              title={ids.length < 3 ? t('fam_ui_distribuir_min') : t('fam_ui_distribuir_eixo', { eixo })}
              onClick={() => registrar(distribuirAninhadosSelecionados(ids, eixo.toLowerCase() as 'x' | 'y' | 'z', 'espacos_iguais'))}
            >
              {t('fam_ui_distribuir_botao', { eixo })}
            </Botao>
          ))}
        </div>
        {motivo !== null && <Aviso nivel="erro">{motivo}</Aviso>}
      </Secao>
    </li>
  );
}
