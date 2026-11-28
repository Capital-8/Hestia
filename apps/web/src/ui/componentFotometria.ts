import {
  CHAVES_LUZ,
  LUZ_LIMITES,
  PERFIS_DE_LUZ,
  dimmerDaLuzDaInstancia,
  luzDaInstanciaAcesa,
  parsearIes,
  resolverFonteDeLuz,
  type Component,
  type Familia,
  type FonteDeLuz,
  type Id,
  type PerfilDeLuz,
  type ProjectStore,
} from '@hestia/model';
import type { Dict } from '../editor/i18n.ts';
import { comValorDeParametro } from './componentPropAcoes.ts';

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/*
 * Apoio puro do painel **Fotometria** das propriedades de uma luminária (ficha L4, `LUMINARIA §4`).
 *
 * A fonte de luz é da FAMÍLIA (`Familia.luz`); a instância só sobrescreve fluxo, temperatura de cor, cones, tamanho e
 * sombra pelas chaves reservadas `luz.*` de `Component.values` (`packages/model/src/fonteDeLuz.ts`). Aqui ficam os
 * campos que o painel mostra, as faixas aceitas (as MESMAS de `resolverFonteDeLuz`, nada inventado) e a gravação em uma
 * única transação. Sem DOM: o painel só desenha.
 *
 * Unidades do painel (as do catálogo, `LUMINARIA §1`): lm, K, ° e mm. A conversão para cd/cd·m⁻² é da exportação (L2b).
 */

/** Campos numéricos que o painel oferece (os da família; spot só tem cone, área/esfera tem tamanho). */
export type ChaveNumericaFotometria =
  | 'luz.fluxoLm'
  | 'luz.kelvin'
  | 'luz.coneInterno'
  | 'luz.coneExterno'
  | 'luz.largura'
  | 'luz.altura'
  | 'luz.raio';

/** Unidades da interface (`LUMINARIA §1`). */
export type UnidadeFotometria = 'lm' | 'K' | '°' | 'mm';

/** Faixa aceita descrita para o painel, montada no idioma ativo pelo componente. */
export type LimiteFotometria =
  | { tipo: 'faixa'; a: number; b: number }
  | { tipo: 'maior'; v: number }
  | { tipo: 'menor'; v: number };

export interface CampoNumericoFotometria {
  chave: ChaveNumericaFotometria;
  rotulo: keyof Dict;
  unidade: UnidadeFotometria;
  /** Menor valor aceito (inclusive). */
  min: number;
  /** Maior valor aceito (inclusive); ausente = sem teto. */
  max?: number;
  limite: LimiteFotometria;
}

/** Motivo da recusa: fora da faixa, valor que não é número/booleano, ou par de cones invertido. */
export type MotivoRecusaFotometria = 'fora' | 'invalido' | 'cone';

export type ResultadoFotometria = { ok: true } | { ok: false; motivo: MotivoRecusaFotometria };

const OK: ResultadoFotometria = { ok: true };
const fora = (motivo: MotivoRecusaFotometria): ResultadoFotometria => ({ ok: false, motivo });

/**
 * Campos numéricos da fonte de luz, na ordem do painel: fluxo sempre; temperatura em kelvin (ou nada, quando a cor é
 * `rgb`); os dois cones só em spot; largura e, conforme a forma, altura ou raio em área/esfera.
 */
