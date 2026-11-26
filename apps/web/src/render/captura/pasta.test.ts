/**
 * Pastas das capturas (W35b) com valores literais: caminho do projeto, fallback de Documentos e a
 * última pasta do "Salvar como". Funções puras, sem I/O.
 */

import { describe, expect, it } from 'vitest';
import {
  juntarCaminho,
  pastaDeCapturas,
  pastaDeRendersDoProjeto,
  pastaInicialSalvar,
  SUBPASTA_RENDERS,
} from './pasta.ts';

describe('juntarCaminho', () => {
  it('junta com o separador do pai e sem barras duplicadas', () => {
    expect(juntarCaminho('/home/ana/Projetos', 'Casa')).toBe('/home/ana/Projetos/Casa');
    expect(juntarCaminho('/home/ana/Projetos/', 'Casa')).toBe('/home/ana/Projetos/Casa');
    expect(juntarCaminho('/home/ana/Projetos', '/Casa')).toBe('/home/ana/Projetos/Casa');
    expect(juntarCaminho('C:\\Projetos', 'Casa')).toBe('C:\\Projetos\\Casa');
    expect(juntarCaminho('C:\\Projetos\\', 'Casa')).toBe('C:\\Projetos\\Casa');
    expect(juntarCaminho('', 'Casa')).toBe('Casa');
  });
});

describe('pastaDeRendersDoProjeto', () => {
  it('devolve <raiz>/<pasta>/Renders, inclusive com espaços e acentos', () => {
    expect(SUBPASTA_RENDERS).toBe('Renders');
    expect(pastaDeRendersDoProjeto({ raiz: '/home/ana/Projetos', pasta: 'Casa da Praça' })).toBe(
      '/home/ana/Projetos/Casa da Praça/Renders',
    );
    expect(pastaDeRendersDoProjeto({ raiz: 'C:\\Projetos', pasta: 'Casa' })).toBe('C:\\Projetos\\Casa\\Renders');
  });

  it('projeto não salvo, raiz vazia ou pasta inválida devolvem null', () => {
    expect(pastaDeRendersDoProjeto(null)).toBeNull();
    expect(pastaDeRendersDoProjeto({ raiz: '', pasta: 'Casa' })).toBeNull();
    expect(pastaDeRendersDoProjeto({ raiz: '/home/ana', pasta: '../Casa' })).toBeNull();
    expect(pastaDeRendersDoProjeto({ raiz: '/home/ana', pasta: 'a/b' })).toBeNull();
    expect(pastaDeRendersDoProjeto({ raiz: '/home/ana', pasta: '' })).toBeNull();
  });
});

describe('pastaDeCapturas (projeto ou fallback)', () => {
  it('usa a pasta do projeto quando existe e cai em Documentos/Hestia/Renderizacoes quando não', () => {
    const fallback = '/home/ana/Documentos/Hestia/Renderizacoes';
    expect(pastaDeCapturas({ raiz: '/home/ana/Projetos', pasta: 'Casa' }, fallback)).toBe('/home/ana/Projetos/Casa/Renders');
    expect(pastaDeCapturas(null, fallback)).toBe(fallback);
    expect(pastaDeCapturas({ raiz: '', pasta: 'Casa' }, fallback)).toBe(fallback);
    expect(pastaDeCapturas(null, null)).toBeNull();
    expect(pastaDeCapturas(null, '   ')).toBeNull();
  });
});

describe('pastaInicialSalvar', () => {
  it('lembra a última pasta e só usa a do projeto quando não há lembrança', () => {
    expect(pastaInicialSalvar('/home/ana/Imagens', '/home/ana/Projetos/Casa/Renders')).toBe('/home/ana/Imagens');
    expect(pastaInicialSalvar('  /home/ana/Imagens  ', null)).toBe('/home/ana/Imagens');
    expect(pastaInicialSalvar(null, '/home/ana/Projetos/Casa/Renders')).toBe('/home/ana/Projetos/Casa/Renders');
    expect(pastaInicialSalvar('', '/home/ana/Projetos/Casa/Renders')).toBe('/home/ana/Projetos/Casa/Renders');
    expect(pastaInicialSalvar(undefined, null)).toBeNull();
  });
});
