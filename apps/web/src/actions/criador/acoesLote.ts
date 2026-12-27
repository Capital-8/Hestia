/**
 * Lote: cria, troca, remove e pinta muitos corpos numa chamada só. Atômico (um erro e nada é gravado), um passo de
 * desfazer, e o erro diz qual corpo falhou e por quê.
 */

import { ActionError, validateParams, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { excluirCorpo, type Familia } from '@hestia/model';
import { objeto, textos, type JsonObject } from '../content/common.ts';
import { estofado, LUGAR } from './acoesCorpo.ts';
import { exigir, gravar, lerFamilia, materialValido } from './apoio.ts';
import { gravarCorpo } from './corpo.ts';
import { comCurvas } from './forma/comCurvas.ts';
import { montarForma } from './formas.ts';

const CAMPOS: Record<string, ParamSchema> = { ...LUGAR, forma: { type: 'object' }, tamanho: { type: 'array' }, opcoes: { type: 'object' } };
delete CAMPOS.familiaId;
const ITEM: ParamSchema = { type: 'object', properties: CAMPOS, required: ['id'], additionalProperties: false };
const MAX_FALHAS = 5;

function umCorpo(ctx: Parameters<ActionDef['run']>[0], f: Familia, item: JsonObject): void {
  const problemas = validateParams(ITEM, item);
  if (problemas.length > 0) throw new ActionError('invalid_params', problemas.map((p) => p.message).join('; '));
  if (item.tamanho !== undefined && item.forma === undefined) gravarCorpo(ctx, f, item, { montada: estofado(item), papel: 'estofado' });
  else gravarCorpo(ctx, f, item, { montada: montarForma(comCurvas(item.forma)), papel: 'corpo' });
}

function listaDe(valor: JsonValue | undefined, campo: string): JsonValue[] {
  if (valor === undefined) return [];
  if (!Array.isArray(valor)) throw new ActionError('invalid_params', `"${campo}" deve ser uma lista`);
  return valor;
}

export const loteActions: readonly ActionDef[] = [
  {
    id: 'criador.lote',
    group: 'content',
    title: { pt: 'Criar, trocar e remover vários corpos', en: 'Add, replace and remove many bodies' },
    description: {
      pt: 'Uma chamada para o móvel inteiro. "corpos": itens como os de criador.corpo ({id, forma, material, posicao, espelho, ...}) ou de criador.estofado ({id, tamanho, opcoes, ...}), na ordem (um "encaixe" pode citar item anterior). "remover": ids. "materiais": [{corpo, material}]. Tudo ou nada: com qualquer erro nada é gravado e a resposta diz quais corpos falharam. Prefira esta ação a várias chamadas de criador.corpo.',
      en: 'One call for the whole piece: "corpos" (same fields as criador.corpo or criador.estofado), "remover" (ids), "materiais" ([{corpo, material}]). All or nothing.',
    },
    params: {
      type: 'object',
      properties: { familiaId: LUGAR.familiaId!, corpos: { type: 'array', maxItems: 256 }, remover: { type: 'array' }, materiais: { type: 'array' } },
      required: ['familiaId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const corpos = listaDe(params.corpos, 'corpos');
      const remover = params.remover === undefined ? [] : textos(params.remover, 'remover');
      const materiais = listaDe(params.materiais, 'materiais');
      const falhas: string[] = [];
      let total = 0;
      const tentar = (onde: string, faz: () => void): void => {
        try {
          faz();
        } catch (e) {
          if (!(e instanceof ActionError)) throw e;
          total++;
          if (falhas.length < MAX_FALHAS) falhas.push(`${onde}: ${e.message}`);
        }
      };
      remover.forEach((id, i) => tentar(`remover[${i}] "${id}"`, () => exigir(excluirCorpo(f, id))));
      const antes = new Set((f.corpos ?? []).map((c) => c.id));
      const vistos = new Set<string>();
      let trocados = 0;
      corpos.forEach((bruto, i) => {
        const id = (bruto as JsonObject | null)?.id;
        tentar(`corpos[${i}] "${String(id)}"`, () => {
          const item = objeto(bruto, `corpos[${i}]`);
          if (typeof item.id === 'string' && vistos.has(item.id)) throw new ActionError('invalid_params', 'id repetido no mesmo lote');
          umCorpo(ctx, f, item);
          vistos.add(String(item.id));
          if (antes.has(String(item.id))) trocados++;
        });
      });
      materiais.forEach((bruto, i) => {
        tentar(`materiais[${i}]`, () => {
          const m = objeto(bruto, `materiais[${i}]`);
          const alvo = f.corpos?.find((c) => c.id === m.corpo);
          if (!alvo) throw new ActionError('not_found', `corpo "${String(m.corpo)}" não existe`);
          alvo.material = materialValido(ctx, f, m.material);
        });
      });
      if (total > 0) {
        const resto = total > falhas.length ? ` (e mais ${total - falhas.length})` : '';
        throw new ActionError('invalid_params', `lote recusado, nada foi gravado. ${total} erro(s): ${falhas.join(' | ')}${resto}`, { familiaId: f.id });
      }
      return gravar(f, { criados: vistos.size - trocados, trocados, removidos: remover.length, pintados: materiais.length, corpos: f.corpos?.length ?? 0 });
    },
  },
];
