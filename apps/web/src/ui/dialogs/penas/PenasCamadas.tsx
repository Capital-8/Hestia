import { useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { PEN_LAYERED, functionLabels, type LayerFunction, type PenKey, type PenLayered, type PenTable, type PenTablePresetId } from '@hestia/model';
import { editor, useProject } from '../../../editor/controller.ts';
import { fmtNum, useT } from '../../../editor/i18n.ts';
import { setPenValues } from '../../../editor/penTableActions.ts';
import { categoryLabel } from '../../graphicsLabels.ts';
import { Botao, Dica, Lista } from '../../kit/index.ts';
import { PenasCorte } from './PenasCorte.tsx';
import {
  COLUNAS, GRADE_INICIAL, LINHAS, PENAS_RAPIDAS, chaveDa, funcoesUsadas, lerValor, linhasEscolhidas, segue, teclar, tipoInicial, tiposDoElemento, usa,
  valoresDoComeco, valoresNaGrade, type EstadoGrade, type TipoEmCamadas,
} from './penasGrade.ts';

const COMECOS: ReadonlyArray<{ id: PenTablePresetId; rotulo: 'pen_set_light' | 'pen_set_standard' | 'pen_set_heavy' }> = [
  { id: 'light', rotulo: 'pen_set_light' }, { id: 'standard', rotulo: 'pen_set_standard' }, { id: 'heavy', rotulo: 'pen_set_heavy' },
];

/**
 * Aba "Camadas por função": a coluna "Todos" preenche parede, piso, laje, telhado e forro de uma vez; cada elemento só guarda o
 * que for diferente. Grade de teclado (1 a 6, valor digitado, Enter, Tab, Delete) ligada ao corte do tipo escolhido.
 */
export function PenasCamadas({ tabela, ativa, escala, onError }: { tabela: PenTable; ativa: boolean; escala: number; onError: (e: string | null) => void }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const [s, setS] = useState<EstadoGrade>(GRADE_INICIAL);
  const [escolhido, setEscolhido] = useState<Partial<Record<PenLayered, string>>>({});
  const grade = useRef<HTMLTableElement>(null);
  const usadas = useMemo(() => funcoesUsadas(p), [p]);
  const tipos = useMemo(() => {
    const out: Partial<Record<PenLayered, TipoEmCamadas>> = {};
    for (const e of PEN_LAYERED) {
      const tipo = tiposDoElemento(p, e).find((x) => x.id === escolhido[e]) ?? tipoInicial(p, e);
      if (tipo) out[e] = tipo;
    }
    return out;
  }, [p, escolhido]);
  const funcoes = functionLabels(lang);
  const nomeLinha = (i: number): string => (LINHAS[i] === 'all.cut' ? t('pen_cam_outline') : funcoes[LINHAS[i]!.slice(10) as LayerFunction]);
  const nomeColuna = (i: number): string => (COLUNAS[i] === 'all' ? t('pen_cam_all') : categoryLabel(COLUNAS[i] as PenLayered, lang));
  const escolhidas = new Set(linhasEscolhidas(s, usadas));
  const mmAtual = tabela.rows[chaveDa(s.col, s.linha)].mm;

  const gravar = (v: ReadonlyMap<PenKey, number> | undefined): void => { if (ativa && v && v.size > 0) onError(setPenValues(editor.store, v).error); };
  /** O que estava sendo digitado vale antes de sair da célula. */
  const confirmar = (): void => { const v = lerValor(s.texto); if (v !== null) gravar(valoresNaGrade(tabela, s, usadas, v)); };
  const escolher = (col: number, linha: number, estender: boolean): void => {
    if (!usa(usadas, col, linha)) return;
    confirmar();
    setS(estender && col === s.col ? { ...s, ate: linha, texto: '' } : { col, linha, ate: linha, texto: '' });
    grade.current?.focus();
  };
  const escolherColuna = (col: number): void => escolher(col, Math.max(0, LINHAS.findIndex((_, i) => usa(usadas, col, i))), false);
  const aoTeclar = (e: KeyboardEvent<HTMLTableElement>): void => {
    if (!ativa) return;
    const r = teclar(tabela, s, usadas, e);
    if (!r) return;
    e.preventDefault();
    e.stopPropagation();
    gravar(r.gravar);
    setS(r.estado);
  };
  const elemento = COLUNAS[s.col]!;
  const doElemento = elemento === 'all' ? [] : tiposDoElemento(p, elemento);
  return (
    <div className="pen-aba">
      <div className="pen-barra">
        <strong>{t('pen_cam_pen')}</strong>
        {PENAS_RAPIDAS.map((mm, i) => (
          <button
            key={mm}
            type="button"
            disabled={!ativa}
            className={Math.abs(mm - mmAtual) < 0.0005 ? 'pen-rapida on' : 'pen-rapida'}
            aria-label={`${fmtNum(mm, 2, lang)} mm`}
            onClick={() => { gravar(valoresNaGrade(tabela, s, usadas, mm)); setS({ ...s, texto: '' }); grade.current?.focus(); }}
          >
            <svg viewBox="0 0 74 14" width="74" height="14" aria-hidden="true"><path d="M4 7H70" className="pen-traco" strokeWidth={mm * 13} /></svg>
            {fmtNum(mm, 2, lang)} <small>{i + 1}</small>
          </button>
        ))}
        <span className="km-soft" data-pen-alvo="">{t('pen_cam_applies')} <b>{nomeColuna(s.col)} · {escolhidas.size > 1 ? t('pen_cam_n_rows', { n: String(escolhidas.size) }) : nomeLinha(s.linha)}</b></span>
        <span className="pen-comeco">
          {t('pen_cam_start')}
          {COMECOS.map((c) => <Botao key={c.id} disabled={!ativa} onClick={() => gravar(valoresDoComeco(tabela, c.id))}>{t(c.rotulo)}</Botao>)}
        </span>
      </div>
      <div className="pen-duas">
        <div className="pen-lado">
          <table ref={grade} className="layers pen-grade" role="grid" tabIndex={0} data-autofocus="" data-digitando={s.texto === '' ? undefined : ''} aria-label={t('pen_tab_layers')} onKeyDown={aoTeclar} onBlur={() => { confirmar(); if (s.texto !== '') setS({ ...s, texto: '' }); }}>
            <thead>
              <tr>
                <th>{t('pen_cam_function')}</th>
                {COLUNAS.map((c, i) => <th key={c} className={i === s.col ? 'on' : undefined} onMouseDown={(e) => { e.preventDefault(); escolherColuna(i); }}>{nomeColuna(i)}</th>)}
              </tr>
            </thead>
            <tbody>
              {LINHAS.map((all, l) => (
                <tr key={all} className={all === 'all.cut' ? 'pen-contorno' : undefined}>
                  <th scope="row"><i className={`pen-amostra pen-f-${all === 'all.cut' ? 'contorno' : all.slice(10)}`} />{nomeLinha(l)}</th>
                  {COLUNAS.map((c, i) => {
                    if (!usa(usadas, i, l)) return <td key={c} className={i === s.col ? 'col' : undefined}><span className="pen-cel nao" title={t('pen_cam_unused')}>–</span></td>;
                    const sel = i === s.col && escolhidas.has(l);
                    const k = chaveDa(i, l);
                    const classe = ['pen-cel', i === 0 ? 'todos' : segue(tabela, i, l) ? 'segue' : 'propria', sel ? 'escolhida' : ''].join(' ');
                    return (
                      <td key={c} className={i === s.col ? 'col' : undefined} role="gridcell" aria-selected={sel}>
                        <span className={classe} data-pen={k} onMouseDown={(e) => { e.preventDefault(); escolher(i, l, e.shiftKey); }}>
                          {sel && s.texto !== '' ? `${s.texto}|` : fmtNum(tabela.rows[k].mm, 2, lang)}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <Dica>{t('pen_cam_legend')}</Dica>
          <Dica>{t('pen_cam_keys')}</Dica>
          {tabela.mode === 'byScale' ? <Dica>{t('pen_mode_hint')}</Dica> : null}
        </div>
        <div className="pen-lado">
          {elemento !== 'all' && doElemento.length > 0 ? (
            <Lista
              ariaLabel={t('pen_cam_type')}
              value={tipos[elemento]?.id ?? ''}
              onChange={(id) => setEscolhido({ ...escolhido, [elemento]: id })}
              opcoes={doElemento.map((x) => ({ valor: x.id, rotulo: x.name }))}
            />
          ) : null}
          <PenasCorte tabela={tabela} escala={escala} col={s.col} escolhidas={escolhidas} tipos={tipos} materiais={p.materials} texto={s.texto} onEscolher={escolher} />
          <Dica>{t('pen_cam_drawing')}</Dica>
        </div>
      </div>
    </div>
  );
}
