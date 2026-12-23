/**
 * Formulário e esquemas das ações de material (docs/ia/PLANO.md §5, frente a6-site).
 *
 * Valida o objeto `material` e monta o `Material` do modelo com o id do host. Nenhuma ação é executada aqui.
 */

import { ActionError, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  type CamadasGraficas,
  type HatchKind,
  type Material,
  type MaterialAparencia,
  type MaterialFisico,
  type MaterialGraficos,
  type MaterialIdentidade,
  type MaterialTermico,
  type MaterialTextura,
  type PadraoCor,
} from '@hestia/model';
import {
  booleano,
  corDe,
  numero,
  numeroOpcional,
  objeto,
  texto,
  textoOpcional,
  type JsonObject,
} from '../site/common.ts';

const HATCHES: readonly HatchKind[] = ['solid', 'diagonal', 'cross', 'dots', 'gesso', 'none'];
const UNIDADES: readonly Material['unit'][] = ['m2', 'm3', 'm'];

const COR_SCHEMA: ParamSchema = { type: 'string', minLength: 7, maxLength: 7 };
const HATCH_SCHEMA: ParamSchema = { type: 'string', enum: [...HATCHES] };
const UNIDADE_SCHEMA: ParamSchema = { type: 'string', enum: [...UNIDADES] };
const FAIXA_SCHEMA: ParamSchema = { type: 'number', minimum: 0, maximum: 1 };

const TAMANHO_PECA_SCHEMA: ParamSchema = {
  type: 'object',
  properties: { larguraM: { type: 'number', minimum: 0.001 }, alturaM: { type: 'number', minimum: 0.001 } },
  required: ['larguraM', 'alturaM'],
  additionalProperties: false,
};

const PADRAO_COR_SCHEMA: ParamSchema = {
  type: 'object',
  properties: { padrao: HATCH_SCHEMA, cor: COR_SCHEMA, tamanho: TAMANHO_PECA_SCHEMA },
  additionalProperties: false,
};

const CAMADAS_SCHEMA: ParamSchema = {
  type: 'object',
  properties: { primeiroPlano: PADRAO_COR_SCHEMA, planoDeFundo: PADRAO_COR_SCHEMA },
  additionalProperties: false,
};

const TEXTURA_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    imagemId: { type: 'string', minLength: 1 },
    escalaMetros: { type: 'number', minimum: 0.001 },
    rotacao: { type: 'number' },
    deslocamento: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
    repetir: { type: 'boolean' },
  },
  required: ['imagemId', 'escalaMetros'],
  additionalProperties: false,
};

const IDENTIDADE_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    descricao: { type: 'string', maxLength: 2000 },
    classe: { type: 'string', maxLength: 80 },
    comentarios: { type: 'string', maxLength: 2000 },
    fabricante: { type: 'string', maxLength: 200 },
    modelo: { type: 'string', maxLength: 200 },
    url: { type: 'string', maxLength: 500 },
    palavrasChave: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 80 }, maxItems: 100 },
  },
  additionalProperties: false,
};

const APARENCIA_SCHEMA: ParamSchema = {
  type: 'object',
  properties: { cor: COR_SCHEMA, rugosidade: FAIXA_SCHEMA, metal: FAIXA_SCHEMA, opacidade: FAIXA_SCHEMA, textura: TEXTURA_SCHEMA },
  additionalProperties: false,
};

const GRAFICOS_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    sombreamento: {
      type: 'object',
      properties: { cor: COR_SCHEMA, transparencia: FAIXA_SCHEMA, usarAparenciaRender: { type: 'boolean' } },
      additionalProperties: false,
    },
    superficie: CAMADAS_SCHEMA,
    corte: CAMADAS_SCHEMA,
  },
  additionalProperties: false,
};

const FISICO_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    densidade: { type: 'number', minimum: 0 },
    resistenciaCompressao: { type: 'number', minimum: 0 },
    resistenciaTracao: { type: 'number', minimum: 0 },
    moduloElasticidade: { type: 'number', minimum: 0 },
    condutividade: { type: 'number', minimum: 0 },
    dilatacao: { type: 'number', minimum: 0 },
  },
  additionalProperties: false,
};

