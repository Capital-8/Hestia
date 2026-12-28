/** Ações de corpos: pôr ou trocar (todas as formas), estofado, remover e material por parte. */

import { ActionError, type ActionDef, type ActionResult, type ParamSchema } from '@hestia/action-api';
import {
  corpoEstofadoInflado,
  definirMaterialDaFuncao,
  definirMaterialDaPeca,
  definirMaterialDoCorpo,
  excluirCorpo,
  type FormaCorpo,
  type FuncaoMaterial,
  type OpcoesEstofadoInflar,
} from '@hestia/model';
import { numero, numeroOpcional, objeto, texto, textoOpcional, textos, type JsonObject } from '../content/common.ts';
import { exigir, gravar, lerFamilia, materialValido } from './apoio.ts';
import { gravarCorpo } from './corpo.ts';
import { comCurvas } from './forma/comCurvas.ts';
import { montarForma, type FormaMontada } from './formas.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 64 };
const LIVRE: ParamSchema = { type: 'object' };
const TRIO: ParamSchema = { type: 'array' };

/** Campos de lugar e de transformação, comuns a todos os corpos. */
export const LUGAR: Record<string, ParamSchema> = {
  familiaId: ID,
  id: ID,
  nome: { type: 'string', maxLength: 120 },
  material: ID,
  posicao: TRIO,
  rotacao: TRIO,
  encaixe: LIVRE,
  deformar: { type: 'array' },
  matriz: LIVRE,
  espelho: LIVRE,
  vazio: { type: 'boolean' },
  furar: { type: 'array' },
  quando: { type: 'string', maxLength: 200 },
};

const mm = (o: JsonObject, campo: string, padrao: number): number => (numeroOpcional(o[campo], campo) ?? padrao) / 1000;
const marcado = (o: JsonObject, campo: string): boolean => o[campo] === true;

/**
 * Estufa o topo (e a base) com um perfil liso em x e y. A pressão do gerador forma uma pirâmide, que aparece como um X
 * de sombra num encosto em pé; aqui a mesma malha é gerada reta e moldada depois.
 */
function estufar(forma: FormaCorpo, alturaM: number, topo: number, base: number): FormaCorpo {
  if (forma.tipo !== 'malhaEditavel') return forma;
  const esp = Math.max(0.005, alturaM - topo - base);
  const total = esp + topo + base;
  const bojo = (v: number): number => Math.max(0, 1 - Math.abs(2 * v - 1) ** 3);
  const vertices = forma.vertices.slice();
  for (let i = 0; i + 2 < vertices.length; i += 3) {
    const z = vertices[i + 2]! * (Number(forma.altura) / 1000);
    const fator = bojo(vertices[i]!) * bojo(vertices[i + 1]!);
    const lado = Math.min(1, Math.max(0, z / esp));
    vertices[i + 2] = Math.round(((z + base + (lado * topo - (1 - lado) * base) * fator) / total) * 1e6) / 1e6;
  }
  return { ...forma, altura: String(Math.round(total * 1e6) / 1e3), vertices };
}

export function estofado(params: JsonObject): FormaMontada {
  if (!Array.isArray(params.tamanho) || params.tamanho.length !== 3) {
    throw new ActionError('invalid_params', '"tamanho" deve ser [largura, profundidade, altura] em mm');
  }
  const [l, p, a] = params.tamanho.map((v, i) => numero(v, `tamanho[${i}]`)) as [number, number, number];
  const o = params.opcoes === undefined ? {} : objeto(params.opcoes, 'opcoes');
  const pressao = mm(o, 'pressao', Math.min(40, a * 0.25));
  const pressaoBase = mm(o, 'pressaoBase', 0);
  const opcoes: OpcoesEstofadoInflar = {
    contorno: o.contorno === 'circulo' ? 'circulo' : 'retangulo',
    larguraM: l / 1000,
    profundidadeM: p / 1000,
    espessuraBordaM: Math.max(0.005, a / 1000 - pressao - pressaoBase),
    pressaoM: 0,
    pressaoBaseM: 0,
    vincoBorda: numeroOpcional(o.vincoBorda, 'vincoBorda') ?? 0.4,
    divisoes: numeroOpcional(o.divisoes, 'divisoes') ?? 24,
    raioCantoM: mm(o, 'raioCanto', 40),
    vivo: marcado(o, 'vivo'),
    vivoDiametroM: mm(o, 'vivoDiametro', 7),
    costuraRebaixadaM: mm(o, 'costura', 0),
    gomosLargura: numeroOpcional(o.gomosLargura, 'gomosLargura') ?? 0,
    gomosComprimento: numeroOpcional(o.gomosComprimento, 'gomosComprimento') ?? 0,
    gomosProfundidadeM: mm(o, 'gomosProfundidade', 8),
    pesponto: marcado(o, 'pesponto'),
    capitone: marcado(o, 'capitone'),
    capitoneFace: o.capitoneFace === 'frente' ? 'frente' : 'topo',
    capitoneLinhas: numeroOpcional(o.capitoneLinhas, 'capitoneLinhas') ?? 3,
    capitoneColunas: numeroOpcional(o.capitoneColunas, 'capitoneColunas') ?? 5,
  };
  const forma = estufar(corpoEstofadoInflado('e', 'e', opcoes).forma, a / 1000, pressao, pressaoBase);
  // A subdivisão do criador alisa o tecido; o capitonê já nasce denso.
  const subdivisao = numeroOpcional(o.subdivisao, 'subdivisao') ?? (opcoes.capitone ? 0 : 1);
  return { forma: forma.tipo === 'malhaEditavel' && subdivisao > 0 ? { ...forma, subdivisao } : forma, exigePosicao: true };
}

