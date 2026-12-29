import { BIBLIOTECA_BASE, FAMILIA_ARMARIO, exportarFamilias, importarFamilias, serializar, validarFamilia, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CATEGORIAS_DE_MOVEIS,
  criarVariacao,
  familiaDeMalhaImportada,
  familiaBaseParaTipo,
  familiasDeMoveis,
  GRUPOS,
  inferirTipo,
  modelosDoTipo,
  pontoDePartida,
  proximoIdDeVariacao,
  tipoCriador,
  tiposCriador,
} from './criadorMoveis.ts';
import { reiniciarIdsAbertos } from './familiaNovo.ts';

beforeEach(() => reiniciarIdsAbertos());

const clone = <T,>(x: T): T => structuredClone(x);
const FAMILIA_SOFA = BIBLIOTECA_BASE.find((f) => f.id === 'fam_sofa')!;

describe('catálogo de tipos do criador', () => {
  it('tem os seis grupos na ordem da tela e todos os tipos pedidos', () => {
    expect(GRUPOS.map((g) => g.id)).toEqual(['marcenaria', 'estofados', 'cama', 'assentos', 'mesas', 'livre']);
    expect(GRUPOS.find((g) => g.id === 'marcenaria')!.tipos).toEqual(['armario', 'guarda_roupa', 'cozinha', 'estante', 'painel']);
    expect(GRUPOS.find((g) => g.id === 'estofados')!.tipos).toEqual(['sofa', 'poltrona', 'puff']);
    expect(GRUPOS.find((g) => g.id === 'cama')!.tipos).toEqual(['cama', 'colchao', 'travesseiro', 'cabeceira']);
    expect(GRUPOS.find((g) => g.id === 'assentos')!.tipos).toEqual(['cadeira', 'banqueta', 'banco']);
    expect(GRUPOS.find((g) => g.id === 'mesas')!.tipos).toEqual(['mesa']);
    expect(GRUPOS.find((g) => g.id === 'livre')!.tipos).toEqual(['branco', 'importado']);
    expect(tiposCriador()).toHaveLength(18);
  });

  it('marcenaria não tem aba de tipo; os demais abrem a aba do grupo', () => {
    for (const tipo of tiposCriador()) {
      if (tipo.grupo === 'marcenaria') expect(tipo.aba, tipo.id).toBeNull();
      else if (tipo.grupo === 'estofados') expect(tipo.aba).toBe('estofado');
      else if (tipo.grupo === 'cama') expect(tipo.aba).toBe('cama');
      else if (tipo.grupo === 'assentos') expect(tipo.aba).toBe('assento');
      else if (tipo.grupo === 'mesas') expect(tipo.aba).toBe('mesa');
      else if (tipo.id === 'importado') expect(tipo.aba).toBe('formas');
      // Em branco é uma caixaria vazia: abre as abas de marcenaria, não uma aba de tipo.
      else expect(tipo.aba).toBeNull();
    }
    expect(tipoCriador('nao_existe')).toBeUndefined();
  });

  it('o tipo padrão de cada grupo tem modelo na biblioteca', () => {
    expect(familiaBaseParaTipo('sofa')?.id).toBe('fam_gerador_sofa');
    expect(familiaBaseParaTipo('cama')?.id).toBe('fam_gerador_cama');
    expect(familiaBaseParaTipo('cozinha')?.id).toBe('fam_partida_balcao');
    expect(familiaBaseParaTipo('armario')?.id).toBe('fam_partida_aereo');
    expect(familiaBaseParaTipo('mesa')?.id).toBe('fam_gerador_mesa');
    expect(familiaBaseParaTipo('cadeira')?.id).toBe('fam_gerador_cadeira');
    expect(familiaBaseParaTipo('nao_existe')).toBeUndefined();
  });
});

