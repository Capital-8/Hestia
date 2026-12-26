import { useState, type ReactElement } from 'react';
import { isPlanta, type MedidaEspecie } from '@hestia/model';
import { obterEspecieVegetacao } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { fmtNum, useT, type Dict } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { FamilyRow, FamilyTypeDialog } from '../dialogs/familia/index.ts';
import { Alternar, Botao, CampoNumero } from '../kit/index.ts';
import { TypePreview } from '../TypePreview.tsx';
import { nomeDaEspecie } from './nomes.ts';
import { ESPECIE_PADRAO, especieOptions, medidaDoCatalogo, medidaNoProjeto } from './opcoesEspecie.ts';

const iguais = (a: MedidaEspecie, b: MedidaEspecie): boolean => a.altura === b.altura && a.copa === b.copa;

/** Grava as medidas da espécie no projeto (iguais às do catálogo = tira a exceção) e, se pedido, nas plantas colocadas. Um passo de desfazer. */
export function gravarMedidaEspecie(id: string, m: MedidaEspecie, nasColocadas: boolean, rotulo: string): void {
  const { store } = editor;
  const p = store.project;
  const ids = nasColocadas ? Object.values(p.elements).filter((e) => isPlanta(e) && e.especieId === id && !iguais(e, m)).map((e) => e.id) : [];
  const mudouTipo = !iguais(m, medidaNoProjeto(p, id));
  if (mudouTipo || ids.length > 0) {
    store.transaction(rotulo, () => {
      if (mudouTipo) {
        const { [id]: _antes, ...outras } = p.settings.medidasVegetacao ?? {};
        const mapa = iguais(m, medidaDoCatalogo(id)) ? outras : { ...outras, [id]: m };
        store.exec({ type: 'setSettings', patch: { medidasVegetacao: Object.keys(mapa).length > 0 ? mapa : undefined } }, rotulo);
      }
      for (const planta of ids) store.exec({ type: 'updatePlanta', id: planta, patch: { ...m } }, rotulo);
    });
  }
  // A ferramenta ativa segue o tipo editado, inclusive na mistura do pincel.
  useUi.setState((s) => {
    const o = s.options;
    const mistura = o.pincelMistura?.map((x) => (x.especieId === id ? { ...x, ...m } : x));
    return { options: { ...o, ...((o.plantaEspecieId ?? ESPECIE_PADRAO) === id ? { plantaEspecieId: id, plantaAltura: m.altura, plantaCopa: m.copa } : {}), ...(mistura ? { pincelMistura: mistura } : {}) } };
  });
}

/** "Editar tipo" da vegetação, na moldura das outras famílias: medidas com que a espécie entra no projeto. */
export function VegetacaoTypeDialog({ especieId = ESPECIE_PADRAO }: { especieId?: string }): ReactElement {
  const p = useProject();
  const { t, lang } = useT();
  const sp = obterEspecieVegetacao(especieId);
  const [rascunho, setRascunho] = useState({ id: sp.id, ...medidaNoProjeto(p, sp.id) });
  const [nasColocadas, setNasColocadas] = useState(false);
  if (rascunho.id !== sp.id) {
    setRascunho({ id: sp.id, ...medidaNoProjeto(p, sp.id) });
    setNasColocadas(false);
  }
  const medida: MedidaEspecie = { altura: rascunho.altura, copa: rascunho.copa };
  const colocadas = Object.values(p.elements).filter((e) => isPlanta(e) && e.especieId === sp.id).length;
  const fechar = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const aplicar = (): void => gravarMedidaEspecie(sp.id, medida, nasColocadas, t('veg_type_undo'));
  const catalogo = medidaDoCatalogo(sp.id);
  return (
    <FamilyTypeDialog
      title={t('veg_type_title')}
      onClose={fechar}
      size="mid"
      family={t(`veg_g_${sp.grupo}` as keyof Dict)}
      types={especieOptions(p, lang, [sp.id]).map((e) => ({ id: e.id, name: e.name }))}
      currentId={sp.id}
      rodapeConfig={{
        afterDelete: <Botao disabled={iguais(medida, catalogo)} onClick={() => setRascunho({ id: sp.id, ...catalogo })}>{t('veg_type_reset')}</Botao>,
        onApply: aplicar,
        onOk: () => { aplicar(); fechar(); },
      }}
    >
      <TypePreview subject={{ kind: 'vegetacao', type: { id: sp.id, code: nomeDaEspecie(sp.id), ...medida } }} />
      <FamilyRow label={t('veg_type_scientific')}><i>{sp.nomeCientifico}</i></FamilyRow>
      <FamilyRow label={t('veg_height')} htmlFor="vt-altura"><CampoNumero id="vt-altura" value={medida.altura} min={0.05} max={60} quantity="length" onCommit={(v) => setRascunho((r) => ({ ...r, altura: v }))} /></FamilyRow>
      <FamilyRow label={t('veg_crown')} htmlFor="vt-copa"><CampoNumero id="vt-copa" value={medida.copa} min={0.05} max={40} quantity="length" onCommit={(v) => setRascunho((r) => ({ ...r, copa: v }))} /></FamilyRow>
      <FamilyRow label={t('veg_wind_rigidity')}><span>{fmtNum(sp.pesoVento, 2, lang)}</span></FamilyRow>
      <p className="veg-dica">{t('veg_type_hint')}</p>
      {colocadas > 0 ? <Alternar checked={nasColocadas} onChange={setNasColocadas}>{t('veg_type_apply', { n: colocadas })}</Alternar> : null}
    </FamilyTypeDialog>
  );
}
