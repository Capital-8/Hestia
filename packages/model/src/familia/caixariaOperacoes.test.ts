import { describe, expect, it } from 'vitest';
import { criarFamiliaCaixaria, dividirVao } from './caixaria.ts';
import { definirTamponamentosCaixaria, preencherVao } from './caixariaEstrutura.ts';
import { copiarConteudoEspaco, espelharCaixariaEmX, repetirModuloAninhado } from './caixariaOperacoes.ts';
import { desenharPortaNaFachada } from './fachada.ts';
import { definirMedidaFinal } from './medidasFinais.ts';
import { FAMILIA_ARMARIO } from './exemplos.ts';

describe('espelharCaixariaEmX (E7)', () => {
  it('inverte divisórias em X, dobradiça da porta, tamponamentos e regiões da fachada', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 720, P: 560 });
    expect(dividirVao(f, 'raiz', 'x', 'fixo_inicio', 300)).toBeNull();
    const [esq] = f.caixaria!.raiz.filhos!;
    expect(preencherVao(f, esq!.id, { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', dobradicaLado: 'esquerda' })).toBeNull();
    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: false })).toBeNull();

    expect(espelharCaixariaEmX(f)).toBeNull();
    expect(f.caixaria!.raiz.divisao!.itens[0]).toMatchObject({ modo: 'fixo_fim', valor: 300 });
    const [, novaDir] = f.caixaria!.raiz.filhos!;
    expect(novaDir!.preenchimento).toMatchObject({ tipo: 'porta', dobradicaLado: 'direita' });
    expect(f.caixaria!.tamponamentos).toMatchObject({ esquerda: false, direita: true });
  });

  it('inverte também os cortes e áreas de fachada horizontalmente', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(definirMedidaFinal(f, 'L', 800)).toBeNull();
    expect(desenharPortaNaFachada(f.caixaria!, { x0: 0, x1: 300, z0: 0, z1: 720 }, { folhas: 1, abre: 'esquerda' }, { L: 800, A: 720, esp: 18 }).erro).toBeNull();
    expect(espelharCaixariaEmX(f)).toBeNull();
    const fr = f.caixaria!.frentes!.frentes[0]!;
    expect(fr.abre).toBe('direita');
    expect(fr.area.c0).toBeGreaterThan(0);
  });
});

describe('copiarConteudoEspaco e repetirModuloAninhado (E7)', () => {
  it('copia prateleiras e preenchimento para outro espaço com ids novos e independentes', () => {
    const f = criarFamiliaCaixaria({ L: 1000, A: 720, P: 560 });
    expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
    const [esq, dir] = f.caixaria!.raiz.filhos!;
    expect(dividirVao(f, esq!.id, 'z', 'proporcional', 0.5)).toBeNull();
    expect(preencherVao(f, esq!.filhos![0]!.id, { tipo: 'cabideiro' })).toBeNull();

    expect(copiarConteudoEspaco(f, esq!.id, dir!.id)).toBeNull();
    const dirAtual = f.caixaria!.raiz.filhos![1]!;
    expect(dirAtual.divisao?.eixo).toBe('z');
    expect(dirAtual.filhos![0]!.id).not.toBe(esq!.filhos![0]!.id);
    expect(dirAtual.filhos![0]!.preenchimento).toEqual({ tipo: 'cabideiro' });
    expect(copiarConteudoEspaco(f, 'raiz', dir!.id)).toBe('o destino não pode estar dentro da origem');
  });

  it('repete módulo aninhado em X mantendo ids únicos', () => {
    const base = structuredClone(FAMILIA_ARMARIO);
    base.aninhados = [{ id: 'm1', nome: 'Modulo', familiaId: 'outro', origem: ['0', '0', '0'], valores: {} }];
    expect(repetirModuloAninhado(base, 'm1', 2, 600)).toBeNull();
    expect(base.aninhados).toHaveLength(3);
    expect(base.aninhados![1]!.origem[0]).toContain('+ 600');
    expect(base.aninhados![2]!.origem[0]).toContain('+ 1200');
    expect(new Set(base.aninhados!.map((a) => a.id)).size).toBe(3);
  });
});