export function camposDaFotometria(luz: FonteDeLuz): CampoNumericoFotometria[] {
  const campos: CampoNumericoFotometria[] = [
    {
      chave: CHAVES_LUZ.fluxoLm,
      rotulo: 'mov_luz_fluxo',
      unidade: 'lm',
      min: 1,
      max: LUZ_LIMITES.fluxoLmMax,
      limite: { tipo: 'faixa', a: 1, b: LUZ_LIMITES.fluxoLmMax },
    },
  ];

  if (luz.cor.modo === 'kelvin') {
    campos.push({
      chave: CHAVES_LUZ.kelvin,
      rotulo: 'mov_luz_temperatura',
      unidade: 'K',
      min: LUZ_LIMITES.kelvinMin,
      max: LUZ_LIMITES.kelvinMax,
      limite: { tipo: 'faixa', a: LUZ_LIMITES.kelvinMin, b: LUZ_LIMITES.kelvinMax },
    });
  }

  if (luz.tipo === 'spot' && luz.conesGraus) {
    const { interno, externo } = luz.conesGraus;
    campos.push(
      {
        chave: CHAVES_LUZ.coneInterno,
        rotulo: 'mov_luz_angulo_interno',
        unidade: '°',
        min: 1,
        max: LUZ_LIMITES.conesGrausMax,
        limite: { tipo: 'menor', v: externo },
      },
      {
        chave: CHAVES_LUZ.coneExterno,
        rotulo: 'mov_luz_angulo_externo',
        unidade: '°',
        min: 1,
        max: LUZ_LIMITES.conesGrausMax,
        limite: { tipo: 'maior', v: interno },
      },
    );
  }

  const tamanho = luz.tamanhoMm;
  if (tamanho) {
    campos.push({ chave: CHAVES_LUZ.largura, rotulo: 'mov_luz_largura', unidade: 'mm', min: 1, limite: { tipo: 'maior', v: 0 } });
    if (tamanho.altura !== undefined) {
      campos.push({ chave: CHAVES_LUZ.altura, rotulo: 'mov_luz_altura', unidade: 'mm', min: 1, limite: { tipo: 'maior', v: 0 } });
    }
    if (tamanho.raio !== undefined) {
      campos.push({ chave: CHAVES_LUZ.raio, rotulo: 'mov_luz_raio', unidade: 'mm', min: 1, limite: { tipo: 'maior', v: 0 } });
    }
  }

  return campos;
}

/** Campos numéricos + a sombra e chaves aditivas G-luminarias. */
export const CHAVE_SOMBRA = CHAVES_LUZ.sombra;
export const CHAVE_PERFIL = CHAVES_LUZ.perfil;
export const CHAVE_IES_NOME = CHAVES_LUZ.iesNome;
export const CHAVE_IES_TEXTO = CHAVES_LUZ.iesTexto;
export const CHAVE_LAMPADA_VISIVEL = CHAVES_LUZ.lampadaVisivel;
export const CHAVE_COR_DIFUSOR = CHAVES_LUZ.corDifusor;

/**
 * Valida um valor da instância contra a fonte JÁ RESOLVIDA (a família com os overrides atuais): as chaves `luz.*` fora
 * da faixa são ignoradas pela resolução, então a recusa aqui é o que dá ao usuário o aviso na hora de digitar.
 */
export function validarValorDeFotometria(
  luz: FonteDeLuz,
  chave: ChaveNumericaFotometria | typeof CHAVE_SOMBRA,
  valor: number | boolean,
): ResultadoFotometria {
  if (chave === CHAVE_SOMBRA) return typeof valor === 'boolean' ? OK : fora('invalido');
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return fora('invalido');

  switch (chave) {
    case CHAVES_LUZ.fluxoLm:
      return valor > 0 && valor <= LUZ_LIMITES.fluxoLmMax ? OK : fora('fora');
    case CHAVES_LUZ.kelvin:
      if (luz.cor.modo !== 'kelvin') return fora('invalido');
      return valor >= LUZ_LIMITES.kelvinMin && valor <= LUZ_LIMITES.kelvinMax ? OK : fora('fora');
    case CHAVES_LUZ.coneInterno: {
      const externo = luz.conesGraus?.externo;
      if (externo === undefined) return fora('invalido');
      if (valor <= 0 || valor > LUZ_LIMITES.conesGrausMax) return fora('fora');
      return valor < externo ? OK : fora('cone');
    }
    case CHAVES_LUZ.coneExterno: {
      const interno = luz.conesGraus?.interno;
      if (interno === undefined) return fora('invalido');
      if (valor <= 0 || valor > LUZ_LIMITES.conesGrausMax) return fora('fora');
      return valor > interno ? OK : fora('cone');
    }
    case CHAVES_LUZ.largura:
    case CHAVES_LUZ.altura:
    case CHAVES_LUZ.raio:
      if (luz.tamanhoMm === undefined) return fora('invalido');
      return valor > 0 ? OK : fora('fora');
    default:
      return fora('invalido');
  }
}

/** Fonte efetiva de cada componente selecionado (família + `values` da instância). */
export function luzesDosComponentes(familia: Familia, components: readonly Component[]): FonteDeLuz[] {
  return components.map((c) => resolverFonteDeLuz(familia, c.values));
}

/** Campos de liga/desliga e dimmer da INSTÂNCIA (W67); ao contrário de `luz.*`, não vão em `Component.values`. */
export const CAMPO_ACESA = 'lightOn';
export const CAMPO_DIMMER = 'lightDimmer';

export type CampoDeLuzDaInstancia = typeof CAMPO_ACESA | typeof CAMPO_DIMMER;