const TERMICO_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    condutividadeTermica: { type: 'number', minimum: 0 },
    calorEspecifico: { type: 'number', minimum: 0 },
    densidade: { type: 'number', minimum: 0 },
    emissividade: FAIXA_SCHEMA,
    porosidade: FAIXA_SCHEMA,
    permeabilidade: FAIXA_SCHEMA,
  },
  additionalProperties: false,
};

const MATERIAL_SCHEMA: ParamSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 120 },
    color: COR_SCHEMA,
    hatch: HATCH_SCHEMA,
    gloss: FAIXA_SCHEMA,
    opacity: FAIXA_SCHEMA,
    cost: { type: 'number', minimum: 0, maximum: 1_000_000_000 },
    unit: UNIDADE_SCHEMA,
    category: { type: 'string', minLength: 1, maxLength: 32 },
    identidade: IDENTIDADE_SCHEMA,
    graficos: GRAFICOS_SCHEMA,
    aparencia: APARENCIA_SCHEMA,
    fisico: FISICO_SCHEMA,
    termico: TERMICO_SCHEMA,
  },
  required: ['name'],
  additionalProperties: false,
};

export const PARAMS_CRIAR: ParamSchema = {
  type: 'object',
  properties: { material: MATERIAL_SCHEMA },
  required: ['material'],
  additionalProperties: false,
};

export const PARAMS_LISTAR: ParamSchema = {
  type: 'object',
  properties: {
    termo: { type: 'string', maxLength: 200 },
    classe: { type: 'string', maxLength: 80 },
    unidade: UNIDADE_SCHEMA,
    origem: {
      type: 'string',
      enum: ['projeto', 'biblioteca', 'todos'],
      description: {
        pt: 'Onde listar: materiais do projeto (padrão), do catálogo da biblioteca ou os dois.',
        en: 'Where to list: project materials (default), library catalog or both.',
      },
    },
  },
  additionalProperties: false,
};

export const PARAMS_APAGAR: ParamSchema = {
  type: 'object',
  properties: { id: { type: 'string', minLength: 1 } },
  required: ['id'],
  additionalProperties: false,
};

const limpo = (valor: JsonValue | undefined, campo: string): string | undefined => {
  if (valor === undefined) return undefined;
  const t = texto(valor, campo).trim();
  return t === '' ? undefined : t;
};

function padraoCorDe(valor: JsonValue | undefined, campo: string): PadraoCor | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, campo);
  const out: PadraoCor = {};
  if (o.padrao !== undefined) {
    const padrao = texto(o.padrao, `${campo}.padrao`);
    if (!HATCHES.includes(padrao as HatchKind)) throw new ActionError('invalid_params', `"${campo}.padrao" inválido`);
    out.padrao = padrao as HatchKind;
  }
  if (o.cor !== undefined) out.cor = corDe(o.cor, `${campo}.cor`);
  if (o.tamanho !== undefined) {
    const t = objeto(o.tamanho, `${campo}.tamanho`);
    const larguraM = numero(t.larguraM, `${campo}.tamanho.larguraM`);
    const alturaM = numero(t.alturaM, `${campo}.tamanho.alturaM`);
    if (!(larguraM > 0) || !(alturaM > 0)) throw new ActionError('invalid_params', `"${campo}.tamanho" deve ter largura e altura maiores que zero`);
    out.tamanho = { larguraM, alturaM };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function camadasDe(valor: JsonValue | undefined, campo: string): CamadasGraficas | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, campo);
  const primeiroPlano = padraoCorDe(o.primeiroPlano, `${campo}.primeiroPlano`);
  const planoDeFundo = padraoCorDe(o.planoDeFundo, `${campo}.planoDeFundo`);
  if (primeiroPlano === undefined && planoDeFundo === undefined) return undefined;
  return {
    ...(primeiroPlano !== undefined ? { primeiroPlano } : {}),
    ...(planoDeFundo !== undefined ? { planoDeFundo } : {}),
  };
}

