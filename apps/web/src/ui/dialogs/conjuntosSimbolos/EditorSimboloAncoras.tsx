import { definirAncora, removerAncora, type DesenhoSimbolo, type PontoSimbolo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Botao, CampoNumero } from '../../kit/index.ts';

/*
 * Pontos de ancoragem do símbolo: inserção, ligação de eletroduto/cabo (ponto + direção) e chamada de etiqueta.
 * Os mesmos pontos aparecem na tela; aqui se cria, lê e ajusta numericamente cada um.
 */

function Num({ rotulo, valor, onChange, desabilitado }: { rotulo: string; valor: number; onChange: (v: number) => void; desabilitado?: boolean }): ReactElement {
  return (
    <label className="ed-campo">
      <span className="ed-rotulo">{rotulo}</span>
      <CampoNumero value={valor} decimals={3} onCommit={onChange} disabled={desabilitado} />
    </label>
  );
}

export interface EditorSimboloAncorasProps {
  desenho: DesenhoSimbolo;
  desabilitado?: boolean;
  aoAplicar: (novo: DesenhoSimbolo) => void;
}

export function EditorSimboloAncoras({ desenho, desabilitado, aoAplicar }: EditorSimboloAncorasProps): ReactElement {
  const { t } = useT();
  const a = desenho.ancoras;
  const ponto = (tipo: 'insercao' | 'etiqueta', eixo: 0 | 1, valor: number): void => {
    const atual = desenho.ancoras?.[tipo] ?? [0, 0];
    const novo: PontoSimbolo = eixo === 0 ? [valor, atual[1]] : [atual[0], valor];
    aoAplicar(definirAncora(desenho, tipo, novo));
  };
  const vertice = (eixo: 0 | 1, valor: number): void => {
    const atual = desenho.ancoras?.ligacao ?? { ponto: [0, 0] as PontoSimbolo, direcaoGraus: 0 };
    const novo: PontoSimbolo = eixo === 0 ? [valor, atual.ponto[1]] : [atual.ponto[0], valor];
    aoAplicar(definirAncora(desenho, 'ligacao', novo, atual.direcaoGraus));
  };
  return (
    <div className="ed-ancoras-painel">
      <div className="ed-subtitulo">{t('es_ancoras')}</div>
      <div className="ed-ancora-campos">
        <strong className="ed-rotulo">{t('es_ancora_insercao')}</strong>
        {a?.insercao ? (
          <>
            <Num rotulo={t('es_x')} valor={a.insercao[0]} desabilitado={desabilitado} onChange={(v) => ponto('insercao', 0, v)} />
            <Num rotulo={t('es_y')} valor={a.insercao[1]} desabilitado={desabilitado} onChange={(v) => ponto('insercao', 1, v)} />
            <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(removerAncora(desenho, 'insercao'))}>{t('es_ancora_remover')}</Botao>
          </>
        ) : (
          <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(definirAncora(desenho, 'insercao', [0, 0]))}>{t('es_ferr_ancora_insercao')}</Botao>
        )}
      </div>
      <div className="ed-ancora-campos">
        <strong className="ed-rotulo">{t('es_ancora_ligacao')}</strong>
        {a?.ligacao ? (
          <>
            <Num rotulo={t('es_x')} valor={a.ligacao.ponto[0]} desabilitado={desabilitado} onChange={(v) => vertice(0, v)} />
            <Num rotulo={t('es_y')} valor={a.ligacao.ponto[1]} desabilitado={desabilitado} onChange={(v) => vertice(1, v)} />
            <Num rotulo={t('es_ancora_direcao')} valor={a.ligacao.direcaoGraus} desabilitado={desabilitado}
              onChange={(v) => aoAplicar(definirAncora(desenho, 'ligacao', a.ligacao!.ponto, v))} />
            <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(removerAncora(desenho, 'ligacao'))}>{t('es_ancora_remover')}</Botao>
          </>
        ) : (
          <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(definirAncora(desenho, 'ligacao', [0, 0], 0))}>{t('es_ferr_ancora_ligacao')}</Botao>
        )}
      </div>
      <div className="ed-ancora-campos">
        <strong className="ed-rotulo">{t('es_ancora_etiqueta')}</strong>
        {a?.etiqueta ? (
          <>
            <Num rotulo={t('es_x')} valor={a.etiqueta[0]} desabilitado={desabilitado} onChange={(v) => ponto('etiqueta', 0, v)} />
            <Num rotulo={t('es_y')} valor={a.etiqueta[1]} desabilitado={desabilitado} onChange={(v) => ponto('etiqueta', 1, v)} />
            <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(removerAncora(desenho, 'etiqueta'))}>{t('es_ancora_remover')}</Botao>
          </>
        ) : (
          <Botao variante="small" disabled={desabilitado} onClick={() => aoAplicar(definirAncora(desenho, 'etiqueta', [0, 0]))}>{t('es_ferr_ancora_etiqueta')}</Botao>
        )}
      </div>
    </div>
  );
}
