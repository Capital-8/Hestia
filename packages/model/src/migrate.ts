import { normalizarFamiliaDeLuminaria } from './luminaria.ts';
import { normalizarOrigemCentroDoProjeto } from './origemCentro.ts';
import { normalizarMaterial } from './materialBlocks.ts';
import { DEFAULT_MATERIALS, createEmptyProject } from './defaults.ts';
import { DEFAULT_FLOOR_TYPES } from './floor.ts';
import { DEFAULT_CEILING_TYPES } from './ceiling.ts';
import { DEFAULT_SLAB_TYPES } from './slab.ts';
import { DEFAULT_ROOF_TYPES } from './roof.ts';
import { DEFAULT_STAIR_OPENING_MARGIN, DEFAULT_STAIR_POST_MATERIAL_ID, DEFAULT_STAIR_TREAD_OVERLAP, DEFAULT_STAIR_TYPES } from './stair.ts';
import { DEFAULT_AREA_SCALE, mergeAreaGraphics } from './viewProfile.ts';
import { DEFAULT_RAMP_TYPES } from './ramp.ts';
import { tiposGuardaCorpo } from './guardaCorpo.ts';
import { DEFAULT_COLUMN_TYPES } from './column.ts';
import { DEFAULT_BEAM_TYPES } from './beam.ts';
import { DEFAULT_FOOTING_TYPES, footingTypeMap } from './footing.ts';
import { DEFAULT_STAIR_CALC_RULE } from './stairTypes.ts';
import { migrarIdsEletrica } from './migrarIdsEletrica.ts';
import { comAliasesLegados, migrarIdsCatalogo } from './migrarIdsCatalogo.ts';
import { migrarIdsHidraulica } from './migrarIdsHidraulica.ts';
import { migrarMesasSeparadas } from './migrarMesasMoveis.ts';
import { migrarSimboloDaBanheira } from './migrarBanheira.ts';
import { migrarOpticaDoCatalogo } from './materialOpticaMigracao.ts';
import { SCHEMA_VERSION, type PlanSymbol, type Project } from './types.ts';
import { migrarConjuntosSimbolosDoArquivo } from './simbolosMigracao.ts';
import { DEFAULT_VIEW_RANGE } from './viewRange.ts';
import { compositionOfType } from './openingCompositionOf.ts';
import { defaultOpeningProfiles } from './openingProfiles.ts';
import type { OpeningType } from './openingTypes.ts';
import { normalizarSobreposicoes } from './sobreposicoes.ts';
import { unificarLocalizacaoComRender } from './localizacao.ts';
import {
  FILLED_REGION_TYPE_MASK,
  FILLED_REGION_TYPES_DEFAULT,
  filledRegionTypesDefault,
  legacyFilledRegionType,
  normalizeRegionHex,
  type FilledRegionType,
} from './filledRegionTypes.ts';
import type { DetailRegion } from './types.ts';
import { normalizarModulosDosQuadros } from './quadroModulos.ts';
import { normalizarInteriorDosQuadros } from './quadroInterior.ts';
import { retirarEspelhoDosQuadros } from './quadroPorta.ts';

type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Símbolo de planta de um tipo de abertura anterior ao campo `plan`: porta de duas folhas é dupla; porta de uma folha
 * é arco; janela de duas folhas é de correr; janela de uma folha é maxim-ar; janela sem folha é fixa.
 */
function planFromLegacy(t: Record<string, unknown>): PlanSymbol {
  const leaves = t.leaves;
  if (t.kind === 'window') return leaves === 2 ? 'sliding' : leaves === 1 ? 'casement' : 'fixed';
  return leaves === 2 ? 'double' : 'swing';
}

