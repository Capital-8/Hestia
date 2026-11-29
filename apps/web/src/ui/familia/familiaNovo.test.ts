import { BIBLIOTECA_BASE, FAMILIA_ARMARIO } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  criarCopiaDeFamilia,
  filtrarFamilias,
  normalizarTexto,
  proximoIdDeCaixaria,
  proximoIdDeUsuario,
  reiniciarIdsAbertos,
} from './familiaNovo.ts';

beforeEach(() => reiniciarIdsAbertos());

describe('normalizarTexto e filtrarFamilias', () => {
  it('tira acento e caixa', () => {
    expect(normalizarTexto('  Cômoda BAIXA ')).toBe('comoda baixa');
  });

  it('limita pela categoria e por "todas"', () => {
    const moveis = filtrarFamilias(BIBLIOTECA_BASE, 'mobiliario', '');
    expect(moveis.length).toBeGreaterThan(0);
    expect(moveis.every((f) => f.categoria === 'mobiliario')).toBe(true);
    expect(filtrarFamilias(BIBLIOTECA_BASE, 'todas', '')).toHaveLength(BIBLIOTECA_BASE.length);
  });

  it('busca sem acento no nome e na descrição', () => {
    expect(filtrarFamilias(BIBLIOTECA_BASE, 'todas', 'comoda').map((f) => f.id)).toContain('fam_comoda');
    expect(filtrarFamilias(BIBLIOTECA_BASE, 'todas', 'CARCA').map((f) => f.id)).toContain('fam_comoda');
    expect(filtrarFamilias(BIBLIOTECA_BASE, 'todas', 'zzz_inexistente')).toEqual([]);
  });

  it('a categoria "meus" não filtra por categoria', () => {
    const lista = [FAMILIA_ARMARIO, ...BIBLIOTECA_BASE.filter((f) => f.categoria === 'mobiliario').slice(0, 2)];
    expect(filtrarFamilias(lista, 'meus', '')).toHaveLength(lista.length);
  });
});

describe('proximoIdDeUsuario', () => {
  it('começa em 1 e pula os ocupados', () => {
    expect(proximoIdDeUsuario([])).toBe('fam_usuario_1');
    expect(proximoIdDeUsuario(['fam_usuario_1'])).toBe('fam_usuario_2');
    expect(proximoIdDeUsuario(['fam_usuario_1', 'fam_usuario_3'])).toBe('fam_usuario_2');
    expect(proximoIdDeUsuario(['outra_familia'])).toBe('fam_usuario_1');
  });
});

describe('criarCopiaDeFamilia', () => {
  it('copia fundo, renomeia e dá ids em sequência', () => {
    const a = criarCopiaDeFamilia(FAMILIA_ARMARIO);
    const b = criarCopiaDeFamilia(FAMILIA_ARMARIO);
    expect(a.id).toBe('fam_usuario_1');
    expect(b.id).toBe('fam_usuario_2');
    expect(a.nome).toBe(`${FAMILIA_ARMARIO.nome} (nova)`);
    expect(a.parametros).not.toBe(FAMILIA_ARMARIO.parametros);
    expect(a.pecas).not.toBe(FAMILIA_ARMARIO.pecas);
    a.nome = 'outro';
    expect(FAMILIA_ARMARIO.nome).not.toBe('outro');
  });

  it('mantém os aninhados apontando para as famílias da biblioteca', () => {
    const original = BIBLIOTECA_BASE.find((f) => f.aninhados.length > 0);
    expect(original).toBeDefined();
    const copia = criarCopiaDeFamilia(original!);
    expect(copia.aninhados.map((a) => a.familiaId)).toEqual(original!.aninhados.map((a) => a.familiaId));
  });
});

describe('proximoIdDeCaixaria', () => {
  it('começa em fam_caixaria_1 e pula os ids já usados', () => {
    expect(proximoIdDeCaixaria([])).toBe('fam_caixaria_1');
    expect(proximoIdDeCaixaria(['fam_caixaria_1', 'fam_caixaria_2'])).toBe('fam_caixaria_3');
    expect(proximoIdDeCaixaria(['fam_caixaria_2'])).toBe('fam_caixaria_1');
    expect(proximoIdDeCaixaria(['fam_caixaria'])).toBe('fam_caixaria_1');
  });
});

describe('modelos de partida na galeria', () => {
  it('a categoria "partida" lista só os modelos de partida; "todas" os traz antes da biblioteca', async () => {
    const { modelosDePartida } = await import('@hestia/model');
    const { fonteDaGaleria } = await import('./familiaNovo.ts');
    const partidas = modelosDePartida();
    expect(fonteDaGaleria('partida', BIBLIOTECA_BASE, partidas, [])).toHaveLength(4);
    const todas = fonteDaGaleria('todas', BIBLIOTECA_BASE, partidas, []);
    expect(todas).toHaveLength(BIBLIOTECA_BASE.length + 4);
    expect(todas.slice(0, 4).map((f) => f.id)).toEqual(partidas.map((f) => f.id));
    expect(filtrarFamilias(partidas, 'partida', '')).toHaveLength(4);
    expect(filtrarFamilias(todas, 'todas', 'balcao').some((f) => f.id === 'fam_partida_balcao')).toBe(true);
  });

  it('a cópia de um modelo de partida continua sendo caixaria editável', async () => {
    const { modelosDePartida, validarFamilia } = await import('@hestia/model');
    const { ehModeloDeCaixaria } = await import('./familiaNovo.ts');
    const copia = criarCopiaDeFamilia(modelosDePartida()[2]!);
    expect(copia.id.startsWith('fam_usuario_')).toBe(true);
    expect(ehModeloDeCaixaria(copia)).toBe(true);
    expect(validarFamilia(copia).filter((p) => p.nivel === 'erro')).toEqual([]);
  });
});
