import type { Catalogo } from '@hestia/model';
import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { CampoNumero, CampoTexto } from './FamiliaParametrosCampos.tsx';
import { adicionarFita, editarFitaEm, removerFitaEm, type CampoFita } from './familiaCatalogo.ts';

/** Aba Fitas do catálogo: tabela editável com material, cor, espessura, altura e custo por metro. */

interface Props {
  catalogo: Catalogo;
  aoMudar: (c: Catalogo) => void;
}

export function FamiliaCatalogoFitas({ catalogo, aoMudar }: Props): ReactElement {
  const { t } = useT();
  const gravarTexto = (indice: number, campo: CampoFita) => (texto: string): boolean | string => {
    const r = editarFitaEm(catalogo, indice, campo, texto);
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const gravarNumero = (indice: number, campo: CampoFita) => (n: number | undefined): boolean | string => {
    if (n === undefined) return 'Informe um valor.';
    const r = editarFitaEm(catalogo, indice, campo, String(n));
    if (!r.ok) return r.motivo;
    aoMudar(r.catalogo);
    return true;
  };

  const gravarCusto = (indice: number) => (n: number | undefined): boolean | string => {
    const r = editarFitaEm(catalogo, indice, 'custoM', n === undefined ? '' : String(n));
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
              <th>Id</th><th>Nome</th><th>{t('fame_ferr_material')}</th><th>{t('mov_luz_cor')}</th><th className="num">Espessura (mm)</th>
              <th className="num">Altura (mm)</th><th className="num">Custo/m</th><th />
            </tr>
          </thead>
          <tbody>
            {catalogo.fitas.length === 0 && (
              <tr><td colSpan={8} className="fam-hint">Nenhuma fita. Use “Nova fita”.</td></tr>
            )}
            {catalogo.fitas.map((f, i) => (
              <tr key={i}>
                <td><CampoTexto valor={f.id} ariaLabel={`Id da fita ${i + 1}`} aoGravar={gravarTexto(i, 'id')} classe="mono" /></td>
                <td><CampoTexto valor={f.nome} ariaLabel={`Nome da fita ${i + 1}`} aoGravar={gravarTexto(i, 'nome')} /></td>
                <td><CampoTexto valor={f.material ?? ''} ariaLabel={`${t('fame_ferr_material')} ${i + 1}`} aoGravar={gravarTexto(i, 'material')} /></td>
                <td><CampoTexto valor={f.cor ?? ''} ariaLabel={`${t('mov_luz_cor')} ${i + 1}`} aoGravar={gravarTexto(i, 'cor')} classe="mono" /></td>
                <td className="num"><CampoNumero valor={f.espessura} ariaLabel={`Espessura da fita ${i + 1}`} aoGravar={gravarNumero(i, 'espessura')} /></td>
                <td className="num"><CampoNumero valor={f.altura} ariaLabel={`Altura da fita ${i + 1}`} aoGravar={gravarNumero(i, 'altura')} /></td>
                <td className="num"><CampoNumero valor={f.custoM} ariaLabel={`Custo por metro da fita ${i + 1}`} aoGravar={gravarCusto(i)} /></td>
                <td><button className="fam-bt fam-dlg-excluir" onClick={() => aoMudar(removerFitaEm(catalogo, i))}>Excluir</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="fam-cat-acoes">
        <button className="fam-bt" onClick={() => aoMudar(adicionarFita(catalogo))}>Nova fita</button>
      </div>
    </>
  );
}
