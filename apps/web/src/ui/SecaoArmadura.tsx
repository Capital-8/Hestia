/* eslint-disable max-lines -- seção única reúne modelos prontos, validação, cartões de edição e resumo no mesmo componente. */
import { useEffect, useId, useState, type ReactElement } from 'react';
import {
  ARMADURA_DOBRAS,
  ARMADURA_LIMITS,
  ARMADURA_PADROES,
  validarArmadura,
  type ArmaduraDef,
  type ArmaduraDirecao,
  type ArmaduraFace,
  type ArmaduraPapel,
} from '@hestia/model';
import { fmtNum, useT, type Dict, type Lang } from '../editor/i18n.ts';
import { NumField } from './fields.tsx';
import { Aviso, Botao, Lista, Segmentado } from './kit/index.ts';
import {
  ArmaduraPrevia,
  MiniaturaPreset,
  PAPEIS_POR_TIPO,
  especificacaoPapel,
  modoTerminoArranque,
  rotuloFaceDaRegra,
  valorGanchoUI,
  type FormaSapataPrev,
  type GeometriaPreviaArmadura,
  type ModoTerminoArranque,
  type NivelPreviaArmadura,
  type ValorGanchoUI,
} from './ArmaduraPrevia.tsx';
import { FamilyHint, FamilySection } from './dialogs/familia/index.ts';
import './secacaoArmadura.css';

export type TipoArmaduraUI = 'column' | 'beam' | 'footing' | 'wall' | 'floor' | 'slab';
export type ModoDistribuicaoArmadura = 'espacamento' | 'quantidade';

export interface PresetArmadura {
  id: string;
  tipo: TipoArmaduraUI;
  labelKey: keyof Dict;
  regra: ArmaduraDef;
}

const BASE = {
  recobrimentoMm: ARMADURA_PADROES.recobrimentoMm,
  material: ARMADURA_PADROES.material,
} as const;

const regra = (r: ArmaduraDef): ArmaduraDef => ({ ...BASE, ...r });

const cloneRegra = (r: ArmaduraDef): ArmaduraDef => ({
  ...r,
  ...(r.zonas ? { zonas: r.zonas.map((z) => ({ ...z })) } : {}),
});

const SURFACE_PRESETS: ReadonlyArray<PresetArmadura> = [
  {
    id: 'surface-bottom-x',
    tipo: 'floor',
    labelKey: 'arm_preset_surface_bottom_x',
    regra: regra({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 }),
  },
  {
    id: 'surface-bottom-y',
    tipo: 'floor',
    labelKey: 'arm_preset_surface_bottom_y',
    regra: regra({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 8, espacamentoCm: 15 }),
  },
  {
    id: 'surface-top-x',
    tipo: 'floor',
    labelKey: 'arm_preset_surface_top_x',
    regra: regra({ papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15 }),
  },
  {
    id: 'surface-top-y',
    tipo: 'floor',
    labelKey: 'arm_preset_surface_top_y',
    regra: regra({ papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 15 }),
  },
];

/** Modelos prontos de armadura por tipo de elemento (regras válidas segundo `validarArmadura`). */
export const ARMADURA_PRESETS: Record<TipoArmaduraUI, readonly PresetArmadura[]> = {
  column: [
    {
      id: 'col-long',
      tipo: 'column',
      labelKey: 'arm_preset_col_long',
      regra: regra({ papel: 'longitudinal', direcao: 'vertical', face: 'ambas', bitolaMm: 12.5, quantidade: 4 }),
    },
    {
      id: 'col-stirrup',
      tipo: 'column',
      labelKey: 'arm_preset_col_stirrup',
      regra: regra({ papel: 'estribo', direcao: 'horizontal', bitolaMm: 5, espacamentoCm: 15 }),
    },
  ],
  beam: [
    {
      id: 'beam-top',
      tipo: 'beam',
      labelKey: 'arm_preset_beam_top',
      regra: regra({ papel: 'longitudinal', direcao: 'axial', face: 'superior', bitolaMm: 10, quantidade: 2 }),
    },
    {
      id: 'beam-bottom',
      tipo: 'beam',
      labelKey: 'arm_preset_beam_bottom',
      regra: regra({ papel: 'longitudinal', direcao: 'axial', face: 'inferior', bitolaMm: 10, quantidade: 2 }),
    },
    {
      id: 'beam-stirrups',
      tipo: 'beam',
      labelKey: 'arm_preset_beam_stirrups',
      regra: regra({ papel: 'estribo', direcao: 'transversal', bitolaMm: 5, espacamentoCm: 15 }),
    },
    {
      id: 'beam-skin',
      tipo: 'beam',
      labelKey: 'arm_preset_beam_skin',
      regra: regra({ papel: 'pele', direcao: 'vertical', face: 'laterais', bitolaMm: 6.3, espacamentoCm: 20 }),
    },
  ],
  footing: [
    {
      id: 'footing-bottom-x',
      tipo: 'footing',
      labelKey: 'arm_preset_surface_bottom_x',
      regra: regra({ papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 }),
    },
    {
      id: 'footing-bottom-y',
      tipo: 'footing',
      labelKey: 'arm_preset_surface_bottom_y',
      regra: regra({ papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15 }),
    },
    {
      id: 'footing-top-x',
      tipo: 'footing',
      labelKey: 'arm_preset_surface_top_x',
      regra: regra({ papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 10, espacamentoCm: 15 }),
    },
    {
      id: 'footing-top-y',
      tipo: 'footing',
      labelKey: 'arm_preset_surface_top_y',
      regra: regra({ papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 10, espacamentoCm: 15 }),
    },
    {
      id: 'footing-starter',
      tipo: 'footing',
      labelKey: 'arm_preset_footing_starter',
      regra: regra({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 }),
    },
    {
      id: 'footing-edge',
      tipo: 'footing',
      labelKey: 'arm_preset_footing_edge',
      regra: regra({ papel: 'estribo', bitolaMm: 10, quantidade: 2 }),
    },
  ],
  wall: [
    {
      id: 'wall-mesh-v-a',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_mesh_v_a',
      regra: regra({ papel: 'malha', direcao: 'vertical', face: 'A', bitolaMm: 8, espacamentoCm: 15 }),
    },
    {
      id: 'wall-mesh-v-b',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_mesh_v_b',
      regra: regra({ papel: 'malha', direcao: 'vertical', face: 'B', bitolaMm: 8, espacamentoCm: 15 }),
    },
    {
      id: 'wall-mesh-h-a',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_mesh_h_a',
      regra: regra({ papel: 'malha', direcao: 'horizontal', face: 'A', bitolaMm: 8, espacamentoCm: 15 }),
    },
    {
      id: 'wall-mesh-h-b',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_mesh_h_b',
      regra: regra({ papel: 'malha', direcao: 'horizontal', face: 'B', bitolaMm: 8, espacamentoCm: 15 }),
    },
    {
      id: 'wall-connector',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_connector',
      regra: regra({ papel: 'conector', direcao: 'normal', face: 'faces', bitolaMm: 6, espacamentoCm: 30 }),
    },
    {
      id: 'wall-edge',
      tipo: 'wall',
      labelKey: 'arm_preset_wall_edge',
      regra: regra({ papel: 'borda', direcao: 'vertical', face: 'ambas', bitolaMm: 10, quantidade: 2 }),
    },
  ],
  floor: SURFACE_PRESETS,
  slab: SURFACE_PRESETS.map((p) => ({ ...p, tipo: 'slab' as const })),
};

/** Modelos adicionais oferecidos apenas em bloco sob estaca (gaiolas verticais e diagonais em X). */
export const ARMADURA_PRESETS_BLOCO_ESTACA: readonly PresetArmadura[] = [
  {
    id: 'footing-cage-x',
    tipo: 'footing',
    labelKey: 'arm_preset_footing_cage_x',
    regra: regra({ papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135 }),
  },
  {
    id: 'footing-cage-y',
    tipo: 'footing',
    labelKey: 'arm_preset_footing_cage_y',
    regra: regra({ papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135 }),
  },
  {
    id: 'footing-diagonal-x',
    tipo: 'footing',
    labelKey: 'arm_preset_footing_diagonal_x',
    regra: regra({ papel: 'diagonalX', direcao: 'diagonalAmbas', bitolaMm: 8, quantidade: 1, gancho: 135 }),
  },
];

const PAPEL_KEY: Record<ArmaduraPapel, keyof Dict> = {
  longitudinal: 'arm_papel_longitudinal',
  estribo: 'arm_papel_estribo',
  malha: 'arm_papel_malha',
  borda: 'arm_papel_borda',
  abertura: 'arm_papel_abertura',
  conector: 'arm_papel_conector',
  arranque: 'arm_papel_arranque',
  pele: 'arm_papel_pele',
  estriboVertical: 'arm_papel_estribo_vertical',
  diagonalX: 'arm_papel_diagonal_x',
};

const DIRECAO_KEY: Record<ArmaduraDirecao, keyof Dict> = {
  axial: 'arm_dir_axial',
  transversal: 'arm_dir_transversal',
  vertical: 'arm_dir_vertical',
  horizontal: 'arm_dir_horizontal',
  x: 'arm_dir_x',
  y: 'arm_dir_y',
  normal: 'arm_dir_normal',
  diagonalA: 'arm_dir_diagonalA',
  diagonalB: 'arm_dir_diagonalB',
  diagonalAmbas: 'arm_dir_diagonalAmbas',
};

