import { useId, useMemo, useState, type ReactElement } from 'react';
import {
  ARMADURA_PADROES,
  armaduraEfetiva,
  atribuicoesDeMarcasEstruturais,
  beamTypeMap,
  clonarRegrasArmadura,
  columnTypeMap,
  findPileType,
  floorTypeThickness,
  footingTypeMap,
  isBeam,
  isColumn,
  isFloor,
  isFooting,
  isPile,
  isSlab,
  isWall,
  pileTypeMap,
  recobrimentoEfetivo,
  slabTypeThickness,
  wallThicknessOf,
  type ArmaduraDef,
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
} from '@hestia/model';
import { editor, useProject } from '../editor/controller.ts';
import { pedirConfirmacao } from '../editor/confirmacaoPrompt.ts';
import { useT } from '../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao, Segmentado } from './kit/index.ts';
import type { FormaSapataPrev, GeometriaPreviaArmadura, NivelPreviaArmadura } from './ArmaduraPrevia.tsx';
import { SecaoArmadura, type TipoArmaduraUI } from './SecaoArmadura.tsx';
import './secacaoArmaduraElemento.css';

export type ElementoArmadura = Column | Beam | Footing | Pile | Wall | Floor | Slab;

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

/** Outros elementos estruturais com marca preenchida (para "Copiar de outro elemento (por marca)"). */
export function opcoesOrigemArmadura(project: Project, idsSelecionados: readonly Id[]): OpcaoOrigemArmadura[] {
  const selecionados = new Set(idsSelecionados);
  const out: OpcaoOrigemArmadura[] = [];
  for (const e of Object.values(project.elements)) {
    if (!e || selecionados.has(e.id)) continue;
    if (!(isColumn(e) || isBeam(e) || isFooting(e) || isPile(e) || isWall(e) || isFloor(e) || isSlab(e))) continue;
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
    return { thicknessM: t ? floorTypeThickness(t) : undefined };
  }
  const t = project.slabTypes[elemento.typeId];
  return { thicknessM: t ? slabTypeThickness(t) : undefined };
}

interface SecaoArmaduraElementoProps {
  elementos: readonly ElementoArmadura[];
  /** Projeto opcional (testes/render isolado); no editor vem de `useProject`. */
  projeto?: Project;
  idPrefix?: string;
}

/**
 * Seção de armadura do ELEMENTO nas propriedades (pilar, viga, sapata, parede, piso, laje): marca estrutural + botão
 * "Numerar marcas", alternância "Usar a do tipo" / "Armadura própria deste elemento", cópia do tipo/outro elemento (por
 * marca), aplicação a todos os elementos do mesmo tipo e o editor/prévia reutilizado de `SecaoArmadura`.
 */
