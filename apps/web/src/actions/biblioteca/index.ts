/**
 * Catálogo da biblioteca para o Arquiteto e o MCP: famílias, peças e materiais consultados e inseridos sem código por item.
 *
 * `familia.listar`, `peca.listar` e `material.listar` (em `library/material.ts`) leem a biblioteca inteira; os inserires
 * (`familia.inserir`, `componente.inserir`, `material.inserir`) usam os mesmos validadores e comandos do modelo.
 */

import { ActionError, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import {
  APELIDOS_MATERIAL_CORPO,
  BIBLIOTECA_BASE,
  BIBLIOTECA_MEP,
  GERADORES_CORTINA,
  GERADORES_MOVEIS,
  MATERIAIS_INSTALACOES,
  familiaDaBiblioteca,
  materialDaInstalacao,
  materialDoCatalogoUnico,
  type Familia,
  type Material,
} from '@hestia/model';
import { PARAMS_COMPONENTE_INSERIR, executarComponenteInserir } from '../instalacoes/componentes.ts';
import { textoDe } from '../instalacoes/comum.ts';

/** Famílias da biblioteca (base, MEP, geradores e cortina), sem repetir ids. */
export function familiasDaBiblioteca(): readonly Familia[] {
  const vistas = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...BIBLIOTECA_BASE, ...BIBLIOTECA_MEP, ...GERADORES_MOVEIS, ...GERADORES_CORTINA]) {
    if (vistas.has(f.id)) continue;
    vistas.add(f.id);
    out.push(f);
  }
  return out;
}

const PARAMS_FAMILIA_LISTAR: ParamSchema = {
  type: 'object',
  properties: {
    termo: { type: 'string', maxLength: 200 },
    categoria: { type: 'string', maxLength: 80 },
    disciplina: { type: 'string', maxLength: 80 },
    incluirProjeto: { type: 'boolean' },
  },
  additionalProperties: false,
};

const PARAMS_PECA_LISTAR: ParamSchema = {
  type: 'object',
  properties: {
    familiaId: { type: 'string', minLength: 1 },
    termo: { type: 'string', maxLength: 200 },
  },
  additionalProperties: false,
};