function graficosDe(valor: JsonValue | undefined): MaterialGraficos | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, 'material.graficos');
  const graficos: MaterialGraficos = {};
  if (o.sombreamento !== undefined) {
    const s = objeto(o.sombreamento, 'material.graficos.sombreamento');
    graficos.sombreamento = {
      ...(s.cor !== undefined ? { cor: corDe(s.cor, 'material.graficos.sombreamento.cor') } : {}),
      ...(s.transparencia !== undefined ? { transparencia: numero(s.transparencia, 'material.graficos.sombreamento.transparencia') } : {}),
      ...(s.usarAparenciaRender !== undefined
        ? { usarAparenciaRender: booleano(s.usarAparenciaRender, 'material.graficos.sombreamento.usarAparenciaRender', false) }
        : {}),
    };
  }
  const superficie = camadasDe(o.superficie, 'material.graficos.superficie');
  const corte = camadasDe(o.corte, 'material.graficos.corte');
  if (superficie !== undefined) graficos.superficie = superficie;
  if (corte !== undefined) graficos.corte = corte;
  return Object.keys(graficos).length > 0 ? graficos : undefined;
}

function texturaDe(valor: JsonValue | undefined): MaterialTextura | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, 'material.aparencia.textura');
  const imagemId = texto(o.imagemId, 'material.aparencia.textura.imagemId').trim();
  if (imagemId === '') throw new ActionError('invalid_params', '"material.aparencia.textura.imagemId" não pode ser vazio');
  const escalaMetros = numero(o.escalaMetros, 'material.aparencia.textura.escalaMetros');
  if (!(escalaMetros > 0)) throw new ActionError('invalid_params', '"material.aparencia.textura.escalaMetros" deve ser maior que zero');
  let deslocamento: [number, number] = [0, 0];
  if (o.deslocamento !== undefined) {
    if (!Array.isArray(o.deslocamento) || o.deslocamento.length !== 2) {
      throw new ActionError('invalid_params', '"material.aparencia.textura.deslocamento" deve ter 2 números');
    }
    deslocamento = [
      numero(o.deslocamento[0], 'material.aparencia.textura.deslocamento[0]'),
      numero(o.deslocamento[1], 'material.aparencia.textura.deslocamento[1]'),
    ];
  }
  return {
    imagemId,
    escalaMetros,
    rotacao: numeroOpcional(o.rotacao, 'material.aparencia.textura.rotacao') ?? 0,
    deslocamento,
    repetir: booleano(o.repetir, 'material.aparencia.textura.repetir', true),
  };
}

function aparenciaDe(valor: JsonValue | undefined): MaterialAparencia | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, 'material.aparencia');
  const aparencia: MaterialAparencia = {};
  if (o.cor !== undefined) aparencia.cor = corDe(o.cor, 'material.aparencia.cor');
  if (o.rugosidade !== undefined) aparencia.rugosidade = numero(o.rugosidade, 'material.aparencia.rugosidade');
  if (o.metal !== undefined) aparencia.metal = numero(o.metal, 'material.aparencia.metal');
  if (o.opacidade !== undefined) aparencia.opacidade = numero(o.opacidade, 'material.aparencia.opacidade');
  const textura = texturaDe(o.textura);
  if (textura !== undefined) aparencia.textura = textura;
  return Object.keys(aparencia).length > 0 ? aparencia : undefined;
}

