import type { Catalogo, FerragemCatalogo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { Botao, Dica, Lista } from '../kit/index.ts';
import { CampoNumero, CampoTexto } from './FamiliaParametrosCampos.tsx';
import {
  ROTULO_UNIDADE,
  UNIDADES_FERRAGEM,
  adicionarFerragem,
  editarFerragemEm,
  removerFerragemEm,
  type CampoFerragem,
} from './familiaCatalogo.ts';

/** Aba Ferragens do catálogo: tabela editável com código, unidade e custo por unidade. */

interface Props {
  catalogo: Catalogo;
  aoMudar: (c: Catalogo) => void;
}

export function FamiliaCatalogoFerragens({ catalogo, aoMudar }: Props): ReactElement {
  const { t } = useT();
  const gravarTexto = (indice: number, campo: CampoFerragem) => (texto: string): boolean | string => {
    const r = editarFerragemEm(catalogo, indice, campo, texto);
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const gravarUnidade = (indice: number, unidade: FerragemCatalogo['unidade']): void => {
    const r = editarFerragemEm(catalogo, indice, 'unidade', unidade);
    if (r.ok) aoMudar(r.catalogo);
  };

  const gravarCusto = (indice: number) => (n: number | undefined): boolean | string => {
    const r = editarFerragemEm(catalogo, indice, 'custo', n === undefined ? '' : String(n));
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
              <th>{t('fam_ui_col_id')}</th><th>{t('fam_ui_col_nome')}</th><th>{t('fam_ui_col_codigo')}</th><th>{t('fam_ui_col_unidade')}</th><th className="num">{t('fam_ui_col_custo')}</th><th />
            </tr>
          </thead>
          <tbody>
            {catalogo.ferragens.length === 0 && (
              <tr><td colSpan={6}><Dica>{t('fam_ui_ferragens_vazio')}</Dica></td></tr>
            )}
            {catalogo.ferragens.map((f, i) => (
              <tr key={i}>
                <td><CampoTexto valor={f.id} ariaLabel={t('fam_ui_ferragem_id', { n: i + 1 })} aoGravar={gravarTexto(i, 'id')} classe="mono" /></td>
                <td><CampoTexto valor={f.nome} ariaLabel={t('fam_ui_ferragem_nome', { n: i + 1 })} aoGravar={gravarTexto(i, 'nome')} /></td>
                <td><CampoTexto valor={f.codigo ?? ''} ariaLabel={t('fam_ui_ferragem_codigo', { n: i + 1 })} aoGravar={gravarTexto(i, 'codigo')} classe="mono" /></td>
                <td>
                  <Lista
                    value={f.unidade}
                    ariaLabel={t('fam_ui_ferragem_unidade', { n: i + 1 })}
                    opcoes={UNIDADES_FERRAGEM.map((u) => ({ valor: u, rotulo: ROTULO_UNIDADE[u] }))}
                    onChange={(v) => gravarUnidade(i, v as FerragemCatalogo['unidade'])}
                  />
                </td>
                <td className="num"><CampoNumero valor={f.custo} ariaLabel={t('fam_ui_ferragem_custo', { n: i + 1 })} aoGravar={gravarCusto(i)} /></td>
                <td><Botao variante="small" onClick={() => aoMudar(removerFerragemEm(catalogo, i))}>{t('kit_excluir')}</Botao></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="fam-cat-acoes">
        <Botao onClick={() => aoMudar(adicionarFerragem(catalogo))}>{t('fam_ui_nova_ferragem')}</Botao>
      </div>
    </>
  );
}