const FACE_KEY: Record<ArmaduraFace, keyof Dict> = {
  A: 'arm_face_A',
  B: 'arm_face_B',
  C: 'arm_face_C',
  D: 'arm_face_D',
  ambas: 'arm_face_ambas',
  inferior: 'arm_face_inferior',
  superior: 'arm_face_superior',
  faces: 'arm_face_faces',
  cantos: 'arm_face_cantos',
  lateralA: 'arm_face_lateralA',
  lateralB: 'arm_face_lateralB',
  laterais: 'arm_face_laterais',
};

/** Papéis aceitos por tipo+forma da sapata (bloco sob estaca inclui gaiola vertical e diagonais em X). */
export function papeisDoTipo(tipo: TipoArmaduraUI, formaSapata?: FormaSapataPrev): readonly ArmaduraPapel[] {
  if (tipo === 'footing' && formaSapata === 'blocoEstaca') {
    return ['malha', 'arranque', 'estribo', 'estriboVertical', 'diagonalX'];
  }
  return PAPEIS_POR_TIPO[tipo];
}

/** Modelos prontos do tipo, na ordem exibida (bloco sob estaca acrescenta os modelos de gaiola/diagonais). */
export function presetsDoTipo(tipo: TipoArmaduraUI, formaSapata?: FormaSapataPrev): readonly PresetArmadura[] {
  if (tipo === 'footing' && formaSapata === 'blocoEstaca') {
    return [...ARMADURA_PRESETS.footing, ...ARMADURA_PRESETS_BLOCO_ESTACA];
  }
  return ARMADURA_PRESETS[tipo];
}

/** Regra inicial ao clicar em "Adicionar": o primeiro modelo do tipo (válido para `validarArmadura`). */
export function regraPadraoDoTipo(tipo: TipoArmaduraUI): ArmaduraDef {
  return cloneRegra(ARMADURA_PRESETS[tipo][0]!.regra);
}

/** Aplica um modelo à lista, devolvendo uma cópia independente (limita a `ARMADURA_LIMITS.maxRegras`). */
export function adicionarPreset(regras: readonly ArmaduraDef[], preset: PresetArmadura): ArmaduraDef[] {
  if (regras.length >= ARMADURA_LIMITS.maxRegras) return [...regras];
  return [...regras, cloneRegra(preset.regra)];
}

/** Adiciona a regra padrão do tipo (usada pelo botão "Adicionar"). */
export function adicionarRegraPadrao(regras: readonly ArmaduraDef[], tipo: TipoArmaduraUI): ArmaduraDef[] {
  if (regras.length >= ARMADURA_LIMITS.maxRegras) return [...regras];
  return [...regras, regraPadraoDoTipo(tipo)];
}

export function removerRegra(regras: readonly ArmaduraDef[], indice: number): ArmaduraDef[] {
  return regras.filter((_, i) => i !== indice);
}

export function atualizarRegra(regras: readonly ArmaduraDef[], indice: number, patch: Partial<ArmaduraDef>): ArmaduraDef[] {
  return regras.map((r, i) => (i === indice ? { ...r, ...patch } : r));
}

/** Substitui a regra do índice (preserva remoções de campos opcionais, ao contrário de um merge). */
export function substituirRegra(regras: readonly ArmaduraDef[], indice: number, regraNova: ArmaduraDef): ArmaduraDef[] {
  return regras.map((r, i) => (i === indice ? regraNova : r));
}

export function modoDistribuicao(regraAtual: ArmaduraDef): ModoDistribuicaoArmadura {
  return regraAtual.quantidade !== undefined && regraAtual.espacamentoCm === undefined ? 'quantidade' : 'espacamento';
}

/** Alterna a distribuição mantendo um dos dois campos (o outro é removido) e preservando o restante da regra. */
export function definirModoDistribuicao(regraAtual: ArmaduraDef, modo: ModoDistribuicaoArmadura): ArmaduraDef {
  if (modo === 'quantidade') {
    const { espacamentoCm: _espacamento, ...resto } = regraAtual;
    return { ...resto, quantidade: regraAtual.quantidade ?? 4 };
  }
  const { quantidade: _quantidade, ...resto } = regraAtual;
  return { ...resto, espacamentoCm: regraAtual.espacamentoCm ?? 15 };
}

export function alternarModoDistribuicao(regraAtual: ArmaduraDef): ArmaduraDef {
  return definirModoDistribuicao(regraAtual, modoDistribuicao(regraAtual) === 'espacamento' ? 'quantidade' : 'espacamento');
}

/** Mensagens de validação de uma regra isolada, sem o prefixo repetido de contexto/índice. */
export function problemasDaRegra(regraAtual: ArmaduraDef): string[] {
  return validarArmadura([regraAtual], 'armadura').map((m) => m.replace(/^armadura: regra 1: /, ''));
}

/** Materiais das regras (padrão CA-50 quando ausente), únicos, na ordem em que aparecem. */
export function materiaisDasRegras(regras: readonly ArmaduraDef[]): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const r of regras) {
    const material = (typeof r?.material === 'string' ? r.material.trim() : '') || ARMADURA_PADROES.material;
    if (vistos.has(material)) continue;
    vistos.add(material);
    out.push(material);
  }
  return out;
}

/**
 * Atualiza (ou remove) `armadura` no rascunho do tipo preservando todos os demais campos. Sem regras, a chave `armadura`
 * não é criada — um tipo que nunca teve armadura continua idêntico ao original.
 */
const FACE_PADRAO_POR_PAPEL: Partial<Record<ArmaduraPapel, ArmaduraFace>> = {
  longitudinal: 'ambas',
  estribo: 'superior',
  malha: 'inferior',
  arranque: 'ambas',
  borda: 'ambas',
  abertura: 'ambas',
  conector: 'ambas',
  pele: 'laterais',
};

/** Face padrão coerente com o tipo+papel (usada ao normalizar mudança de papel ou valor legado inválido). */
export function facePadraoPara(tipo: TipoArmaduraUI, papel: ArmaduraPapel, faces: readonly ArmaduraFace[]): ArmaduraFace {
  if (faces.length === 0) return 'ambas';
  if (tipo === 'beam' && papel === 'longitudinal') return 'superior';
  if (tipo === 'beam' && papel === 'pele') return faces.includes('laterais') ? 'laterais' : faces[0]!;
  if (tipo === 'wall') return faces.includes('A') ? 'A' : faces[0]!;
  if (tipo === 'footing' || tipo === 'floor' || tipo === 'slab') {
    if (tipo === 'footing' && papel === 'diagonalX' && faces.includes('laterais')) return 'laterais';
    if (papel === 'borda') return 'ambas';
    return faces.includes('inferior') ? 'inferior' : faces[0]!;
  }
  if (tipo === 'column') return faces.includes('ambas') ? 'ambas' : faces[0]!;
  const pref = FACE_PADRAO_POR_PAPEL[papel];
  if (pref && faces.includes(pref)) return pref;
  return faces[0]!;
}

/** Normaliza direção/face/gancho/camada/folga (e término de arranque) para os campos válidos do novo papel. */
export function normalizarRegraParaPapel(
  tipo: TipoArmaduraUI,
  regraAtual: ArmaduraDef,
  novoPapel: ArmaduraPapel,
): ArmaduraDef {
  const s = especificacaoPapel(tipo, novoPapel);
  const out: ArmaduraDef = { ...regraAtual, papel: novoPapel };
  if (s.direcoes.length === 0) {
    delete out.direcao;
  } else if (s.direcoes.length === 1) {
    out.direcao = s.direcoes[0];
  } else if (!regraAtual.direcao || !s.direcoes.includes(regraAtual.direcao)) {
    out.direcao = s.direcoes[0];
  }
  if (s.faces.length === 0) {
    delete out.face;
  } else if (!regraAtual.face || !s.faces.includes(regraAtual.face)) {
    out.face = facePadraoPara(tipo, novoPapel, s.faces);
  }
  const ganchoAceito = s.ganchos.length > 0 || s.ganchosExtremos;
  const valoresGancho = s.ganchos as readonly string[];
  if (!ganchoAceito) {
    delete out.gancho;
    delete out.ganchoInicio;
    delete out.ganchoFim;
  } else {
    if (out.gancho !== undefined && !valoresGancho.includes(valorGanchoUI(out.gancho))) delete out.gancho;
    if (s.ganchosExtremos) {
      for (const campo of ['ganchoInicio', 'ganchoFim'] as const) {
        if (out[campo] !== undefined && !valoresGancho.includes(valorGanchoUI(out[campo]))) delete out[campo];
      }
    } else {
      delete out.ganchoInicio;
      delete out.ganchoFim;
    }
  }
  if (novoPapel !== 'longitudinal') delete out.estacaAlturaM;
  if (novoPapel !== 'arranque') delete out.arranqueIgualPilar;
  if (!s.camada) delete out.camada;
  if (!s.folga) delete out.folgaCamadaMm;
  if (!s.terminoArranque) {
    delete out.arranqueNivelId;
    delete out.arranqueDeslocamentoM;
    delete out.arranqueAlturaM;
  }
  if (!s.dobra) {
    delete out.dobraInicioModo;
    delete out.dobraFimModo;
    delete out.dobraInicioMm;
    delete out.dobraFimMm;
    delete out.dobraInicioDiametros;
    delete out.dobraFimDiametros;
  }
  if (tipo !== 'beam' || novoPapel !== 'longitudinal') {
    delete out.inicioParcial;
    delete out.fimParcial;
    delete out.unidadeParcial;
  }
  return out;
}

