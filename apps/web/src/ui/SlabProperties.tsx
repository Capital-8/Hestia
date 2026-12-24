import { useMemo, type ReactElement } from 'react';
import { quantifySlabs, slabRiseAt } from '@hestia/engine';
import { PERNA_APOIO_LAJE_M, bordaBalancoLaje, functionLabels, grausDirecaoLaje, isBeam, normalizarGrausDirecao, slabArea, slabTypeThickness, vizinhosDoApoioLaje, type ApoioBordaLaje, type Id, type Project, type Slab } from '@hestia/model';
import { ringPerimeter, temVigasNoNivel } from '@hestia/tools';
import { editor, useProject } from '../editor/controller.ts';
import { useUi } from '../editor/state.ts';
import { toolLabel, useT } from '../editor/i18n.ts';
import { abrirDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { Group, NumField, Row, TextField } from './fields.tsx';
import { Botao, Lista } from './kit/index.ts';
import { useFormat } from './useUnits.ts';
import { LevelField } from './LevelField.tsx';
import { OutlineGroup } from './OutlineGroup.tsx';
import { TypeSelector } from './TypeSelector.tsx';
import { IndicadorArmaduraPropria } from './SecaoArmaduraElemento.tsx';
import { MarcaEstruturalIdentity } from './MarcaEstruturalIdentity.tsx';
import { DadosPecaEstrutural } from './DadosPecaEstrutural.tsx';
import { slabOptions } from './typeOptions.ts';
import { registrarTipoLajeEstruturalEscolhido } from '../editor/lajeEstrutural.ts';
import { armaduraBalancoDoPainel, armadurasApoioDoPainel, editarArmaduraApoioLaje, editarArmaduraBalancoLaje } from '../editor/lajeArmaduras.ts';



/** Valor comum a todos os selecionados, ou `mixed` quando divergem. */
function common<T, K>(items: T[], get: (t: T) => K): { value: K; mixed: boolean } {
  const first = get(items[0]!);
  return { value: first, mixed: items.some((x) => get(x) !== first) };
}

function patch(ids: Id[], p: Partial<Slab>): void {
  editor.store.exec({ type: 'updateElements', ids, patch: p });
}

/** Troca só o percentual, mantendo a origem e a direção de cada laje com inclinação. Um passo de desfazer. */
function setPercent(slabs: Slab[], percent: number, label: string): void {
  editor.store.transaction(label, () => {
    for (const s of slabs) if (s.slope) editor.store.exec({ type: 'updateElements', ids: [s.id], patch: { slope: { ...s.slope, percent } } });
  });
}

/** Área real da face superior: a área em planta vezes sqrt(1 + g²), com g o gradiente do caimento (percentual / 100). */
export const realArea = (s: Slab, planArea: number = slabArea(s)): number => {
  const g = (s.slope?.percent ?? 0) / 100;
  return planArea * Math.sqrt(1 + g * g);
};

/** Ângulo digitado no campo (radianos) de volta para graus, arredondado para não gravar 29,999999999999996. */
export function grausDoCampoAngulo(rad: number): number {
  return normalizarGrausDirecao(Math.round(((rad * 180) / Math.PI) * 1e6) / 1e6);
}

/** Área em planta resolvida (com as aberturas de escada) de cada laje; a que não resolve cai na área crua. */
export function resolvedPlanAreas(p: Project, slabs: Slab[]): Map<Id, number> {
  const levels = [...new Set(slabs.map((s) => s.levelId))];
  return new Map(levels.flatMap((levelId) => quantifySlabs(p, levelId).slabs.map((q) => [q.slabId, q.planArea] as const)));
}

/** Variação da cota do topo ao longo do contorno (m): zero sem inclinação. */
export const topVariation = (s: Slab): number => {
  if (!s.slope) return 0;
  const rises = s.boundary.map((q) => slabRiseAt(s.slope, q));
  return Math.max(...rises) - Math.min(...rises);
};

/** Propriedades de uma ou mais lajes selecionadas (tipo, deslocamento, inclinação, marca, áreas e camadas). */
export function SlabProperties({ slabs }: { slabs: Slab[] }): ReactElement {
  const { t, lang } = useT();
  const fnLabels = functionLabels(lang);
  const fmt = useFormat();
  const p = useProject();
  const ids = slabs.map((s) => s.id);
  const typeId = common(slabs, (s) => s.typeId);
  const offset = common(slabs, (s) => s.heightOffset);
  const percent = common(slabs, (s) => s.slope?.percent ?? null);
  const hasSlope = slabs.some((s) => s.slope !== null);
  const comments = common(slabs, (s) => s.comments);
  const single = slabs.length === 1 ? slabs[0]! : null;
  const dirPickActive = useUi((s) => single !== null && s.direcaoPick === single.id);
  const type = typeId.mixed ? null : p.slabTypes[typeId.value];
  const camadaPrincipal = type ? (type.layers.find((l) => l.function === 'structure') ?? type.layers[0]) : undefined;
  const material = camadaPrincipal
    ? (p.materials[camadaPrincipal.materialId]?.name ?? camadaPrincipal.materialId)
    : (type ? t('str_fld_none') : t('prd_opt_varied'));
  const dimensoes = type ? [{ rotulo: t('prd_fld_total_thickness'), valor: fmt('smallLength', slabTypeThickness(type)) }] : [];
  const dirModeOf = (s: Slab): 'projeto' | 'automatica' | 'alinhada' | 'angulo' =>
    !s.direcaoArmadura ? 'projeto' : s.direcaoArmadura.modo === 'borda' || s.direcaoArmadura.modo === 'viga' ? 'alinhada' : s.direcaoArmadura.modo;
  const dirMode = common(slabs, dirModeOf);
  // Ao escolher "Alinhada" no seletor a referência ainda não foi gravada: a opção fica visível enquanto a escolha está armada.
  const dirModeVisivel = dirPickActive && !dirMode.mixed ? 'alinhada' : dirMode.value;
  const dirAngle = common(slabs, (s) => (s.direcaoArmadura?.modo === 'angulo' ? s.direcaoArmadura.graus ?? 0 : grausDirecaoLaje(p, s)));
  const dirAlvo = single?.direcaoArmadura;
  const dirViga = dirAlvo?.modo === 'viga' && dirAlvo.vigaId ? p.elements[dirAlvo.vigaId] : undefined;
  const dirVigaNome = dirViga ? ((dirViga as { marca?: string }).marca?.trim() || (dirViga as { mark?: string }).mark?.trim() || dirViga.id) : '';
  const dirAlvoTexto = dirAlvo?.modo === 'borda'
    ? t('prd_msg_dir_borda', { n: (dirAlvo.borda ?? 0) + 1 })
    : dirAlvo?.modo === 'viga'
      ? t('prd_msg_dir_viga', { name: dirVigaNome || dirAlvo.vigaId || '' })
      : '';
  const armarDirecaoPick = (): void => {
    if (!single) { useUi.setState({ status: { key: 'prd_msg_dir_select_one' } }); return; }
    useUi.setState({ direcaoPick: single.id, status: { key: 'prd_msg_dir_pick_hint' } });
  };
  const mudarDirecao = (v: string): void => {
    if (v === 'alinhada') { armarDirecaoPick(); return; }
    if (single && useUi.getState().direcaoPick === single.id) useUi.setState({ direcaoPick: null, status: '' });
    if (v === 'projeto') { patch(ids, { direcaoArmadura: undefined }); return; }
    if (v === 'automatica') { patch(ids, { direcaoArmadura: { modo: 'automatica' } }); return; }
    if (v === 'angulo') {
      patch(ids, { direcaoArmadura: { modo: 'angulo', graus: normalizarGrausDirecao(single ? grausDirecaoLaje(p, single) : 0) } });
      return;
    }
  };
  const slabKey = slabs.map((s) => `${s.id}:${s.levelId}`).join(',');
  // A lista `slabs` é nova a cada render do painel; a chave por ids/níveis é o que identifica a seleção (senão o memo nunca valeria).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const resolved = useMemo(() => resolvedPlanAreas(p, slabs), [p, slabKey]);
  const planOf = (x: Slab): number => resolved.get(x.id) ?? slabArea(x);
  const planArea = slabs.reduce((s, x) => s + planOf(x), 0);
  const trueArea = slabs.reduce((s, x) => s + realArea(x, planOf(x)), 0);
  const perimeter = slabs.reduce((s, x) => s + ringPerimeter(x.boundary), 0);
  const dividirPelasVigas = (): void => {
    const alvos = slabs.filter((s) => temVigasNoNivel(p, s.levelId));
    if (alvos.length === 0) return;
    editor.store.transaction(t('prd_undo_split_slab_beams'), () => {
      for (const s of alvos) editor.store.exec({ type: 'splitSlabByBeams', id: s.id });
    });
  };
  const nomeDaLaje = (s: Slab): string => s.marca?.trim() || s.mark?.trim() || s.id;
  const nomeDaViga = (vigaId: Id | undefined): string => {
    const b = vigaId ? p.elements[vigaId] : undefined;
    if (b && isBeam(b)) {
      const marca = typeof (b as { marca?: string }).marca === 'string' ? (b as { marca?: string }).marca!.trim() : '';
      if (marca) return marca;
      const mark = typeof b.mark === 'string' ? b.mark.trim() : '';
      if (mark) return mark;
    }
    return vigaId ?? '';
  };
  const apoioTexto = (a: ApoioBordaLaje): string => {
    if (a.tipo === 'livre') return t('prd_slab_support_free');
    const nome = nomeDaViga(a.vigaId);
    return a.tipo === 'face' ? t('prd_slab_support_face', { name: nome }) : t('prd_slab_support_axis', { name: nome });
  };
  const apoiosDe = (s: Slab): ApoioBordaLaje[] =>
    s.apoiosBorda ?? s.boundary.map((_, borda) => ({ borda, tipo: 'livre' as const }));
  const temAcompanhamento = slabs.some((s) => s.grupoLancamento !== undefined || s.contornoEditado === true || s.avisoPainelUnido === true || s.avisoAcompanhamento === true);
  const apoioArmaduras = single ? armadurasApoioDoPainel(single) : [];
  const balancoArmadura = single?.balanco ? armaduraBalancoDoPainel(single) : null;
  const rotuloUndoApoio = t('prd_undo_slab_support_rebar');
  const rotuloUndoBalanco = t('prd_undo_slab_cantilever_rebar');
  const nomesVizinhos = (apoio: ApoioBordaLaje): string[] =>
    single && apoio.tipo !== 'livre' && apoio.vigaId
      ? [...new Set(vizinhosDoApoioLaje(p, single, apoio).map((v) => nomeDaLaje(v.slab)))]
      : [];
  const rotuloBalancoDentro = ((): string => {
    if (!single) return t('prd_fld_slab_balanco_inside');
    const borda = bordaBalancoLaje(single);
    const apoio = borda === null ? undefined : single.apoiosBorda?.find((a) => a.borda === borda);
    const nomes = apoio ? nomesVizinhos(apoio) : [];
    return nomes.length > 0
      ? t('prd_fld_slab_balanco_inside_named', { name: nomes.join(' / ') })
      : t('prd_fld_slab_rebar_len_no_panel');
  })();

  return (
    <>
      <TypeSelector
        triggerId="prop-slabtype"
        label={t('prd_prop_type_slab')}
        categoryLabel={t('prd_cat_slabs', { n: slabs.length })}
        options={slabOptions(p)}
        selectedId={typeId.mixed ? null : typeId.value}
        editDisabled={typeId.mixed}
        onSelect={(id) => { patch(ids, { typeId: id }); registrarTipoLajeEstruturalEscolhido(id); }}
        onEdit={() => abrirDialogoDeTipo('slabType', typeId.value, single?.id)}
      />
      <IndicadorArmaduraPropria elemento={single} />
      <MarcaEstruturalIdentity items={slabs} fieldId="p-smark" project={p} />
      <OutlineGroup elements={slabs} />
      <DadosPecaEstrutural
        idPrefix="slab"
        material={material}
        dimensoes={dimensoes}
        regrasTipo={type?.armadura?.length ?? 0}
        regrasProprias={single?.armadura !== undefined ? single.armadura.length : null}
      />
      <Group title={t('prd_pgrp_constraints')}>
        <LevelField ids={ids} />
        <Row label={t('prd_fld_top_offset')} htmlFor="p-soff">
          <NumField id="p-soff" value={offset.value} mixed={offset.mixed} onCommit={(v) => patch(ids, { heightOffset: v })} quantity="length" />
        </Row>
      </Group>
      <Group title={t('prd_pgrp_slab_beams')}>
        <div className="row">
          <Botao id="p-split-slab-beams" variante="small" onClick={dividirPelasVigas}>{t('prd_btn_split_slab_beams')}</Botao>
        </div>
      </Group>
      <Group title={t('prd_pgrp_slab_supports')}>
        {slabs.map((s) => {
          const apoios = apoiosDe(s);
          const nome = slabs.length > 1 ? `${s.marca?.trim() || s.mark?.trim() || s.id} · ` : '';
          return (
            <div key={s.id}>
              {slabs.length > 1 ? <Row label={nome}><span /></Row> : null}
              {apoios.map((a) => (
                <Row key={a.borda} label={`${nome}${t('prd_fld_slab_edge', { n: a.borda + 1 })}`}>
                  <span className="val">{apoioTexto(a)}</span>
                </Row>
              ))}
              <Row label={`${nome}${t('prd_fld_slab_cantilever')}`}>
                <span className="val">{t(s.balanco ? 'prc_val_yes' : 'prc_val_no')}</span>
              </Row>
            </div>
          );
        })}
        {slabs.every((s) => !s.apoiosBorda) ? <div className="hint">{t('prd_msg_slab_no_supports')}</div> : null}
      </Group>
      {temAcompanhamento ? (
        <Group title={t('prd_pgrp_slab_tracking')}>
          {slabs.map((s) => {
            const nome = slabs.length > 1 ? `${s.marca?.trim() || s.mark?.trim() || s.id} · ` : '';
            const valor = s.contornoEditado === true
              ? t('prd_val_slab_out_of_tracking')
              : s.grupoLancamento !== undefined
                ? t('prd_val_slab_tracked')
                : t('prd_val_slab_not_tracked');
            return (
              <div key={`track-${s.id}`}>
                <Row label={`${nome}${t('prd_fld_slab_tracking')}`}>
                  <span className="val">{valor}</span>
                </Row>
                {s.avisoAcompanhamento === true ? <div className="hint">{t('prd_msg_slab_tracking_stale')}</div> : null}
                {s.avisoPainelUnido === true && s.avisoAcompanhamento !== true ? <div className="hint">{t('prd_msg_slab_panels_merged')}</div> : null}
              </div>
            );
          })}
        </Group>
      ) : null}
      <Group title={t('prd_pgrp_slab_support_rebar')} stateKey="slab-support-rebar">
        {single ? (
          <>
            <div className="hint">{t('prd_msg_slab_rebar_starting_point')}</div>
            {apoioArmaduras.length === 0 ? <div className="hint">{t('prd_msg_slab_no_supports')}</div> : null}
            {apoioArmaduras.map(({ apoio, item }) => {
              const baseId = `p-slab-ap-${apoio.borda}`;
              const face = apoio.tipo === 'face';
              const apoioRef = { borda: apoio.borda, tipo: apoio.tipo, ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}) };
              const nomes = face ? [] : nomesVizinhos(apoio);
              const rotuloDono = t('prd_fld_slab_rebar_len_side', { name: nomeDaLaje(single) });
              const rotuloOutro = nomes.length > 0
                ? t('prd_fld_slab_rebar_len_side', { name: nomes.join(' / ') })
                : t('prd_fld_slab_rebar_len_no_panel');
              return (
                <div key={`${apoio.borda}-${apoio.vigaId ?? ''}`}>
                  <Row label={t('prd_fld_slab_edge', { n: apoio.borda + 1 })}>
                    <span className="val">{apoioTexto(apoio)}</span>
                  </Row>
                  <Row label={t('prd_fld_slab_rebar_diameter')} htmlFor={`${baseId}-bitola`}>
                    <NumField id={`${baseId}-bitola`} value={item.bitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraApoioLaje(editor.store, single.id, apoioRef, { bitolaMm: v }, rotuloUndoApoio)} />
                  </Row>
                  <Row label={t('prd_fld_slab_rebar_spacing')} htmlFor={`${baseId}-esp`}>
                    <NumField id={`${baseId}-esp`} value={item.espacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraApoioLaje(editor.store, single.id, apoioRef, { espacamentoCm: v }, rotuloUndoApoio)} />
                  </Row>
                  <Row label={rotuloDono} htmlFor={`${baseId}-esq`}>
                    <NumField id={`${baseId}-esq`} value={item.esquerdaM} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, single.id, apoioRef, { esquerdaM: v }, rotuloUndoApoio)} />
                  </Row>
                  {!face ? (
                    <Row label={rotuloOutro} htmlFor={`${baseId}-dir`}>
                      <NumField id={`${baseId}-dir`} value={item.direitaM} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, single.id, apoioRef, { direitaM: v }, rotuloUndoApoio)} />
                    </Row>
                  ) : null}
                  <Row label={t('prd_fld_slab_rebar_leg')} htmlFor={`${baseId}-perna`}>
                    <NumField id={`${baseId}-perna`} value={item.pernaM ?? PERNA_APOIO_LAJE_M} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, single.id, apoioRef, { pernaM: v }, rotuloUndoApoio)} />
                  </Row>
                </div>
              );
            })}
          </>
        ) : (
          <div className="hint">{t('prd_msg_slab_rebar_select_one')}</div>
        )}
      </Group>
      {single?.balanco && balancoArmadura ? (
        <Group title={t('prd_pgrp_slab_cantilever_rebar')} stateKey="slab-cantilever-rebar">
          <div className="hint">{t('prd_msg_slab_rebar_starting_point')}</div>
          <Row label={t('prd_fld_slab_rebar_diameter')} htmlFor="p-slab-bal-bitola">
            <NumField id="p-slab-bal-bitola" value={balancoArmadura.bitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { bitolaMm: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={t('prd_fld_slab_rebar_spacing')} htmlFor="p-slab-bal-esp">
            <NumField id="p-slab-bal-esp" value={balancoArmadura.espacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { espacamentoCm: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={rotuloBalancoDentro} htmlFor="p-slab-bal-dentro">
            <NumField id="p-slab-bal-dentro" value={balancoArmadura.dentroPainelM} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { dentroPainelM: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={t('prd_fld_slab_balanco_bend')} htmlFor="p-slab-bal-dobra">
            <NumField id="p-slab-bal-dobra" value={balancoArmadura.dobraPontaM} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { dobraPontaM: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={t('prd_fld_slab_rebar_leg')} htmlFor="p-slab-bal-perna">
            <NumField id="p-slab-bal-perna" value={balancoArmadura.pernaM ?? PERNA_APOIO_LAJE_M} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { pernaM: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={t('prd_fld_slab_balanco_dist_diameter')} htmlFor="p-slab-bal-dist-bitola">
            <NumField id="p-slab-bal-dist-bitola" value={balancoArmadura.distBitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { distBitolaMm: v }, rotuloUndoBalanco)} />
          </Row>
          <Row label={t('prd_fld_slab_balanco_dist_spacing')} htmlFor="p-slab-bal-dist-esp">
            <NumField id="p-slab-bal-dist-esp" value={balancoArmadura.distEspacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, single.id, { distEspacamentoCm: v }, rotuloUndoBalanco)} />
          </Row>
        </Group>
      ) : null}
      <Group title={t('prd_pgrp_slope')}>
        <Row label={t('prd_fld_slope_percent')} htmlFor="p-slope">
          <NumField id="p-slope" value={(percent.value ?? 0) / 100} mixed={percent.mixed} disabled={!hasSlope} onCommit={(v) => setPercent(slabs, v * 100, t('prd_undo_change_slope'))} quantity="slope" />
        </Row>
        {single?.slope ? (
          <>
            <Row label={t('prd_fld_top_variation')}><span className="val">{fmt('smallLength', topVariation(single))}</span></Row>
            <div className="row">
              <button className="btn small danger" onClick={() => patch(ids, { slope: null })}>{t('prd_btn_remove_slope')}</button>
            </div>
          </>
        ) : (
          <div className="hint">{hasSlope ? t('prd_msg_select_one_slab_variation') : t('prd_msg_no_slope_hint', { slope: toolLabel('slope', lang) })}</div>
        )}
      </Group>
      <Group title={t('prd_pgrp_slab_reinforcement')} stateKey="slab-armadura-direcao">
        <Row label={t('prd_fld_slab_reinforcement_direction')} htmlFor="p-slab-dir">
          <Lista
            id="p-slab-dir"
            ariaLabel={t('prd_fld_slab_reinforcement_direction')}
            value={dirMode.mixed ? '' : dirModeVisivel}
            opcoes={[
              ...(dirMode.mixed ? [{ valor: '', rotulo: t('prd_opt_varied') }] : []),
              { valor: 'projeto', rotulo: t('prd_opt_dir_projeto') },
              { valor: 'automatica', rotulo: t('prd_opt_dir_automatica') },
              { valor: 'alinhada', rotulo: t('prd_opt_dir_alinhada') },
              { valor: 'angulo', rotulo: t('prd_opt_dir_angulo') },
            ]}
            onChange={mudarDirecao}
          />
        </Row>
        {dirModeVisivel === 'angulo' && !dirMode.mixed ? (
          <Row label={t('prd_fld_dir_angle')} htmlFor="p-slab-dir-angle">
            <NumField
              id="p-slab-dir-angle"
              value={(dirAngle.value * Math.PI) / 180}
              mixed={dirAngle.mixed}
              quantity="angle"
              onCommit={(v) => patch(ids, { direcaoArmadura: { modo: 'angulo', graus: grausDoCampoAngulo(v) } })}
            />
          </Row>
        ) : null}
        {dirModeVisivel === 'alinhada' && !dirMode.mixed ? (
          <>
            <Row label={t('prd_fld_dir_target')}>
              <span className="val">{dirAlvoTexto || t('prd_msg_dir_no_target')}</span>
            </Row>
            <div className="row">
              <Botao variante="small" ligado={dirPickActive} disabled={!single} onClick={armarDirecaoPick}>
                {dirAlvoTexto ? t('prd_btn_dir_pick_again') : t('prd_btn_dir_pick')}
              </Botao>
            </div>
            {dirPickActive ? <div className="hint">{t('prd_msg_dir_pick_hint')}</div> : null}
          </>
        ) : null}
      </Group>
      <Group title={t('prd_pgrp_construction')} open={false}>
        {type ? (
          <>
            {type.layers.map((l, i) => (
              <div className="prow ro" key={i}>
                <span className="lbl" title={fnLabels[l.function]}>{fnLabels[l.function]}</span>
                <span className="val soft" title={p.materials[l.materialId]?.name}>{fmt('smallLength', l.thickness)}</span>
              </div>
            ))}
          </>
        ) : (
          <div className="hint">{t('prd_msg_select_slabs_layers')}</div>
        )}
      </Group>
      <Group title={t('prd_pgrp_dimensions')}>
        {single ? (
          <>
            <Row label={t('prd_fld_plan_area')}><span className="val">{fmt('area', planOf(single))}</span></Row>
            <Row label={t('prd_fld_real_area')}><span className="val">{fmt('area', realArea(single, planOf(single)))}</span></Row>
            <Row label={t('prd_fld_perimeter')}><span className="val">{fmt('length', ringPerimeter(single.boundary))}</span></Row>
            <Row label={t('prd_fld_holes')}><span className="val">{single.holes.length}</span></Row>
          </>
        ) : (
          <>
            <Row label={t('prd_fld_plan_area')}><span className="val">{fmt('area', planArea)}</span></Row>
            <Row label={t('prd_fld_real_area')}><span className="val">{fmt('area', trueArea)}</span></Row>
            <Row label={t('prd_fld_perimeter_total')}><span className="val">{fmt('length', perimeter)}</span></Row>
          </>
        )}
      </Group>
      <Group title={t('prd_pgrp_identity')} open={false}>
        <Row label={t('prd_fld_comments')} htmlFor="p-scomm"><TextField id="p-scomm" value={comments.value} mixed={comments.mixed} onCommit={(v) => patch(ids, { comments: v })} /></Row>
      </Group>
    </>
  );
}