function identidadeDe(valor: JsonValue | undefined): MaterialIdentidade | undefined {
  if (valor === undefined) return undefined;
  const o = objeto(valor, 'material.identidade');
  const identidade: MaterialIdentidade = {};
  for (const chave of ['descricao', 'classe', 'comentarios', 'fabricante', 'modelo', 'url'] as const) {
    const t = limpo(o[chave], `material.identidade.${chave}`);
    if (t !== undefined) identidade[chave] = t;
  }
  if (o.palavrasChave !== undefined) {
    if (!Array.isArray(o.palavrasChave)) throw new ActionError('invalid_params', '"material.identidade.palavrasChave" deve ser uma lista');
    const palavras = o.palavrasChave
      .map((item, i) => texto(item, `material.identidade.palavrasChave[${i}]`).trim())
      .filter((item) => item !== '');
    if (palavras.length > 0) identidade.palavrasChave = [...new Set(palavras)];
  }
  return Object.keys(identidade).length > 0 ? identidade : undefined;
}

function fisicoDe(valor: JsonValue | undefined): MaterialFisico | undefined {
  if (valor === undefined) return undefined;
  const o: JsonObject = objeto(valor, 'material.fisico');
  const fisico: MaterialFisico = {};
  for (const chave of ['densidade', 'resistenciaCompressao', 'resistenciaTracao', 'moduloElasticidade', 'condutividade', 'dilatacao'] as const) {
    if (o[chave] !== undefined) fisico[chave] = numero(o[chave], `material.fisico.${chave}`);
  }
  return Object.keys(fisico).length > 0 ? fisico : undefined;
}

function termicoDe(valor: JsonValue | undefined): MaterialTermico | undefined {
  if (valor === undefined) return undefined;
  const o: JsonObject = objeto(valor, 'material.termico');
  const termico: MaterialTermico = {};
  for (const chave of ['condutividadeTermica', 'calorEspecifico', 'densidade', 'emissividade', 'porosidade', 'permeabilidade'] as const) {
    if (o[chave] !== undefined) termico[chave] = numero(o[chave], `material.termico.${chave}`);
  }
  return Object.keys(termico).length > 0 ? termico : undefined;
}

/** Monta o `Material` a partir do objeto `material` dos parâmetros; `id` vem do host. */
export function materialDe(entrada: JsonObject, id: string): Material {
  const name = texto(entrada.name, 'material.name').trim();
  if (name === '') throw new ActionError('invalid_params', '"material.name" não pode ser vazio');
  const color = entrada.color === undefined ? '#b9a98f' : corDe(entrada.color, 'material.color');
  const hatchEntrada = textoOpcional(entrada.hatch, 'material.hatch') ?? 'none';
  if (!HATCHES.includes(hatchEntrada as HatchKind)) throw new ActionError('invalid_params', `"material.hatch" inválido: "${hatchEntrada}"`);
  const unitEntrada = textoOpcional(entrada.unit, 'material.unit') ?? 'm2';
  if (!UNIDADES.includes(unitEntrada as Material['unit'])) throw new ActionError('invalid_params', `"material.unit" inválido: "${unitEntrada}"`);
  const category = limpo(entrada.category, 'material.category');
  if (category !== undefined && !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(category)) {
    throw new ActionError('invalid_params', '"material.category" deve ter até 32 caracteres minúsculos (a-z, 0-9, _ ou -)');
  }
  const identidade = identidadeDe(entrada.identidade);
  const graficos = graficosDe(entrada.graficos);
  const aparencia = aparenciaDe(entrada.aparencia);
  const fisico = fisicoDe(entrada.fisico);
  const termico = termicoDe(entrada.termico);
  return {
    id,
    name,
    color,
    hatch: hatchEntrada as HatchKind,
    gloss: numeroOpcional(entrada.gloss, 'material.gloss') ?? 0.2,
    opacity: numeroOpcional(entrada.opacity, 'material.opacity') ?? 1,
    cost: numeroOpcional(entrada.cost, 'material.cost') ?? 0,
    unit: unitEntrada as Material['unit'],
    ...(category !== undefined ? { category } : {}),
    ...(identidade !== undefined ? { identidade } : {}),
    ...(graficos !== undefined ? { graficos } : {}),
    ...(aparencia !== undefined ? { aparencia } : {}),
    ...(fisico !== undefined ? { fisico } : {}),
    ...(termico !== undefined ? { termico } : {}),
  };
}