export type ModoParcialUI = 'inteiro' | 'fracao' | 'distancia';

/** Modo do trecho parcial da barra longitudinal de viga (vão inteiro, fração do vão ou distância do apoio). */
export function modoParcialUI(
  regraAtual: Pick<ArmaduraDef, 'inicioParcial' | 'fimParcial' | 'unidadeParcial'>,
): ModoParcialUI {
  if (regraAtual.inicioParcial === undefined && regraAtual.fimParcial === undefined) return 'inteiro';
  return regraAtual.unidadeParcial === 'distancia' ? 'distancia' : 'fracao';
}

/** Alterna o modo do trecho parcial preservando/limpando os campos de início e fim conforme o modo. */
export function definirModoParcial(regraAtual: ArmaduraDef, modo: ModoParcialUI): ArmaduraDef {
  const out: ArmaduraDef = { ...regraAtual };
  if (modo === 'inteiro') {
    delete out.inicioParcial;
    delete out.fimParcial;
    delete out.unidadeParcial;
    return out;
  }
  out.unidadeParcial = modo;
  if (out.inicioParcial === undefined) out.inicioParcial = 0;
  if (out.fimParcial === undefined) out.fimParcial = modo === 'fracao' ? 0.25 : 1;
  return out;
}

/** Grava o início ou o fim do trecho parcial (fração 0..1 ou distância em m, conforme `unidadeParcial`). */
export function definirLimiteParcial(
  regraAtual: ArmaduraDef,
  campo: 'inicioParcial' | 'fimParcial',
  valor: number,
): ArmaduraDef {
  const v = Number.isFinite(valor) ? Math.max(0, valor) : 0;
  return { ...regraAtual, [campo]: v };
}

/**
 * Valor exibido no seletor de gancho de uma extremidade: usa o campo específico (`ganchoInicio`/`ganchoFim`) quando
 * presente e cai para o `gancho` legado quando ausente (regras antigas continuam mostrando o gancho herdado).
 */
export function valorGanchoExtremoUI(
  regraAtual: Pick<ArmaduraDef, 'gancho' | 'ganchoInicio' | 'ganchoFim'>,
  campo: 'ganchoInicio' | 'ganchoFim',
  permitidos: readonly ValorGanchoUI[] = ['', '0', '90', '135', '180'],
): { valor: ValorGanchoUI; herdado: ValorGanchoUI | null } {
  const especifico = regraAtual[campo];
  if (especifico !== undefined && especifico !== null) {
    const ui = valorGanchoUI(especifico);
    return { valor: permitidos.includes(ui) ? ui : '', herdado: null };
  }
  if (regraAtual.gancho !== undefined && regraAtual.gancho !== null) {
    const ui = valorGanchoUI(regraAtual.gancho);
    if (permitidos.includes(ui)) return { valor: ui, herdado: ui };
  }
  return { valor: '', herdado: null };
}

/** Grava `ganchoInicio`/`ganchoFim` ao mudar uma extremidade ('' remove o campo específico e volta a herdar). */
export function definirGanchoExtremo(
  regraAtual: ArmaduraDef,
  campo: 'ganchoInicio' | 'ganchoFim',
  v: string,
): ArmaduraDef {
  if (v === '') {
    const copia: ArmaduraDef = { ...regraAtual };
    delete copia[campo];
    return copia;
  }
  const numero = Number(v);
  return { ...regraAtual, [campo]: (v === '0' ? 0 : numero) as ArmaduraDef['gancho'] };
}

export type ModoDobraUI = '' | 'ateFaceOposta' | 'fixo';
export type PontaDobra = 'inicio' | 'fim' | 'ambas';

/** Modo de dobra exposto na UI ('' = automático; ausente/`auto` no modelo também viram ''). */
export function modoDobraUI(
  regraAtual: Pick<ArmaduraDef, 'dobraInicioModo' | 'dobraFimModo'>,
  ponta: PontaDobra = 'inicio',
): ModoDobraUI {
  const ler = (v: ArmaduraDef['dobraInicioModo']): ModoDobraUI =>
    v === 'ateFaceOposta' || v === 'fixo' ? v : '';
  if (ponta === 'inicio') return ler(regraAtual.dobraInicioModo);
  if (ponta === 'fim') return ler(regraAtual.dobraFimModo);
  const inicio = ler(regraAtual.dobraInicioModo);
  return inicio !== '' ? inicio : ler(regraAtual.dobraFimModo);
}

/** Trecho reto da dobra exibido em mm (converte `dobra*Diametros` existente para mm; default seguro 10Ø), nunca abaixo da menor ponta reta. */
export function comprimentoDobraMm(regraAtual: ArmaduraDef, ponta: PontaDobra = 'inicio'): number {
  const ler = (p: 'inicio' | 'fim'): number | undefined => {
    const mm = p === 'inicio' ? regraAtual.dobraInicioMm : regraAtual.dobraFimMm;
    if (typeof mm === 'number' && Number.isFinite(mm)) return mm;
    const diam = p === 'inicio' ? regraAtual.dobraInicioDiametros : regraAtual.dobraFimDiametros;
    if (typeof diam === 'number' && Number.isFinite(diam)) {
      return Math.round(diam * (Number.isFinite(regraAtual.bitolaMm) ? regraAtual.bitolaMm : 0) * 10) / 10;
    }
    return undefined;
  };
  const piso = (v: number): number => Math.max(v, ARMADURA_DOBRAS.retoMinimoMm);
  if (ponta === 'inicio') return piso(ler('inicio') ?? Math.round((Number.isFinite(regraAtual.bitolaMm) ? regraAtual.bitolaMm : 10) * 10));
  if (ponta === 'fim') return piso(ler('fim') ?? Math.round((Number.isFinite(regraAtual.bitolaMm) ? regraAtual.bitolaMm : 10) * 10));
  return piso(ler('inicio') ?? ler('fim') ?? Math.round((Number.isFinite(regraAtual.bitolaMm) ? regraAtual.bitolaMm : 10) * 10));
}

/**
 * Define o modo da dobra de uma ponta (ou das duas). Ao sair de `auto`, garante gancho > 0 (90° quando ausente/0);
 * em `fixo`, mantém um trecho reto válido (mm ou múltiplos de Ø, nunca ambos). Em `auto`/`ateFaceOposta` limpa
 * os trechos fixos (mm/Ø só valem com `fixo`).
 */
export function definirModoDobra(
  regraAtual: ArmaduraDef,
  modo: ModoDobraUI,
  ponta: PontaDobra = 'inicio',
): ArmaduraDef {
  const out: ArmaduraDef = { ...regraAtual };
  const pontas: Array<'inicio' | 'fim'> = ponta === 'ambas' ? ['inicio', 'fim'] : [ponta];
  if (modo === '') {
    for (const p of pontas) {
      if (p === 'inicio') {
        delete out.dobraInicioModo;
        delete out.dobraInicioMm;
        delete out.dobraInicioDiametros;
      } else {
        delete out.dobraFimModo;
        delete out.dobraFimMm;
        delete out.dobraFimDiametros;
      }
    }
    return out;
  }
  const precisaGancho = (p: 'inicio' | 'fim'): boolean => {
    if (ponta === 'ambas') {
      const ui = valorGanchoUI(out.gancho);
      return ui === '' || ui === '0';
    }
    const campo = p === 'inicio' ? 'ganchoInicio' : 'ganchoFim';
    const info = valorGanchoExtremoUI(out, campo);
    return info.valor === '' || info.valor === '0';
  };
  for (const p of pontas) {
    const modoKey = p === 'inicio' ? 'dobraInicioModo' : 'dobraFimModo';
    const mmKey = p === 'inicio' ? 'dobraInicioMm' : 'dobraFimMm';
    const diamKey = p === 'inicio' ? 'dobraInicioDiametros' : 'dobraFimDiametros';
    out[modoKey] = modo;
    if (precisaGancho(p)) {
      if (ponta === 'ambas') out.gancho = 90;
      else if (p === 'inicio') out.ganchoInicio = 90;
      else out.ganchoFim = 90;
    }
    if (modo === 'fixo') {
      const temMm = typeof out[mmKey] === 'number' && Number.isFinite(out[mmKey]);
      const temDiam = typeof out[diamKey] === 'number' && Number.isFinite(out[diamKey]);
      if (temMm && temDiam) {
        delete out[diamKey];
      } else if (!temMm && !temDiam) {
        const bitola = Number.isFinite(out.bitolaMm) ? out.bitolaMm : 10;
        out[mmKey] = Math.max(ARMADURA_DOBRAS.retoMinimoMm, Math.round(bitola * 10));
      }
    } else {
      delete out[mmKey];
      delete out[diamKey];
    }
  }
  return out;
}

/** Grava o trecho reto fixo em mm (limpa `dobra*Diametros` correspondente para manter a validação válida). */
export function definirComprimentoDobra(
  regraAtual: ArmaduraDef,
  valorMm: number,
  ponta: PontaDobra = 'inicio',
): ArmaduraDef {
  const out: ArmaduraDef = { ...regraAtual };
  const mm = Math.max(0, Math.round(Number.isFinite(valorMm) ? valorMm : 0));
  const aplicar = (p: 'inicio' | 'fim'): void => {
    if (p === 'inicio') {
      out.dobraInicioMm = mm;
      delete out.dobraInicioDiametros;
    } else {
      out.dobraFimMm = mm;
      delete out.dobraFimDiametros;
    }
  };
  if (ponta === 'ambas') {
    aplicar('inicio');
    aplicar('fim');
  } else {
    aplicar(ponta);
  }
  return out;
}