describe('ponto de partida', () => {
  it('copia um modelo da biblioteca com o tipo marcado; parâmetros e tipos continuam valendo', () => {
    const sofa = pontoDePartida('sofa', { nome: 'Sofá' });
    expect(sofa.id).toMatch(/^fam_usuario_\d+$/);
    expect(sofa.nome).toBe('Sofá');
    expect(sofa.criadorTipo).toBe('sofa');
    expect(sofa.parametros.map((p) => p.id)).toEqual(expect.arrayContaining(['L', 'A', 'P']));
    expect(sofa.tipos.length).toBeGreaterThan(0);
    expect(validarFamilia(sofa).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(pontoDePartida('cozinha').caixaria).toBeDefined();
  });

  it('cabeceira abre com modelos, peças reais na lista e corpo paramétrico editável', () => {
    const familia = pontoDePartida('cabeceira', { nome: 'cabeceira' });
    expect(familia.criadorTipo).toBe('cabeceira');
    expect(familia.corpos?.length).toBeGreaterThan(0);
    expect(familia.pecas.length).toBeGreaterThan(0);
    expect(familia.tipos.map((t) => t.id)).toEqual(['estofada', 'madeira', 'painel', 'capitone']);
    expect(familia.parametros.map((p) => p.id)).toEqual(expect.arrayContaining(['L', 'A', 'P', 'acab']));
    expect(familia.corpos?.every((c) => c.forma.tipo === 'extrusao')).toBe(true);
    expect(validarFamilia(familia).filter((p) => p.nivel === 'erro')).toEqual([]);
  });

  it('os tipos com gerador abrem o gerador correspondente', () => {
    for (const id of ['sofa', 'poltrona', 'cama', 'colchao', 'travesseiro', 'cadeira', 'banqueta', 'mesa'] as const) {
      const familia = pontoDePartida(id, { nome: id });
      expect(familia.criadorTipo, id).toBe(id);
      expect(familia.corposSubstituemPecas3d, id).toBe(true);
      expect(validarFamilia(familia).filter((p) => p.nivel === 'erro'), id).toEqual([]);
    }
  });

  it('"Em branco" abre uma caixaria editável e "importado" é tratado pela malha', () => {
    const branco = pontoDePartida('branco', { nome: 'Novo componente' });
    expect(branco.criadorTipo).toBe('branco');
    expect(branco.caixaria).toBeDefined();
    expect(validarFamilia(branco).filter((p) => p.nivel === 'erro')).toEqual([]);
    expect(tipoCriador('importado')?.aba).toBe('formas');
  });

  it('dois cliques no mesmo tipo geram ids diferentes e nada é compartilhado', () => {
    const a = pontoDePartida('cadeira');
    const b = pontoDePartida('cadeira');
    expect(a.id).not.toBe(b.id);
    a.corpos![0]!.nome = 'mudou';
    expect(b.corpos![0]!.nome).not.toBe('mudou');
  });

  it('todo tipo da tela abre uma família válida e paramétrica (menos o importado, que vem do arquivo 3D)', () => {
    for (const tipo of tiposCriador()) {
      if (tipo.id === 'importado') continue;
      const familia = pontoDePartida(tipo.id, { nome: tipo.id });
      expect(familia.criadorTipo, tipo.id).toBe(tipo.id);
      expect(familia.parametros.length, tipo.id).toBeGreaterThan(0);
      expect(familia.tipos.length, tipo.id).toBeGreaterThan(0);
      expect((familia.pecas.length + (familia.corpos?.length ?? 0)), tipo.id).toBeGreaterThan(0);
      expect(validarFamilia(familia).filter((p) => p.nivel === 'erro'), tipo.id).toEqual([]);
    }
  });

  it('o tipo escolhido sobrevive ao arquivo de famílias (campo opcional, versão 2 intacta)', () => {
    const original = pontoDePartida('cadeira', { nome: 'Cadeira' });
    const texto = serializar(exportarFamilias([original]));
    const volta = importarFamilias(JSON.parse(texto));
    expect(volta.familias[0]?.criadorTipo).toBe('cadeira');
    expect(volta.familias[0]?.versao).toBe(original.versao);
  });
});

describe('galeria filtrada por tipo', () => {
  const sofa = clone(FAMILIA_SOFA);
  const armario = clone(FAMILIA_ARMARIO);
  const lista = [sofa, armario];

  it('filtra pelo campo criadorTipo e pelos ids de modelo do catálogo', () => {
    expect(modelosDoTipo('sofa', lista).map((f) => f.id)).toEqual(['fam_sofa']);
    expect(modelosDoTipo('armario', lista).map((f) => f.id)).toEqual(['fam_armario_baixo']);
    expect(modelosDoTipo('cadeira', lista)).toEqual([]);
    expect(modelosDoTipo('nao_existe', lista)).toEqual([]);
  });

  it('o campo explícito vence a inferência pelo id', () => {
    const variacao: Familia = { ...clone(FAMILIA_SOFA), id: 'fam_variacao_1', criadorTipo: 'poltrona' };
    expect(inferirTipo(variacao)).toBe('poltrona');
    expect(inferirTipo(sofa)).toBe('sofa');
    expect(inferirTipo({ ...clone(FAMILIA_SOFA), id: 'outro', criadorTipo: undefined })).toBeNull();
  });

  it('mostra só categorias de móveis', () => {
    expect(CATEGORIAS_DE_MOVEIS).toEqual(['marcenaria', 'mobiliario', 'decoracao']);
    const equipamento = { ...clone(FAMILIA_ARMARIO), id: 'eq', categoria: 'equipamento' as const };
    expect(familiasDeMoveis([sofa, equipamento]).map((f) => f.id)).toEqual(['fam_sofa']);
  });
});

describe('variação e modelo importado', () => {
  it('a variação ganha id novo, sufixo e mantém o tipo', () => {
    expect(proximoIdDeVariacao([])).toBe('fam_variacao_1');
    expect(proximoIdDeVariacao(['fam_variacao_1', 'fam_variacao_3'])).toBe('fam_variacao_2');
    const original: Familia = { ...clone(FAMILIA_SOFA), criadorTipo: 'sofa' };
    const variacao = criarVariacao(original, ['fam_variacao_1']);
    expect(variacao.id).toBe('fam_variacao_2');
    expect(variacao.nome).toBe(`${original.nome} (variação)`);
    expect(variacao.criadorTipo).toBe('sofa');
    expect(original.nome).not.toContain('variação');
  });

  it('o modelo 3D vira uma família paramétrica com um corpo de malha em L, A e P', () => {
    const forma = {
      tipo: 'malha' as const,
      largura: '1200',
      profundidade: '800',
      altura: '900',
      posicoes: [0, 0, 0, 1, 0, 0, 0, 1, 0],
      indices: [0, 1, 2],
      dimensaoBase: [1.2, 0.8, 0.9] as [number, number, number],
    };
    const familia = familiaDeMalhaImportada(forma, 'Cadeira importada');
    expect(familia.criadorTipo).toBe('importado');
    expect(familia.nome).toBe('Cadeira importada');
    expect(familia.parametros.map((p) => p.id)).toEqual(['L', 'A', 'P']);
    expect(familia.parametros.map((p) => p.padrao)).toEqual([1200, 900, 800]);
    expect(familia.corpos?.[0]?.forma).toMatchObject({ tipo: 'malha', largura: 'L', profundidade: 'P', altura: 'A' });
    expect(validarFamilia(familia).filter((p) => p.nivel === 'erro')).toEqual([]);
  });
});
