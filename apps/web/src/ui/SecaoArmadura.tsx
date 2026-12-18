/* eslint-disable max-lines -- seção única reúne modelos prontos, validação, cartões de edição e resumo no mesmo componente. */
import { useId, useState, type ReactElement } from 'react';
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

const FACES_POR_TIPO: Record<TipoArmaduraUI, readonly ArmaduraFace[]> = {
  column: ['A', 'B', 'ambas'],
  beam: ['superior', 'inferior', 'ambas'],
  footing: ['inferior', 'superior', 'ambas'],
  wall: ['A', 'B', 'ambas', 'faces'],
  floor: ['inferior', 'superior', 'ambas'],
  slab: ['inferior', 'superior', 'ambas'],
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
  ambas: 'arm_face_ambas',
  inferior: 'arm_face_inferior',
  superior: 'arm_face_superior',
  faces: 'arm_face_faces',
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
  onUpdate: (regra: ArmaduraDef) => void;
  onRemove: () => void;
}

function CartaoRegra({ tipo, regraAtual, indice, baseId, disabled, onUpdate, onRemove }: CartaoRegraProps): ReactElement {
  const { t, lang } = useT();
  const [avisoCampo, setAvisoCampo] = useState<string | null>(null);
  const id = `${baseId}-${indice}`;
  const erros = problemasDaRegra(regraAtual);
  const erroId = `${id}-erros`;
  const modo = modoDistribuicao(regraAtual);
  const n = indice + 1;
  const papelOpcoes = opcoesDe(PAPEIS_POR_TIPO[tipo], regraAtual.papel, (v) => rotuloPapel(t, v));
  const direcaoOpcoes = opcoesDe(DIRECOES_POR_TIPO[tipo], regraAtual.direcao, (v) => rotuloDirecao(t, v), t('arm_nenhuma'));
  const faceOpcoes = opcoesDe(FACES_POR_TIPO[tipo], regraAtual.face, (v) => rotuloFace(t, v), t('arm_nenhuma'));
  const invalido = erros.length > 0 || avisoCampo !== null;
  const desc = invalido ? erroId : undefined;
  const aoInvalidar = (rotulo: string, motivo: 'invalido' | 'fora'): void => {
    setAvisoCampo(`${rotulo}: ${motivo === 'fora' ? t('arm_valor_fora') : t('arm_valor_invalido')}`);
  };
  const aoValidar = (): void => setAvisoCampo(null);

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

  return (
    <li className="arm-card">
      <div className="arm-card-cab">
        <span className="arm-card-resumo">{resumoRegra(regraAtual, t, lang)}</span>
        <Botao variante="small" disabled={disabled} aria-label={t('arm_remover_regra', { n })} onClick={onRemove}>
          {t('arm_remover')}
        </Botao>
      </div>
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
        <div className="arm-campo">
          <label htmlFor={`${id}-bitola`}>{t('arm_bitola')}</label>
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
            <span className="arm-modo-num">
              <label htmlFor={`${id}-valor`}>{t(modo === 'espacamento' ? 'arm_espacamento' : 'arm_quantidade')}</label>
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
            </span>
          </div>
        </div>
      </div>
      {invalido && (
        <ul className="arm-erros" id={erroId} role="alert">
          {erros.map((erro, k) => (
            <li key={k}>{erro}</li>
          ))}
          {avisoCampo && <li>{avisoCampo}</li>}
        </ul>
      )}
    </li>
  );
}

/** Seção nativa "Armadura" dos diálogos de Editar tipo (pilar, viga, sapata, parede, piso e laje). */
export function SecaoArmadura({ tipo, regras, onChange, disabled = false, idPrefix }: SecaoArmaduraProps): ReactElement {
  const { t } = useT();
  const autoId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const baseId = idPrefix ?? `arm-${autoId || 'secao'}`;
  const lista = Array.isArray(regras) ? regras : [];
  const cheio = lista.length >= ARMADURA_LIMITS.maxRegras;
  const presets = presetsDoTipo(tipo);
  const errosLista = validarArmadura(lista, 'armadura').filter((m) => !/^armadura: regra \d+:/.test(m));
  const materiais = materiaisDasRegras(lista).join(', ');

  return (
    <FamilySection title={t('arm_titulo')} defaultOpen>
      <FamilyHint>{t('arm_dica')}</FamilyHint>
      <div className="arm-presets" role="group" aria-label={t('arm_modelos')}>
        {presets.map((p) => (
          <Botao
            key={p.id}
            variante="small"
            disabled={disabled || cheio}
            title={cheio ? t('arm_limite_regras', { n: ARMADURA_LIMITS.maxRegras }) : undefined}
            onClick={() => onChange(adicionarPreset(lista, p))}
          >
            + {t(p.labelKey)}
          </Botao>
        ))}
        <Botao
          variante="small"
          disabled={disabled || cheio}
          title={cheio ? t('arm_limite_regras', { n: ARMADURA_LIMITS.maxRegras }) : t('arm_adicionar_dica')}
          onClick={() => onChange(adicionarRegraPadrao(lista, tipo))}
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
              onUpdate={(nova) => onChange(substituirRegra(lista, i, nova))}
              onRemove={() => onChange(removerRegra(lista, i))}
            />
          ))}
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
    </FamilySection>
  );
}
