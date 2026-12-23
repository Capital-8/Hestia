/**
 * Consultas do contrato (docs/ia/PLANO.md §5, frente q1): leitura dirigida para o agente, sem abrir o projeto inteiro.
 *
 * Toda ação é headless, `group: 'query'` e `mutates: false`: o registro recusa consulta que muta. O projeto chega pelo
 * `ctx.read()` (cópia opaca); a seleção vem de uma porta injetada pelo host, porque `ActionContext` não a carrega.
 * Nada aqui escreve, abre diálogo ou depende de React.
 */

import {
  ActionError,
  type ActionContext,
  type ActionDef,
  type ActionResult,
  type JsonValue,
} from '@hestia/action-api';
import type { Element, Id, Project } from '@hestia/model';
import { extensaoDoModelo } from '@hestia/render';
import { criticoQueryAction } from './criticoQuery.ts';
import {
  CATEGORIAS_DE_TIPO,
  PARAMS_DE_ID,
  PARAMS_DE_LISTAGEM,
  PARAMS_DE_SELECAO,
  PARAMS_DE_TIPO,
  TIPOS_DE_ELEMENTO,
  TITULOS_DE_CATEGORIA,
  caixa,
  contagemPorKind,
  contagemPorNivel,
  elementosFiltrados,
  emLista,
  linhaDeElemento,
  nivelDe,
  nivelDoElemento,
  ordenarNiveis,
  paginacao,
  texto,
  tipoDoElemento,
  tiposDoProjeto,
} from './rows.ts';

/** Portas que o host liga na integração: a seleção da sessão (D4) e nada de escrita. */
export interface QueryPorts {
  /** Ids selecionados na sessão; ausente = sem seleção. */
  readonly selection?: (sessionId: string) => readonly Id[];
}

function lerProjeto(ctx: ActionContext): Project {
  return ctx.read() as unknown as Project;
}

function elementoInexistente(id: string): never {
  throw new ActionError('not_found', `elemento inexistente: "${id}"`, { id });
}

