import { useMemo, useState, type ReactElement } from 'react';
import type { Component, DimensionamentoDoQuadro, Project } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { Botao, Dica } from '../kit/index.ts';
import { baixarTexto } from '../familia/meusModelos.ts';
import { conferenciaDeObra, csvDoMaterial, listaDeMaterial, svgDasEtiquetas, svgDoDiagrama } from './documentos.ts';

/* Telas de "Etiquetas da porta" e "Diagrama e lista de material", no lugar do desenho. */

interface Props {
  tipo: 'etiquetas' | 'documento';
  projeto: Project;
  componente: Component;
  dimensionamento: DimensionamentoDoQuadro;
  onVoltar: () => void;
}

const comoImagem = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

export function DocumentosQuadro({ tipo, projeto, componente, dimensionamento, onVoltar }: Props): ReactElement {
  const { t } = useT();
  const [ampliado, setAmpliado] = useState(false);
  const arquivo = componente.mark.replace(/[^\w-]+/g, '_');
  const desenho = useMemo(
    () => (tipo === 'etiquetas' ? svgDasEtiquetas(projeto, componente, t) : svgDoDiagrama(projeto, componente, t, dimensionamento)),
    [tipo, projeto, componente, t, dimensionamento],
  );
  const material = useMemo(() => (tipo === 'documento' ? listaDeMaterial(projeto, componente, t) : []), [tipo, projeto, componente, t]);

  return (
    <div className="qmj-documento" data-documento={tipo}>
      <div className="qmj-acoes">
        <Botao variante="small" onClick={onVoltar}>{t('qmj_voltar_desenho')}</Botao>
        {tipo === 'etiquetas' ? (
          <Botao variante="primary" onClick={() => baixarTexto(`etiquetas-${arquivo}.svg`, desenho, 'image/svg+xml')}>{t('qmj_baixar_etiquetas')}</Botao>
        ) : (
          <>
            <Botao variante="primary" onClick={() => baixarTexto(`diagrama-${arquivo}.svg`, desenho, 'image/svg+xml')}>{t('qmj_baixar_diagrama')}</Botao>
            <Botao variante="small" ligado={ampliado} onClick={() => setAmpliado((v) => !v)}>{t(ampliado ? 'qmj_3d_reduzir' : 'qmj_3d_ampliar')}</Botao>
            <Botao variante="small" onClick={() => baixarTexto(`material-${arquivo}.csv`, csvDoMaterial(projeto, componente, t), 'text/csv;charset=utf-8')}>{t('qmj_baixar_material')}</Botao>
          </>
        )}
      </div>
      {tipo === 'etiquetas' && <Dica>{t('qmj_etiquetas_dica')}</Dica>}
      <div className="qmj-folha">
        <img className={tipo === 'etiquetas' ? 'qmj-img-etiquetas' : ampliado ? 'qmj-img-diagrama ampliado' : 'qmj-img-diagrama'} src={comoImagem(desenho)} alt={t(tipo === 'etiquetas' ? 'qmj_etiquetas' : 'qmj_diagrama_material')} />
      </div>
      {tipo === 'documento' && (
        <>
          <h3>{t('qmj_lista_material')}</h3>
          <table className="qmj-tabela">
            <thead><tr><th>{t('qmj_col_item')}</th><th>{t('qmj_col_qtd')}</th></tr></thead>
            <tbody>{material.map((x) => <tr key={x.descricao}><td>{x.descricao}</td><td>{x.quantidade}</td></tr>)}</tbody>
          </table>
          <h3>{t('qmj_obra_titulo')}</h3>
          <ul className="qmj-obra">{conferenciaDeObra(componente, t).map((x) => <li key={x}>{x}</li>)}</ul>
        </>
      )}
    </div>
  );
}
