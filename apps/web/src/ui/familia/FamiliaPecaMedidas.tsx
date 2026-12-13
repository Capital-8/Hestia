import type { PecaResolvida } from '@hestia/engine';
import { ajusteDaPeca, estadoCadeadoDaPeca, eixosAjustados, eixosFixados, type Familia, type Peca } from '@hestia/model';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useT, type Dict } from '../../editor/i18n.ts';
import { Icon } from '../Icon.tsx';
import {
  NOME_DO_EIXO,
  eixoDaEspessura,
  faixaDaPeca,
  interpretarMedidaDigitada,
  pecaPodeSerArrastada,
  type EixoPeca3,
} from './pecaArrasto.ts';
import { gravarCadeadoDaPeca, gravarFixarMedida, gravarMedidaDaPeca, gravarSoltarAjuste } from './pecaArrastoGravar.ts';

/*
 * Medidas da peça em mm (sem fórmulas): largura, profundidade e altura (ou espessura no eixo da chapa). Digitar grava a
 * medida como AJUSTE relativo ao módulo (a peça continua acompanhando o tamanho dele); "Fixar medida" grava o valor absoluto.
 */

const CHAVE_DO_EIXO: Record<'largura' | 'profundidade' | 'altura', keyof Dict> = {
  largura: 'famf_largura',
  profundidade: 'famf_profundidade',
  altura: 'famf_altura',
};

/** Rótulo do eixo para a peça: o eixo da espessura (o menor lado) vira "Espessura". */
export function chaveDoEixoDaPeca(
  peca: Pick<PecaResolvida, 'eixo'> & Partial<Pick<PecaResolvida, 'extensao'>>,
  eixo: EixoPeca3,
): keyof Dict {
  return eixoDaEspessura(peca) === eixo ? 'famf_espessura' : CHAVE_DO_EIXO[NOME_DO_EIXO[eixo]];
}

function CampoMedidaPeca({ id, rotulo, valorMm, editavel, onConfirmar, cadeado }: {
  id: string; rotulo: string; valorMm: number; editavel: boolean; onConfirmar: (mm: number) => void; cadeado?: ReactNode;
}): ReactElement {
  const arred = Math.round(valorMm * 10) / 10;
  const [texto, setTexto] = useState(String(arred));
  useEffect(() => setTexto(String(arred)), [arred]);
  const confirmar = (): void => {
    const n = interpretarMedidaDigitada(texto, arred);
    if (n !== null && n !== arred) onConfirmar(n);
    else setTexto(String(arred));
  };
  return (
    <div className="fam-row">
      <label htmlFor={id}>{rotulo}</label>
      <div className="fam-med-linha">
        <input id={id} className="fam-f mono" value={texto} disabled={!editavel} inputMode="decimal"
          onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
        {cadeado}
      </div>
    </div>
  );
}

/** Texto de um ajuste, ex.: `Largura +50 mm`. */
function textoDoEixo(t: (k: keyof Dict) => string, peca: Pick<PecaResolvida, 'eixo'>, eixo: EixoPeca3, mm: number): string {
  const sinal = mm > 0 ? '+' : '';
  return `${t(chaveDoEixoDaPeca(peca, eixo))} ${sinal}${Math.round(mm * 10) / 10} mm`;
}

export function FamiliaPecaMedidas({ familia, peca, resolvidas }: {
  familia: Familia; peca: Peca; resolvidas: readonly PecaResolvida[];
}): ReactElement | null {
  const { t } = useT();
  const r = resolvidas.find((x) => x.id === peca.id);
  if (r === undefined) return null;
  const todas = resolvidas;
  const arrastavel = pecaPodeSerArrastada(peca.id, todas, familia.caixaria?.pecasDesvinculadas);
  const ajuste = ajusteDaPeca(familia, peca.id);
  const ajustados = eixosAjustados(ajuste);
  const fixados = eixosFixados(ajuste);
  const relativos = ajustados.filter((e) => !fixados.includes(e) && (ajuste?.extensao?.[e] ?? 0) !== 0);
  const ehCaixaria = peca.id.startsWith('cx_') && familia.caixaria !== undefined;
  const nomeDaPeca = (e: EixoPeca3): string => t(chaveDoEixoDaPeca(r, e));
  return (
    <div className="fam-grp">
      <div className="fam-gh">{t('famf_peca_medidas')}</div>
      {([0, 1, 2] as const).map((eixo) => {
        const fixa = estadoCadeadoDaPeca(familia, peca.id, eixo) === 'fixa';
        return (
          <CampoMedidaPeca key={eixo} id={`pm-${peca.id}-${eixo}`} rotulo={nomeDaPeca(eixo)} valorMm={faixaDaPeca(r, eixo).extensaoMm} editavel={arrastavel}
            cadeado={arrastavel ? (
              <button
                type="button"
                className={`fam-cadeado${fixa ? ' on' : ''}`}
                aria-pressed={fixa}
                title={fixa ? t('famf_cadeado_fixa') : t('famf_cadeado_acompanha')}
                aria-label={fixa ? t('famf_cadeado_fixa') : t('famf_cadeado_acompanha')}
                onClick={() => gravarCadeadoDaPeca(r, eixo)}
              >
                <Icon name="lock" size={13} />
              </button>
            ) : undefined}
            onConfirmar={(mm) => gravarMedidaDaPeca(peca.id, eixo, 'max', mm, faixaDaPeca(r, eixo).extensaoMm)} />
        );
      })}
      {arrastavel && <div className="fam-hint">{t('famf_cadeado_dica')}</div>}
      {relativos.length > 0 && (
        <div className="fam-hint">{t('famf_peca_ajustada', { lista: relativos.map((e) => textoDoEixo(t, r, e, ajuste?.extensao?.[e] ?? 0)).join(', ') })}</div>
      )}
      {fixados.length > 0 && (
        <div className="fam-hint">{t('famf_peca_fixa', { lista: fixados.map(nomeDaPeca).join(', ') })}</div>
      )}
      {arrastavel && <div className="fam-hint">{t('famf_peca_dica_arrastar')}</div>}
      {ehCaixaria && !arrastavel && (familia.caixaria?.pecasDesvinculadas?.includes(peca.id) ?? false) && (
        <div className="fam-hint">{t('famf_peca_sem_arraste')}</div>
      )}
      {arrastavel && ajustados.length > 0 && (
        <div className="fam-cx-acoes-lin">
          {relativos.length > 0 && (
            <button type="button" className="fam-bt" title={t('famf_fixar_dica')} onClick={() => gravarFixarMedida(r)}>{t('famf_fixar_medida')}</button>
          )}
          <button type="button" className="fam-bt" onClick={() => gravarSoltarAjuste(peca.id)}>{t('famf_voltar_auto')}</button>
        </div>
      )}
    </div>
  );
}
