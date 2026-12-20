import {
  agruparPrimitivos, alinharPrimitivos, centroDosPrimitivos, copiarPrimitivos, desagruparPrimitivos, distribuirPrimitivos,
  ESPESSURA_PADRAO_SIMBOLO_MM, espelharPrimitivos, estilizarPrimitivos, excluirPrimitivos, LIMITE_TRACO_PAPEL_MM,
  moverPrimitivos, reordenarPrimitivos, rotacionarPrimitivos, type DesenhoSimbolo, type PrimitivoDesenhoSimbolo,
} from '@hestia/model';
import { useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Alternar, Botao, CampoNumero, Lista } from '../../kit/index.ts';
import { OPCOES_COR, ROTULO_COR } from './editorSimboloApoio.ts';

/*
 * Ações sobre a seleção do editor: mover, copiar, rotacionar, espelhar, alinhar, distribuir, agrupar, ordem de camada,
 * estilo (espessura em mm de papel, cor da paleta, tracejado) e excluir. Cada botão grava um passo.
 */

export interface EditorSimboloAcoesProps {
  desenho: DesenhoSimbolo;
  indices: number[];
  desabilitado?: boolean;
  aoAplicar: (novo: DesenhoSimbolo) => void;
  aoSelecionar: (indices: number[]) => void;
}

const ALINHAMENTOS = ['esquerda', 'centro', 'direita', 'base', 'meio', 'topo'] as const;
const ROTULO_ALINHAMENTO = {
  esquerda: 'es_alinhar_esquerda', centro: 'es_alinhar_centro', direita: 'es_alinhar_direita',
  base: 'es_alinhar_base', meio: 'es_alinhar_meio', topo: 'es_alinhar_topo',
} as const;

function Num({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: number; onChange: (v: number) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="ed-campo">
      <span className="ed-rotulo">{rotulo}</span>
      <CampoNumero value={valor} decimals={3} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

export function EditorSimboloAcoes({ desenho, indices, desabilitado, aoAplicar, aoSelecionar }: EditorSimboloAcoesProps): ReactElement {
  const { t } = useT();
  const [dx, setDx] = useState(1);
  const [dy, setDy] = useState(0);
  const [angulo, setAngulo] = useState(90);
  const [alinhamento, setAlinhamento] = useState<(typeof ALINHAMENTOS)[number]>('esquerda');
  const vazio = indices.length === 0;
  const bloqueado = desabilitado || vazio;
  const primeiro: PrimitivoDesenhoSimbolo | undefined = desenho.primitivos[indices[0] ?? -1];

  const fazer = (novo: DesenhoSimbolo): void => {
    if (novo !== desenho) aoAplicar(novo);
  };

  const copiar = (): void => {
    const antes = desenho.primitivos.length;
    const novo = copiarPrimitivos(desenho, indices, dx, dy);
    if (novo === desenho) return;
    aoAplicar(novo);
    const novos: number[] = [];
    for (let i = antes; i < novo.primitivos.length; i++) novos.push(i);
    aoSelecionar(novos);
  };

  const espelhar = (eixo: 'x' | 'y'): void => {
    const c = centroDosPrimitivos(desenho.primitivos, indices);
    fazer(espelharPrimitivos(desenho, indices, eixo, eixo === 'x' ? c[0] : c[1]));
  };

  return (
    <div className="ed-acoes">
      <div className="ed-subtitulo">{t('es_acoes')} · {t('es_selecionados', { n: indices.length })}</div>
      <div className="ed-grade">
        <Num rotulo={t('es_mover_x')} valor={dx} desabilitado={bloqueado} onChange={setDx} />
        <Num rotulo={t('es_mover_y')} valor={dy} desabilitado={bloqueado} onChange={setDy} />
      </div>
      <div className="ed-botoes">
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(moverPrimitivos(desenho, indices, dx, dy))}>{t('es_mover')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={copiar}>{t('es_copiar')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(excluirPrimitivos(desenho, indices))}>{t('es_excluir_selecao')}</Botao>
      </div>
      <div className="ed-grade">
        <Num rotulo={t('es_angulo')} valor={angulo} desabilitado={bloqueado} onChange={setAngulo} />
      </div>
      <div className="ed-botoes">
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(rotacionarPrimitivos(desenho, indices, angulo))}>{t('es_rotacionar')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={() => espelhar('x')}>{t('es_espelhar_x')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={() => espelhar('y')}>{t('es_espelhar_y')}</Botao>
      </div>
      <div className="ed-linha">
        <span className="ed-rotulo">{t('es_alinhar')}</span>
        <Lista
          value={alinhamento}
          disabled={bloqueado}
          opcoes={ALINHAMENTOS.map((a) => ({ valor: a, rotulo: t(ROTULO_ALINHAMENTO[a]) }))}
          onChange={(v) => setAlinhamento(v as (typeof ALINHAMENTOS)[number])}
          ariaLabel={t('es_alinhar')}
        />
        <Botao variante="small" disabled={bloqueado || indices.length < 2} onClick={() => fazer(alinharPrimitivos(desenho, indices, alinhamento))}>{t('es_alinhar')}</Botao>
      </div>
      <div className="ed-botoes">
        <Botao variante="small" disabled={bloqueado || indices.length < 3} onClick={() => fazer(distribuirPrimitivos(desenho, indices, 'x'))}>{t('es_distribuir_x')}</Botao>
        <Botao variante="small" disabled={bloqueado || indices.length < 3} onClick={() => fazer(distribuirPrimitivos(desenho, indices, 'y'))}>{t('es_distribuir_y')}</Botao>
        <Botao variante="small" disabled={bloqueado || indices.length < 2} onClick={() => fazer(agruparPrimitivos(desenho, indices))}>{t('es_agrupar')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(desagruparPrimitivos(desenho, indices))}>{t('es_desagrupar')}</Botao>
      </div>
      <div className="ed-botoes">
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(reordenarPrimitivos(desenho, indices, 'frente'))}>{t('es_camada_frente')}</Botao>
        <Botao variante="small" disabled={bloqueado} onClick={() => fazer(reordenarPrimitivos(desenho, indices, 'tras'))}>{t('es_camada_tras')}</Botao>
      </div>
      {primeiro && (
        <>
          <div className="ed-grade">
            <Num
              rotulo={t('es_espessura')}
              valor={primeiro.traco ?? ESPESSURA_PADRAO_SIMBOLO_MM}
              desabilitado={bloqueado}
              onChange={(v) => fazer(estilizarPrimitivos(desenho, indices, { traco: Math.min(LIMITE_TRACO_PAPEL_MM, Math.max(0.05, v)) }))}
            />
            <div className="ed-campo">
              <span className="ed-rotulo">{t('es_cor')}</span>
              <Lista
                value={primeiro.cor ?? 'tinta'}
                disabled={bloqueado}
                opcoes={OPCOES_COR.map((o) => ({ valor: o.valor, rotulo: t(o.chave) }))}
                onChange={(v) => fazer(estilizarPrimitivos(desenho, indices, { cor: v as NonNullable<PrimitivoDesenhoSimbolo['cor']> }))}
                ariaLabel={t('es_cor')}
              />
            </div>
          </div>
          <div className="ed-linha">
            <Alternar checked={primeiro.tracejado === true} disabled={bloqueado}
              onChange={(v) => fazer(estilizarPrimitivos(desenho, indices, { tracejado: v ? true : undefined }))}>
              {t('es_tracejado')}
            </Alternar>
            <span className="ed-dica">{t('es_cor')}: {t(ROTULO_COR[primeiro.cor ?? 'tinta'])}</span>
          </div>
        </>
      )}
    </div>
  );
}
