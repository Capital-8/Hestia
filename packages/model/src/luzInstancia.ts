import type { Component, Project } from './types.ts';

/*
 * Liga/desliga e dimmer da luz POR INSTÂNCIA de família (ficha W67). Campos opcionais e aditivos em `Component`
 * (`lightOn`, `lightDimmer`), ao lado do bloco `luz` da família e das chaves `luz.*` de `Component.values`:
 *
 * - `lightOn` ausente = acesa; `false` = a luz da instância não vai para a cena.
 * - `lightDimmer` ausente = 1; 0..1 multiplica a intensidade convertida (`luzParaCena.ts`).
 *
 * Sem bump de esquema: arquivo antigo não tem os campos e abre idêntico (mesmo critério de `sobreposicoes.ts`). A
 * normalização de leitura (`migrateProject`) descarta valor malformado (NaN, tipo errado) e grampeia o dimmer em 0..1.
 * Funções puras; quem grava é o painel de propriedades (`updateComponent`).
 */

/** Situação padrão da instância sem os campos (projeto antigo). */
export const LUZ_INSTANCIA_PADROES = { acesa: true, dimmer: 1 } as const;

/** Campos da instância que este módulo lê e normaliza. */
export interface LuzDaInstancia {
  lightOn?: boolean;
  lightDimmer?: number;
}

const finito = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** `false` apaga a luz da instância; ausente ou `true` mantém acesa. */
export function luzDaInstanciaAcesa(c: LuzDaInstancia): boolean {
  return c.lightOn !== false;
}

/** Dimmer efetivo 0..1 (ausente, NaN ou tipo errado = 1; fora da faixa é grampeado). */
export function dimmerDaLuzDaInstancia(c: LuzDaInstancia): number {
  const d = c.lightDimmer;
  if (!finito(d)) return LUZ_INSTANCIA_PADROES.dimmer;
  return Math.min(1, Math.max(0, d));
}

/**
 * Campos normalizados da instância: descarta o que não é booleano/número finito e grampeia o dimmer em 0..1.
 * `lightOn` válido (inclusive `true`, o padrão) é preservado: quem põe o campo foi o usuário, e o arquivo o guarda.
 */
export function normalizarLuzDaInstancia(c: LuzDaInstancia): LuzDaInstancia {
  const out: LuzDaInstancia = {};
  if (typeof c.lightOn === 'boolean') out.lightOn = c.lightOn;
  if (finito(c.lightDimmer)) out.lightDimmer = Math.min(1, Math.max(0, c.lightDimmer));
  return out;
}

/**
 * Normaliza os campos de luz de todos os componentes do projeto (`migrateProject`). Devolve o próprio `p` quando nada
 * muda; idempotente.
 */
export function normalizarLuzesDaInstancia(p: Project): Project {
  let elements = p.elements;
  let mudou = false;
  for (const [id, e] of Object.entries(p.elements)) {
    if (e?.kind !== 'component') continue;
    if (e.lightOn === undefined && e.lightDimmer === undefined) continue;
    const limpo = normalizarLuzDaInstancia(e);
    if (limpo.lightOn === e.lightOn && limpo.lightDimmer === e.lightDimmer) continue;
    if (!mudou) {
      elements = { ...p.elements };
      mudou = true;
    }
    const { lightOn: _on, lightDimmer: _dimmer, ...resto } = e;
    elements[id] = { ...resto, ...limpo } as Component;
  }
  return mudou ? { ...p, elements } : p;
}