/** Define o modo de término do arranque de sapata, limpando campos dos outros modos. */
export function definirModoTerminoArranque(
  regraAtual: ArmaduraDef,
  modo: ModoTerminoArranque,
  niveis: readonly NivelPreviaArmadura[] = [],
): ArmaduraDef {
  if (modo === 'legado') {
    const { arranqueNivelId: _n, arranqueDeslocamentoM: _d, arranqueAlturaM: _a, ...resto } = regraAtual;
    return resto;
  }
  if (modo === 'altura') {
    const { arranqueNivelId: _n, arranqueDeslocamentoM: _d, ...resto } = regraAtual;
    return { ...resto, arranqueAlturaM: regraAtual.arranqueAlturaM ?? 1 };
  }
  const nivelId = regraAtual.arranqueNivelId ?? niveis[0]?.id;
  if (!nivelId) return regraAtual;
  const { arranqueAlturaM: _a, ...resto } = regraAtual;
  return { ...resto, arranqueNivelId: nivelId };
}

const rotuloGancho = (t: (key: keyof Dict) => string, valor: string, soAuto90: boolean): string => {
  if (valor === '') return soAuto90 ? t('arm_gancho_auto_90') : t('arm_gancho_auto');
  if (valor === '0') return t('arm_gancho_reta');
  return `${valor}°`;
};

export function comArmadura<T extends { armadura?: ArmaduraDef[] }>(tipo: T, regras: readonly ArmaduraDef[]): T {
  if (regras.length === 0) {
    const { armadura: _armadura, ...resto } = tipo;
    return resto as T;
  }
  return { ...tipo, armadura: regras.map(cloneRegra) };
}

const casasDe = (v: number): number => {
  if (!Number.isFinite(v) || Number.isInteger(v)) return 0;
  return Math.abs(v * 10 - Math.round(v * 10)) < 1e-9 ? 1 : 2;
};

const fmtValor = (v: number, lang: Lang): string => (Number.isFinite(v) ? fmtNum(v, casasDe(v), lang) : String(v));

/** Resumo legível de uma regra (ex.: “Longitudinal vertical · Ø12,5 · 4 barras · ambas as faces”). */
export function resumoRegra(
  regraAtual: ArmaduraDef,
  t: (key: keyof Dict, args?: Record<string, string | number>) => string,
  lang: Lang,
  tipo?: TipoArmaduraUI,
  formaSapata?: FormaSapataPrev,
): string {
  const partes: string[] = [];
  const papelKey = PAPEL_KEY[regraAtual.papel];
  const papel = tipo === 'footing' && regraAtual.papel === 'estribo'
    ? t(formaSapata === 'blocoEstaca' ? 'arm_papel_estribo_horizontal' : 'arm_papel_estribo_perimetral')
    : tipo === 'footing' && regraAtual.papel === 'borda'
      ? t('arm_papel_estribo_perimetral')
      : papelKey ? t(papelKey) : String(regraAtual.papel);
  const direcao = regraAtual.direcao ? t(DIRECAO_KEY[regraAtual.direcao] ?? 'arm_nenhuma') : '';
  partes.push(direcao && regraAtual.direcao ? `${papel} ${direcao}` : papel);
  const arranquePilar = regraAtual.papel === 'arranque' && regraAtual.arranqueIgualPilar === true;
  if (!arranquePilar && typeof regraAtual.bitolaMm === 'number') partes.push(`Ø${fmtValor(regraAtual.bitolaMm, lang)}`);
  const fatorDiagonais =
    regraAtual.papel === 'diagonalX' && regraAtual.direcao !== 'diagonalA' && regraAtual.direcao !== 'diagonalB' ? 2 : 1;
  if (arranquePilar) {
    partes.push(t('arm_arranque_igual_pilar'));
  } else if (regraAtual.quantidade !== undefined) {
    const qtd = regraAtual.quantidade * fatorDiagonais;
    partes.push(qtd === 1 ? t('arm_barras_um') : t('arm_barras_varias', { n: qtd }));
  } else if (regraAtual.espacamentoCm !== undefined) {
    partes.push(t('arm_dist_espacamento', { v: fmtValor(regraAtual.espacamentoCm, lang) }));
  }
  if (regraAtual.face) {
    const faceKey = FACE_KEY[regraAtual.face];
    if (faceKey) partes.push(t(faceKey));
  }
  return partes.join(' · ');
}

interface SecaoArmaduraProps {
  tipo: TipoArmaduraUI;
  regras: readonly ArmaduraDef[];
  onChange: (regras: ArmaduraDef[]) => void;
  disabled?: boolean;
  /** Prefixo estável de ids dos campos (para testes ou múltiplas seções na mesma página). */
  idPrefix?: string;
  /** Geometria real do tipo em edição (m) para a prévia fiel (seção, espessura etc.). */
  geometria?: GeometriaPreviaArmadura;
  /** Forma da sapata/bloco em edição (contextualiza papéis, modelos e rótulos). */
  formaSapata?: FormaSapataPrev;
  /** Níveis do projeto para representar o término do arranque (nível + deslocamento). */
  niveis?: readonly NivelPreviaArmadura[];
  /** Contexto de estaca (bloco sob estaca): libera o término do longitudinal da estaca. */
  contextoEstaca?: boolean;
  /** Altura do bloco em edição (m), usada para limitar a altura personalizada do longitudinal da estaca. */
  alturaBlocoM?: number;
  /** Embutido nas propriedades do elemento (sem cabeçalho próprio, já dentro de uma seção). */
  semTitulo?: boolean;
}

const rotuloPapel = (t: (key: keyof Dict) => string, v: string): string =>
  v in PAPEL_KEY ? t(PAPEL_KEY[v as ArmaduraPapel]) : v;
const rotuloPapelNoTipo = (
  t: (key: keyof Dict) => string,
  tipo: TipoArmaduraUI,
  v: string,
  formaSapata?: FormaSapataPrev,
): string => {
  if (tipo === 'footing' && v === 'estribo') {
    return t(formaSapata === 'blocoEstaca' ? 'arm_papel_estribo_horizontal' : 'arm_papel_estribo_perimetral');
  }
  if (tipo === 'footing' && v === 'borda') return t('arm_papel_estribo_perimetral');
  return rotuloPapel(t, v);
};
const rotuloDirecao = (t: (key: keyof Dict) => string, v: string): string =>
  v in DIRECAO_KEY ? t(DIRECAO_KEY[v as ArmaduraDirecao]) : v;
function opcoesDe<T extends string>(
  permitidas: readonly T[],
  atual: T | undefined,
  rotulo: (v: string) => string,
  vazio?: string,
): Array<{ valor: string; rotulo: string }> {
  const valores: string[] = [];
  if (vazio !== undefined) valores.push('');
  for (const v of permitidas) valores.push(v);
  if (atual !== undefined && !valores.includes(atual)) valores.push(atual);
  return valores.map((v) => ({ valor: v, rotulo: v === '' ? vazio! : rotulo(v) }));
}

interface CartaoRegraProps {
  tipo: TipoArmaduraUI;
  regraAtual: ArmaduraDef;
  indice: number;
  baseId: string;
  disabled: boolean;
  ativa: boolean;
  formaSapata?: FormaSapataPrev;
  niveis?: readonly NivelPreviaArmadura[];
  contextoEstaca?: boolean;
  alturaBlocoM?: number;
  onSelecionar: () => void;
  onUpdate: (regra: ArmaduraDef) => void;
  onRemove: () => void;
}

const BITOLAS_COMUNS = [5, 6.3, 8, 10, 12.5, 16, 20, 25, 32] as const;
const ESPACAMENTOS_COMUNS = [10, 15, 20, 30] as const;

