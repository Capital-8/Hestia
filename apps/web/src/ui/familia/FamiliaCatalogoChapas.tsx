import type { Catalogo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Alternar, Botao, Dica } from '../kit/index.ts';
import { CampoNumero, CampoTexto } from './FamiliaParametrosCampos.tsx';
import {
  COR_PADRAO_CHAPA,
  adicionarChapa,
  editarChapaEm,
  removerChapaEm,
  type CampoChapa,
} from './familiaCatalogo.ts';

/** Aba Chapas do catálogo: tabela editável, com veio, refilo, custo por m2 e cor. */

interface Props {
  catalogo: Catalogo;
  aoMudar: (c: Catalogo) => void;
}

function corValida(cor: string | undefined): string {
  return cor !== undefined && /^#[0-9a-f]{6}$/i.test(cor) ? cor : COR_PADRAO_CHAPA;
}

export function FamiliaCatalogoChapas({ catalogo, aoMudar }: Props): ReactElement {
  const { t } = useT();
  const gravarTexto = (indice: number, campo: CampoChapa) => (texto: string): boolean | string => {
    const r = editarChapaEm(catalogo, indice, campo, texto);
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const gravarNumero = (indice: number, campo: CampoChapa) => (n: number | undefined): boolean | string => {
    if (n === undefined) return t('fam_ui_informe_valor');
    const r = editarChapaEm(catalogo, indice, campo, String(n));
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const gravarCusto = (indice: number) => (n: number | undefined): boolean | string => {
    const r = editarChapaEm(catalogo, indice, 'custoM2', n === undefined ? '' : String(n));
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const alternarVeio = (indice: number, valor: boolean): void => {
    const r = editarChapaEm(catalogo, indice, 'veio', String(valor));
    if (r.ok) aoMudar(r.catalogo);
  };

  const trocarCor = (indice: number, valor: string): void => {
    const r = editarChapaEm(catalogo, indice, 'cor', valor);
    if (r.ok) aoMudar(r.catalogo);
  };

  const gravarRaioCurvatura = (indice: number) => (n: number | undefined): boolean | string => {
    const r = editarChapaEm(catalogo, indice, 'raioCurvaturaMm', n === undefined ? '' : String(n));
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  return (
    <>
      <div className="fam-cat-scroll">
        <table className="fam-cat-tabela">
          <thead>
            <tr>
              <th>{t('fam_ui_col_id')}</th><th>{t('fam_ui_col_nome')}</th><th>{t('fam_ui_col_material')}</th><th className="num">{t('fam_ui_col_espessura')}</th>
              <th className="num">{t('fam_ui_col_largura')}</th><th className="num">{t('fam_ui_col_altura')}</th><th>{t('fam_ui_col_veio')}</th>
              <th className="num">{t('fam_ui_col_refilo')}</th><th className="num">{t('fam_ui_col_raio_curvatura')}</th><th className="num">{t('fam_ui_col_custo_m2')}</th><th>{t('fam_ui_col_cor')}</th><th />
            </tr>
          </thead>
          <tbody>
            {catalogo.chapas.length === 0 && (
              <tr><td colSpan={12}><Dica>{t('fam_ui_chapas_vazio')}</Dica></td></tr>
            )}
            {catalogo.chapas.map((c, i) => (
              <tr key={i}>
                <td><CampoTexto valor={c.id} ariaLabel={t('fam_ui_chapa_id', { n: i + 1 })} aoGravar={gravarTexto(i, 'id')} classe="mono" /></td>
                <td><CampoTexto valor={c.nome} ariaLabel={t('fam_ui_chapa_nome', { n: i + 1 })} aoGravar={gravarTexto(i, 'nome')} /></td>
                <td><CampoTexto valor={c.material} ariaLabel={t('fam_ui_chapa_material', { n: i + 1 })} aoGravar={gravarTexto(i, 'material')} /></td>
                <td className="num"><CampoNumero valor={c.espessura} ariaLabel={t('fam_ui_chapa_espessura', { n: i + 1 })} aoGravar={gravarNumero(i, 'espessura')} /></td>
                <td className="num"><CampoNumero valor={c.largura} ariaLabel={t('fam_ui_chapa_largura', { n: i + 1 })} aoGravar={gravarNumero(i, 'largura')} /></td>
                <td className="num"><CampoNumero valor={c.altura} ariaLabel={t('fam_ui_chapa_altura', { n: i + 1 })} aoGravar={gravarNumero(i, 'altura')} /></td>
                <td><Alternar checked={c.veio} onChange={(v) => alternarVeio(i, v)}><span className="fam-sr-only">{t('fam_ui_chapa_veio', { n: i + 1 })}</span></Alternar></td>
                <td className="num"><CampoNumero valor={c.refilo} ariaLabel={t('fam_ui_chapa_refilo', { n: i + 1 })} aoGravar={gravarNumero(i, 'refilo')} /></td>
                <td className="num"><CampoNumero valor={c.raioCurvaturaMm} ariaLabel={t('fam_ui_col_raio_curvatura')} aoGravar={gravarRaioCurvatura(i)} /></td>
                <td className="num"><CampoNumero valor={c.custoM2} ariaLabel={t('fam_ui_chapa_custo', { n: i + 1 })} aoGravar={gravarCusto(i)} /></td>
                <td><input type="color" className="fam-cat-cor" value={corValida(c.cor)} aria-label={t('fam_ui_chapa_cor', { n: i + 1 })} onChange={(e) => trocarCor(i, e.target.value)} /></td>
                <td><Botao variante="small" onClick={() => aoMudar(removerChapaEm(catalogo, i))}>{t('kit_excluir')}</Botao></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="fam-cat-acoes">
        <Botao onClick={() => aoMudar(adicionarChapa(catalogo))}>{t('fam_ui_nova_chapa')}</Botao>
      </div>
    </>
  );
}