export function SecaoArmaduraElemento({ elementos, projeto, idPrefix }: SecaoArmaduraElementoProps): ReactElement | null {
  const { t } = useT();
  const p = useProject();
  const proj = projeto ?? p;
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = idPrefix ?? `arm-el-${autoId || 'secao'}`;
  const [origemSel, setOrigemSel] = useState<Id>('');
  const [erro, setErro] = useState<string | null>(null);
  const ids = useMemo(() => elementos.map((e) => e.id), [elementos]);
  const chaveIds = ids.join(',');
  const opcoes = useMemo(
    () => opcoesOrigemArmadura(proj, chaveIds ? chaveIds.split(',') : []),
    [proj, chaveIds],
  );
  const niveis = useMemo<NivelPreviaArmadura[]>(
    () => proj.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation })),
    [proj.levels],
  );
  const primeiro = elementos[0];
  const tipo = primeiro ? tipoArmaduraDoElemento(primeiro) : 'column';
  const tipoObj = primeiro ? tipoDoElementoArmadura(proj, primeiro) : undefined;
  const regrasTipo = primeiro ? armaduraEfetiva(undefined, tipoObj) : [];
  const regrasProprias = primeiro ? armaduraEfetiva(primeiro, tipoObj) : [];
  const algumProprio = elementos.some((e) => e.armadura !== undefined);
  const modo: 'tipo' | 'propria' = algumProprio ? 'propria' : 'tipo';
  const regrasExibidas = modo === 'propria' ? regrasProprias : regrasTipo;
  const geometria = useMemo(
    () => (primeiro ? geometriaPreviaDoElemento(proj, primeiro) : undefined),
    [proj, primeiro],
  );
  const formaSapata = tipo === 'footing' ? (geometria?.shapeSapata ?? 'retangular') : undefined;
  const marcas = elementos.map((e) => (typeof e.marca === 'string' ? e.marca.trim() : ''));
  const marcaComum = marcas.every((m) => m === marcas[0]) ? (marcas[0] ?? '') : '';
  const marcaMixed = marcas.some((m) => m !== marcas[0]);
  const recTipo = primeiro ? recobrimentoEfetivo(undefined, tipoObj) : undefined;
  const recTipoNum = typeof recTipo === 'number' && Number.isFinite(recTipo) ? recTipo : undefined;
  const recProprio = primeiro && typeof primeiro.recobrimentoMm === 'number' ? primeiro.recobrimentoMm : null;
  const origemAtual = opcoes.some((o) => o.valor === origemSel) ? origemSel : (opcoes[0]?.valor ?? '');

  if (!primeiro) return null;

  const executar = (fn: () => void): void => {
    try {
      setErro(null);
      fn();
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e));
    }
  };

  const patchMarcas = (valor: string): void => {
    executar(() => {
      editor.store.transaction(t('str_fld_marca'), () => {
        for (const el of elementos) editor.store.exec({ type: 'updateElements', ids: [el.id], patch: { marca: valor } });
      });
    });
  };

  const numerar = (): void => {
    executar(() => {
      const tipos = [...new Set(elementos.map((e) => e.kind))];
      const assignments = atribuicoesDeMarcasEstruturais(proj, { tipos });
      if (assignments.length > 0) editor.store.exec({ type: 'setMarcasEstruturais', assignments });
    });
  };

  const usarTipo = (): void => {
    executar(() => {
      editor.store.exec({ type: 'setElementArmadura', ids, armadura: null, recobrimentoMm: null });
    });
  };

  const usarPropria = (): void => {
    executar(() => {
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
    });
  };

  const copiarDoTipo = (): void => {
    executar(() => {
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
    });
  };

  const copiarDeOutro = (): void => {
    const escolha = opcoes.find((o) => o.valor === origemAtual);
    if (!escolha) return;
    const pergunta = t('arm_elem_confirm_copiar_outro', { origem: escolha.rotulo, n: ids.length });
    void pedirConfirmacao(pergunta).then((ok) => {
      if (!ok) return;
      executar(() => {
        const origem = escolha.origem;
        const tpOrigem = tipoDoElementoArmadura(proj, origem);
        const regras = clonarRegrasArmadura(armaduraEfetiva(origem, tpOrigem));
        const rec = recobrimentoEfetivo(origem, tpOrigem);
        editor.store.exec({
          type: 'setElementArmadura',
          ids,
          armadura: regras,
          recobrimentoMm: typeof rec === 'number' && Number.isFinite(rec) ? rec : null,
        });
      });
    });
  };

  const aplicarAMesmoTipo = (): void => {
    const alvos = alvosAplicarMesmoTipo(proj, primeiro);
    if (alvos.length === 0) return;
    const pergunta = t('arm_elem_confirm_aplicar_tipo', { n: alvos.length });
    void pedirConfirmacao(pergunta).then((ok) => {
      if (!ok) return;
      executar(() => {
        const tp = tipoDoElementoArmadura(proj, primeiro);
        const regras = clonarRegrasArmadura(armaduraEfetiva(primeiro, tp));
        const rec = recobrimentoEfetivo(primeiro, tp);
        editor.store.exec({
          type: 'setElementArmadura',
          ids: alvos,
          armadura: regras,
          recobrimentoMm: typeof rec === 'number' && Number.isFinite(rec) ? rec : null,
        });
      });
    });
  };

  const mudarRegras = (regras: ArmaduraDef[]): void => {
    if (modo !== 'propria') return;
    executar(() => {
      editor.store.transaction(t('arm_elem_propria'), () => {
        for (const el of elementos) {
          editor.store.exec({ type: 'setElementArmadura', ids: [el.id], armadura: regras });
        }
      });
    });
  };

  const mudarRecobrimento = (valor: number): void => {
    const regras = clonarRegrasArmadura(regrasExibidas);
    executar(() => {
      editor.store.exec({
        type: 'setElementArmadura',
        ids,
        armadura: regras,
        recobrimentoMm: Math.round(valor),
      });
    });
  };

  const limparRecobrimento = (): void => {
    const regras = clonarRegrasArmadura(regrasExibidas);
    executar(() => {
      editor.store.exec({ type: 'setElementArmadura', ids, armadura: regras, recobrimentoMm: null });
    });
  };

  return (
    <div className="arm-el">
      <Secao titulo={t('arm_titulo')} recolhivel estadoId="armadura-elemento">
        <div className="arm-el-cab">
          <LinhaCampo rotulo={t('str_fld_marca')} id={`${baseId}-marca`}>
            {(id) => (
              <CampoTexto
                id={id}
                value={marcaComum}
                mixed={marcaMixed}
                onCommit={patchMarcas}
              />
            )}
          </LinhaCampo>
          <Botao variante="small" onClick={numerar} title={t('str_btn_numerar_marcas')}>
            {t('str_btn_numerar_marcas')}
          </Botao>
        </div>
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
                <span className="arm-el-vazio">{t('arm_elem_sem_outro')}</span>
              ) : (
                <Lista
                  id={id}
                  value={origemAtual}
                  opcoes={opcoes.map((o) => ({ valor: o.valor, rotulo: o.rotulo }))}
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
                unit="mm"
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
        <SecaoArmadura
          tipo={tipo}
          regras={regrasExibidas}
          onChange={mudarRegras}
          disabled={modo === 'tipo'}
          idPrefix={`${baseId}-arm`}
          geometria={geometria}
          formaSapata={formaSapata}
          niveis={niveis}
          semTitulo
        />
      </Secao>
    </div>
  );
}