export const corpoActions: readonly ActionDef[] = [
  {
    id: 'criador.corpo',
    group: 'content',
    title: { pt: 'Pôr ou trocar um corpo', en: 'Add or replace a body' },
    description: {
      pt: 'Acrescenta um corpo (ou troca o de mesmo id). forma.tipo: caixa, macia (cantos redondos e abaulamento), cilindro, contorno (com "furos"), torneado, barra (tubo, friso; "fechado"), secoes (perfis diferentes ligados), grelha (rasgos, aletas, furos), casca, poligonos, extrusao (qualquer perfil). "vazio": true subtrai dos outros corpos. Exemplos de cada uma em criador.guia. "posicao" é o canto mínimo da caixa do corpo, em mm; x = largura, y = profundidade (frente em y=0), z = altura.',
      en: 'Adds a body (or replaces the one with the same id). forma.tipo: caixa, macia, cilindro, contorno, torneado, barra, secoes, grelha, casca, poligonos, extrusao. "posicao" is the minimum corner in mm.',
    },
    params: { type: 'object', properties: { ...LUGAR, forma: LIVRE }, required: ['familiaId', 'id', 'forma'], additionalProperties: false },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const montada = montarForma(comCurvas(params.forma));
      const r = gravarCorpo(ctx, f, params, { montada, papel: 'corpo' });
      return gravar(f, r);
    },
  },
  {
    id: 'criador.estofado',
    group: 'content',
    title: { pt: 'Pôr uma almofada estofada', en: 'Add an upholstered cushion' },
    description: {
      pt: 'Almofada, assento ou encosto estofado com bordas macias, vivo, costura, gomos ou capitonê. "tamanho" [largura, profundidade, altura] em mm; "opcoes": pressao, raioCanto, vivo, costura, gomosLargura, gomosComprimento, pesponto, capitone, contorno.',
      en: 'Upholstered cushion with soft edges, piping, stitching, channels or buttons. "tamanho" [width, depth, height] in mm.',
    },
    params: { type: 'object', properties: { ...LUGAR, tamanho: TRIO, opcoes: LIVRE }, required: ['familiaId', 'id', 'tamanho'], additionalProperties: false },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const r = gravarCorpo(ctx, f, params, { montada: estofado(params), papel: 'estofado' });
      return gravar(f, r);
    },
  },
  {
    id: 'criador.remover',
    group: 'content',
    title: { pt: 'Remover corpos', en: 'Remove bodies' },
    description: { pt: 'Remove um ou mais corpos pelo id.', en: 'Removes one or more bodies by id.' },
    params: { type: 'object', properties: { familiaId: ID, ids: { type: 'array' } }, required: ['familiaId', 'ids'], additionalProperties: false },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      for (const id of textos(params.ids, 'ids')) exigir(excluirCorpo(f, id), 'Consulte criador.ler para os ids.');
      return gravar(f);
    },
  },
  {
    id: 'criador.material',
    group: 'content',
    title: { pt: 'Trocar o material de uma parte', en: 'Change a part material' },
    description: {
      pt: 'Troca o material de um corpo ("corpo"), de uma peça da caixaria ("peca"), de uma função ("funcao": externo, interno, frente, tampo, fundo) ou de toda a caixaria (só "material"). Ids da biblioteca única (material.listar).',
      en: 'Changes the material of a body, a carcass part, a role, or the whole carcass. Ids from the single library.',
    },
    params: {
      type: 'object',
      properties: { familiaId: ID, material: ID, corpo: ID, peca: ID, funcao: { type: 'string', enum: ['externo', 'interno', 'frente', 'tampo', 'fundo'] } },
      required: ['familiaId', 'material'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const material = materialValido(ctx, f, params.material);
      const corpo = textoOpcional(params.corpo, 'corpo');
      const peca = textoOpcional(params.peca, 'peca');
      if (corpo !== undefined) {
        const alvo = f.corpos?.find((c) => c.id === corpo);
        if (!alvo) throw new ActionError('not_found', `corpo "${corpo}" não existe. Consulte criador.ler.`);
        alvo.material = material;
      } else if (peca !== undefined) exigir(definirMaterialDaPeca(f, peca, material));
      else if (params.funcao !== undefined) exigir(definirMaterialDaFuncao(f, texto(params.funcao, 'funcao') as FuncaoMaterial, material));
      else exigir(definirMaterialDoCorpo(f, material));
      return gravar(f);
    },
  },
];
