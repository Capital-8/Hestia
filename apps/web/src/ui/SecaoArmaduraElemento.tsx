/* eslint-disable max-lines -- exceção de armadura do elemento, auxiliares de dados e indicador no painel no mesmo módulo. */
import { useId, useMemo, useState, type ReactElement } from 'react';
import {
  faixaEstrutural,
  ARMADURA_PADROES,
  PERNA_APOIO_LAJE_M,
  armaduraEfetiva,
  bordaBalancoLaje,
  beamTypeMap,
  clonarRegrasArmadura,
  columnTypeMap,
  findPileType,
  footingTypeMap,
  grausDirecaoLaje,
  isBeam,
  isColumn,
  isFloor,
  isFooting,
  isPile,
  isSlab,
  isWall,
  pileTypeMap,
  recobrimentoEfetivo,
  wallThicknessOf,
  type ArmaduraDef,
  type ApoioBordaLaje,
  type ArmaduraTipo,
  type Beam,
  type Column,
  type Floor,
  type Footing,
  type Pile,
  type Id,
  type Project,
  type Slab,
  type Wall,
  vizinhosDoApoioLaje,
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { pedirConfirmacao } from '../editor/confirmacaoPrompt.ts';
import { armaduraBalancoDoPainel, armadurasApoioDoPainel, editarArmaduraApoioLaje, editarArmaduraBalancoLaje } from '../editor/lajeArmaduras.ts';
import { abrirDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { t as translate, useI18n, useT, type Dict } from '../editor/i18n.ts';
import type { DialogKind } from '../editor/state.ts';
import { Aviso, Botao, CampoNumero, Dica, LinhaCampo, Lista, Secao, Segmentado } from './kit/index.ts';
import type { FormaSapataPrev, GeometriaPreviaArmadura, NivelPreviaArmadura } from './ArmaduraPrevia.tsx';
import { SecaoArmadura, type TipoArmaduraUI } from './SecaoArmadura.tsx';
import './secacaoArmaduraElemento.css';

export type ElementoArmadura = Column | Beam | Footing | Pile | Wall | Floor | Slab;

/** Texto no idioma ativo para funções fora de componentes. */
const t = (key: keyof Dict, args?: Record<string, string | number>): string => translate(useI18n.getState().lang, key, args);

export interface OpcaoOrigemArmadura {
  valor: Id;
  rotulo: string;
  origem: ElementoArmadura;
}

/** Tipo de armadura de UI correspondente ao elemento (mesmos nomes de kind). */
export function tipoArmaduraDoElemento(elemento: Pick<ElementoArmadura, 'kind'>): TipoArmaduraUI {
  return elemento.kind === 'pile' ? 'column' : elemento.kind;
}

/** Objeto de tipo do elemento no projeto (o modelo inicial da armadura). */
export function tipoDoElementoArmadura(project: Project, elemento: ElementoArmadura): ArmaduraTipo | undefined {
  switch (elemento.kind) {
    case 'column': return columnTypeMap(project)[elemento.typeId] ?? project.columnTypes?.[elemento.typeId];
    case 'beam': return beamTypeMap(project)[elemento.typeId] ?? project.beamTypes?.[elemento.typeId];
    case 'footing': return footingTypeMap(project)[elemento.typeId] ?? project.footingTypes?.[elemento.typeId];
    case 'pile': return pileTypeMap(project)[elemento.typeId] ?? findPileType(project, elemento.typeId);
    case 'wall': return project.wallTypes[elemento.typeId];
    case 'floor': return project.floorTypes[elemento.typeId];
    case 'slab': return project.slabTypes[elemento.typeId];
  }
}

/** Regras efetivas do elemento (próprias quando presentes, senão as do tipo). */
export function regrasEfetivasDoElemento(project: Project, elemento: ElementoArmadura): ArmaduraDef[] {
  const tipo = tipoDoElementoArmadura(project, elemento);
  return armaduraEfetiva(elemento, tipo);
}

/** Regras do tipo (modelo inicial) para o elemento. */
export function regrasDoTipoDoElemento(project: Project, elemento: ElementoArmadura): ArmaduraDef[] {
  const tipo = tipoDoElementoArmadura(project, elemento);
  return armaduraEfetiva(undefined, tipo);
}

/** Recobrimento padrão efetivo (mm) do elemento: próprio quando definido, senão o do tipo. */
export function recobrimentoEfetivoDoElemento(project: Project, elemento: ElementoArmadura): number | undefined {
  const tipo = tipoDoElementoArmadura(project, elemento);
  const v = recobrimentoEfetivo(elemento, tipo);
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** Elementos estruturais do projeto com o mesmo tipo do primeiro (alvos de "Aplicar a todos"). */
export function alvosAplicarMesmoTipo(project: Project, primeiro: ElementoArmadura): Id[] {
  return Object.values(project.elements)
    .filter(
      (e): e is ElementoArmadura =>
        isColumn(e) || isBeam(e) || isFooting(e) || isPile(e) || isWall(e) || isFloor(e) || isSlab(e),
    )
    .filter((e) => e.kind === primeiro.kind && e.typeId === primeiro.typeId)
    .map((e) => e.id);
}

/** Outros elementos estruturais do mesmo tipo (kind) com marca preenchida (para "Copiar de outro elemento (por marca)"). */
export function opcoesOrigemArmadura(project: Project, idsSelecionados: readonly Id[]): OpcaoOrigemArmadura[] {
  const selecionados = new Set(idsSelecionados);
  const tipos = new Set<ElementoArmadura['kind']>();
  for (const id of selecionados) {
    const e = project.elements[id];
    if (!e) continue;
    if (isColumn(e) || isBeam(e) || isFooting(e) || isPile(e) || isWall(e) || isFloor(e) || isSlab(e)) tipos.add(e.kind);
  }
  if (tipos.size === 0) return [];
  const out: OpcaoOrigemArmadura[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || selecionados.has(e.id)) continue;
    if (!(isColumn(e) || isBeam(e) || isFooting(e) || isPile(e) || isWall(e) || isFloor(e) || isSlab(e))) continue;
    if (!tipos.has(e.kind)) continue;
    const marca = typeof e.marca === 'string' ? e.marca.trim() : '';
    if (!marca) continue;
    out.push({ valor: e.id, rotulo: marca, origem: e });
  }
  return out.sort((a, b) => (a.rotulo < b.rotulo ? -1 : a.rotulo > b.rotulo ? 1 : 0) || (a.valor < b.valor ? -1 : a.valor > b.valor ? 1 : 0));
}

/** Geometria real do tipo do elemento (m) para a prévia fiel da armadura. */
export function geometriaPreviaDoElemento(project: Project, elemento: ElementoArmadura): GeometriaPreviaArmadura | undefined {
  const tipo = tipoDoElementoArmadura(project, elemento);
  if (!tipo) return undefined;
  if (elemento.kind === 'column') {
    const t = tipo as ReturnType<typeof columnTypeMap>[string];
    return { shape: t.shape, widthM: t.width, depthM: t.depth };
  }
  if (elemento.kind === 'beam') {
    const t = tipo as ReturnType<typeof beamTypeMap>[string];
    return { shape: t.shape, widthM: t.width, depthM: t.depth };
  }
  if (elemento.kind === 'footing') {
    const t = tipo as ReturnType<typeof footingTypeMap>[string];
    const shape: FormaSapataPrev = t.shape === 'piramidal' || t.shape === 'blocoEstaca' ? t.shape : 'retangular';
    const pileMap = pileTypeMap(project);
    return {
      widthM: t.width,
      lengthM: t.length,
      thicknessM: t.thickness,
      shapeSapata: shape,
      topWidthM: t.topWidth,
      topLengthM: t.topLength,
      baseHeightM: t.baseHeight,
      piles: (t.piles ?? []).map((pl) => {
        const pt = pileMap[pl.pileTypeId] ?? findPileType(project, pl.pileTypeId);
        return {
          radiusM: pt.radiusM,
          x: pl.x,
          y: pl.y,
          penetracaoM: pl.penetracaoM,
          trechoAbaixoM: pl.trechoAbaixoM,
          secaoArmadura: pt.secaoArmadura,
          armadura: pt.armadura ?? [],
        };
      }),
    };
  }
  if (elemento.kind === 'pile') {
    const t = pileTypeMap(project)[elemento.typeId] ?? findPileType(project, elemento.typeId);
    return {
      shape: 'round',
      widthM: t.radiusM * 2,
      depthM: t.radiusM * 2,
      ...(t.secaoArmadura ? { secaoArmadura: t.secaoArmadura } : {}),
    };
  }
  if (elemento.kind === 'wall') {
    const t = project.wallTypes[elemento.typeId];
    return { thicknessM: t ? wallThicknessOf(t) : undefined };
  }
  if (elemento.kind === 'floor') {
    const t = project.floorTypes[elemento.typeId];
    return { thicknessM: t ? faixaEstrutural(t).espessura : undefined };
  }
  const t = project.slabTypes[elemento.typeId];
  if (elemento.kind === 'slab') {
    return {
      thicknessM: t ? faixaEstrutural(t).espessura : undefined,
      direcaoGraus: grausDirecaoLaje(project, elemento),
      ...(elemento.direcaoArmadura ? { direcaoArmadura: elemento.direcaoArmadura } : {}),
    };
  }
  return { thicknessM: t ? faixaEstrutural(t).espessura : undefined };
}

/** Volta os elementos a usar a armadura do tipo (limpa a exceção própria e o recobrimento próprio). */
export function usarArmaduraDoTipoDosElementos(ids: readonly Id[]): void {
  editor.store.exec({ type: 'setElementArmadura', ids: [...ids], armadura: null, recobrimentoMm: null });
}

/** Cria a armadura própria copiando o modelo inicial do tipo (sem tocar no que já é próprio). */
export function tornarArmaduraPropriaDosElementos(elementos: readonly ElementoArmadura[], projeto?: Project): void {
  const proj = projeto ?? editor.project;
  if (elementos.length === 0) return;
  editor.store.transaction(t('arm_elem_propria'), () => {
    for (const el of elementos) {
      if (el.armadura !== undefined) continue;
      const tp = tipoDoElementoArmadura(proj, el);
      const regras = clonarRegrasArmadura(armaduraEfetiva(undefined, tp));
      const rec = recobrimentoEfetivo(undefined, tp);
      const recVal = typeof rec === 'number' && Number.isFinite(rec) ? rec : null;
      editor.store.exec({
        type: 'setElementArmadura',
        ids: [el.id],
        armadura: regras,
        ...(el.recobrimentoMm === undefined ? { recobrimentoMm: recVal } : {}),
      });
    }
  });
}

/** Copia o modelo do tipo para a armadura própria dos elementos. */
export function copiarArmaduraDoTipoDosElementos(elementos: readonly ElementoArmadura[], projeto?: Project): void {
  const proj = projeto ?? editor.project;
  if (elementos.length === 0) return;
  editor.store.transaction(t('arm_elem_copiar_tipo'), () => {
    for (const el of elementos) {
      const tp = tipoDoElementoArmadura(proj, el);
      const regras = clonarRegrasArmadura(armaduraEfetiva(undefined, tp));
      const rec = recobrimentoEfetivo(undefined, tp);
      editor.store.exec({
        type: 'setElementArmadura',
        ids: [el.id],
        armadura: regras,
        recobrimentoMm: typeof rec === 'number' && Number.isFinite(rec) ? rec : null,
      });
    }
  });
}

/** Copia a armadura efetiva (e o recobrimento) de outro elemento para os elementos dados. */
export function copiarArmaduraDeOutroParaElementos(
  elementos: readonly ElementoArmadura[],
  origem: ElementoArmadura,
  projeto?: Project,
): void {
  const proj = projeto ?? editor.project;
  if (elementos.length === 0) return;
  const ids = elementos.map((e) => e.id);
  const tpOrigem = tipoDoElementoArmadura(proj, origem);
  const regras = clonarRegrasArmadura(armaduraEfetiva(origem, tpOrigem));
  const rec = recobrimentoEfetivo(origem, tpOrigem);
  editor.store.exec({
    type: 'setElementArmadura',
    ids,
    armadura: regras,
    recobrimentoMm: typeof rec === 'number' && Number.isFinite(rec) ? rec : null,
  });
}

/** Pede confirmação (com a contagem) e copia de outro elemento para os elementos do diálogo. */
export async function copiarArmaduraDeOutroComConfirmacao(
  elementos: readonly ElementoArmadura[],
  origem: ElementoArmadura,
  projeto?: Project,
): Promise<boolean> {
  const proj = projeto ?? editor.project;
  const ids = elementos.map((e) => e.id);
  const rotulo = typeof origem.marca === 'string' && origem.marca.trim() ? origem.marca.trim() : origem.id;
  const pergunta = t('arm_elem_confirm_copiar_outro', { origem: rotulo, n: ids.length });
  const ok = await pedirConfirmacao(pergunta);
  if (!ok) return false;
  copiarArmaduraDeOutroParaElementos(elementos, origem, proj);
  return true;
}

/** Aplica a armadura efetiva do elemento a todos os elementos estruturais do mesmo tipo. */
export function aplicarArmaduraAMesmoTipo(primeiro: ElementoArmadura, projeto?: Project): void {
  const proj = projeto ?? editor.project;
  const alvos = alvosAplicarMesmoTipo(proj, primeiro);
  if (alvos.length === 0) return;
  const tp = tipoDoElementoArmadura(proj, primeiro);
  const regras = clonarRegrasArmadura(armaduraEfetiva(primeiro, tp));
  const rec = recobrimentoEfetivo(primeiro, tp);
  editor.store.exec({
    type: 'setElementArmadura',
    ids: alvos,
    armadura: regras,
    recobrimentoMm: typeof rec === 'number' && Number.isFinite(rec) ? rec : null,
  });
}

/** Pede confirmação (com a contagem) e aplica a armadura ao mesmo tipo. */
export async function aplicarArmaduraAMesmoTipoComConfirmacao(primeiro: ElementoArmadura, projeto?: Project): Promise<boolean> {
  const proj = projeto ?? editor.project;
  const alvos = alvosAplicarMesmoTipo(proj, primeiro);
  if (alvos.length === 0) return false;
  const pergunta = t('arm_elem_confirm_aplicar_tipo', { n: alvos.length });
  const ok = await pedirConfirmacao(pergunta);
  if (!ok) return false;
  aplicarArmaduraAMesmoTipo(primeiro, proj);
  return true;
}

/** Altera as regras da armadura própria dos elementos (só vale quando já são próprios). */
export function alterarRegrasArmaduraDosElementos(
  elementos: readonly ElementoArmadura[],
  regras: ArmaduraDef[],
  projeto?: Project,
): void {
  const proj = projeto ?? editor.project;
  if (elementos.length === 0) return;
  editor.store.transaction(t('arm_elem_propria'), () => {
    for (const el of elementos) {
      const atual = proj.elements[el.id];
      if (!atual || !(isColumn(atual) || isBeam(atual) || isFooting(atual) || isPile(atual) || isWall(atual) || isFloor(atual) || isSlab(atual))) continue;
      if (atual.armadura === undefined) continue;
      editor.store.exec({ type: 'setElementArmadura', ids: [el.id], armadura: regras });
    }
  });
}

/** Define (ou limpa) o recobrimento próprio dos elementos, mantendo as regras exibidas. */
export function definirRecobrimentoArmaduraDosElementos(
  ids: readonly Id[],
  regrasExibidas: readonly ArmaduraDef[],
  valor: number | null,
): void {
  if (ids.length === 0) return;
  editor.store.exec({
    type: 'setElementArmadura',
    ids: [...ids],
    armadura: clonarRegrasArmadura(regrasExibidas),
    recobrimentoMm: valor === null ? null : Math.round(valor),
  });
}

interface SecaoArmaduraApoioLajeElementoProps {
  elemento: Slab;
  idPrefix?: string;
}

/** Seção da armadura sobre vigas e do balanço de UMA laje no diálogo "Editar tipo" (valores da laje, nunca do tipo). */
export function SecaoArmaduraApoioLajeElemento({ elemento, idPrefix }: SecaoArmaduraApoioLajeElementoProps): ReactElement {
  const { t } = useT();
  const p = useProject();
  const baseId = idPrefix ?? 'slab-rebar';
  const apoioArmaduras = armadurasApoioDoPainel(elemento, p);
  const balancoArmadura = elemento.balanco ? armaduraBalancoDoPainel(elemento) : null;
  const rotuloUndoApoio = t('prd_undo_slab_support_rebar');
  const rotuloUndoBalanco = t('prd_undo_slab_cantilever_rebar');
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
  const nomesVizinhos = (apoio: ApoioBordaLaje): string[] =>
    apoio.tipo !== 'livre' && apoio.vigaId
      ? [...new Set(vizinhosDoApoioLaje(p, elemento, apoio).map((v) => nomeDaLaje(v.slab)))]
      : [];
  const rotuloBalancoDentro = ((): string => {
    const borda = bordaBalancoLaje(elemento);
    const apoio = borda === null ? undefined : elemento.apoiosBorda?.find((a) => a.borda === borda);
    const nomes = apoio ? nomesVizinhos(apoio) : [];
    return nomes.length > 0
      ? t('prd_fld_slab_balanco_inside_named', { name: nomes.join(' / ') })
      : t('prd_fld_slab_rebar_len_no_panel');
  })();
  return (
    <>
      <Secao titulo={t('prd_pgrp_slab_support_rebar')} recolhivel aberta estadoId={`${baseId}-apoio`}>
        <Dica>{t('prd_msg_slab_rebar_starting_point')}</Dica>
        {apoioArmaduras.length === 0 ? <Dica>{t('prd_msg_slab_no_supports')}</Dica> : null}
        {apoioArmaduras.map(({ apoio, item, vizinhoId }) => {
          const fieldBase = vizinhoId !== undefined ? `p-slab-ap-${apoio.borda}-${vizinhoId}` : `p-slab-ap-${apoio.borda}`;
          const face = apoio.tipo === 'face';
          const apoioRef = {
            borda: apoio.borda,
            tipo: apoio.tipo,
            ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
            ...(vizinhoId !== undefined ? { vizinhoId } : {}),
          };
          const nomeVizinho = vizinhoId !== undefined ? (p.elements[vizinhoId] as Slab | undefined) : undefined;
          const nomes = face ? [] : vizinhoId !== undefined && nomeVizinho ? [nomeDaLaje(nomeVizinho)] : nomesVizinhos(apoio);
          const rotuloDono = t('prd_fld_slab_rebar_len_side', { name: nomeDaLaje(elemento) });
          const rotuloOutro = nomes.length > 0
            ? t('prd_fld_slab_rebar_len_side', { name: nomes.join(' / ') })
            : t('prd_fld_slab_rebar_len_no_panel');
          return (
            <div key={`${apoio.borda}-${apoio.vigaId ?? ''}-${vizinhoId ?? ''}`}>
              <LinhaCampo rotulo={t('prd_fld_slab_edge', { n: apoio.borda + 1 })}><span>{apoioTexto(apoio)}</span></LinhaCampo>
              <LinhaCampo rotulo={t('prd_fld_slab_rebar_diameter')} id={`${fieldBase}-bitola`}>
                {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
                {(id) => <CampoNumero id={id} value={item.bitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraApoioLaje(editor.store, elemento.id, apoioRef, { bitolaMm: v }, rotuloUndoApoio)} />}
              </LinhaCampo>
              <LinhaCampo rotulo={t('prd_fld_slab_rebar_spacing')} id={`${fieldBase}-esp`}>
                {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
                {(id) => <CampoNumero id={id} value={item.espacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraApoioLaje(editor.store, elemento.id, apoioRef, { espacamentoCm: v }, rotuloUndoApoio)} />}
              </LinhaCampo>
              <LinhaCampo rotulo={rotuloDono} id={`${fieldBase}-esq`}>
                {(id) => <CampoNumero id={id} value={item.esquerdaM} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, elemento.id, apoioRef, { esquerdaM: v }, rotuloUndoApoio)} />}
              </LinhaCampo>
              {!face ? (
                <LinhaCampo rotulo={rotuloOutro} id={`${fieldBase}-dir`}>
                  {(id) => <CampoNumero id={id} value={item.direitaM} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, elemento.id, apoioRef, { direitaM: v }, rotuloUndoApoio)} />}
                </LinhaCampo>
              ) : null}
              <LinhaCampo rotulo={t('prd_fld_slab_rebar_leg')} id={`${fieldBase}-perna`}>
                {(id) => <CampoNumero id={id} value={item.pernaM ?? PERNA_APOIO_LAJE_M} quantity="length" min={0} onCommit={(v) => editarArmaduraApoioLaje(editor.store, elemento.id, apoioRef, { pernaM: v }, rotuloUndoApoio)} />}
              </LinhaCampo>
            </div>
          );
        })}
      </Secao>
      {elemento.balanco && balancoArmadura ? (
        <Secao titulo={t('prd_pgrp_slab_cantilever_rebar')} recolhivel aberta estadoId={`${baseId}-balanco`}>
          <Dica>{t('prd_msg_slab_rebar_starting_point')}</Dica>
          <LinhaCampo rotulo={t('prd_fld_slab_rebar_diameter')} id="p-slab-bal-bitola">
            {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
            {(id) => <CampoNumero id={id} value={balancoArmadura.bitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { bitolaMm: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={t('prd_fld_slab_rebar_spacing')} id="p-slab-bal-esp">
            {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
            {(id) => <CampoNumero id={id} value={balancoArmadura.espacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { espacamentoCm: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={rotuloBalancoDentro} id="p-slab-bal-dentro">
            {(id) => <CampoNumero id={id} value={balancoArmadura.dentroPainelM} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { dentroPainelM: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={t('prd_fld_slab_balanco_bend')} id="p-slab-bal-dobra">
            {(id) => <CampoNumero id={id} value={balancoArmadura.dobraPontaM} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { dobraPontaM: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={t('prd_fld_slab_rebar_leg')} id="p-slab-bal-perna">
            {(id) => <CampoNumero id={id} value={balancoArmadura.pernaM ?? PERNA_APOIO_LAJE_M} quantity="length" min={0} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { pernaM: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={t('prd_fld_slab_balanco_dist_diameter')} id="p-slab-bal-dist-bitola">
            {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
            {(id) => <CampoNumero id={id} value={balancoArmadura.distBitolaMm} unit="mm" decimals={1} min={4} max={40} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { distBitolaMm: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
          <LinhaCampo rotulo={t('prd_fld_slab_balanco_dist_spacing')} id="p-slab-bal-dist-esp">
            {/* units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas */}
            {(id) => <CampoNumero id={id} value={balancoArmadura.distEspacamentoCm} unit="cm" decimals={1} min={5} max={50} onCommit={(v) => editarArmaduraBalancoLaje(editor.store, elemento.id, { distEspacamentoCm: v }, rotuloUndoBalanco)} />}
          </LinhaCampo>
        </Secao>
      ) : null}
    </>
  );
}

interface SecaoExcecaoElementoProps {
  elemento: ElementoArmadura;
  /** Projeto opcional (testes/render isolado); no editor vem de `useProject`. */
  projeto?: Project;
  idPrefix?: string;
}

/**
 * Seção "Exceção neste elemento" no topo do diálogo "Editar tipo" aberto a partir de um elemento selecionado:
 * alternância "Usar a do tipo / Própria", cópia do tipo/outro elemento (por marca), aplicação a todos do mesmo tipo
 * e o editor/prévia reutilizado de `SecaoArmadura` (só quando Própria).
 */
export function SecaoExcecaoElemento({ elemento, projeto, idPrefix }: SecaoExcecaoElementoProps): ReactElement | null {
  const { t } = useT();
  const p = useProject();
  const proj = projeto ?? p;
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = idPrefix ?? `arm-el-${autoId || 'secao'}`;
  const [origemSel, setOrigemSel] = useState<Id>('');
  const [erro, setErro] = useState<string | null>(null);
  const ids = useMemo(() => [elemento.id], [elemento.id]);
  const opcoes = useMemo(() => opcoesOrigemArmadura(proj, ids), [proj, ids]);
  const niveis = useMemo<NivelPreviaArmadura[]>(
    () => proj.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation })),
    [proj.levels],
  );
  const tipo = tipoArmaduraDoElemento(elemento);
  const tipoObj = tipoDoElementoArmadura(proj, elemento);
  const regrasTipo = armaduraEfetiva(undefined, tipoObj);
  const regrasProprias = armaduraEfetiva(elemento, tipoObj);
  const modo: 'tipo' | 'propria' = elemento.armadura !== undefined ? 'propria' : 'tipo';
  const regrasExibidas = modo === 'propria' ? regrasProprias : regrasTipo;
  const geometria = useMemo(() => geometriaPreviaDoElemento(proj, elemento), [proj, elemento]);
  const formaSapata = tipo === 'footing' ? (geometria?.shapeSapata ?? 'retangular') : undefined;
  const recTipo = recobrimentoEfetivo(undefined, tipoObj);
  const recTipoNum = typeof recTipo === 'number' && Number.isFinite(recTipo) ? recTipo : undefined;
  const recProprio = typeof elemento.recobrimentoMm === 'number' ? elemento.recobrimentoMm : null;
  const origemAtual = opcoes.some((o) => o.valor === origemSel) ? origemSel : (opcoes[0]?.valor ?? '');

  if (!elemento) return null;

  const executar = (fn: () => void): void => {
    try {
      setErro(null);
      fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };

  const usarTipo = (): void => {
    executar(() => {
      usarArmaduraDoTipoDosElementos(ids);
    });
  };

  const usarPropria = (): void => {
    executar(() => {
      tornarArmaduraPropriaDosElementos([elemento], proj);
    });
  };

  const copiarDoTipo = (): void => {
    executar(() => {
      copiarArmaduraDoTipoDosElementos([elemento], proj);
    });
  };

  const copiarDeOutro = (): void => {
    const escolha = opcoes.find((o) => o.valor === origemAtual);
    if (!escolha) return;
    void copiarArmaduraDeOutroComConfirmacao([elemento], escolha.origem, proj)
      .then((ok) => {
        if (ok) setErro(null);
      })
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)));
  };

  const aplicarAMesmoTipo = (): void => {
    void aplicarArmaduraAMesmoTipoComConfirmacao(elemento, proj)
      .then((ok) => {
        if (ok) setErro(null);
      })
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)));
  };

  const mudarRegras = (regras: ArmaduraDef[]): void => {
    if (modo !== 'propria') return;
    executar(() => {
      alterarRegrasArmaduraDosElementos([elemento], regras, proj);
    });
  };

  const mudarRecobrimento = (valor: number): void => {
    executar(() => {
      definirRecobrimentoArmaduraDosElementos(ids, regrasExibidas, valor);
    });
  };

  const limparRecobrimento = (): void => {
    executar(() => {
      definirRecobrimentoArmaduraDosElementos(ids, regrasExibidas, null);
    });
  };

  return (
    <div className="arm-el" data-testid="arm-excecao-elemento">
      <Secao titulo={t('arm_elem_excecao_titulo')} recolhivel estadoId="armadura-elemento">
        <LinhaCampo rotulo={t('arm_elem_toggle')}>
          {() => (
            <div className="arm-el-modo">
              <Segmentado<'tipo' | 'propria'>
                value={modo}
                ariaLabel={t('arm_elem_toggle')}
                opcoes={[
                  { valor: 'tipo', rotulo: t('arm_elem_usar_tipo_curto'), titulo: t('arm_elem_usar_tipo') },
                  { valor: 'propria', rotulo: t('arm_elem_propria_curta'), titulo: t('arm_elem_propria') },
                ]}
                onChange={(v) => (v === 'tipo' ? usarTipo() : usarPropria())}
              />
            </div>
          )}
        </LinhaCampo>
        <Dica>{modo === 'tipo' ? t('arm_elem_dica_tipo') : t('arm_elem_dica_propria')}</Dica>
        <div className="arm-el-acoes">
          <Botao variante="small" onClick={copiarDoTipo}>{t('arm_elem_copiar_tipo')}</Botao>
          <Botao variante="small" onClick={aplicarAMesmoTipo}>{t('arm_elem_aplicar_tipo')}</Botao>
        </div>
        <div className="arm-el-origem">
          <LinhaCampo rotulo={t('arm_elem_origem')} id={`${baseId}-origem`}>
            {(id) =>
              opcoes.length === 0 ? (
                <>
                  <Lista
                    id={id}
                    value=""
                    opcoes={[]}
                    disabled
                    ariaLabel={t('arm_elem_origem')}
                    onChange={() => {}}
                  />
                  <span className="arm-el-vazio">{t('arm_elem_sem_outro')}</span>
                </>
              ) : (
                <Lista
                  id={id}
                  value={origemAtual}
                  opcoes={opcoes.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
                  ariaLabel={t('arm_elem_origem')}
                  onChange={setOrigemSel}
                />
              )
            }
          </LinhaCampo>
          {opcoes.length > 0 && (
            <Botao variante="small" onClick={copiarDeOutro}>{t('arm_elem_copiar_outro')}</Botao>
          )}
        </div>
        {modo === 'propria' && (
          <LinhaCampo rotulo={t('arm_elem_recobrimento')} id={`${baseId}-rec`}>
            {(id) => (
              <CampoNumero
                id={id}
                value={recProprio}
                decimals={0}
                unit="mm" // units-ok: ferragem em mm (bitola, cobrimento) e cm (espaçamento) por convenção, como nas folhas
                min={10}
                max={100}
                placeholder={String(recTipoNum ?? ARMADURA_PADROES.recobrimentoMm)}
                onCommit={mudarRecobrimento}
                onClear={limparRecobrimento}
              />
            )}
          </LinhaCampo>
        )}
        {erro && <Aviso nivel="erro">{erro}</Aviso>}
        {modo === 'propria' && (
          <SecaoArmadura
            tipo={tipo}
            regras={regrasExibidas}
            onChange={mudarRegras}
            idPrefix={`${baseId}-arm`}
            geometria={geometria}
            formaSapata={formaSapata}
            niveis={niveis}
            semTitulo
          />
        )}
      </Secao>
      {isSlab(elemento) ? <SecaoArmaduraApoioLajeElemento elemento={elemento} idPrefix={baseId} /> : null}
    </div>
  );
}

const DIALOGO_DO_TIPO: Record<ElementoArmadura['kind'], DialogKind> = {
  column: 'columnType',
  beam: 'beamType',
  footing: 'footingType',
  pile: 'pileType',
  wall: 'wallType',
  floor: 'floorType',
  slab: 'slabType',
};

/** Abre o diálogo "Editar tipo" do elemento selecionado (para editar a exceção de armadura dele). */
export function abrirDialogoDoElemento(elemento: ElementoArmadura): void {
  abrirDialogoDeTipo(DIALOGO_DO_TIPO[elemento.kind], elemento.typeId, elemento.id);
}

/** Indicador discreto (uma linha) no painel de propriedades, só quando o elemento tem armadura própria. */
export function IndicadorArmaduraPropria({ elemento }: { elemento?: ElementoArmadura | null }): ReactElement | null {
  const { t } = useT();
  if (!elemento || elemento.armadura === undefined) return null;
  return (
    <div className="prop-arm-propria" data-testid="arm-propria-indicador">
      <Botao variante="small" onClick={() => abrirDialogoDoElemento(elemento)}>
        {t('arm_elem_indicador')}
      </Botao>
    </div>
  );
}

/** Seção de exceção exibida no topo do diálogo de tipo, apenas quando ele foi aberto a partir de um elemento. */
export function ExcecaoDoElementoDialogo({ elementoId, typeId, idPrefix }: { elementoId?: Id | null; typeId: string; idPrefix?: string }): ReactElement | null {
  const p = useProject();
  if (!elementoId) return null;
  const el = p.elements[elementoId];
  if (!el || !(isColumn(el) || isBeam(el) || isFooting(el) || isPile(el) || isWall(el) || isFloor(el) || isSlab(el))) return null;
  if (el.typeId !== typeId) return null;
  return <SecaoExcecaoElemento elemento={el} idPrefix={idPrefix} />;
}
