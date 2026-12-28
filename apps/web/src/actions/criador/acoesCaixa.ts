/** Ações da caixaria: dividir o interior, portas, gavetas, cabideiro, rodapé e tampo, pelas funções do criador. */

import { ActionError, type ActionDef, type ActionResult, type ParamSchema } from '@hestia/action-api';
import {
  alterarEstruturaCaixaria,
  definirTampoCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  portasNoVao,
  preencherVao,
  type Familia,
  type PreenchimentoVao,
} from '@hestia/model';
import { inteiroOpcional, numero, numeroOpcional, objeto, texto, textoOpcional } from '../content/common.ts';
import { exigir, gravar, lerFamilia } from './apoio.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 64 };

function caixariaDe(f: Familia): NonNullable<Familia['caixaria']> {
  if (!f.caixaria) throw new ActionError('invalid_params', 'este móvel não tem caixaria: use criador.criar com um tipo de marcenaria, ou monte com criador.corpo');
  return f.caixaria;
}

const vaos = (f: Familia): unknown => ({ vaos: f.caixaria?.raiz });

export const caixaActions: readonly ActionDef[] = [
  {
    id: 'criador.caixa',
    group: 'content',
    title: { pt: 'Ajustar a caixa do móvel', en: 'Adjust the carcass' },
    description: {
      pt: '"estrutura" (base_topo, laterais_passantes, sem_topo, aberta), "rodape" {tipo: nenhum|recuado|pes|sapata, altura, recuo} e "tampo" {espessura, avancoFrente, avancoEsq, avancoDir, avancoFundo}.',
      en: 'Carcass structure, plinth or feet, and countertop.',
    },
    params: {
      type: 'object',
      properties: { familiaId: ID, estrutura: ID, rodape: { type: 'object' }, fundo: { type: 'object' }, tampo: { type: 'object' } },
      required: ['familiaId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      caixariaDe(f);
      const { familiaId: _id, tampo, ...patch } = params;
      if (Object.keys(patch).length > 0) exigir(alterarEstruturaCaixaria(f, patch as unknown as Parameters<typeof alterarEstruturaCaixaria>[1]));
      if (tampo !== undefined) exigir(definirTampoCaixaria(f, objeto(tampo, 'tampo') as unknown as Parameters<typeof definirTampoCaixaria>[1]));
      return gravar(f);
    },
  },
  {
    id: 'criador.dividir',
    group: 'content',
    title: { pt: 'Dividir um vão', en: 'Split a compartment' },
    description: {
      pt: 'Divide o vão: "eixo" x (divisórias) ou z (prateleiras); "partes" iguais, ou uma divisão a "distancia" mm do início ("de": "inicio" ou "fim"). Devolve a árvore de vãos com os ids novos.',
      en: 'Splits a compartment: axis x (partitions) or z (shelves); equal parts, or one split at a distance.',
    },
    params: {
      type: 'object',
      properties: { familiaId: ID, vaoId: ID, eixo: { type: 'string', enum: ['x', 'z'] }, partes: { type: 'number' }, distancia: { type: 'number' }, de: { type: 'string', enum: ['inicio', 'fim'] } },
      required: ['familiaId', 'vaoId', 'eixo'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      caixariaDe(f);
      const vaoId = texto(params.vaoId, 'vaoId');
      const eixo = params.eixo === 'x' ? 'x' : 'z';
      const partes = inteiroOpcional(params.partes, 'partes');
      if (partes !== undefined) exigir(dividirVaoEmIguais(f, vaoId, eixo, partes));
      else exigir(dividirVao(f, vaoId, eixo, params.de === 'fim' ? 'fixo_fim' : 'fixo_inicio', numero(params.distancia, 'distancia')), 'Informe "partes" ou "distancia".');
      return gravar(f, vaos(f) as Record<string, unknown>);
    },
  },
  {
    id: 'criador.preencher',
    group: 'content',
    title: { pt: 'Portas, gavetas e cabideiro', en: 'Doors, drawers and rail' },
    description: {
      pt: 'Preenche um vão: "tipo" portas (quantidade, ou correr com folhas), gavetas (quantidade, interna), cabideiro, sapateira, ripado ou nenhum. "raiz" é a frente inteira.',
      en: 'Fills a compartment: doors, drawers, hanging rail, shoe rack, slats or nothing.',
    },
    params: {
      type: 'object',
      properties: {
        familiaId: ID,
        vaoId: ID,
        tipo: { type: 'string', enum: ['portas', 'correr', 'gavetas', 'cabideiro', 'sapateira', 'ripado', 'nenhum'] },
        quantidade: { type: 'number' },
        interna: { type: 'boolean' },
        montagem: { type: 'string', enum: ['sobreposta', 'embutida'] },
        puxador: ID,
        larguraRipa: { type: 'number' },
        espacamento: { type: 'number' },
      },
      required: ['familiaId', 'vaoId', 'tipo'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      caixariaDe(f);
      const vaoId = texto(params.vaoId, 'vaoId');
      const tipo = texto(params.tipo, 'tipo');
      const quantidade = inteiroOpcional(params.quantidade, 'quantidade');
      const montagem = params.montagem === 'embutida' ? 'embutida' : 'sobreposta';
      const puxador = textoOpcional(params.puxador, 'puxador');
      const extra = puxador ? { puxador } : {};
      let p: PreenchimentoVao;
      if (tipo === 'portas') {
        if (puxador) p = { tipo: 'porta', estilo: (quantidade ?? 1) === 1 ? 'giro_1' : quantidade === 2 ? 'giro_2' : 'giro_n', montagem, ...((quantidade ?? 1) > 2 ? { folhas: quantidade! } : {}), ...extra };
        else {
          exigir(portasNoVao(f, vaoId, quantidade ?? 1, montagem));
          return gravar(f);
        }
      } else if (tipo === 'correr') p = { tipo: 'porta', estilo: 'correr', montagem, folhasCorrer: quantidade ?? 2 };
      else if (tipo === 'gavetas') p = { tipo: 'gavetas', quantidade: quantidade ?? 3, montagem: params.interna === true ? 'embutida' : montagem, ...(params.interna === true ? { interna: { recuo: 50 } } : {}), ...extra };
      else if (tipo === 'cabideiro') p = { tipo: 'cabideiro' };
      else if (tipo === 'sapateira') p = { tipo: 'sapateira', quantidade: quantidade ?? 3 };
      else if (tipo === 'ripado') p = { tipo: 'ripado', direcao: 'vertical', larguraRipa: numeroOpcional(params.larguraRipa, 'larguraRipa') ?? 30, espacamento: numeroOpcional(params.espacamento, 'espacamento') ?? 20 };
      else p = { tipo: 'nenhum' };
      exigir(preencherVao(f, vaoId, p), 'Consulte criador.ler para os ids dos vãos.');
      return gravar(f);
    },
  },
];