/** migrations[n] leva a versão n para n+1. Cada mudança de esquema acrescenta uma entrada e um teste. */
const migrations: Record<number, Migration> = {
  // v1 → v2: configuração de junção por extremidade e flecha de arco.
  1: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) {
      if (e.kind === 'wall') {
        elements[id] = {
          ...e,
          joinStart: e.joinStart ?? { kind: 'butt', flip: false },
          joinEnd: e.joinEnd ?? { kind: 'butt', flip: false },
          sag: typeof e.sag === 'number' ? e.sag : 0,
        };
      }
    }
    return { ...raw, elements };
  },
  // v2 → v3: configurações do projeto (tolerância de junção).
  2: (raw) => ({ ...raw, settings: { joinTolerance: 0.02, ...((raw.settings as object) ?? {}) } }),
  // v3 → v4: retorno de acabamentos (tipos de parede) e fechamento do vão (tipos de abertura).
  // Projetos antigos não tinham retorno: preservamos a geometria com 'none'/'inherit'.
  3: (raw) => {
    const wt = { ...((raw.wallTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(wt)) wt[id] = { wrapInserts: 'none', wrapEnds: 'none', ...t };
    const ot = { ...((raw.openingTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(ot)) ot[id] = { closure: 'inherit', ...t };
    return { ...raw, wallTypes: wt, openingTypes: ot };
  },
  // v4 → v5: faixas verticais nos tipos de parede.
  4: (raw) => {
    const wt = { ...((raw.wallTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(wt)) wt[id] = { strips: [], ...t };
    return { ...raw, wallTypes: wt };
  },
  // v5 → v6: cortes e elevações; perfil superior das paredes; custo e desempenho dos tipos de parede;
  // símbolo de planta das aberturas (derivado das folhas, pois o arquivo antigo não o tinha); configurações de
  // etiquetas, depuração de junção e nível de detalhe. Todos os defaults preservam a aparência anterior.
  5: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) if (e.kind === 'wall') elements[id] = { topProfile: null, ...e };
    const wallTypes = { ...((raw.wallTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(wallTypes)) {
      wallTypes[id] = { cost: 0, thermalU: null, acousticRw: null, fireRating: null, manufacturer: '', ...t };
    }
    const openingTypes = { ...((raw.openingTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(openingTypes)) openingTypes[id] = { plan: planFromLegacy(t), ...t };
    return {
      ...raw,
      elements,
      wallTypes,
      openingTypes,
      views: Array.isArray(raw.views) ? raw.views : [],
      settings: { showTags: false, debugJoins: false, detail: 'medium', ...((raw.settings as object) ?? {}) },
    };
  },
  // v6 → v7: pisos (tipos de piso padrão) e anexos de parede a piso (desligados nas paredes existentes).
  6: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) {
      if (e.kind === 'wall') elements[id] = { attachBottomToFloor: false, attachTopToFloor: false, ...e };
    }
    return { ...raw, elements, floorTypes: { ...Object.fromEntries(DEFAULT_FLOOR_TYPES.map((t) => [t.id, t])), ...((raw.floorTypes as object) ?? {}) } };
  },
  // v7 → v8: lajes (tipos de laje padrão).
  7: (raw) => ({ ...raw, slabTypes: { ...Object.fromEntries(DEFAULT_SLAB_TYPES.map((t) => [t.id, t])), ...((raw.slabTypes as object) ?? {}) } }),
  // v8 → v9: telhados (tipos padrão e materiais de cobertura).
  8: (raw) => ({
    ...raw,
    roofTypes: { ...Object.fromEntries(DEFAULT_ROOF_TYPES.map((t) => [t.id, t])), ...((raw.roofTypes as object) ?? {}) },
    materials: { ...Object.fromEntries(DEFAULT_MATERIALS.filter((m) => ['mat_telha_ceramica', 'mat_fibrocimento', 'mat_telha_metalica'].includes(m.id)).map((m) => [m.id, m])), ...((raw.materials as object) ?? {}) },
  }),
  // v9 → v10: telhados com inclinação por aresta, extrusão, junção e acabamentos de beiral.
  // Deriva `edgeSlopes` da forma antiga: hip = todas as arestas; gable = só as perpendiculares à cumeeira... as paralelas a
  // `dir` definem inclinação e as outras (empenas) não; shed = só a aresta mais baixa em relação a `dir`.
  9: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) {
      if (e.kind !== 'roof') continue;
      const b = (e.boundary as Array<{ x: number; y: number }>) ?? [];
      const dir = (e.dir as { x: number; y: number }) ?? { x: 1, y: 0 };
      const pct = typeof e.slopePercent === 'number' ? e.slopePercent : 30;
      const n = b.length;
      const mid = (i: number): { x: number; y: number } => ({ x: (b[i]!.x + b[(i + 1) % n]!.x) / 2, y: (b[i]!.y + b[(i + 1) % n]!.y) / 2 });
      const proj = (q: { x: number; y: number }): number => q.x * dir.x + q.y * dir.y;
      let edgeSlopes: Array<number | null> = b.map(() => pct);
      if (e.shape === 'gable') {
        edgeSlopes = b.map((_, i) => {
          const a = b[i]!;
          const c = b[(i + 1) % n]!;
          const l = Math.hypot(c.x - a.x, c.y - a.y) || 1;
          const along = Math.abs(((c.x - a.x) * dir.x + (c.y - a.y) * dir.y) / l);
          return along > 0.7 ? pct : null;
        });
      } else if (e.shape === 'shed' && n > 0) {
        let low = 0;
        for (let i = 1; i < n; i++) if (proj(mid(i)) < proj(mid(low))) low = i;
        edgeSlopes = b.map((_, i) => (i === low ? pct : null));
      }
      elements[id] = {
        edgeSlopes,
        edgeOverhangs: b.map(() => 0),
        profile: [],
        joinOthers: true,
        rafterCut: 'plumb',
        eave: { fascia: false, fasciaHeight: 0.2, gutter: false, soffit: false },
        ...e,
      };
    }
    return { ...raw, elements };
  },
  // v10 → v11: o tipo 'square' (Esquadro) saiu; tinha a mesma geometria do encosto. Vira 'butt', com a mesma ordem (flip).
  10: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) {
      if (e.kind !== 'wall') continue;
      const w = { ...e };
      for (const end of ['joinStart', 'joinEnd'] as const) {
        const cfg = w[end] as { kind?: unknown } | undefined;
        if (cfg?.kind === 'square') w[end] = { ...cfg, kind: 'butt' };
      }
      elements[id] = w;
    }
    return { ...raw, elements };
  },
  // v11 → v12: escadas (tipos padrão; projetos antigos não têm escadas nem tipos de escada).
  11: (raw) => ({ ...raw, stairTypes: { ...Object.fromEntries(DEFAULT_STAIR_TYPES.map((t) => [t.id, t])), ...((raw.stairTypes as object) ?? {}) } }),
  // v12 → v13: face inferior dos tipos de escada. Tipos existentes ganham 'smooth' (a face lisa é a que já era desenhada).
  12: (raw) => {
    const stairTypes = { ...((raw.stairTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(stairTypes)) stairTypes[id] = { undersideStyle: 'smooth', ...t };
    return { ...raw, stairTypes };
  },
  // v13 → v14: "Abrir laje" (booleano) vira o modo da abertura: ligada = pé-direito livre (furo de antes, com o mínimo do
  // tipo), desligada = sem furo. Os campos novos entram com o padrão (decisão 0011 §6).
  13: (raw) => {
    const elements = { ...((raw.elements as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, e] of Object.entries(elements)) {
      if (e.kind !== 'stair') continue;
      const { openSlab, ...rest } = e;
      elements[id] = {
        openingMode: openSlab === false ? 'none' : 'headroom',
        openingHeadroom: null,
        openingMargin: DEFAULT_STAIR_OPENING_MARGIN,
        openingRect: false,
        ...rest,
      };
    }
    return { ...raw, elements };
  },
  // v14 → v15: intervalo de vista por nível (decisão 0013). Níveis antigos ganham o padrão (topo 2,30 m, corte 1,20 m, base 0).
  14: (raw) => ({
    ...raw,
    levels: Array.isArray(raw.levels)
      ? (raw.levels as Array<Record<string, unknown>>).map((l) => ({ ...l, viewRange: l.viewRange ?? { ...DEFAULT_VIEW_RANGE } }))
      : raw.levels,
  }),
  // v15 → v16: escada caracol (decisão 0014 §8). Tipos existentes ganham a sobreposição e o material do poste padrão; os
  // dois tipos caracol entram e o material aço entra se faltar. Nada do arquivo com o mesmo id é sobrescrito.
  15: (raw) => {
    const own = (raw.stairTypes as Record<string, Record<string, unknown>>) ?? {};
    const stairTypes = {
      ...Object.fromEntries(DEFAULT_STAIR_TYPES.filter((t) => ['stt_caracol_monolitica', 'stt_caracol_poste'].includes(t.id)).map((t) => [t.id, t])),
      ...Object.fromEntries(
        Object.entries(own).map(([id, t]) => [id, { treadOverlap: DEFAULT_STAIR_TREAD_OVERLAP, postMaterialId: DEFAULT_STAIR_POST_MATERIAL_ID, ...t }]),
      ),
    };
    const materials = { ...Object.fromEntries(DEFAULT_MATERIALS.filter((m) => m.id === 'mat_aco').map((m) => [m.id, m])), ...((raw.materials as object) ?? {}) };
    return { ...raw, stairTypes, materials };
  },
  // v16 → v17: ambientes (Room). Guardados em `elements` (como pisos e lajes), então um arquivo v16 simplesmente não
  // os tem e nada precisa ser acrescentado: a migração só avança a versão e preserva o restante do arquivo.
  16: (raw) => ({ ...raw }),
  // v17 → v18: forros (Ceiling, decisão 0021). Tipos padrão acrescentados sem sobrescrever os do arquivo; o material PVC
  // entra no catálogo se faltar. Forros são elementos de `elements`, então arquivo antigo não tem nenhum a converter.
  17: (raw) => {
    const own = (raw.ceilingTypes as Record<string, unknown>) ?? {};
    const materials = { ...Object.fromEntries(DEFAULT_MATERIALS.filter((m) => m.id === 'mat_pvc').map((m) => [m.id, m])), ...((raw.materials as object) ?? {}) };
    return {
      ...raw,
      ceilingTypes: { ...Object.fromEntries(DEFAULT_CEILING_TYPES.map((t) => [t.id, t])), ...own },
      materials,
    };
  },
  // v18 → v19: contorno associativo de piso e laje (decisão 0023 §8.2). Pisos e lajes existentes não têm `outlineSource`,
  // o que significa estáticos (o contorno gravado continua valendo). A migração só avança a versão.
  18: (raw) => ({ ...raw }),
  // v19 → v20: regra de cálculo configurável por tipo de escada (estilo Revit). Tipos existentes ganham os padrões
  // (2·R + T entre 0,63 e 0,65 m, alvo 0,63 m e piso máximo 0,32 m), preservando o piso calculado de antes.
  19: (raw) => {
    const own = (raw.openingTypes as Record<string, OpeningType>) ?? {};
    const types: Record<string, OpeningType> = {};
    for (const [id, t] of Object.entries(own)) {
      if (!t || typeof t !== 'object' || t.composition) {
        types[id] = t;
        continue;
      }
      try {
        types[id] = { ...t, composition: compositionOfType(t) };
      } catch {
        types[id] = t;
      }
    }
    const stairTypes = { ...((raw.stairTypes as Record<string, Record<string, unknown>>) ?? {}) };
    for (const [id, t] of Object.entries(stairTypes)) {
      // O piso máximo padrão não pode ficar abaixo do piso mínimo do tipo antigo (senão o tipo nasceria inválido).
      const minTread = Number.isFinite(t.minTread) ? (t.minTread as number) : 0;
      stairTypes[id] = { ...DEFAULT_STAIR_CALC_RULE, maxTread: Math.max(DEFAULT_STAIR_CALC_RULE.maxTread, minTread), ...t };
    }
    return {
      ...raw,
      openingTypes: types,
      openingProfiles: { ...defaultOpeningProfiles(), ...((raw.openingProfiles as object) ?? {}) },
      stairTypes,
    };
  },
  // v20 → v21: rampas. Projetos antigos ganham os 2 tipos de rampa padrão (sem sobrescrever os do arquivo) e nenhuma
  // rampa; as rampas são elementos de `elements`, então nada precisa ser convertido.
  20: (raw) => ({
    ...raw,
    rampTypes: { ...Object.fromEntries(DEFAULT_RAMP_TYPES.map((t) => [t.id, t])), ...((raw.rampTypes as object) ?? {}) },
  }),
  // v21 → v22: perfil de vista. Cada planta de área ganha `graphics` completo (merge profundo sobre o padrão), `scale` e
  // `tags` padrão. `annotations` fica exatamente como está (undefined continua herdando do nível). Idempotente.
  21: (raw) => {
    if (!Array.isArray(raw.areaPlans)) return raw;
    const areaPlans = (raw.areaPlans as Record<string, unknown>[]).map((plan) => {
      const next: Record<string, unknown> = { ...plan, graphics: mergeAreaGraphics(plan.graphics as never) };
      if (!(typeof plan.scale === 'number' && Number.isFinite(plan.scale) && plan.scale > 0)) next.scale = DEFAULT_AREA_SCALE;
      if (!Array.isArray(plan.tags)) next.tags = [];
      return next;
    });
    return { ...raw, areaPlans };
  },
  // v22 → v23: vínculo de andar-tipo (copyLink). Arquivo antigo não tem `copyLinks`, o que significa nenhum vínculo:
  // nada a converter, a migração só avança a versão e preserva o restante do arquivo.
  22: (raw) => ({ ...raw }),
  // v23 → v24: guarda-corpo e corrimão (decisão 0055). Projetos antigos ganham os tipos padrão (sem sobrescrever os do
  // arquivo) e nenhum guarda-corpo. `perfisNorma` e `settings.normaGuardaCorpoId` são opcionais: sem migração.
  23: (raw) => ({
    ...raw,
    tiposGuardaCorpo: { ...Object.fromEntries(tiposGuardaCorpo('pt').map((x) => [x.id, x])), ...((raw.tiposGuardaCorpo as object) ?? {}) },
  }),
  // v24 → v25: parede cortina (decisão 0056, §4.8). Arquivo antigo não tem `family`, `curtain`, `Wall.curtain`,
  // `mullionTypes` nem `curtainPanelTypes`: ausente = parede básica e padrões por leitura. Nada a converter; a migração
  // só avança a versão, e assim um programa antigo recusa um arquivo com cortina.
  24: (raw) => ({ ...raw }),
  // v25 → v26: massa conceitual (`Mass`, kind 'mass'). Arquivo antigo não tem massas e `elements` as aceita sem
  // conversão. A migração só avança a versão, e assim um programa antigo recusa um arquivo com massa.
  25: (raw) => ({ ...raw }),
  // v26 → v27: parede inclinada (`Wall.tilt`, opcional; ausente = vertical). Nenhum elemento é reescrito; a migração só
  // avança a versão, e assim um programa antigo recusa um arquivo com parede inclinada.
  26: (raw) => ({ ...raw }),
  // v27 → v28: tríade estrutural (pilar, viga, sapata). Popula columnTypes, beamTypes, footingTypes usando
  // os tipos padrão caso ausentes, preservando os existentes no JSON.
  27: (raw) => ({
    ...raw,
    columnTypes: { ...Object.fromEntries(DEFAULT_COLUMN_TYPES.map((t) => [t.id, t])), ...((raw.columnTypes as object) ?? {}) },
    beamTypes: { ...Object.fromEntries(DEFAULT_BEAM_TYPES.map((t) => [t.id, t])), ...((raw.beamTypes as object) ?? {}) },
    footingTypes: { ...Object.fromEntries(DEFAULT_FOOTING_TYPES.map((t) => [t.id, t])), ...((raw.footingTypes as object) ?? {}) },
  }),
  // v28 → v29: terreno, região de terreno, lote e `Project.localizacao` (todos opcionais). Arquivo antigo não tem nada
  // disso e `elements` aceita os kinds novos sem conversão. A migração só avança a versão, e assim um programa antigo
  // recusa um arquivo com terreno ou lote. (O terreno nasceu como 25 → 26, número que a main usou para massa: ao
  // integrar, virou 28 → 29; arquivo salvo pela versão 26 antiga do terreno segue a cadeia 26 → 27 → 28 → 29 sem perda.)
  28: (raw) => ({ ...raw }),
  // v29 → v30: campos novos opcionais e aditivos: móveis da Biblioteca (`component`, `componentFamilies`), móveis
  // importados (`Furniture`, `furniture`), tipo de terreno (`suavizarCurvas`, `toleranciaSuavizacao`) e pintura de faces
  // (`facePaints` em paredes, pisos e lajes, mais os materiais extras do catálogo). Nenhum dado é
  // reescrito; a migração só avança a versão, e assim um programa antigo recusa um arquivo com esses campos.
  29: (raw) => ({ ...raw }),
  // v30 → v31: `Project.planViews` (plantas de piso adicionais por disciplina, decisão 0060) e `planId` opcional na fonte de
  // vista 'plan' da prancha. Aditivo e opcional: a migração só adiciona o que falta, e nada falta (ausente = nenhuma planta
  // adicional). O bump existe porque um programa antigo ignoraria a coleção e a apagaria ao salvar: com ele, recusa o arquivo.
  30: (raw) => ({ ...raw }),
  // v31 → v32: perfis por disciplina, disciplinas do projeto, remapeamento de categoria, disciplina da planta padrão e do
  // 3D (decisão 0060, adendo 3). Tudo opcional e aditivo: ausente = predefinido (as embutidas e a origem do registro), sem
  // nada a converter. O bump existe porque um programa antigo ignoraria esses campos e os apagaria ao salvar.
  31: (raw) => ({ ...raw }),
  // v32 → v33: apresentação por disciplina (tom + clareamento + opacidade) em `DisciplineProfile` e `PlanView.tones`,
  // e terreno/lote passam a Arquitetura (plano de UX das disciplinas, 2026-11-23). Identidade: todo valor novo é opcional
  // e ausente preserva o comportamento anterior; a disciplina de terreno/lote é derivada e não está gravada no arquivo.
  // O bump existe porque um programa antigo ignoraria clareamento/opacidade e os apagaria ao salvar.
  32: (raw) => ({ ...raw }),
  // v33 → v34: instância 3D e redes (ADR 0061, ficha B1): `Component.inclinacao`, `Component.ligacoes` e `Project.sistemasMep`.
  // Tudo opcional e aditivo: ausente = `[0, 0]` / nenhuma conexão / nenhum sistema. A migração só avança a versão; o bump existe
  // porque um programa antigo ignoraria esses campos e os apagaria ao salvar.
  33: (raw) => ({ ...raw }),
  // v34 → v35: circuitos e quadros elétricos (`Project.circuitosEletricos`, `Project.quadrosEletricos`, ficha C4), `Corpo.furar` (D2) e
  // `Ligacao.flexivel` (F2). Identidade e idempotente: tudo é opcional e aditivo, e o que o arquivo já traz fica como está. O bump
  // existe porque um programa antigo ignoraria esses campos e os apagaria ao salvar; agora ele recusa o arquivo.
  34: (raw) => ({ ...raw }),
  // v35 → v36: pedras de esquadria (`OpeningType.sillBoard` e `threshold` expandidos; `Opening.sillStoneEnabled` /
  // `thresholdEnabled`). Projetos v35 preservam aparência antiga: janelas sem `sillBoard` ficam sem peitoril; portas com
  // `threshold` antigo recebem defaults legados (`overhang: 0`, `depthMode: 'frame'`, `flush: false`, `autoRule: 'always'`).
  35: (raw) => {
    const src = raw.openingTypes;
    if (!src || typeof src !== 'object') return { ...raw };
    const openingTypes: Record<string, unknown> = { ...(src as Record<string, unknown>) };
    let changed = false;
    for (const [id, item] of Object.entries(openingTypes)) {
      if (!item || typeof item !== 'object') continue;
      const ot = item as Record<string, unknown>;
      const th = ot.threshold as Record<string, unknown> | undefined;
      if (!th || typeof th !== 'object') continue;
      if ('overhang' in th && 'depthMode' in th && 'flush' in th && 'autoRule' in th) continue;
      changed = true;
      openingTypes[id] = {
        ...ot,
        threshold: {
          ...th,
          overhang: th.overhang ?? 0,
          depthMode: th.depthMode ?? 'frame',
          flush: th.flush ?? false,
          autoRule: th.autoRule ?? 'always',
        },
      };
    }
    return changed ? { ...raw, openingTypes } : { ...raw };
  },
  // v36 → v37: campos novos da 0.2.9 (ficha M00): edições de tipo de tubulação, notas de projeto, comandos de iluminação, sugestões
  // ignoradas, dimensionamento elétrico, rotas de fuga, `Component.caixaId` e filtro de sistemas por vista. Identidade: tudo é
  // opcional e aditivo, e ausente vale o comportamento anterior. O bump existe porque um programa antigo ignoraria esses campos
  // e os apagaria ao salvar; agora ele recusa o arquivo.
  36: (raw) => ({ ...raw }),
};

import { normalizeProjectMeshes } from './meshArrays.ts';
import { normalizarLuzesDaInstancia } from './luzInstancia.ts';

// `Project.render` (F1.16) e `Furniture.sobreposicoes`/`Component.sobreposicoes` (W9o/B4) são aditivos e opcionais:
// `D-R-SCHEMA-BUMP = A`: o render não cria migração própria (a versão do esquema só sobe pelas migrações de disciplina
// da 0060, até `SCHEMA_VERSION`) e a migração **não** semeia os blocos.
// O `{ ...base, ...p }` abaixo preserva `render` (inclusive desconhecidos e um bloco de versão futura, que só é lido em
// modo tolerante/read-only). As sobreposições só são LIMPAS quando malformadas (`normalizarSobreposicoes`), no fim.
// O mesmo vale para `Component.lightOn`/`Component.lightDimmer` (W67): aditivos, sem bump; valores malformados são
// limpos por `normalizarLuzesDaInstancia`.

/**
 * Converte regiões preenchidas antigas (`{ color?, mask? }` sem `typeId`) para tipos da família. Idempotente: sem
 * regiões legadas, devolve o projeto intocado (sem semear `filledRegionTypes` em projetos que nunca usaram o recurso).
 */
function normalizarRegioesPreenchidas(p: Project): Project {
  const temLegada = (list?: readonly DetailRegion[]): boolean => !!list?.some((r) => r.typeId === undefined);
  const precisa =
    p.levels.some((l) => temLegada(l.detailRegions)) ||
    (p.areaPlans ?? []).some((a) => temLegada(a.annotations?.detailRegions)) ||
    (p.planViews ?? []).some((pv) => temLegada(pv.annotations?.detailRegions)) ||
    p.views.some((v) => temLegada(v.annotations?.detailRegions));
  if (!precisa) return p;

  const types: FilledRegionType[] = p.filledRegionTypes?.length
    ? p.filledRegionTypes.map((x) => ({ ...x }))
    : filledRegionTypesDefault('pt');
  const ensureMask = (): void => {
    if (!types.some((t) => t.id === FILLED_REGION_TYPE_MASK)) {
      const defMask = FILLED_REGION_TYPES_DEFAULT.find((t) => t.id === FILLED_REGION_TYPE_MASK)!;
      types.push({ ...defMask });
    }
  };
  const convertList = (list: readonly DetailRegion[]): DetailRegion[] =>
    list.map((r) => {
      if (r.typeId !== undefined) return r;
      const { color, mask, ...rest } = r;
      if (mask === true) {
        ensureMask();
        return { ...rest, typeId: FILLED_REGION_TYPE_MASK };
      }
      const col = normalizeRegionHex(color);
      const leg = legacyFilledRegionType(col);
      if (!types.some((t) => t.id === leg.id)) types.push(leg);
      return { ...rest, typeId: leg.id };
    });

  return {
    ...p,
    filledRegionTypes: types,
    levels: p.levels.map((l) => (temLegada(l.detailRegions) ? { ...l, detailRegions: convertList(l.detailRegions!) } : l)),
    ...(p.areaPlans
      ? {
          areaPlans: p.areaPlans.map((a) =>
            temLegada(a.annotations?.detailRegions)
              ? { ...a, annotations: { ...a.annotations!, detailRegions: convertList(a.annotations!.detailRegions) } }
              : a,
          ),
        }
      : {}),
    ...(p.planViews
      ? {
          planViews: p.planViews.map((pv) =>
            temLegada(pv.annotations?.detailRegions)
              ? { ...pv, annotations: { ...pv.annotations!, detailRegions: convertList(pv.annotations!.detailRegions) } }
              : pv,
          ),
        }
      : {}),
    views: p.views.map((v) =>
      temLegada(v.annotations?.detailRegions)
        ? { ...v, annotations: { ...v.annotations!, detailRegions: convertList(v.annotations!.detailRegions) } }
        : v,
    ),
  };
}

export class SchemaError extends Error {}

/**
 * Luminárias de arquivos antigos: a categoria `iluminacao` (Arquitetura) vira a categoria elétrica `luminaria`, sem bump
 * de `SCHEMA_VERSION`. Só mexe nas famílias de componente do projeto e preserva todos os outros campos; projeto sem
 * luminária antiga volta como veio.
 */
function normalizarLuminariasDoProjeto(p: Project): Project {
  const familias = p.componentFamilies;
  if (!familias) return p;
  let mudou = false;
  const normalizadas: NonNullable<Project['componentFamilies']> = {};
  for (const [id, familia] of Object.entries(familias)) {
    const normalizada = normalizarFamiliaDeLuminaria(familia);
    if (normalizada !== familia) mudou = true;
    normalizadas[id] = normalizada;
  }
  return mudou ? { ...p, componentFamilies: normalizadas } : p;
}

/** Valida e migra um JSON qualquer para o esquema atual. Lança SchemaError se inválido. */
export function migrateProject(raw: unknown): Project {
  if (!raw || typeof raw !== 'object') throw new SchemaError('Arquivo inválido');
  let obj = raw as Record<string, unknown>;
  const rawHasSheetViewLabel = Object.prototype.hasOwnProperty.call(obj, 'sheetViewLabel');
  let v = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : NaN;
  if (!Number.isFinite(v)) throw new SchemaError('Arquivo sem versão de esquema');
  if (v > SCHEMA_VERSION) throw new SchemaError(`Arquivo de versão ${v} é mais novo que este programa (${SCHEMA_VERSION})`);
  while (v < SCHEMA_VERSION) {
    const m = migrations[v];
    if (!m) throw new SchemaError(`Sem migração da versão ${v}`);
    obj = m(obj);
    v += 1;
    obj.schemaVersion = v;
  }
  // Espelho mínimo: tipos de escada antigos não o têm; recebem 0,16 m (ou o máximo/2 se o máximo for menor).
  // Idempotente e sem nova versão de esquema.
  if (obj.stairTypes && typeof obj.stairTypes === 'object') {
    const stairTypes = { ...(obj.stairTypes as Record<string, Record<string, unknown>>) };
    for (const [id, t] of Object.entries(stairTypes)) {
      if (!t || typeof t !== 'object' || (typeof t.minRiser === 'number' && t.minRiser > 0)) continue;
      const max = typeof t.maxRiser === 'number' && t.maxRiser > 0 ? t.maxRiser : 0.18;
      stairTypes[id] = { ...t, minRiser: max > 0.16 ? 0.16 : max / 2 };
    }
    obj = { ...obj, stairTypes };
  }
  // Tipos de sapata padrão: completa tipos novos ausentes e atualiza apenas padrões legados intocados (idempotente).
  if (obj.footingTypes && typeof obj.footingTypes === 'object') {
    obj = { ...obj, footingTypes: footingTypeMap({ footingTypes: obj.footingTypes as Project['footingTypes'] }) };
  }
  // Ids das linhas elétrica e hidráulica sem nome de fabricante: projeto salvo com os ids antigos é reescrito aqui.
  obj = migrarIdsEletrica(obj);
  // Ids neutros dos catálogos (rampas, perfis de norma do guarda-corpo, cotas e seta norte): troca os antigos pelos novos.
  obj = migrarIdsCatalogo(obj);
  obj = migrarIdsHidraulica(obj);
  obj = migrarConjuntosSimbolosDoArquivo(obj);
  // Moveis importados (`Project.furniture`, `elements` com kind 'furniture'): campo opcional e aditivo, sem reescrita de
  // dados; o bump para 30 (migracao 29 → 30) e o que faz um programa antigo recusar o arquivo. Projeto antigo nao o tem
  // e abre igual (os arrays ja estao em base64 no JSON).
  const base = createEmptyProject();
  const p = obj as Partial<Project>;
  if (!p.elements || !p.wallTypes || !p.levels || !p.materials || !p.openingTypes) throw new SchemaError('Arquivo incompleto');
  const materials = Object.fromEntries(Object.entries(p.materials).map(([id, m]) => [id, migrarOpticaDoCatalogo(normalizarMaterial(m))]));
  // Projeto salvo antes do modelo de rótulo de vista não ganha o padrão novo: mantém a aparência anterior.
  const { sheetViewLabel: _novoRotuloDeVista, ...baseSemRotuloDeVista } = base;
  const out = {
    ...(rawHasSheetViewLabel ? base : baseSemRotuloDeVista),
    ...p,
    materials,
    defaults: { ...base.defaults, ...(p.defaults ?? {}) },
    settings: { ...base.settings, ...(p.settings ?? {}) },
  } as Project;
  // N2: latitude/longitude/norte antigos do render passam para a Localização na abertura (uma única fonte).
  const unificado = unificarLocalizacaoComRender(out);
  const final = migrarSimboloDaBanheira(migrarMesasSeparadas(normalizarInteriorDosQuadros(normalizarModulosDosQuadros(retirarEspelhoDosQuadros(
    normalizarOrigemCentroDoProjeto(normalizarLuminariasDoProjeto(normalizarRegioesPreenchidas(
      normalizarLuzesDaInstancia(normalizarSobreposicoes(normalizeProjectMeshes(unificado)))))))))));
  comAliasesLegados(final.rampTypes);
  return final;
}
