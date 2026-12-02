import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type ReactNode } from 'react';
import { coreRange, functionLabels, FUNCTION_LABEL, layerPriority, type Layer, type LayerFunction, type Material } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Lista, vars } from '../kit/index.ts';
import { NumField } from '../fields.tsx';
import { Icon } from '../Icon.tsx';
import { LayerAdvanced } from '../dialogs/LayerAdvanced.tsx';
import { aplicarPredefinicao } from '../dialogs/terminoForm.ts';
import {
  camadaAlterada,
  COLUNAS_CAMADAS,
  editarCamada,
  indiceAlvoArrasto,
  inserirCamadaNova,
  larguraMinFuncao,
  modoTabelaCamadas,
  moverCamada,
  removerCamada,
  reordenarCamada,
  trocarCamada,
  type TipoCamadas,
} from './camadasOps.ts';
import { useLargura } from './useLargura.ts';
import './camadas.css';

const FUNCTIONS = Object.keys(FUNCTION_LABEL) as LayerFunction[];

export interface TabelaCamadasProps {
  /** Tipo de elemento: decide as colunas (ver `COLUNAS_CAMADAS`). */
  tipo: TipoCamadas;
  layers: readonly Layer[];
  materials: Readonly<Record<string, Pick<Material, 'name' | 'color'>>>;
  /** Recebe a lista inteira de camadas depois de qualquer edição, movimento, remoção ou inserção. */
  onChange: (next: Layer[]) => void;
  /** Abre o navegador de materiais para a camada `i`. */
  onPickMaterial: (i: number) => void;
  /** Prefixo dos ids de cada linha (`wt-layer` gera `wt-layer-2-more` e `wt-layer-2-adv`). */
  idPrefix: string;
  /** Legenda da face acima da primeira camada e abaixo da última (ex.: Exterior / Interior). */
  faceTopo: string;
  faceFundo: string;
  /** Texto do botão "Adicionar camada" (omitido: o botão não aparece, quem usa chama `inserirCamadaNova`). */
  rotuloAdicionar?: string;
  /** Entre a tabela e o botão de adicionar (total de espessura, dicas). */
  children?: ReactNode;
}

/**
 * Tabela de camadas dos tipos de parede, piso, laje, telhado e forro. Uma só peça para os cinco: função, material,
 * espessura (e "envolve" nas paredes), subir/descer/remover, linha avançada e reordenação por arrasto pela alça ou
 * pelas setas do teclado. A grade é feita de colunas com largura própria (nada fica por cima de nada) e, em contêiner
 * estreito, cada camada vira um cartão com os rótulos das colunas.
 */
