/**
 * Campos da armadura superior opcional nos apoios (escada e rampa), dentro de "Editar tipo". Os números que aparecem ao
 * ligar um apoio são só um ponto de partida; o programa representa, não calcula.
 */
import type { ReactElement } from 'react';
import type { ArmaduraApoioSuperiorEscada, NegativaNoApoio, UsoDaNegativa } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { NumField } from '../fields.tsx';
import { FamilyCheck, FamilyHint, FamilyPair, FamilyRow } from './familia/index.ts';

export const NEGATIVA_INICIAL: NegativaNoApoio = { bitolaMm: 8, espacamentoCm: 15, avancoLanceM: 1, entraLajeM: 0.5 };
export const DISTRIBUICAO_INICIAL = { bitolaMm: 6.3, espacamentoCm: 20 };

export type Apoio = 'saida' | 'chegada';

/** Novo valor com um apoio ligado, mudado ou desligado. */
export function comApoio(atual: ArmaduraApoioSuperiorEscada | undefined, apoio: Apoio, cfg: NegativaNoApoio | null): ArmaduraApoioSuperiorEscada {
  const novo = { ...atual };
  if (cfg) novo[apoio] = cfg;
  else delete novo[apoio];
  return novo;
}

interface Props {
  idPrefix: string;
  value: ArmaduraApoioSuperiorEscada | undefined;
  onChange: (v: ArmaduraApoioSuperiorEscada) => void;
  /** Na exceção de um elemento: o que cada apoio usa de fato. No tipo, sem elemento, tudo fica ligado. */
  usos?: UsoDaNegativa;
}

export function CamposNegativa({ idPrefix, value, onChange, usos }: Props): ReactElement {
  const { t } = useT();
  return (
    <>
      {(['saida', 'chegada'] as const).map((apoio) => {
        const cfg = value?.[apoio];
        const id = `${idPrefix}-${apoio}`;
        const gravar = (novo: NegativaNoApoio | null): void => onChange(comApoio(value, apoio, novo));
        const mudar = (patch: Partial<NegativaNoApoio>): void => { if (cfg) gravar({ ...cfg, ...patch }); };
        const dist = cfg?.distribuicao;
        const uso = usos?.[apoio];
        const semEntrada = uso !== undefined && !uso.entraNaLaje;
        const semPerna = uso !== undefined && !uso.pernaNaViga;
        const rotuloEntra = apoio === 'chegada' ? t('det031_neg_entra_sem_viga') : t('det031_neg_entra');
        // Sem entrar na laje: ou há viga no apoio (a barra termina nela) ou não há laje ali.
        const porqueSemEntrada = uso?.pernaNaViga && apoio === 'chegada' ? t('det031_neg_so_sem_viga') : t('det031_neg_so_com_laje');
        const numero = (sufixo: string, rotulo: string, valor: number, gravarValor: (v: number) => void, unidade: { unit: string; min: number; max: number }) => (
          <FamilyRow label={rotulo} htmlFor={`${id}-${sufixo}`}>
            <NumField id={`${id}-${sufixo}`} value={valor} decimals={1} {...unidade} onCommit={gravarValor} />
          </FamilyRow>
        );
        const comprimento = (sufixo: string, rotulo: string, valor: number, gravarValor: (v: number) => void, min: number, desligado?: string) => (
          <FamilyRow label={rotulo} htmlFor={`${id}-${sufixo}`} dim={desligado !== undefined}>
            <NumField id={`${id}-${sufixo}`} value={valor} quantity="smallLength" min={min} max={10} disabled={desligado !== undefined} title={desligado} onCommit={gravarValor} />
          </FamilyRow>
        );
        return (
          <div key={apoio}>
            <FamilyCheck id={id} checked={cfg !== undefined} onChange={(v) => gravar(v ? { ...NEGATIVA_INICIAL } : null)}>
              {t(apoio === 'saida' ? 'det031_neg_saida' : 'det031_neg_chegada')}
            </FamilyCheck>
            {cfg && (
              <>
                <FamilyPair>
                  {numero('bit', t('det031_neg_bitola'), cfg.bitolaMm, (v) => mudar({ bitolaMm: v }), { unit: 'mm', min: 3, max: 40 })}
                  {numero('esp', t('det031_neg_espacamento'), cfg.espacamentoCm, (v) => mudar({ espacamentoCm: v }), { unit: 'cm', min: 5, max: 100 })}
                </FamilyPair>
                <FamilyPair>
                  {comprimento('ava', t('det031_neg_avanco'), cfg.avancoLanceM, (v) => mudar({ avancoLanceM: v }), 0.1)}
                  {comprimento('ent', rotuloEntra, cfg.entraLajeM, (v) => mudar({ entraLajeM: v }), 0, semEntrada ? porqueSemEntrada : undefined)}
                </FamilyPair>
                {semEntrada && <FamilyHint tone="faint">{`${t('det031_neg_entra')}: ${porqueSemEntrada}`}</FamilyHint>}
                <FamilyRow label={t('det031_neg_perna')} htmlFor={`${id}-per`} dim={semPerna}>
                  <NumField id={`${id}-per`} value={cfg.pernaM ?? null} quantity="smallLength" min={0.02} max={3} placeholder="auto" disabled={semPerna} title={semPerna ? t('det031_neg_so_com_viga') : undefined} onCommit={(v) => mudar({ pernaM: v })} onClear={() => mudar({ pernaM: undefined })} />
                </FamilyRow>
                {semPerna && <FamilyHint tone="faint">{`${t('det031_neg_perna')}: ${t('det031_neg_so_com_viga')}`}</FamilyHint>}
                <FamilyCheck id={`${id}-dist`} checked={dist !== undefined} onChange={(v) => mudar({ distribuicao: v ? { ...DISTRIBUICAO_INICIAL } : undefined })}>
                  {t('det031_neg_distribuicao')}
                </FamilyCheck>
                {dist && (
                  <FamilyPair>
                    {numero('dbit', t('det031_neg_bitola'), dist.bitolaMm, (v) => mudar({ distribuicao: { ...dist, bitolaMm: v } }), { unit: 'mm', min: 3, max: 40 })}
                    {numero('desp', t('det031_neg_espacamento'), dist.espacamentoCm, (v) => mudar({ distribuicao: { ...dist, espacamentoCm: v } }), { unit: 'cm', min: 5, max: 100 })}
                  </FamilyPair>
                )}
              </>
            )}
          </div>
        );
      })}
      <FamilyHint tone="faint">{t('det031_neg_dica')}</FamilyHint>
    </>
  );
}
