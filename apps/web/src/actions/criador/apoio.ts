/**
 * Auxiliares das ações do criador de móveis. Cada ação lê a família do projeto, edita uma CÓPIA com as funções puras do
 * próprio criador e devolve `upsertFamily`: o móvel continua editável na tela, sem segundo gerador.
 */

import { ActionError, type ActionContext, type ActionResult, type JsonValue } from '@hestia/action-api';
import {
  definicaoMaterialUnico, materiaisParecidos,
  validarFamilia,
  type Familia,
} from '@hestia/model';
import { lerProjeto, texto } from '../content/common.ts';

export function lerFamilia(ctx: ActionContext, valor: JsonValue | undefined): Familia {
  const id = texto(valor, 'familiaId');
  const f = lerProjeto(ctx).componentFamilies?.[id];
  if (!f) {
    throw new ActionError('not_found', `móvel inexistente: "${id}". Crie antes com criador.criar e use o id devolvido.`, { familiaId: id });
  }
  return structuredClone(f);
}

/** Valida a família editada e devolve o comando de gravação; erro diz o que corrigir. */
export function gravar(f: Familia, result: Record<string, unknown> = {}): ActionResult {
  const erros = validarFamilia(f).filter((p) => p.nivel === 'erro');
  if (erros.length > 0) {
    const lista = erros.slice(0, 5).map((p) => `${p.mensagem} (${p.onde})`);
    throw new ActionError('invalid_params', `o móvel ficaria inválido: ${lista.join('; ')}`, { familiaId: f.id });
  }
  return { commands: [{ type: 'upsertFamily', family: f }], result: { familiaId: f.id, ...result } as unknown as JsonValue };
}

/** Recusa vinda das funções de edição do criador (`null` = certo). */
export function exigir(erro: string | null, dica = ''): void {
  if (erro !== null) throw new ActionError('invalid_params', dica ? `${erro}. ${dica}` : erro);
}

/** Id de material aceito: catálogo único, material do projeto ou parâmetro de material da família. */
export function materialValido(ctx: ActionContext, f: Familia, valor: JsonValue | undefined, campo = 'material'): string {
  const id = texto(valor, campo);
  if (f.parametros.some((p) => p.id === id) || lerProjeto(ctx).materials?.[id] || definicaoMaterialUnico(id)) return id;
  const perto = materiaisParecidos(id);
  throw new ActionError(
    'invalid_params',
    `material inexistente: "${id}".${perto.length ? ` Os mais próximos: ${perto.join(', ')}.` : ''} Consulte material.listar e use um id de lá (ex.: comp_carvalho, comp_nogueira, comp_branco, comp_grafite, comp_aco_preto_fosco, comp_vidro_incolor, comp_tecido_linho, comp_tecido_couro).`,
    { [campo]: id },
  );
}
