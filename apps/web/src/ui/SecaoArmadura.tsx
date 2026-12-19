/* eslint-disable max-lines -- seção única reúne modelos prontos, validação, cartões de edição e resumo no mesmo componente. */
import { useEffect, useId, useState, type ReactElement } from 'react';
import {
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
import { ArmaduraPrevia, MiniaturaPreset, facesDaRegra } from './ArmaduraPrevia.tsx';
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
      id: 'footing-starter',
      tipo: 'footing',
      labelKey: 'arm_preset_footing_starter',
      regra: regra({ papel: 'arranque', direcao: 'vertical', bitolaMm: 12.5, quantidade: 4 }),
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

const PAPEIS_POR_TIPO: Record<TipoArmaduraUI, readonly ArmaduraPapel[]> = {
  column: ['longitudinal', 'estribo'],
  beam: ['longitudinal', 'estribo'],
  footing: ['malha', 'arranque', 'borda'],
  wall: ['malha', 'conector', 'borda', 'abertura'],
  floor: ['malha', 'borda'],
  slab: ['malha', 'borda'],
};

const DIRECOES_POR_TIPO: Record<TipoArmaduraUI, readonly ArmaduraDirecao[]> = {
  column: ['vertical', 'horizontal', 'axial', 'transversal'],
  beam: ['axial', 'transversal', 'horizontal', 'vertical'],
  footing: ['x', 'y', 'vertical', 'horizontal'],
  wall: ['vertical', 'horizontal', 'normal'],
  floor: ['x', 'y'],
  slab: ['x', 'y'],
};

const PAPEL_KEY: Record<ArmaduraPapel, keyof Dict> = {
  longitudinal: 'arm_papel_longitudinal',
  estribo: 'arm_papel_estribo',
  malha: 'arm_papel_malha',
  borda: 'arm_papel_borda',
  abertura: 'arm_papel_abertura',
  conector: 'arm_papel_conector',
  arranque: 'arm_papel_arranque',
  pele: 'arm_papel_pele',
};

const DIRECAO_KEY: Record<ArmaduraDirecao, keyof Dict> = {
  axial: 'arm_dir_axial',
  transversal: 'arm_dir_transversal',
  vertical: 'arm_dir_vertical',
  horizontal: 'arm_dir_horizontal',
  x: 'arm_dir_x',
  y: 'arm_dir_y',
  normal: 'arm_dir_normal',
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

/** Modelos prontos do tipo, na ordem exibida. */
export function presetsDoTipo(tipo: TipoArmaduraUI): readonly PresetArmadura[] {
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
): string {
  const partes: string[] = [];
  const papelKey = PAPEL_KEY[regraAtual.papel];
  const papel = papelKey ? t(papelKey) : String(regraAtual.papel);
  const direcao = regraAtual.direcao ? t(DIRECAO_KEY[regraAtual.direcao] ?? 'arm_nenhuma') : '';
  partes.push(direcao && regraAtual.direcao ? `${papel} ${direcao}` : papel);
  if (typeof regraAtual.bitolaMm === 'number') partes.push(`Ø${fmtValor(regraAtual.bitolaMm, lang)}`);
  if (regraAtual.quantidade !== undefined) {
    partes.push(regraAtual.quantidade === 1 ? t('arm_barras_um') : t('arm_barras_varias', { n: regraAtual.quantidade }));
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
}

const rotuloPapel = (t: (key: keyof Dict) => string, v: string): string =>
  v in PAPEL_KEY ? t(PAPEL_KEY[v as ArmaduraPapel]) : v;
const rotuloDirecao = (t: (key: keyof Dict) => string, v: string): string =>
  v in DIRECAO_KEY ? t(DIRECAO_KEY[v as ArmaduraDirecao]) : v;
const rotuloFace = (t: (key: keyof Dict) => string, v: string): string =>
  v in FACE_KEY ? t(FACE_KEY[v as ArmaduraFace]) : v;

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
  const papelOpcoes = opcoesDe(PAPEIS_POR_TIPO[tipo], regraAtual.papel, (v) => rotuloPapel(t, v));
  const direcaoOpcoes = opcoesDe(DIRECOES_POR_TIPO[tipo], regraAtual.direcao, (v) => rotuloDirecao(t, v), t('arm_nenhuma'));
  const faceOpcoes = opcoesDe(facesDaRegra(tipo, regraAtual.papel), regraAtual.face, (v) => rotuloFace(t, v), t('arm_nenhuma'));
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

  const ganchoAtual = regraAtual.gancho === undefined ? '' : String(regraAtual.gancho);
  const ganchoOpcoes: Array<{ valor: string; rotulo: string }> = [
    { valor: '', rotulo: t('arm_gancho_auto') },
    { valor: '0', rotulo: t('arm_gancho_reta') },
    { valor: '90', rotulo: '90°' },
    { valor: '135', rotulo: '135°' },
    { valor: '180', rotulo: '180°' },
  ];
  if (!ganchoOpcoes.some((o) => o.valor === ganchoAtual)) ganchoOpcoes.push({ valor: ganchoAtual, rotulo: ganchoAtual });
  const materialAtual = (regraAtual.material ?? ARMADURA_PADROES.material).trim() || ARMADURA_PADROES.material;
  const materiaisOpcoes = ['CA-50', 'CA-60'];
  if (!materiaisOpcoes.includes(materialAtual)) materiaisOpcoes.push(materialAtual);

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
          <span className="arm-card-resumo">{resumoRegra(regraAtual, t, lang)}</span>
          {erros.length > 0 && <span className="arm-card-alerta" aria-hidden="true">!</span>}
        </button>
        <Botao variante="small" disabled={disabled} aria-label={t('arm_remover_regra', { n })} onClick={onRemove}>
          {t('arm_remover')}
        </Botao>
      </div>
      {ativa && (
        <>
          <div className="arm-campos">
            <div className="arm-campo">
              <label htmlFor={`${id}-papel`}>{t('arm_papel')}</label>
              <Lista
                id={`${id}-papel`}
                value={regraAtual.papel}
                opcoes={papelOpcoes}
                disabled={disabled}
                onChange={(v) => onUpdate({ ...regraAtual, papel: v as ArmaduraPapel })}
              />
            </div>
            <div className="arm-campo">
              <label htmlFor={`${id}-direcao`}>{t('arm_direcao')}</label>
              <Lista
                id={`${id}-direcao`}
                value={regraAtual.direcao ?? ''}
                opcoes={direcaoOpcoes}
                disabled={disabled}
                onChange={mudarDirecao}
              />
            </div>
            <div className="arm-campo">
              <label htmlFor={`${id}-face`}>{t('arm_face')}</label>
              <Lista
                id={`${id}-face`}
                value={regraAtual.face ?? ''}
                opcoes={faceOpcoes}
                disabled={disabled}
                onChange={mudarFace}
              />
            </div>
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
                    unit="mm"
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
                        unit="cm"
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
            <div className="arm-campo">
              <label htmlFor={`${id}-recobrimento`}>{t('arm_recobrimento')}</label>
              <NumField
                id={`${id}-recobrimento`}
                value={regraAtual.recobrimentoMm ?? ARMADURA_PADROES.recobrimentoMm}
                decimals={0}
                unit="mm"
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
          </div>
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
              <div className="arm-campo">
                <label htmlFor={`${id}-folga`}>{t('arm_folga_camada')}</label>
                <NumField
                  id={`${id}-folga`}
                  value={regraAtual.folgaCamadaMm ?? 10}
                  decimals={0}
                  unit="mm"
                  min={ARMADURA_LIMITS.folgaCamadaMinMm}
                  max={ARMADURA_LIMITS.folgaCamadaMaxMm}
                  disabled={disabled}
                  onCommit={(v) => onUpdate({ ...regraAtual, folgaCamadaMm: Math.round(v) })}
                />
              </div>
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
export function SecaoArmadura({ tipo, regras, onChange, disabled = false, idPrefix }: SecaoArmaduraProps): ReactElement {
  const { t, lang } = useT();
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = idPrefix ?? `arm-${autoId || 'secao'}`;
  const lista = Array.isArray(regras) ? regras : [];
  const cheio = lista.length >= ARMADURA_LIMITS.maxRegras;
  const presets = presetsDoTipo(tipo);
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
  const resumos = lista.map((r) => resumoRegra(r, t, lang));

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

  return (
    <FamilySection title={t('arm_titulo')} defaultOpen>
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
              {lista.map((r, i) => (
                <CartaoRegra
                  key={i}
                  tipo={tipo}
                  regraAtual={r}
                  indice={i}
                  baseId={baseId}
                  disabled={disabled}
                  ativa={i === selecionadaEf}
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
          )}
        </div>
      </div>
    </FamilySection>
  );
}
