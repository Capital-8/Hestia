import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, Lista } from '../kit/index.ts';
import { limitarPosicao, type LimitesPorEixo, type Vista3D } from './familia3d.ts';
import type { Corte, EixoCorte } from './familiaStore.ts';

/*
 * Barra discreta sobre o canvas da vista 3D. Só apresenta os controles e avisa o wrapper; o visualizador e o estado
 * ficam com `Familia3D`/store. Os sliders de explodir e opacidade seguem os valores do editor.
 */

export interface Familia3DControlesProps {
  aoVista: (nome: Vista3D) => void;
  explodir: number;
  aoExplodir: (valor: number) => void;
  opacidade: number;
  aoOpacidade: (valor: number) => void;
  corte: Corte;
  aoCorte: (patch: Partial<Corte>) => void;
  limites: LimitesPorEixo;
  /** Raio-X: frentes translúcidas para ver o interior. */
  raioX: boolean;
  aoRaioX: (ativo: boolean) => void;
  /** Peça isolada no 3D (`null` = nenhuma). */
  isolar: string | null;
  sel: string | null;
  aoIsolar: (id: string | null) => void;
}

const VISTAS: ReadonlyArray<readonly [Vista3D, string]> = [
  ['iso', 'Iso'],
  ['frente', 'Frente'],
  ['lateral', 'Lateral'],
  ['planta', 'Planta'],
];

const EIXOS: ReadonlyArray<readonly [EixoCorte, string]> = [['x', 'X'], ['y', 'Y'], ['z', 'Z']];

export function Familia3DControles({
  aoVista,
  explodir,
  aoExplodir,
  opacidade,
  aoOpacidade,
  corte,
  aoCorte,
  limites,
  raioX,
  aoRaioX,
  isolar,
  sel,
  aoIsolar,
}: Familia3DControlesProps): ReactElement {
  const { t } = useT();
  const faixa = limites[corte.eixo];
  const minimo = faixa?.min ?? 0;
  const maximo = faixa?.max ?? 1;
  const passo = maximo > minimo ? (maximo - minimo) / 100 : 0.01;
  const posicao = limitarPosicao(corte.posicao, faixa);
  const trocarEixo = (eixo: EixoCorte): void => {
    aoCorte({ eixo, posicao: limitarPosicao(corte.posicao, limites[eixo]) });
  };
  return (
    <div className="fam3d-controles" role="toolbar" aria-label={t('fam_ui_3d_controles')}>
      <div className="fam3d-grupo" role="group" aria-label={t('fam_ui_3d_vistas')}>
        {VISTAS.map(([nome, rotulo]) => (
          <button key={nome} type="button" onClick={() => aoVista(nome)} title={t('fam_ui_3d_vista', { nome: rotulo })}>
            {rotulo}
          </button>
        ))}
      </div>
      <label className="fam3d-campo">
        {t('fam_ui_3d_explodir')}
        <input type="range" aria-label={t('fam_ui_3d_explodir_aria')} min={0} max={1} step={0.05} value={explodir} onChange={(e) => aoExplodir(Number(e.target.value))} />
      </label>
      <label className="fam3d-campo">
        {t('fam_ui_3d_opacidade')}
        <input type="range" aria-label={t('fam_ui_3d_opacidade_aria')} min={0.1} max={1} step={0.05} value={opacidade} onChange={(e) => aoOpacidade(Number(e.target.value))} />
      </label>
      <div className="fam3d-campo">
        <Alternar checked={corte.ativo} onChange={(v) => aoCorte({ ativo: v })}>{t('fam_ui_3d_corte')}</Alternar>
      </div>
      <label className="fam3d-campo">
        {t('fam_ui_3d_eixo')}
        <Lista ariaLabel={t('fam_ui_3d_eixo_aria')} value={corte.eixo} opcoes={EIXOS.map(([eixo, rotulo]) => ({ valor: eixo, rotulo }))} onChange={(v) => trocarEixo(v as EixoCorte)} />
      </label>
      <label className="fam3d-campo">
        {t('fam_ui_3d_posicao')}
        <input
          type="range"
          aria-label={t('fam_ui_3d_posicao_aria')}
          min={minimo}
          max={maximo}
          step={passo}
          value={posicao}
          disabled={!corte.ativo}
          onChange={(e) => aoCorte({ posicao: Number(e.target.value) })}
        />
      </label>
      <div className="fam3d-campo" title={t('famf_raio_x_dica')}>
        <Alternar checked={raioX} onChange={aoRaioX}>{t('famf_raio_x')}</Alternar>
      </div>
      <Botao
        variante="small"
        ligado={isolar !== null}
        disabled={sel === null && isolar === null}
        title={t('famf_isolar_dica')}
        onClick={() => aoIsolar(isolar !== null ? null : sel)}
      >
        {t('famf_isolar')}
      </Botao>
    </div>
  );
}