/** Monta as consultas com as portas do host. Sem `selection`, `selecao.ler` devolve lista vazia. */
export function createQueryActions(ports: QueryPorts = {}): readonly ActionDef[] {
  const selecao = ports.selection ?? (() => []);

  return [
    {
      id: 'projeto.resumo',
      group: 'query',
      title: { pt: 'Resumo do projeto', en: 'Project summary' },
      description: {
        pt: 'Nome, revisão, níveis, contagens de elementos e vistas. Ponto de partida barato.',
        en: 'Name, revision, levels, element counts and views. Cheap starting point.',
      },
      headless: true,
      mutates: false,
      run(ctx): ActionResult {
        const p = lerProjeto(ctx);
        const porNivel = contagemPorNivel(p);
        const caixa = extensaoDoModelo(p);
        const elevacoes = p.levels.map((l) => l.elevation);
        const minZ = elevacoes.length > 0 ? Math.min(...elevacoes) : 0;
        const maxZ = (elevacoes.length > 0 ? Math.max(...elevacoes) : 0) + (p.defaults.wallHeight || 3);
        return {
          result: {
            name: p.name,
            schemaVersion: p.schemaVersion,
            rev: ctx.rev,
            ...(caixa ? { bounds: { ...caixa, minZ, maxZ } } : {}),
            levels: ordenarNiveis(p).map((l) => ({
              id: l.id,
              name: l.name,
              elevation: l.elevation,
              elements: porNivel.get(l.id) ?? 0,
            })),
            elements: Object.keys(p.elements).length,
            byKind: contagemPorKind(p),
            views: p.views.map((v) => ({ id: v.id, name: v.name, kind: v.kind })),
            sheets: (p.sheets ?? []).map((s) => ({ id: s.id, number: s.number, name: s.name })),
          } as unknown as JsonValue,
        };
      },
    },
    {
      id: 'niveis.listar',
      group: 'query',
      title: { pt: 'Listar níveis', en: 'List levels' },
      description: {
        pt: 'Níveis por cota, com a contagem de elementos de cada um.',
        en: 'Levels by elevation, with element counts.',
      },
      headless: true,
      mutates: false,
      run(ctx): ActionResult {
        const p = lerProjeto(ctx);
        const porNivel = contagemPorNivel(p);
        return {
          result: {
            levels: ordenarNiveis(p).map((l) => ({
              id: l.id,
              name: l.name,
              elevation: l.elevation,
              elements: porNivel.get(l.id) ?? 0,
            })),
          } as unknown as JsonValue,
        };
      },
    },
    {
      id: 'elementos.listar',
      group: 'query',
      title: { pt: 'Listar elementos', en: 'List elements' },
      description: {
        pt: 'Elementos filtrados por nível, tipo (kind) e caixa em planta; paginado.',
        en: 'Elements filtered by level, kind and plan bounds; paginated.',
      },
      params: PARAMS_DE_LISTAGEM,
      headless: true,
      mutates: false,
      run(ctx, params): ActionResult {
        const p = lerProjeto(ctx);
        const levelId = params.levelId === undefined ? undefined : texto(params.levelId, 'levelId');
        const kind = params.kind === undefined ? undefined : texto(params.kind, 'kind');
        if (kind !== undefined && !emLista(kind, TIPOS_DE_ELEMENTO)) {
          throw new ActionError('invalid_params', `"kind" inválido: "${kind}"`);
        }
        const bbox = caixa(params.bbox);
        const { offset, limit } = paginacao(params);
        const linhas = elementosFiltrados(p, { ...(levelId ? { levelId } : {}), ...(kind ? { kind } : {}), bbox });
        return {
          result: {
            total: linhas.length,
            offset,
            limit,
            items: linhas.slice(offset, offset + limit),
          } as unknown as JsonValue,
        };
      },
    },
    {
      id: 'elemento.ler',
      group: 'query',
      title: { pt: 'Ler elemento', en: 'Read element' },
      description: {
        pt: 'Elemento completo, com nome do nível e do tipo.',
        en: 'Full element, with level and type names.',
      },
      params: PARAMS_DE_ID,
      headless: true,
      mutates: false,
      run(ctx, params): ActionResult {
        const p = lerProjeto(ctx);
        const id = texto(params.id, 'id');
        const e = p.elements[id];
        if (!e) elementoInexistente(id);
        const familiaId = 'familyId' in e ? e.familyId : undefined;
        const familia = familiaId ? p.componentFamilies?.[familiaId] : undefined;
        return {
          result: {
            element: e,
            level: nivelDe(p, nivelDoElemento(e, p)),
            type: tipoDoElemento(e, p),
            ...(familia ? { family: { name: familia.nome } } : {}),
          } as unknown as JsonValue,
        };
      },
    },
    {
      id: 'tipos.listar',
      group: 'query',
      title: { pt: 'Listar tipos', en: 'List types' },
      description: {
        pt: 'Tipos de parede, piso, laje, forro, telhado, escada, rampa, guarda-corpo, abertura, estrutura e materiais.',
        en: 'Wall, floor, slab, ceiling, roof, stair, ramp, railing, opening, structural and material types.',
      },
      params: PARAMS_DE_TIPO,
      headless: true,
      mutates: false,
      run(ctx, params): ActionResult {
        const p = lerProjeto(ctx);
        const filtro = params.category === undefined ? undefined : texto(params.category, 'category');
        if (filtro !== undefined && !emLista(filtro, CATEGORIAS_DE_TIPO)) {
          throw new ActionError('invalid_params', `"category" inválida: "${filtro}"`);
        }
        const categorias = (filtro ? [filtro] : CATEGORIAS_DE_TIPO).map((categoria) => ({
          category: categoria,
          title: TITULOS_DE_CATEGORIA[categoria],
          items: Object.values(tiposDoProjeto(p, categoria)).sort((a, b) => a.name.localeCompare(b.name)),
        }));
        return { result: { categories: categorias } as unknown as JsonValue };
      },
    },
    {
      id: 'selecao.ler',
      group: 'query',
      title: { pt: 'Ler seleção', en: 'Read selection' },
      description: {
        pt: 'Ids e resumo dos elementos selecionados na sessão.',
        en: 'Ids and summaries of the session selection.',
      },
      params: PARAMS_DE_SELECAO,
      headless: true,
      mutates: false,
      run(ctx, params): ActionResult {
        const p = lerProjeto(ctx);
        const ids = [...new Set(selecao(ctx.sessionId))];
        const linhas = ids
          .map((id) => p.elements[id])
          .filter((e): e is Element => e !== undefined)
          .map((e) => linhaDeElemento(e, p));
        const detalhe = params.detalhe !== false;
        return {
          result: {
            ids: linhas.map((l) => l.id),
            ...(detalhe ? { elements: linhas } : {}),
          } as unknown as JsonValue,
        };
      },
    },
    criticoQueryAction,
  ];
}

/**
 * Conjunto padrão, sem porta de seleção: o host deve preferir `createQueryActions` com a seleção da sessão. Mantido para
 * testes e para um host mínimo que ainda não ligou a porta.
 */
export const queryActions: readonly ActionDef[] = createQueryActions();
