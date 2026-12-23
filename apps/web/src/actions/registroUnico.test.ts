import { describe, expect, it } from 'vitest';
import { DISCIPLINE_OF_KIND, type Element } from '@hestia/model';
import { COMANDOS_COM_ATALHO, TOOL_LABEL, type ShortcutCommand, type ToolId } from '@hestia/tools';
import { list } from './registry.ts';
import {
  ACOES_POR_COMANDO_FAIXA,
  ACOES_POR_FERRAMENTA,
  ACOES_POR_TIPO_ELEMENTO,
  EXCECOES_REGISTRO,
  acoesCitadas,
  temAcao,
  type AcoesRegistro,
} from './registroUnico.ts';

const ferramentas = Object.keys(TOOL_LABEL) as ToolId[];
const tiposElemento = Object.keys(DISCIPLINE_OF_KIND) as Array<Element['kind']>;
const comandos = COMANDOS_COM_ATALHO as readonly ShortcutCommand[];

function excecaoDe(tipo: 'ferramenta' | 'elemento' | 'comando', id: string): boolean {
  return EXCECOES_REGISTRO.some((e) => e.tipo === tipo && e.id === id);
}

describe('trava de acompanhamento: registro único', () => {
  it('toda ferramenta de packages/tools tem ação declarada ou exceção explícita com motivo', () => {
    const faltando: string[] = [];
    const excecoesQueJaTemAcao: string[] = [];
    for (const id of ferramentas) {
      const entrada = ACOES_POR_FERRAMENTA[id] as AcoesRegistro | undefined;
      const tem = temAcao(entrada);
      const emExcecao = excecaoDe('ferramenta', id);
      if (!tem && !emExcecao) faltando.push(id);
      if (tem && emExcecao) excecoesQueJaTemAcao.push(id);
    }
    expect(faltando, 'ferramentas sem ação e fora da lista de exceções').toEqual([]);
    expect(excecoesQueJaTemAcao, 'ferramentas na exceção que já ganharam ação').toEqual([]);
  });

  it('comando de atalho da faixa tem ação declarada ou exceção explícita com motivo', () => {
    const faltando: string[] = [];
    const excecoesQueJaTemAcao: string[] = [];
    const ferramentaSet = new Set<string>(ferramentas);
    for (const id of comandos) {
      if (ferramentaSet.has(id)) continue; // já coberto pelo teste de ferramenta
      const entrada = ACOES_POR_COMANDO_FAIXA[id];
      const tem = temAcao(entrada);
      const emExcecao = excecaoDe('comando', id);
      if (!tem && !emExcecao) faltando.push(id);
      if (tem && emExcecao) excecoesQueJaTemAcao.push(id);
    }
    expect(faltando, 'comandos da faixa sem ação e fora da lista de exceções').toEqual([]);
    expect(excecoesQueJaTemAcao, 'comandos na exceção que já ganharam ação').toEqual([]);
  });

  it('todo tipo de elemento do modelo tem ação declarada ou exceção explícita com motivo', () => {
    const faltando: string[] = [];
    const excecoesQueJaTemAcao: string[] = [];
    for (const kind of tiposElemento) {
      const tem = temAcao(ACOES_POR_TIPO_ELEMENTO[kind]);
      const emExcecao = excecaoDe('elemento', kind);
      if (!tem && !emExcecao) faltando.push(kind);
      if (tem && emExcecao) excecoesQueJaTemAcao.push(kind);
    }
    expect(faltando, 'tipos de elemento sem ação e fora da lista de exceções').toEqual([]);
    expect(excecoesQueJaTemAcao, 'tipos na exceção que já ganharam ação').toEqual([]);
  });

  it('exceção só aponta item existente, único e com motivo não vazio', () => {
    const vistos = new Set<string>();
    for (const e of EXCECOES_REGISTRO) {
      const chave = `${e.tipo}:${e.id}`;
      expect(vistos.has(chave), `exceção repetida: ${chave}`).toBe(false);
      vistos.add(chave);
      expect(e.motivo.trim().length, `motivo vazio em ${chave}`).toBeGreaterThan(0);
      if (e.tipo === 'ferramenta') expect(ferramentas, `ferramenta inexistente na exceção: ${e.id}`).toContain(e.id);
      if (e.tipo === 'elemento') expect(tiposElemento, `tipo inexistente na exceção: ${e.id}`).toContain(e.id);
      if (e.tipo === 'comando') expect(comandos, `comando inexistente na exceção: ${e.id}`).toContain(e.id);
    }
  });

  it('toda ação citada no registro existe no catálogo único e traz nota curta de uso', () => {
    const catalogo = list();
    const ids = new Set(catalogo.map((a) => a.id));
    const citadas = acoesCitadas();
    expect(citadas.length).toBeGreaterThan(0);
    for (const id of citadas) {
      expect(ids.has(id), `ação citada inexistente no catálogo: ${id}`).toBe(true);
    }
    for (const acao of catalogo) {
      expect(acao.note?.pt.trim().length, `nota pt ausente em ${acao.id}`).toBeGreaterThan(0);
      expect(acao.note?.en.trim().length, `nota en ausente em ${acao.id}`).toBeGreaterThan(0);
      expect(acao.title.pt.trim().length, `título pt ausente em ${acao.id}`).toBeGreaterThan(0);
      expect(acao.title.en.trim().length, `título en ausente em ${acao.id}`).toBeGreaterThan(0);
    }
  });

  it('famílias da biblioteca são servidas pelo catálogo sem ação por item', () => {
    const ids = new Set(list().map((a) => a.id));
    for (const id of ['familia.listar', 'familia.inserir', 'componente.inserir', 'peca.listar', 'material.listar', 'material.inserir']) {
      expect(ids.has(id), `ação de biblioteca ausente: ${id}`).toBe(true);
    }
  });
});