/** `lightOn` só aceita booleano; `lightDimmer` é fração finita 0..1 (a mesma faixa do modelo). */
export function validarLuzDaInstancia(campo: CampoDeLuzDaInstancia, valor: number | boolean): ResultadoFotometria {
  if (campo === CAMPO_ACESA) return typeof valor === 'boolean' ? OK : fora('invalido');
  if (typeof valor !== 'number' || !Number.isFinite(valor)) return fora('invalido');
  return valor >= 0 && valor <= 1 ? OK : fora('fora');
}

/** Dimmer fracionário (0..1) → porcentagem inteira do deslizador (0–100); arredonda só o que a UI mostra. */
export function dimmerEmPorcento(dimmer: number): number {
  return Math.round(Math.min(1, Math.max(0, dimmer)) * 100);
}

/** Porcentagem inteira do deslizador (0–100) → dimmer fracionário. Ex.: 35 → 0,35. */
export function porcentoParaDimmer(porcento: number): number {
  return Math.round(Math.min(100, Math.max(0, porcento)) * 10) / 1000;
}

/**
 * Liga/desliga (`lightOn`) ou ajusta o dimmer (`lightDimmer`, 0..1) de uma ou várias instâncias, numa única transação
 * (um passo de desfazer; `session` junta os passos de um mesmo arrasto). Só entram instâncias de família com bloco
 * `luz`; valor recusado não grava nada.
 */
export function aplicarLuzDaInstancia(
  store: ProjectStore,
  ids: readonly Id[],
  campo: CampoDeLuzDaInstancia,
  valor: number | boolean,
  rotulo = 'mov_undo_fotometria',
  session?: object,
): ResultadoFotometria {
  const r = validarLuzDaInstancia(campo, valor);
  if (!r.ok) return r;
  const p = store.project;
  const alvos = ids.filter((id) => {
    const e = p.elements[id];
    return e?.kind === 'component' && p.componentFamilies?.[e.familyId]?.luz !== undefined;
  });
  if (alvos.length === 0) return OK;
  const patch = campo === CAMPO_ACESA ? { lightOn: valor as boolean } : { lightDimmer: valor as number };
  store.transaction(
    rotulo,
    () => {
      for (const id of alvos) store.exec({ type: 'updateComponent', id, patch });
    },
    session,
  );
  return OK;
}

/** Situação de luz que o painel mostra na seleção (campos ausentes = acesa e dimmer 1). */
export function luzDaInstanciaDe(c: Component): { acesa: boolean; dimmer: number } {
  return { acesa: luzDaInstanciaAcesa(c), dimmer: dimmerDaLuzDaInstancia(c) };
}

/**
 * Grava (`valor`) ou remove (`null`, volta ao da família) uma chave `luz.*` em um ou vários componentes, numa única
 * transação. Todo valor é validado contra a fonte de cada instância ANTES de gravar: se algum recusar, nada muda.
 */
export function aplicarValorDeFotometria(
  store: ProjectStore,
  ids: readonly Id[],
  chave: ChaveNumericaFotometria | typeof CHAVE_SOMBRA,
  valor: number | boolean | null,
  rotulo = 'mov_undo_fotometria',
): ResultadoFotometria {
  const p = store.project;
  const candidatos: Component[] = [];
  for (const id of ids) {
    const atual = p.elements[id];
    if (atual?.kind !== 'component') continue;
    const familia = p.componentFamilies?.[atual.familyId];
    if (familia?.luz === undefined) continue;
    if (valor !== null) {
      const r = validarValorDeFotometria(resolverFonteDeLuz(familia, atual.values), chave, valor);
      if (!r.ok) return r;
    }
    candidatos.push(comValorDeParametro(atual, chave, valor));
  }
  if (candidatos.length === 0) return OK;
  store.transaction(rotulo, () => {
    for (const c of candidatos) store.exec({ type: 'updateComponent', id: c.id, patch: { values: c.values } });
  });
  return OK;
}

function luminariasSelecionadas(p: ProjectStore['project'], ids: readonly Id[]): Component[] {
  const selecionadas: Component[] = [];
  for (const id of ids) {
    const atual = p.elements[id];
    if (atual?.kind !== 'component') continue;
    if (p.componentFamilies?.[atual.familyId]?.luz === undefined) continue;
    selecionadas.push(atual);
  }
  return selecionadas;
}