function CartaoRegra({
  tipo,
  regraAtual,
  indice,
  baseId,
  disabled,
  ativa,
  formaSapata,
  niveis,
  contextoEstaca,
  alturaBlocoM,
  onSelecionar,
  onUpdate,
  onRemove,
}: CartaoRegraProps): ReactElement {
  const { t, lang } = useT();
  const [avisoCampo, setAvisoCampo] = useState<string | null>(null);
  const id = `${baseId}-${indice}`;
  const erros = problemasDaRegra(regraAtual);
  const erroId = `${id}-erros`;
  const modo = modoDistribuicao(regraAtual);
  const n = indice + 1;
  const spec = especificacaoPapel(tipo, regraAtual.papel);
  const papelOpcoes = opcoesDe(papeisDoTipo(tipo, formaSapata), regraAtual.papel, (v) => rotuloPapelNoTipo(t, tipo, v, formaSapata));
  const direcaoFixa = spec.direcoes.length === 1 ? spec.direcoes[0]! : null;
  const direcaoMultipla = spec.direcoes.length > 1;
  const direcaoAtual = direcaoMultipla
    ? (regraAtual.direcao && spec.direcoes.includes(regraAtual.direcao) ? regraAtual.direcao : spec.direcoes[0]!)
    : '';
  const direcaoOpcoes = spec.direcoes.map((v) => ({ valor: v, rotulo: rotuloDirecao(t, v) }));
  const faceAtual = spec.faces.length > 0
    ? (regraAtual.face && spec.faces.includes(regraAtual.face)
      ? regraAtual.face
      : facePadraoPara(tipo, regraAtual.papel, spec.faces))
    : null;
  const faceOpcoes = spec.faces.map((v) => ({ valor: v, rotulo: rotuloFaceDaRegra(t, tipo, v) }));
  const niveisLista = niveis ?? [];
  const modoTermino = modoTerminoArranque(regraAtual);
  const nivelAtual = regraAtual.arranqueNivelId ?? niveisLista[0]?.id ?? '';
  const nivelOpcoes: Array<{ valor: string; rotulo: string }> = niveisLista.map((lv) => ({ valor: lv.id, rotulo: lv.name }));
  if (nivelAtual && !nivelOpcoes.some((o) => o.valor === nivelAtual)) {
    nivelOpcoes.push({ valor: nivelAtual, rotulo: nivelAtual });
  }
  const podeNivel = !!regraAtual.arranqueNivelId || niveisLista.length > 0;
  const invalido = erros.length > 0 || avisoCampo !== null;
  const desc = invalido ? erroId : undefined;
  const aoInvalidar = (rotulo: string, motivo: 'invalido' | 'fora'): void => {
    setAvisoCampo(`${rotulo}: ${motivo === 'fora' ? t('arm_valor_fora') : t('arm_valor_invalido')}`);
  };
  const aoValidar = (): void => setAvisoCampo(null);
  const fmtBitola = (v: number): string => (Number.isInteger(v) ? fmtNum(v, 0, lang) : fmtNum(v, 1, lang));

  const mudarDirecao = (v: string): void => {
    if (v === '') {
      const { direcao: _direcao, ...resto } = regraAtual;
      onUpdate(resto);
      return;
    }
    onUpdate({ ...regraAtual, direcao: v as ArmaduraDirecao });
  };
  const mudarFace = (v: string): void => {
    if (v === '') {
      const { face: _face, ...resto } = regraAtual;
      onUpdate(resto);
      return;
    }
    onUpdate({ ...regraAtual, face: v as ArmaduraFace });
  };
  const mudarGancho = (v: string): void => {
    if (v === '') {
      const { gancho: _gancho, ...resto } = regraAtual;
      onUpdate(resto);
      return;
    }
    const numero = Number(v);
    onUpdate({ ...regraAtual, gancho: (v === '0' ? 0 : numero) as ArmaduraDef['gancho'] });
  };
  const mudarGanchoExtremo = (campo: 'ganchoInicio' | 'ganchoFim', v: string): void => {
    onUpdate(definirGanchoExtremo(regraAtual, campo, v));
  };

  const valorDist = modo === 'espacamento' ? (regraAtual.espacamentoCm ?? 15) : (regraAtual.quantidade ?? 4);
  const minDist = modo === 'espacamento' ? ARMADURA_LIMITS.espacamentoMinCm : 1;
  const maxDist = modo === 'espacamento' ? ARMADURA_LIMITS.espacamentoMaxCm : ARMADURA_LIMITS.quantidadeMax;
  const passoDist = modo === 'espacamento' ? 5 : 1;
  const aplicarDist = (delta: number): void => {
    const alvo = Math.min(maxDist, Math.max(minDist, Math.round((valorDist + delta) * 10) / 10));
    if (modo === 'espacamento') onUpdate({ ...regraAtual, espacamentoCm: alvo });
    else onUpdate({ ...regraAtual, quantidade: Math.max(1, Math.round(alvo)) });
  };
  const aplicarEspacamento = (v: number): void => onUpdate({ ...regraAtual, espacamentoCm: v });

  const mostraGancho = spec.ganchos.length > 0 || spec.ganchosExtremos;
  const ganchoUI = valorGanchoUI(regraAtual.gancho);
  const ganchoAtual = (spec.ganchos as readonly string[]).includes(ganchoUI) ? ganchoUI : '';
  const soAuto90 = spec.ganchos.length === 2 && spec.ganchos[0] === '' && spec.ganchos[1] === '0';
  const ganchoOpcoes: Array<{ valor: string; rotulo: string }> = spec.ganchos.map((v) => ({
    valor: v,
    rotulo: rotuloGancho(t, v, soAuto90),
  }));
  const extremosGancho: Array<{ campo: 'ganchoInicio' | 'ganchoFim'; labelKey: keyof Dict }> = tipo === 'column'
    ? [
      { campo: 'ganchoFim', labelKey: 'arm_gancho_topo' },
      { campo: 'ganchoInicio', labelKey: 'arm_gancho_pe' },
    ]
    : [
      { campo: 'ganchoInicio', labelKey: 'arm_gancho_ext_a' },
      { campo: 'ganchoFim', labelKey: 'arm_gancho_ext_b' },
    ];
  const valoresExtremos = Object.fromEntries(
    extremosGancho.map(({ campo }) => [campo, valorGanchoExtremoUI(regraAtual, campo, spec.ganchos)]),
  ) as Record<'ganchoInicio' | 'ganchoFim', ReturnType<typeof valorGanchoExtremoUI>>;
  const materialAtual = (regraAtual.material ?? ARMADURA_PADROES.material).trim() || ARMADURA_PADROES.material;
  const materiaisOpcoes = ['CA-50', 'CA-60'];
  const capaEstaca = (regraAtual.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm) / 1000;
  const radEstaca = regraAtual.bitolaMm / 2000;
  const alturaMaxEstaca =
    typeof alturaBlocoM === 'number' && Number.isFinite(alturaBlocoM) && alturaBlocoM > 0
      ? Math.max(0, alturaBlocoM - capaEstaca - radEstaca)
      : 1000;
  const terminoEstacaAltura = regraAtual.estacaAlturaM !== undefined;
  const ehArranqueSapata = tipo === 'footing' && regraAtual.papel === 'arranque';
  const arranqueIgualPilar = ehArranqueSapata && regraAtual.arranqueIgualPilar === true;
  if (!materiaisOpcoes.includes(materialAtual)) materiaisOpcoes.push(materialAtual);
  const dobraOpcoes: Array<{ valor: string; rotulo: string }> = [
    { valor: '', rotulo: t('arm_dobra_auto') },
    { valor: 'ateFaceOposta', rotulo: t('arm_dobra_face_oposta') },
    { valor: 'fixo', rotulo: t('arm_dobra_fixo') },
  ];
  const parcialAplicavel = tipo === 'beam' && regraAtual.papel === 'longitudinal';
  const modoParcial = modoParcialUI(regraAtual);
  const valorInicioParcial = regraAtual.inicioParcial ?? 0;
  const valorFimParcial = regraAtual.fimParcial ?? 1;
  const limiteParcialMax = modoParcial === 'fracao' ? 1 : 1000;
  const unidadeParcial = modoParcial === 'distancia' ? 'm' : undefined;
  const mostraDobra = spec.dobra;
  const dobraExtremos = mostraDobra && spec.ganchosExtremos;
  const dobraUnica = mostraDobra && !spec.ganchosExtremos;
  const modoDobraUnica = modoDobraUI(regraAtual, 'ambas');

  return (
    <li className={`arm-card${ativa ? ' arm-card-ativa' : ''}`}>
      <div className="arm-card-cab">
        <button
          type="button"
          className="arm-card-toggle"
          aria-expanded={ativa}
          disabled={disabled}
          onClick={onSelecionar}
        >
          <span className={`arm-card-cor arm-svg-c-${regraAtual.papel}`} aria-hidden="true" />
          <span className="arm-card-resumo">{resumoRegra(regraAtual, t, lang, tipo, formaSapata)}</span>
          {erros.length > 0 && <span className="arm-card-alerta" aria-hidden="true">!</span>}
        </button>
        <Botao variante="small" disabled={disabled} aria-label={t('arm_remover_regra', { n })} onClick={onRemove}>
          {t('arm_remover')}
        </Botao>
      </div>
      {ativa && (
        <>
          <div className="arm-campos">
            {ehArranqueSapata && (
              <div className="arm-campo arm-largo" data-modo-arranque="1">
                <span className="arm-campo-label">{t('arm_arranque_modo')}</span>
                <Segmentado<'personalizado' | 'igualPilar'>
                  value={arranqueIgualPilar ? 'igualPilar' : 'personalizado'}
                  ariaLabel={`${t('arm_arranque_modo')} ${n}`}
                  disabled={disabled}
                  opcoes={[
                    { valor: 'personalizado', rotulo: t('arm_arranque_personalizado') },
                    { valor: 'igualPilar', rotulo: t('arm_arranque_igual_pilar') },
                  ]}
                  onChange={(v) => {
                    if (v === 'igualPilar') {
                      onUpdate({ ...regraAtual, arranqueIgualPilar: true });
                    } else {
                      const { arranqueIgualPilar: _ig, ...resto } = regraAtual;
                      onUpdate(resto);
                    }
                  }}
                />
                {arranqueIgualPilar && (
                  <span className="arm-dica" data-arranque-igual-pilar-dica="1">
                    {t('arm_arranque_igual_pilar_dica')}
                  </span>
                )}
              </div>
            )}
            <div className="arm-campo">
              <label htmlFor={`${id}-papel`}>{t('arm_papel')}</label>
              <Lista
                id={`${id}-papel`}
                value={regraAtual.papel}
                opcoes={papelOpcoes}
                disabled={disabled}
                onChange={(v) => onUpdate(normalizarRegraParaPapel(tipo, regraAtual, v as ArmaduraPapel))}
              />
            </div>
            {direcaoMultipla ? (
              <div className="arm-campo">
                <label htmlFor={`${id}-direcao`}>{t('arm_direcao')}</label>
                <Lista
                  id={`${id}-direcao`}
                  value={direcaoAtual}
                  opcoes={direcaoOpcoes}
                  disabled={disabled}
                  onChange={mudarDirecao}
                />
              </div>
            ) : direcaoFixa ? (
              <div className="arm-campo">
                <span className="arm-campo-label">{t('arm_direcao')}</span>
                <span className="arm-valor-fixo" data-direcao-fixa={direcaoFixa}>{rotuloDirecao(t, direcaoFixa)}</span>
              </div>
            ) : null}
            {faceAtual !== null && (
              <div className="arm-campo">
                <label htmlFor={`${id}-face`}>{t('arm_face')}</label>
                <Lista
                  id={`${id}-face`}
                  value={faceAtual}
                  opcoes={faceOpcoes}
                  disabled={disabled}
                  onChange={mudarFace}
                />
              </div>
            )}
            {!arranqueIgualPilar && (
              <div className="arm-campo arm-largo">
                <label htmlFor={`${id}-bitola`}>{t('arm_bitola')}</label>
                <div className="arm-bitola-linha">
                  <div className="arm-bitola-opcoes" role="group" aria-label={t('arm_bitola')}>
                    {BITOLAS_COMUNS.map((b) => (
                      <Botao
                        key={b}
                        variante="small"
                        ligado={regraAtual.bitolaMm === b}
                        disabled={disabled}
                        title={`${t('arm_bitola')} Ø${fmtBitola(b)} mm`}
                        onClick={() => onUpdate({ ...regraAtual, bitolaMm: b })}
                      >
                        {fmtBitola(b)}
                      </Botao>
                    ))}
                  </div>
                  <span className="arm-bitola-custom">
                    <NumField
                      id={`${id}-bitola`}
                      value={regraAtual.bitolaMm}
                      decimals={1}
                      unit="mm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                      min={ARMADURA_LIMITS.bitolaMinMm}
                      max={ARMADURA_LIMITS.bitolaMaxMm}
                      disabled={disabled}
                      strictRange
                      invalid={invalido}
                      describedBy={desc}
                      onInvalid={(_, motivo) => aoInvalidar(t('arm_bitola'), motivo)}
                      onValid={aoValidar}
                      onCommit={(v) => onUpdate({ ...regraAtual, bitolaMm: Math.round(v * 10) / 10 })}
                    />
                  </span>
                </div>
              </div>
            )}
            {!arranqueIgualPilar && spec.distribuicao && (
              <div className="arm-campo arm-largo">
                <label htmlFor={`${id}-modo`}>{t('arm_distribuicao')}</label>
                <div className="arm-modo-linha" id={`${id}-modo`}>
                  <Segmentado<ModoDistribuicaoArmadura>
                    value={modo}
                    ariaLabel={`${t('arm_distribuicao')} ${n}`}
                    disabled={disabled}
                    opcoes={[
                      { valor: 'espacamento', rotulo: t('arm_espacamento') },
                      { valor: 'quantidade', rotulo: t('arm_quantidade') },
                    ]}
                    onChange={(v) => onUpdate(definirModoDistribuicao(regraAtual, v))}
                  />
                  <div className="arm-modo-num">
                    <label htmlFor={`${id}-valor`}>{t(modo === 'espacamento' ? 'arm_espacamento' : 'arm_quantidade')}</label>
                    <div className="arm-stepper">
                      <Botao
                        variante="small"
                        disabled={disabled || valorDist <= minDist}
                        aria-label={t('arm_menos')}
                        title={t('arm_menos')}
                        onClick={() => aplicarDist(-passoDist)}
                      >
                        −
                      </Botao>
                      {modo === 'espacamento' ? (
                        <NumField
                          id={`${id}-valor`}
                          value={regraAtual.espacamentoCm ?? 15}
                          decimals={1}
                          unit="cm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                          min={ARMADURA_LIMITS.espacamentoMinCm}
                          max={ARMADURA_LIMITS.espacamentoMaxCm}
                          disabled={disabled}
                          strictRange
                          invalid={invalido}
                          describedBy={desc}
                          onInvalid={(_, motivo) => aoInvalidar(t('arm_espacamento'), motivo)}
                          onValid={aoValidar}
                          onCommit={(v) => onUpdate({ ...regraAtual, espacamentoCm: Math.round(v * 10) / 10 })}
                        />
                      ) : (
                        <NumField
                          id={`${id}-valor`}
                          value={regraAtual.quantidade ?? 4}
                          decimals={0}
                          min={1}
                          max={ARMADURA_LIMITS.quantidadeMax}
                          disabled={disabled}
                          strictRange
                          invalid={invalido}
                          describedBy={desc}
                          onInvalid={(_, motivo) => aoInvalidar(t('arm_quantidade'), motivo)}
                          onValid={aoValidar}
                          onCommit={(v) => onUpdate({ ...regraAtual, quantidade: Math.max(1, Math.round(v)) })}
                        />
                      )}
                      <Botao
                        variante="small"
                        disabled={disabled || valorDist >= maxDist}
                        aria-label={t('arm_mais')}
                        title={t('arm_mais')}
                        onClick={() => aplicarDist(passoDist)}
                      >
                        +
                      </Botao>
                    </div>
                    {modo === 'espacamento' && (
                      <div className="arm-atalhos" role="group" aria-label={t('arm_espacamento')}>
                        {ESPACAMENTOS_COMUNS.map((v) => (
                          <Botao
                            key={v}
                            variante="small"
                            ligado={regraAtual.espacamentoCm === v}
                            disabled={disabled}
                            title={`${t('arm_espacamento')} ${v} cm`}
                            onClick={() => aplicarEspacamento(v)}
                          >
                            {v}
                          </Botao>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {parcialAplicavel && (
              <div className="arm-campo arm-largo" data-trecho-parcial="1">
                <label htmlFor={`${id}-trecho-modo`}>{t('arm_trecho_parcial')}</label>
                <div className="arm-modo-linha">
                  <Segmentado<ModoParcialUI>
                    value={modoParcial}
                    ariaLabel={`${t('arm_trecho_parcial')} ${n}`}
                    disabled={disabled}
                    opcoes={[
                      { valor: 'inteiro', rotulo: t('arm_trecho_inteiro') },
                      { valor: 'fracao', rotulo: t('arm_trecho_fracao') },
                      { valor: 'distancia', rotulo: t('arm_trecho_distancia') },
                    ]}
                    onChange={(v) => onUpdate(definirModoParcial(regraAtual, v))}
                  />
                  {modoParcial !== 'inteiro' && (
                    <div className="arm-trecho-campos">
                      <div className="arm-campo">
                        <label htmlFor={`${id}-trecho-inicio`}>{t('arm_trecho_inicio')}</label>
                        <NumField
                          id={`${id}-trecho-inicio`}
                          value={valorInicioParcial}
                          decimals={modoParcial === 'fracao' ? 3 : 2}
                          {...(unidadeParcial ? { unit: unidadeParcial } : {})}
                          min={0}
                          max={limiteParcialMax}
                          disabled={disabled}
                          strictRange
                          invalid={invalido}
                          describedBy={desc}
                          onInvalid={(_, motivo) => aoInvalidar(t('arm_trecho_inicio'), motivo)}
                          onValid={aoValidar}
                          onCommit={(v) => onUpdate(definirLimiteParcial(regraAtual, 'inicioParcial', Math.round(v * 1000) / 1000))}
                        />
                      </div>
                      <div className="arm-campo">
                        <label htmlFor={`${id}-trecho-fim`}>{t('arm_trecho_fim')}</label>
                        <NumField
                          id={`${id}-trecho-fim`}
                          value={valorFimParcial}
                          decimals={modoParcial === 'fracao' ? 3 : 2}
                          {...(unidadeParcial ? { unit: unidadeParcial } : {})}
                          min={0}
                          max={limiteParcialMax}
                          disabled={disabled}
                          strictRange
                          invalid={invalido}
                          describedBy={desc}
                          onInvalid={(_, motivo) => aoInvalidar(t('arm_trecho_fim'), motivo)}
                          onValid={aoValidar}
                          onCommit={(v) => onUpdate(definirLimiteParcial(regraAtual, 'fimParcial', Math.round(v * 1000) / 1000))}
                        />
                      </div>
                    </div>
                  )}
                </div>
                {modoParcial === 'fracao' && <span className="arm-dica">{t('arm_trecho_fracao_dica')}</span>}
              </div>
            )}
            {!arranqueIgualPilar && (
              <div className="arm-campo">
                <label htmlFor={`${id}-recobrimento`}>{t('arm_recobrimento')}</label>
                <NumField
                  id={`${id}-recobrimento`}
                  value={regraAtual.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm}
                  decimals={0}
                  unit="mm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                  min={ARMADURA_LIMITS.recobrimentoMinMm}
                  max={ARMADURA_LIMITS.recobrimentoMaxMm}
                  disabled={disabled}
                  strictRange
                  invalid={invalido}
                  describedBy={desc}
                  onInvalid={(_, motivo) => aoInvalidar(t('arm_recobrimento'), motivo)}
                  onValid={aoValidar}
                  onCommit={(v) => onUpdate({ ...regraAtual, recobrimentoMm: Math.round(v) })}
                />
              </div>
            )}
          </div>
          {contextoEstaca && tipo === 'column' && regraAtual.papel === 'longitudinal' && (
            <div className="arm-termino" data-termino="estaca">
              <span className="arm-campo-label">{t('arm_estaca_termino_titulo')}</span>
              <Segmentado<'topo' | 'altura'>
                value={terminoEstacaAltura ? 'altura' : 'topo'}
                ariaLabel={`${t('arm_estaca_termino_titulo')} ${n}`}
                disabled={disabled}
                opcoes={[
                  { valor: 'topo', rotulo: t('arm_estaca_termino_topo') },
                  { valor: 'altura', rotulo: t('arm_estaca_termino_altura') },
                ]}
                onChange={(v) => {
                  if (v === 'topo') {
                    const { estacaAlturaM: _alt, ...resto } = regraAtual;
                    onUpdate(resto);
                  } else {
                    onUpdate({
                      ...regraAtual,
                      estacaAlturaM: regraAtual.estacaAlturaM ?? Math.round(Math.max(0.01, alturaMaxEstaca) * 100) / 100,
                    });
                  }
                }}
              />
              {terminoEstacaAltura && (
                <div className="arm-termino-campos">
                  <div className="arm-campo">
                    <label htmlFor={`${id}-estaca-altura`}>{t('arm_estaca_altura')}</label>
                    <NumField
                      id={`${id}-estaca-altura`}
                      value={regraAtual.estacaAlturaM ?? 0}
                      decimals={2}
                      quantity="length"
                      fixedDecimals
                      min={0}
                      max={alturaMaxEstaca}
                      disabled={disabled}
                      strictRange
                      invalid={invalido}
                      describedBy={desc}
                      onInvalid={(_, motivo) => aoInvalidar(t('arm_estaca_altura'), motivo)}
                      onValid={aoValidar}
                      onCommit={(v) => onUpdate({ ...regraAtual, estacaAlturaM: Math.round(v * 1000) / 1000 })}
                    />
                    <span className="arm-dica">{t('arm_estaca_altura_max', { v: fmtNum(alturaMaxEstaca, 2, lang) })}</span>
                  </div>
                </div>
              )}
            </div>
          )}
          {spec.terminoArranque && (
            <div className="arm-termino" data-termino="arranque">
              <span className="arm-campo-label">{t('arm_termo_titulo')}</span>
              <Segmentado<ModoTerminoArranque>
                value={modoTermino}
                ariaLabel={`${t('arm_termo_titulo')} ${n}`}
                disabled={disabled}
                opcoes={[
                  { valor: 'legado', rotulo: t('arm_termo_legado') },
                  { valor: 'nivel', rotulo: t('arm_termo_nivel'), desabilitada: !podeNivel },
                  { valor: 'altura', rotulo: t('arm_termo_altura') },
                ]}
                onChange={(v) => onUpdate(definirModoTerminoArranque(regraAtual, v, niveisLista))}
              />
              {modoTermino === 'nivel' && (
                <div className="arm-termino-campos">
                  <div className="arm-campo">
                    <label htmlFor={`${id}-arranque-nivel`}>{t('arm_termo_nivel_campo')}</label>
                    {nivelOpcoes.length > 0 ? (
                      <Lista
                        id={`${id}-arranque-nivel`}
                        value={nivelAtual}
                        opcoes={nivelOpcoes}
                        disabled={disabled}
                        onChange={(v) => {
                          if (v) onUpdate({ ...regraAtual, arranqueNivelId: v });
                        }}
                      />
                    ) : (
                      <p className="arm-dica">{t('arm_termo_sem_niveis')}</p>
                    )}
                  </div>
                  <div className="arm-campo">
                    <label htmlFor={`${id}-arranque-deslocamento`}>{t('arm_termo_deslocamento')}</label>
                    <NumField
                      id={`${id}-arranque-deslocamento`}
                      value={regraAtual.arranqueDeslocamentoM ?? 0}
                      decimals={2}
                      quantity="length"
                      fixedDecimals
                      min={-1000}
                      max={1000}
                      disabled={disabled}
                      strictRange
                      invalid={invalido}
                      describedBy={desc}
                      onInvalid={(_, motivo) => aoInvalidar(t('arm_termo_deslocamento'), motivo)}
                      onValid={aoValidar}
                      onCommit={(v) => onUpdate({ ...regraAtual, arranqueDeslocamentoM: Math.round(v * 1000) / 1000 })}
                    />
                  </div>
                </div>
              )}
              {modoTermino === 'altura' && (
                <div className="arm-termino-campos">
                  <div className="arm-campo">
                    <label htmlFor={`${id}-arranque-altura`}>{t('arm_termo_altura_campo')}</label>
                    <NumField
                      id={`${id}-arranque-altura`}
                      value={regraAtual.arranqueAlturaM ?? 1}
                      decimals={2}
                      quantity="length"
                      fixedDecimals
                      min={0}
                      max={1000}
                      disabled={disabled}
                      strictRange
                      invalid={invalido}
                      describedBy={desc}
                      onInvalid={(_, motivo) => aoInvalidar(t('arm_termo_altura_campo'), motivo)}
                      onValid={aoValidar}
                      onCommit={(v) => onUpdate({ ...regraAtual, arranqueAlturaM: Math.round(v * 1000) / 1000 })}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          {(erros.length > 0 || avisoCampo) && (
            <ul className="arm-erros" id={erroId} role="alert">
              {erros.map((erro, k) => (
                <li key={k}>{erro}</li>
              ))}
              {avisoCampo && <li>{avisoCampo}</li>}
            </ul>
          )}
          <details className="arm-avancado">
            <summary>{t('arm_avancado')}</summary>
            <div className="arm-avancado-corpo">
              {mostraGancho && spec.ganchosExtremos
                ? extremosGancho.map(({ campo, labelKey }) => {
                  const info = valoresExtremos[campo];
                  return (
                    <div key={campo} className="arm-campo" data-gancho-campo={campo}>
                      <label htmlFor={`${id}-${campo === 'ganchoInicio' ? 'gancho-inicio' : 'gancho-fim'}`}>{t(labelKey)}</label>
                      <Lista
                        id={`${id}-${campo === 'ganchoInicio' ? 'gancho-inicio' : 'gancho-fim'}`}
                        value={info.valor}
                        opcoes={ganchoOpcoes}
                        disabled={disabled}
                        onChange={(v) => mudarGanchoExtremo(campo, v)}
                      />
                      {info.herdado !== null && (
                        <span className="arm-dica" data-gancho-herdado={info.herdado}>
                          {t('arm_gancho_herdado', { v: rotuloGancho(t, info.herdado, soAuto90) })}
                        </span>
                      )}
                    </div>
                  );
                })
                : mostraGancho && (
                  <div className="arm-campo">
                    <label htmlFor={`${id}-gancho`}>{t('arm_gancho')}</label>
                    <Lista
                      id={`${id}-gancho`}
                      value={ganchoAtual}
                      opcoes={ganchoOpcoes}
                      disabled={disabled}
                      onChange={mudarGancho}
                    />
                  </div>
                )}
              {dobraExtremos && extremosGancho.map(({ campo }) => {
                const ponta: 'inicio' | 'fim' = campo === 'ganchoInicio' ? 'inicio' : 'fim';
                const idModo = `${id}-dobra-${ponta}`;
                const idValor = `${id}-dobra-${ponta}-valor`;
                const modoDobraPonta = modoDobraUI(regraAtual, ponta);
                return (
                  <div key={`dobra-${ponta}`} className="arm-campo" data-dobra-campo={ponta}>
                    <label htmlFor={idModo}>{ponta === 'inicio' ? t('arm_dobra_inicio') : t('arm_dobra_fim')}</label>
                    <Lista
                      id={idModo}
                      value={modoDobraPonta}
                      opcoes={dobraOpcoes}
                      disabled={disabled}
                      onChange={(v) => onUpdate(definirModoDobra(regraAtual, v as ModoDobraUI, ponta))}
                    />
                    {modoDobraPonta === 'fixo' && (
                      <div className="arm-campo">
                        <label htmlFor={idValor}>{t('arm_dobra_trecho_mm')}</label>
                        <NumField
                          id={idValor}
                          value={comprimentoDobraMm(regraAtual, ponta)}
                          decimals={0}
                          unit="mm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                          min={Math.max(ARMADURA_LIMITS.dobraFixaMinMm, ARMADURA_DOBRAS.retoMinimoMm)}
                          max={ARMADURA_LIMITS.dobraFixaMaxMm}
                          disabled={disabled}
                          onCommit={(v) => onUpdate(definirComprimentoDobra(regraAtual, Math.round(v), ponta))}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
              {dobraUnica && (
                <div className="arm-campo" data-dobra-campo="ambas">
                  <label htmlFor={`${id}-dobra`}>{t('arm_dobra')}</label>
                  <Lista
                    id={`${id}-dobra`}
                    value={modoDobraUnica}
                    opcoes={dobraOpcoes}
                    disabled={disabled}
                    onChange={(v) => onUpdate(definirModoDobra(regraAtual, v as ModoDobraUI, 'ambas'))}
                  />
                  {modoDobraUnica === 'fixo' && (
                    <div className="arm-campo">
                      <label htmlFor={`${id}-dobra-valor`}>{t('arm_dobra_trecho_mm')}</label>
                      <NumField
                        id={`${id}-dobra-valor`}
                        value={comprimentoDobraMm(regraAtual, 'ambas')}
                        decimals={0}
                        unit="mm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                        min={Math.max(ARMADURA_LIMITS.dobraFixaMinMm, ARMADURA_DOBRAS.retoMinimoMm)}
                        max={ARMADURA_LIMITS.dobraFixaMaxMm}
                        disabled={disabled}
                        onCommit={(v) => onUpdate(definirComprimentoDobra(regraAtual, Math.round(v), 'ambas'))}
                      />
                    </div>
                  )}
                </div>
              )}
              {!arranqueIgualPilar && (
                <div className="arm-campo">
                  <label htmlFor={`${id}-material`}>{t('arm_material')}</label>
                  <Segmentado<string>
                    value={materialAtual}
                    ariaLabel={`${t('arm_material')} ${n}`}
                    disabled={disabled}
                    opcoes={materiaisOpcoes.map((m) => ({ valor: m, rotulo: m }))}
                    onChange={(v) => onUpdate({ ...regraAtual, material: v })}
                  />
                </div>
              )}
              {spec.camada && (
                <div className="arm-campo">
                  <label htmlFor={`${id}-camada`}>{t('arm_camada')}</label>
                  <NumField
                    id={`${id}-camada`}
                    value={regraAtual.camada ?? 0}
                    decimals={0}
                    min={0}
                    max={ARMADURA_LIMITS.camadaMax}
                    disabled={disabled}
                    onCommit={(v) => onUpdate({ ...regraAtual, camada: Math.max(0, Math.round(v)) })}
                  />
                </div>
              )}
              {spec.folga && (
                <div className="arm-campo">
                  <label htmlFor={`${id}-folga`}>{t('arm_folga_camada')}</label>
                  <NumField
                    id={`${id}-folga`}
                    value={regraAtual.folgaCamadaMm ?? 10}
                    decimals={0}
                    unit="mm" // units-ok: ferragem em mm (bitola, cobrimento, dobra) e cm (espaçamento) por convenção, como nas folhas
                    min={ARMADURA_LIMITS.folgaCamadaMinMm}
                    max={ARMADURA_LIMITS.folgaCamadaMaxMm}
                    disabled={disabled}
                    onCommit={(v) => onUpdate({ ...regraAtual, folgaCamadaMm: Math.round(v) })}
                  />
                </div>
              )}
            </div>
          </details>
        </>
      )}
      {!ativa && erros.length > 0 && (
        <ul className="arm-erros arm-erros-compacto" id={erroId} role="alert">
          {erros.map((erro, k) => (
            <li key={k}>{erro}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Seção nativa "Armadura" dos diálogos de Editar tipo (pilar, viga, sapata, parede, piso e laje). */
export function SecaoArmadura({
  tipo,
  regras,
  onChange,
  disabled = false,
  idPrefix,
  geometria,
  formaSapata,
  niveis,
  contextoEstaca,
  alturaBlocoM,
  semTitulo = false,
}: SecaoArmaduraProps): ReactElement {
  const { t, lang } = useT();
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = idPrefix ?? `arm-${autoId || 'secao'}`;
  const lista = Array.isArray(regras) ? regras : [];
  const cheio = lista.length >= ARMADURA_LIMITS.maxRegras;
  const formaEf = formaSapata ?? geometria?.shapeSapata;
  const geometriaPrevia = geometria
    ? { ...geometria, ...(formaEf ? { shapeSapata: formaEf } : {}) }
    : undefined;
  const presets = presetsDoTipo(tipo, formaEf);
  const [selecionada, setSelecionada] = useState(0);
  const selecionadaEf = lista.length > 0 ? Math.min(Math.max(selecionada, 0), lista.length - 1) : 0;
  useEffect(() => {
    if (lista.length === 0) {
      if (selecionada !== 0) setSelecionada(0);
    } else if (selecionada > lista.length - 1) {
      setSelecionada(lista.length - 1);
    }
  }, [lista.length, selecionada]);
  const errosLista = validarArmadura(lista, 'armadura').filter((m) => !/^armadura: regra \d+:/.test(m));
  const errosPorRegra = lista.map((r) => problemasDaRegra(r));
  const temErrosRegra = errosPorRegra.some((e) => e.length > 0);
  const materiais = materiaisDasRegras(lista).join(', ');
  const resumos = lista.map((r) => resumoRegra(r, t, lang, tipo, formaEf));
  const papeisOrdem = papeisDoTipo(tipo, formaEf);
  const papeisPresentes = lista.map((r) => r.papel);
  const ordemGrupos = [...papeisOrdem, ...papeisPresentes.filter((p) => !papeisOrdem.includes(p))];
  const vistos = new Set<ArmaduraPapel>();
  const grupos: Array<{ papel: ArmaduraPapel; itens: Array<{ regra: ArmaduraDef; indice: number }> }> = [];
  for (const papel of ordemGrupos) {
    if (vistos.has(papel)) continue;
    vistos.add(papel);
    const itens = lista
      .map((regra, indice) => ({ regra, indice }))
      .filter((item) => item.regra.papel === papel);
    if (itens.length > 0) grupos.push({ papel, itens });
  }

  const adicionar = (novas: ArmaduraDef[]): void => {
    onChange(novas);
    if (novas.length > lista.length) setSelecionada(Math.min(novas.length - 1, ARMADURA_LIMITS.maxRegras - 1));
  };
  const mudarFaceRapida = (indice: number, face: ArmaduraFace): void => {
    const atual = lista[indice];
    if (!atual) return;
    onChange(substituirRegra(lista, indice, { ...atual, face }));
  };
  const mudarCamadaRapida = (indice: number, camada: number): void => {
    const atual = lista[indice];
    if (!atual) return;
    onChange(substituirRegra(lista, indice, { ...atual, camada }));
  };

  const corpo = (
    <>
      <FamilyHint>{t('arm_dica')}</FamilyHint>
      <div className="arm-layout">
        <div className="arm-previa-col">
          <ArmaduraPrevia
            tipo={tipo}
            regras={lista}
            selecionada={selecionadaEf}
            resumos={resumos}
            disabled={disabled}
            onSelecionar={setSelecionada}
            onFace={mudarFaceRapida}
            onCamada={mudarCamadaRapida}
            geometria={geometriaPrevia}
            formaSapata={formaEf}
            niveis={niveis}
          />
          {temErrosRegra && (
            <ul className="arm-erros arm-erros-resumo" role="alert">
              {errosPorRegra.flatMap((erros, i) => erros.map((erro, k) => <li key={`${i}-${k}`}>{`#${i + 1}: ${erro}`}</li>))}
            </ul>
          )}
          {errosLista.length > 0 && (
            <Aviso nivel="erro">
              {errosLista.map((erro, k) => (
                <div key={k}>{erro}</div>
              ))}
            </Aviso>
          )}
          {lista.length > 0 && (
            <p className="arm-resumo-rodape">
              {lista.length === 1
                ? t('arm_resumo_um', { materiais })
                : t('arm_resumo_varios', { n: lista.length, materiais })}
            </p>
          )}
        </div>
        <div className="arm-editor-col">
          <div className="arm-presets" role="group" aria-label={t('arm_modelos')}>
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className="arm-preset-card"
                disabled={disabled || cheio}
                title={cheio ? t('arm_limite_regras', { n: ARMADURA_LIMITS.maxRegras }) : t(p.labelKey)}
                onClick={() => adicionar(adicionarPreset(lista, p))}
              >
                <span className="arm-preset-mini" aria-hidden="true">
                  <MiniaturaPreset tipo={tipo} regra={p.regra} />
                </span>
                <span className="arm-preset-rotulo">{t(p.labelKey)}</span>
              </button>
            ))}
            <Botao
              variante="small"
              disabled={disabled || cheio}
              title={cheio ? t('arm_limite_regras', { n: ARMADURA_LIMITS.maxRegras }) : t('arm_adicionar_dica')}
              onClick={() => adicionar(adicionarRegraPadrao(lista, tipo))}
            >
              + {t('arm_adicionar')}
            </Botao>
          </div>
          {lista.length === 0 ? (
            <p className="arm-vazio">{t('arm_vazio')}</p>
          ) : (
            <ul className="arm-lista">
              {grupos.map((grupo) => (
                <li key={grupo.papel} className="arm-grupo" data-grupo={grupo.papel}>
                  <div className="arm-grupo-cab">
                    <span className={`arm-grupo-cor arm-svg-c-${grupo.papel}`} aria-hidden="true" />
                    <span className="arm-grupo-nome">{rotuloPapelNoTipo(t, tipo, grupo.papel, formaEf)}</span>
                    <span className="arm-grupo-contagem">{grupo.itens.length}</span>
                  </div>
                  <ul className="arm-grupo-lista">
                    {grupo.itens.map(({ regra: r, indice: i }) => (
                      <CartaoRegra
                        key={i}
                        tipo={tipo}
                        regraAtual={r}
                        indice={i}
                        baseId={baseId}
                        disabled={disabled}
                        ativa={i === selecionadaEf}
                        formaSapata={formaEf}
                        niveis={niveis}
                        contextoEstaca={contextoEstaca}
                        alturaBlocoM={alturaBlocoM}
                        onSelecionar={() => setSelecionada(i)}
                        onUpdate={(nova) => onChange(substituirRegra(lista, i, nova))}
                        onRemove={() => {
                          const restantes = removerRegra(lista, i);
                          onChange(restantes);
                          if (i <= selecionadaEf) setSelecionada(Math.max(0, Math.min(selecionadaEf - 1, restantes.length - 1)));
                        }}
                      />
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </>
  );
  return semTitulo ? (
    <div className="arm-sem-secao" data-arm-sem-titulo="1">{corpo}</div>
  ) : (
    <FamilySection title={t('arm_titulo')} defaultOpen>{corpo}</FamilySection>
  );
}