const PARAMS_FAMILIA_INSERIR: ParamSchema = {
  type: 'object',
  properties: {
    familiaId: { type: 'string', minLength: 1 },
    id: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

const PARAMS_MATERIAL_INSERIR: ParamSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1 },
    materialId: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

const normaliza = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

function materiaDoCatalogo(id: string): Material | undefined {
  const direto = materialDoCatalogoUnico(id, 'pt');
  if (direto) return direto;
  const inst = MATERIAIS_INSTALACOES.find((m) => m.id === id || id in APELIDOS_MATERIAL_CORPO);
  if (inst) return materialDaInstalacao(inst);
  const canonico = APELIDOS_MATERIAL_CORPO[id] ?? id;
  const daInst = MATERIAIS_INSTALACOES.find((m) => m.id === canonico);
  if (daInst) return materialDaInstalacao(daInst);
  return materialDoCatalogoUnico(canonico, 'pt');
}

export const bibliotecaActions: readonly ActionDef[] = [
  {
    id: 'familia.listar',
    group: 'query',
    title: { pt: 'Listar famílias da biblioteca', en: 'List library families' },
    note: {
      pt: 'Use para descobrir o id de uma família (aparelho, tubo, conexão, ponto, caixa, móvel etc.) antes de inserir. Confira categoria e disciplina.',
      en: 'Use to discover a family id (fixture, pipe, fitting, point, box, furniture etc.) before inserting. Check category and discipline.',
    },
    description: {
      pt: 'Lista as famílias da biblioteca (base, MEP, geradores e cortina), com filtro por termo, categoria e disciplina.',
      en: 'Lists library families (base, MEP, generators and curtain), filtered by term, category and discipline.',
    },
    params: PARAMS_FAMILIA_LISTAR,
    headless: true,
    mutates: false,
    run(ctx, params): ActionResult {
      const p = ctx.read() as unknown as { componentFamilies?: Record<string, Familia> };
      const termo = parametroTexto(params.termo)?.trim() ?? '';
      const termoN = normaliza(termo);
      const categoria = parametroTexto(params.categoria)?.trim();
      const disciplina = parametroTexto(params.disciplina)?.trim();
      const incluirProjeto = params.incluirProjeto === true;
      const fams = familiasDaBiblioteca();
      const familias = fams
        .filter((f) => !categoria || f.categoria === categoria)
        .filter((f) => !disciplina || f.disciplina === disciplina)
        .filter((f) => !termoN || normaliza(`${f.id} ${f.nome} ${f.categoria} ${f.descricao ?? ''}`).includes(termoN))
        .map((f) => ({
          id: f.id,
          nome: f.nome,
          categoria: f.categoria,
          disciplina: f.disciplina ?? 'arquitetura',
          origem: 'biblioteca' as const,
          tipos: f.tipos.length,
          pecas: f.pecas.length,
          ligacoes: f.ligacoes?.length ?? 0,
          noProjeto: p.componentFamilies?.[f.id] !== undefined,
          ...(incluirProjeto && p.componentFamilies?.[f.id] ? { familiaProjeto: p.componentFamilies[f.id] } : {}),
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
      return { result: { total: familias.length, familias } as unknown as JsonValue };
    },
  },
  {
    id: 'peca.listar',
    group: 'query',
    title: { pt: 'Listar peças da biblioteca', en: 'List library pieces' },
    note: {
      pt: 'Use para consultar as peças internas das famílias da biblioteca; para inserir no projeto use componente.inserir com a família.',
      en: 'Use to inspect pieces inside library families; to insert into the project use componente.inserir with the family.',
    },
    description: {
      pt: 'Lista as peças (corpos paramétricos) das famílias da biblioteca, filtrando por família ou termo.',
      en: 'Lists pieces (parametric bodies) of library families, filtered by family or term.',
    },
    params: PARAMS_PECA_LISTAR,
    headless: true,
    mutates: false,
    run(_ctx, params): ActionResult {
      const familiaId = parametroTexto(params.familiaId)?.trim();
      const termo = normaliza(parametroTexto(params.termo)?.trim() ?? '');
      const pecas: Array<Record<string, unknown>> = [];
      for (const f of familiasDaBiblioteca()) {
        if (familiaId && f.id !== familiaId) continue;
        for (const peca of f.pecas) {
          const texto = `${f.id} ${f.nome} ${peca.id} ${peca.nome} ${peca.papel} ${peca.material ?? ''}`;
          if (termo && !normaliza(texto).includes(termo)) continue;
          pecas.push({
            familiaId: f.id,
            familiaNome: f.nome,
            id: peca.id,
            nome: peca.nome,
            papel: peca.papel,
            ...(peca.material !== undefined ? { material: peca.material } : {}),
          });
        }
      }
      return { result: { total: pecas.length, pecas } as unknown as JsonValue };
    },
  },
  {
    id: 'familia.inserir',
    group: 'content',
    title: { pt: 'Inserir família da biblioteca', en: 'Insert library family' },
    note: {
      pt: 'Use para carregar no projeto uma família da biblioteca pelo id (sem criar instância). Confira o id e a categoria antes.',
      en: 'Use to load a library family into the project by id (without instancing). Check id and category first.',
    },
    description: {
      pt: 'Carrega a família da biblioteca no projeto (upsertFamily), com o mesmo objeto da biblioteca base/MEP.',
      en: 'Loads the library family into the project (upsertFamily), using the same base/MEP library object.',
    },
    params: PARAMS_FAMILIA_INSERIR,
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = ctx.read() as unknown as { componentFamilies?: Record<string, Familia> };
      const familiaId = parametroTexto(params.familiaId) ?? parametroTexto(params.id);
      if (!familiaId) throw new ActionError('invalid_params', 'informe "familiaId" (ou "id")');
      const daBiblioteca = familiaDaBiblioteca(familiaId);
      if (!daBiblioteca) throw new ActionError('not_found', `família de biblioteca inexistente: "${familiaId}"`, { familiaId });
      if (p.componentFamilies?.[familiaId]) {
        return { commands: [], result: { id: familiaId, jaExistia: true } };
      }
      return { commands: [{ type: 'upsertFamily', family: structuredClone(daBiblioteca) }], result: { id: familiaId, familiaId } };
    },
  },
  {
    id: 'componente.inserir',
    group: 'content',
    title: { pt: 'Inserir componente da biblioteca', en: 'Insert library component' },
    note: {
      pt: 'Use para inserir uma instância de qualquer família da biblioteca num ponto (ou na parede com paredeId+posicaoAoLongo). Confira o nível, o tipo e as ligações abertas no diagnóstico.',
      en: 'Use to place an instance of any library family at a point (or on a wall with paredeId+posicaoAoLongo). Check the level, type and open connections in the diagnostic.',
    },
    description: {
      pt: 'Insere um componente pela mesma ferramenta Componente; carrega a família da biblioteca no lote se ainda não estiver no projeto.',
      en: 'Places a component through the same Component tool; loads the library family in the batch when absent from the project.',
    },
    params: PARAMS_COMPONENTE_INSERIR,
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      return executarComponenteInserir(ctx, params);
    },
  },
  {
    id: 'material.inserir',
    group: 'project',
    title: { pt: 'Inserir material da biblioteca', en: 'Insert library material' },
    note: {
      pt: 'Use para gravar no projeto um material do catálogo único pelo id da biblioteca; confira id, nome e categoria.',
      en: 'Use to store a single-catalog material in the project by library id; check id, name and category.',
    },
    description: {
      pt: 'Grava no projeto o Material do catálogo único (ou instalações) indicado, sem duplicar se já existir.',
      en: 'Stores the indicated single-catalog (or installation) Material in the project, without duplicating an existing one.',
    },
    params: PARAMS_MATERIAL_INSERIR,
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const p = ctx.read() as unknown as { materials: Record<string, Material> };
      const id = parametroTexto(params.id) ?? parametroTexto(params.materialId);
      if (!id) throw new ActionError('invalid_params', 'informe "id" (ou "materialId")');
      if (p.materials[id]) return { commands: [], result: { id, jaExistia: true } };
      const material = materiaDoCatalogo(id);
      if (!material) throw new ActionError('not_found', `material de biblioteca inexistente: "${id}"`, { id });
      if (p.materials[material.id]) return { commands: [], result: { id: material.id, jaExistia: true } };
      return { commands: [{ type: 'upsertMaterial', material }], result: { id: material.id, material } as unknown as JsonValue };
    },
  },
];

function parametroTexto(valor: JsonValue | undefined): string | undefined {
  if (valor === undefined) return undefined;
  return textoDe(valor, 'valor');
}