/** Aplica um perfil fotométrico embutido (`null` volta ao cone da família) e limpa eventual `.ies` importado. */
export function aplicarPerfilDeLuz(
  store: ProjectStore,
  ids: readonly Id[],
  perfil: PerfilDeLuz | null,
  rotulo = 'mov_undo_fotometria',
): ResultadoFotometria {
  if (perfil !== null && !(PERFIS_DE_LUZ as readonly string[]).includes(perfil)) {
    return fora('invalido');
  }
  const alvos = luminariasSelecionadas(store.project, ids);
  if (alvos.length === 0) return OK;
  store.transaction(rotulo, () => {
    for (const atual of alvos) {
      let proximo = comValorDeParametro(atual, CHAVE_PERFIL, perfil);
      proximo = comValorDeParametro(proximo, CHAVE_IES_TEXTO, null);
      proximo = comValorDeParametro(proximo, CHAVE_IES_NOME, null);
      store.exec({ type: 'updateComponent', id: proximo.id, patch: { values: proximo.values } });
    }
  });
  return OK;
}

/** Valida um texto `.ies` (LM-63) pelo parser e grava nas luminárias selecionadas em uma transação. */
export function importarArquivoIes(
  store: ProjectStore,
  ids: readonly Id[],
  nomeArquivo: string,
  conteudo: string,
  rotulo = 'mov_undo_fotometria',
): { ok: true } | { ok: false; erro: string } {
  try {
    parsearIes(conteudo);
  } catch (err) {
    return { ok: false, erro: err instanceof Error ? err.message : String(err) };
  }
  const alvos = luminariasSelecionadas(store.project, ids);
  if (alvos.length === 0) return { ok: true };
  const nome = nomeArquivo.trim() || 'perfil.ies';
  store.transaction(rotulo, () => {
    for (const atual of alvos) {
      let proximo = comValorDeParametro(atual, CHAVE_IES_TEXTO, conteudo);
      proximo = comValorDeParametro(proximo, CHAVE_IES_NOME, nome);
      proximo = comValorDeParametro(proximo, CHAVE_PERFIL, null);
      store.exec({ type: 'updateComponent', id: proximo.id, patch: { values: proximo.values } });
    }
  });
  return { ok: true };
}

/** Remove o arquivo `.ies` customizado das luminárias selecionadas, voltando ao perfil da família. */
export function limparArquivoIes(store: ProjectStore, ids: readonly Id[], rotulo = 'mov_undo_fotometria'): void {
  const alvos = luminariasSelecionadas(store.project, ids);
  if (alvos.length === 0) return;
  store.transaction(rotulo, () => {
    for (const atual of alvos) {
      let proximo = comValorDeParametro(atual, CHAVE_IES_TEXTO, null);
      proximo = comValorDeParametro(proximo, CHAVE_IES_NOME, null);
      store.exec({ type: 'updateComponent', id: proximo.id, patch: { values: proximo.values } });
    }
  });
}

/** Liga/desliga a malha emissiva visível do bulbo/difusor (`null` volta ao valor da família). */
export function aplicarLampadaVisivel(
  store: ProjectStore,
  ids: readonly Id[],
  visivel: boolean | null,
  rotulo = 'mov_undo_fotometria',
): ResultadoFotometria {
  if (visivel !== null && typeof visivel !== 'boolean') return fora('invalido');
  const alvos = luminariasSelecionadas(store.project, ids);
  if (alvos.length === 0) return OK;
  store.transaction(rotulo, () => {
    for (const atual of alvos) {
      const proximo = comValorDeParametro(atual, CHAVE_LAMPADA_VISIVEL, visivel);
      store.exec({ type: 'updateComponent', id: proximo.id, patch: { values: proximo.values } });
    }
  });
  return OK;
}

/** Define a cor `#rrggbb` do difusor visível (`null` volta à cor da luz/família). */
export function aplicarCorDifusor(
  store: ProjectStore,
  ids: readonly Id[],
  cor: string | null,
  rotulo = 'mov_undo_fotometria',
): ResultadoFotometria {
  if (cor !== null && !HEX_COLOR.test(cor)) return fora('invalido');
  const alvos = luminariasSelecionadas(store.project, ids);
  if (alvos.length === 0) return OK;
  store.transaction(rotulo, () => {
    for (const atual of alvos) {
      const proximo = comValorDeParametro(atual, CHAVE_COR_DIFUSOR, cor);
      store.exec({ type: 'updateComponent', id: proximo.id, patch: { values: proximo.values } });
    }
  });
  return OK;
}
