/** Ações de criar o móvel, ler a receita, medidas e parâmetros. */

import { ActionError, type ActionDef, type ActionResult, type ParamSchema } from '@hestia/action-api';
import {
  DISCIPLINA_DA_CATEGORIA,
  FAMILIA_FORMATO,
  FAMILIA_VERSAO,
  adicionarParametro,
  criarFamiliaCaixaria,
  definirMedidaFinal,
  familiaDaBiblioteca,
  modelosDePartida,
  type Familia,
  type Parametro,
} from '@hestia/model';
import { tipoCriador, tiposCriador } from '../../ui/familia/criadorMoveis.ts';
import { numero, numeroOpcional, objeto, texto, textoOpcional } from '../content/common.ts';
import { exigir, gravar, lerFamilia } from './apoio.ts';
import { medidaDoMovel } from './encaixe.ts';
import { solidosDe } from './geometria.ts';

const FAMILIA_ID: ParamSchema = { type: 'string', minLength: 1 };
const MEDIDA: ParamSchema = { type: 'number', minimum: 10, maximum: 20000 };

const medida = (id: string, nome: string, padrao: number): Parametro =>
  ({ id, nome, tipo: 'comprimento', escopo: 'instancia', padrao, min: 10, max: 20000, passo: 10, grupo: 'Dimensões' });

function familiaVazia(id: string, nome: string, tipo: string, L: number, A: number, P: number): Familia {
  const categoria = tipoCriador(tipo)?.categoria ?? 'mobiliario';
  return {
    formato: FAMILIA_FORMATO,
    versao: FAMILIA_VERSAO,
    id,
    nome,
    categoria,
    disciplina: DISCIPLINA_DA_CATEGORIA[categoria],
    descricao: nome,
    unidade: 'mm',
    hospedagem: 'nivel',
    origem: 'canto',
    parametros: [medida('L', 'Largura', L), medida('A', 'Altura', A), medida('P', 'Profundidade', P)],
    planos: [],
    pecas: [],
    aninhados: [],
    ferragens: [],
    corpos: [],
    tipos: [{ id: 'padrao', nome: 'Padrão', valores: {} }],
    tipoPadrao: 'padrao',
    ...(tipoCriador(tipo) ? { criadorTipo: tipo } : {}),
  };
}

export const criarActions: readonly ActionDef[] = [
  {
    id: 'criador.criar',
    group: 'content',
    title: { pt: 'Criar móvel no criador', en: 'Create furniture in the builder' },
    description: {
      pt: 'Cria um móvel ou equipamento novo, editável no criador. Caixa de madeira (armário, guarda-roupa, cozinha, estante, painel) já vem com a caixaria; os demais começam vazios para receber corpos. "modelo" copia um modelo da biblioteca.',
      en: 'Creates a new furniture piece or appliance, editable in the builder. Cabinet types start with a carcass; the others start empty. "modelo" copies a library model.',
    },
    params: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: [...tiposCriador().map((x) => x.id), 'livre'] },
        nome: { type: 'string', minLength: 1, maxLength: 120 },
        largura: MEDIDA,
        altura: MEDIDA,
        profundidade: MEDIDA,
        modelo: { type: 'string', minLength: 1 },
      },
      required: ['tipo', 'nome', 'largura', 'altura', 'profundidade'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const tipo = texto(params.tipo, 'tipo');
      const nome = texto(params.nome, 'nome');
      const [L, A, P] = [numero(params.largura, 'largura'), numero(params.altura, 'altura'), numero(params.profundidade, 'profundidade')];
      const id = ctx.newId('fam');
      const modelo = textoOpcional(params.modelo, 'modelo');
      let f: Familia;
      if (modelo !== undefined) {
        const base = familiaDaBiblioteca(modelo) ?? modelosDePartida().find((m) => m.id === modelo);
        if (!base) throw new ActionError('not_found', `modelo inexistente: "${modelo}". Consulte familia.listar.`);
        f = { ...structuredClone(base), id, nome };
        for (const [k, v] of [['L', L], ['A', A], ['P', P]] as const) exigir(definirMedidaFinal(f, k, v));
      } else if (tipoCriador(tipo)?.grupo === 'marcenaria') {
        f = { ...criarFamiliaCaixaria({ id, nome, L, A, P }), tipos: [{ id: 'padrao', nome: 'Padrão', valores: {} }], tipoPadrao: 'padrao', criadorTipo: tipo };
      } else {
        f = familiaVazia(id, nome, tipo, L, A, P);
      }
      return gravar(f, { largura: L, altura: A, profundidade: P, temCaixaria: f.caixaria !== undefined, vaoRaiz: f.caixaria?.raiz.id ?? null });
    },
  },
  {
    id: 'criador.ler',
    group: 'query',
    title: { pt: 'Ler a receita do móvel', en: 'Read the furniture recipe' },
    description: {
      pt: 'Resumo do móvel: medidas, parâmetros, vãos, e a caixa (mm) e o material de cada corpo e peça.',
      en: 'Furniture summary: dimensions, parameters, compartments, and the box (mm) and material of each body and part.',
    },
    params: { type: 'object', properties: { familiaId: FAMILIA_ID }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const { solidos, triangulos, erros } = solidosDe(f);
      const partes = new Map<string, Record<string, unknown>>();
      for (const s of solidos) {
        const antes = partes.get(s.id);
        if (antes) { antes.copias = (antes.copias as number) + 1; continue; }
        partes.set(s.id, { id: s.id, nome: s.nome, origem: s.origem, material: s.material, canto: s.min.map((v) => Math.round(v)), tamanho: s.max.map((v, d) => Math.round(v - s.min[d]!)), copias: 1 });
      }
      return {
        result: JSON.parse(JSON.stringify({
          familiaId: f.id,
          nome: f.nome,
          medidas: { largura: medidaDoMovel(f, 'L'), altura: medidaDoMovel(f, 'A'), profundidade: medidaDoMovel(f, 'P') },
          parametros: f.parametros.map((p) => ({ id: p.id, nome: p.nome, tipo: p.tipo, padrao: p.padrao })),
          vaos: f.caixaria?.raiz ?? null,
          partes: [...partes.values()],
          triangulos,
          erros,
        })),
      };
    },
  },
  {
    id: 'criador.medidas',
    group: 'content',
    title: { pt: 'Mudar medidas e parâmetros', en: 'Change dimensions and parameters' },
    description: {
      pt: 'Muda largura, altura e profundidade, ou cria um parâmetro de medida para usar em fórmulas.',
      en: 'Changes width, height and depth, or creates a length parameter to use in formulas.',
    },
    params: {
      type: 'object',
      properties: {
        familiaId: FAMILIA_ID,
        largura: MEDIDA,
        altura: MEDIDA,
        profundidade: MEDIDA,
        parametro: {
          type: 'object',
          properties: { id: { type: 'string', minLength: 1 }, nome: { type: 'string', minLength: 1 }, padrao: { type: 'number' } },
          required: ['id', 'nome', 'padrao'],
          additionalProperties: false,
        },
      },
      required: ['familiaId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      for (const [k, campo] of [['L', 'largura'], ['A', 'altura'], ['P', 'profundidade']] as const) {
        const v = numeroOpcional(params[campo], campo);
        if (v !== undefined) exigir(definirMedidaFinal(f, k, v));
      }
      if (params.parametro !== undefined) {
        const p = objeto(params.parametro, 'parametro');
        exigir(adicionarParametro(f, medida(texto(p.id, 'parametro.id'), texto(p.nome, 'parametro.nome'), numero(p.padrao, 'parametro.padrao'))));
      }
      return gravar(f);
    },
  },
];