export function TabelaCamadas({ tipo, layers, materials, onChange, onPickMaterial, idPrefix, faceTopo, faceFundo, rotuloAdicionar, children }: TabelaCamadasProps): ReactElement {
  const { t, lang } = useT();
  const fnLabels = functionLabels(lang);
  const cols = COLUNAS_CAMADAS[tipo];
  const core = cols.nucleo ? coreRange({ layers }) : null;
  const raiz = useRef<HTMLDivElement>(null);
  const modo = modoTabelaCamadas(useLargura(raiz), cols.envolve);
  const [adv, setAdv] = useState<number | null>(null);
  const [arrasto, setArrasto] = useState<{ de: number; para: number } | null>(null);
  const [aviso, setAviso] = useState('');

  // Depois de mover pelo teclado a alça muda de linha: devolve o foco a ela quando a nova ordem já está na tela.
  const focarAlca = (i: number): void => {
    requestAnimationFrame(() => raiz.current?.querySelector<HTMLElement>(`[data-alca="${i}"]`)?.focus());
  };

  const aplicar = (next: Layer[] | null, fechaAvancado = true): boolean => {
    if (!next) return false;
    onChange(next);
    if (fechaAvancado) setAdv(null);
    return true;
  };
  const anunciar = (de: number, para: number): void => setAviso(t('dlt_a11y_layer_moved', { n: de + 1, pos: para + 1, total: layers.length }));

  const teclaAlca = (e: KeyboardEvent<HTMLButtonElement>, i: number): void => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (d === 0) return;
    e.preventDefault();
    if (aplicar(moverCamada(layers, i, d))) {
      anunciar(i, i + d);
      focarAlca(i + d);
    }
  };

  const linhas = (): HTMLElement[] => [...(raiz.current?.querySelectorAll<HTMLElement>('[data-camada-item]') ?? [])];
  const iniciarArrasto = (e: ReactPointerEvent<HTMLButtonElement>, i: number): void => {
    if (e.button !== 0 || layers.length < 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setArrasto({ de: i, para: i });
  };
  const moverArrasto = (e: ReactPointerEvent<HTMLButtonElement>): void => {
    if (!arrasto) return;
    const para = indiceAlvoArrasto(linhas().map((l) => l.getBoundingClientRect().bottom), e.clientY);
    if (para !== arrasto.para) setArrasto({ ...arrasto, para });
  };
  const soltarArrasto = (): void => {
    const a = arrasto;
    setArrasto(null);
    if (a && aplicar(reordenarCamada(layers, a.de, a.para))) anunciar(a.de, a.para);
  };

  const rotuloEsp = t('dlt_col_thickness_cm');
  const rotuloEnv = t('dlt_col_wraps');
  return (
    <div ref={raiz} className={`camadas${cols.envolve ? ' com-envolve' : ''}`} style={vars({ '--cam-fn-min': larguraMinFuncao(Object.values(fnLabels), cols.prioridade) })} data-modo={modo} data-arrastando={arrasto ? '' : undefined}>
      <div className="camadas-tabela" role="table" aria-label={t('dlt_a11y_layers_table')}>
        <div className="camadas-cab" role="row">
          <span role="columnheader" className="camadas-c-alca" />
          <span role="columnheader" className="camadas-c-n">#</span>
          <span role="columnheader">{t('dlt_col_function')}</span>
          <span role="columnheader">{t('dlt_col_material')}</span>
          <span role="columnheader">{rotuloEsp}</span>
          {cols.envolve && <span role="columnheader" title={t('dlt_tt_wraps')}>{rotuloEnv}</span>}
          <span role="columnheader" className="camadas-c-acoes" />
        </div>
        <div className="camadas-face" role="row"><span role="cell">{faceTopo}</span></div>
        {layers.map((l, i) => {
          const m = materials[l.materialId];
          const alterada = camadaAlterada(l, tipo);
          const noNucleo = core !== null && i >= core.first && i <= core.last;
          const alvo = arrasto && arrasto.de !== i && arrasto.para === i ? (arrasto.para > arrasto.de ? ' alvo-abaixo' : ' alvo-acima') : '';
          return (
            <div key={i} role="rowgroup" data-camada-item className={`camadas-item${noNucleo ? ' core' : ''}${arrasto?.de === i ? ' arrastando' : ''}${alvo}`}>
              <div className="camadas-linha" role="row">
                <span role="cell" className="camadas-c-alca">
                  <button
                    type="button"
                    className="ibtn camadas-alca"
                    data-alca={i}
                    aria-label={t('dlt_a11y_drag_layer', { n: i + 1 })}
                    title={t('dlt_tt_drag_layer')}
                    disabled={layers.length < 2}
                    onPointerDown={(e) => iniciarArrasto(e, i)}
                    onPointerMove={moverArrasto}
                    onPointerUp={soltarArrasto}
                    onPointerCancel={() => setArrasto(null)}
                    onKeyDown={(e) => teclaAlca(e, i)}
                  >
                    <svg width="10" height="14" viewBox="0 0 10 14" aria-hidden="true" focusable="false">
                      {[2, 7, 12].flatMap((y) => [2, 8].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.2" fill="currentColor" />))}
                    </svg>
                  </button>
                </span>
                <span role="cell" className="camadas-c-n mono">{i + 1}</span>
                <span role="cell" className="camadas-c-fn">
                  <span className="fn-cell">
                    <Lista
                      ajustar
                      ariaLabel={t('dlt_a11y_layer_function', { n: i + 1 })}
                      value={l.function}
                      opcoes={FUNCTIONS.map((f) => ({ valor: f, rotulo: fnLabels[f] }))}
                      onChange={(v) => aplicar(editarCamada(layers, i, { function: v as LayerFunction }), false)}
                    />
                    {cols.prioridade && <span className="pbadge" title={t('dlt_tt_join_priority')}>P{layerPriority(l)}</span>}
                  </span>
                </span>
                <span role="cell" className="camadas-c-mat">
                  <button type="button" className="btn small camadas-mat" onClick={() => onPickMaterial(i)} title={t('dlt_tt_pick_material')}>
                    <span className="swatch" style={vars({ '--cor': m?.color })} />
                    <span className="camadas-mat-nome">{m?.name ?? '—'}</span>
                  </button>
                </span>
                <span role="cell" className="camadas-c-esp">
                  <span className="camadas-rot" aria-hidden="true">{rotuloEsp}</span>
                  <NumField value={l.thickness} quantity="smallLength" min={cols.espessuraMin(l.function)} onCommit={(v) => aplicar(editarCamada(layers, i, { thickness: v }), false)} />
                </span>
                {cols.envolve && (
                  <span role="cell" className="camadas-c-env">
                    <span className="camadas-rot" aria-hidden="true" title={t('dlt_tt_wraps')}>{rotuloEnv}</span>
                    <Alternar ariaLabel={t('dlt_a11y_layer_wraps', { n: i + 1 })} checked={l.wraps} onChange={(v) => aplicar(editarCamada(layers, i, { wraps: v }), false)} />
                  </span>
                )}
                <span role="cell" className="camadas-c-acoes">
                  <span className="iconrow">
                    <button type="button" id={`${idPrefix}-${i}-more`} className={`ibtn more${adv === i ? ' open' : ''}${alterada ? ' changed' : ''}`} aria-expanded={adv === i} aria-controls={adv === i ? `${idPrefix}-${i}-adv` : undefined} aria-label={t('dlt_a11y_layer_options', { n: i + 1 })} title={alterada ? t('dlt_btn_more_changed') : t('dlt_btn_more')} onClick={() => setAdv(adv === i ? null : i)}><Icon name="chevron" size={14} /></button>
                    <button type="button" className="ibtn" onClick={() => aplicar(moverCamada(layers, i, -1))} aria-label={t('dlt_a11y_move_up')} disabled={i === 0}><Icon name="up" size={14} /></button>
                    <button type="button" className="ibtn" onClick={() => aplicar(moverCamada(layers, i, 1))} aria-label={t('dlt_a11y_move_down')} disabled={i === layers.length - 1}><Icon name="down" size={14} /></button>
                    <button type="button" className="ibtn" onClick={() => aplicar(removerCamada(layers, i))} aria-label={t('dlt_a11y_remove_layer')} disabled={layers.length <= 1}><Icon name="close" size={14} /></button>
                  </span>
                </span>
              </div>
              {adv === i && (
                <div id={`${idPrefix}-${i}-adv`} className="camadas-adv" role="row">
                  <div role="cell">
                    <LayerAdvanced
                      id={`${idPrefix}-${i}`}
                      layer={l}
                      onChange={(next) => aplicar(trocarCamada(layers, i, next), false)}
                      termino={cols.termino}
                      onPreset={cols.termino ? (pid) => aplicar(aplicarPredefinicao(pid, layers), false) : undefined}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
        <div className="camadas-face" role="row"><span role="cell">{faceFundo}</span></div>
      </div>
      {children}
      {rotuloAdicionar && (
        <button type="button" className="btn small" onClick={() => aplicar(inserirCamadaNova(tipo, layers, Object.keys(materials)))}>{rotuloAdicionar}</button>
      )}
      <span className="camadas-oculto" role="status" aria-live="polite">{aviso}</span>
    </div>
  );
}
