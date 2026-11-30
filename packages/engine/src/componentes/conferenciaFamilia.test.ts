import {
  ajustarPecaCaixaria,
  ativarFrentesPorArea,
  criarFamiliaCaixaria,
  definirTamponamentosCaixaria,
  definirFrente,
  dividirVaoEmIguais,
  gradeDaCaixaria,
  preencherVao,
  sincronizarCaixaria,
  type Familia,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { conferirFamilia, type ResultadoConferencia } from './conferenciaFamilia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Conferência automática (E6): cada problema do móvel vira um achado clicável, com a peça/parte certa.
 * Medidas literais em mm. A geometria normal de uma caixa não pode acusar nada (sem falso positivo).
 */

function conferir(f: Familia): ResultadoConferencia {
  // Sem o preset de tipo (P800 fixaria L=800): a conferência usa os padrões dos parâmetros, como o móvel editado.
  const r = resolverFamilia(f, { tipoId: 'sem_tipo' });
  return conferirFamilia({ familia: f, pecas: r.pecas, env: r.env, errosResolucao: r.erros });
}

const tipos = (r: ResultadoConferencia): string[] => r.achados.map((a) => a.tipo);

describe('conferência: móvel bem montado não acusa nada', () => {
  it('caixaria 800 × 720 × 560 e estante com prateleiras', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(conferir(f).achados).toEqual([]);
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 4)).toBeNull();
    expect(conferir(f).achados).toEqual([]);
  });

  it('duas portas de giro com tamponamento sem avanço não batem', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 2)).toBeNull();
    const vao = f.caixaria!.raiz.filhos![0]!.id;
    expect(preencherVao(f, vao, { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', dobradicaLado: 'esquerda' })).toBeNull();
    const outro = f.caixaria!.raiz.filhos![1]!.id;
    expect(preencherVao(f, outro, { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', dobradicaLado: 'direita' })).toBeNull();
    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: true, espessura: 18 })).toBeNull();
    expect(tipos(conferir(f))).not.toContain('porta_bate');
  });
});

describe('conferência: geometria e medidas', () => {
  it('peça arrastada para fora do móvel aparece como fora do contorno, com a peça', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const prateleira = f.pecas.find((p) => p.papel === 'prateleira')!;
    const r = conferir(f);
    expect(r.achados).toEqual([]);
    // Empurra a face esquerda 200 mm para fora e mantém a direita: a peça passa a sair do contorno.
    expect(ajustarPecaCaixaria(f, prateleira.id, 0, 'min', -200, 764)).toBeNull();
    const depois = conferir(f);
    const fora = depois.achados.find((a) => a.tipo === 'fora_do_contorno' && a.pecaId === prateleira.id);
    expect(fora).toBeDefined();
    expect(fora!.pecas[0]).toContain(prateleira.id);
    expect(fora!.indices.length).toBeGreaterThan(0);
    expect(fora!.mm).toBeGreaterThan(100);
  });

  it('largura de gaveta fora de 264..1200 mm vira aviso de medida', () => {
    const f = criarFamiliaCaixaria({ L: 220, A: 500, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' })).toBeNull();
    const r = conferir(f);
    const medida = r.achados.find((a) => a.tipo === 'gaveta_medida');
    expect(medida).toBeDefined();
    expect(medida!.mm).toBeLessThan(264);
    expect(medida!.pecaId).toContain('cx_gav_frente');
  });

  it('gaveta sem altura de caixa aparece como sem espaço', () => {
    const f = criarFamiliaCaixaria({ L: 600, A: 400, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 6)).toBeNull();
    const vao = f.caixaria!.raiz.filhos![0]!.id;
    expect(preencherVao(f, vao, { tipo: 'gavetas', quantidade: 4, montagem: 'sobreposta' })).toBeNull();
    const r = conferir(f);
    const semEspaco = r.achados.find((a) => a.tipo === 'gaveta_sem_espaco');
    expect(semEspaco).toBeDefined();
    expect(semEspaco!.pecaId).toContain('cx_gav_frente');
    expect(semEspaco!.mm).toBeLessThan(40);
  });

  it('caixa com dimensão ≤ 0 vira sem espaço, não medida inválida genérica', () => {
    const f = criarFamiliaCaixaria({ L: 600, A: 400, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 8)).toBeNull();
    const vao = f.caixaria!.raiz.filhos![0]!.id;
    expect(preencherVao(f, vao, { tipo: 'gavetas', quantidade: 4, montagem: 'sobreposta' })).toBeNull();
    const r = conferir(f);
    const semEspaco = r.achados.filter((a) => a.tipo === 'gaveta_sem_espaco');
    expect(semEspaco.length).toBeGreaterThan(0);
    expect(semEspaco[0]!.pecaId).toContain('cx_gav_frente');
    expect(r.achados.some((a) => a.tipo === 'medida_invalida' && a.detalhe?.includes('cx_gav_latE'))).toBe(false);
  });
});

describe('conferência: porta × gaveta e giro', () => {
  it('caixa de gaveta atravessando uma prateleira vira gaveta_colide', () => {
    const f = criarFamiliaCaixaria({ L: 600, A: 400, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const fundo = f.caixaria!.raiz.filhos![0]!.id;
    expect(preencherVao(f, fundo, { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' })).toBeNull();
    const prateleira = f.pecas.find((p) => p.papel === 'prateleira')!;
    expect(ajustarPecaCaixaria(f, prateleira.id, 2, 'min', -100, 18)).toBeNull();
    const r = conferir(f);
    const colide = r.achados.find((a) => a.tipo === 'gaveta_colide');
    expect(colide).toBeDefined();
    expect(colide!.pecas.some((id) => /^cx_gav_(latE|latD|tras|fundo)_/.test(id))).toBe(true);
    expect(colide!.pecas).toContain(prateleira.id);
  });

  it('porta da fachada sobre a gaveta do espaço vira porta_cobre_gaveta (sem repetir atravessa)', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    const vao = f.caixaria!.raiz.filhos![0]!.id;
    expect(preencherVao(f, vao, { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    expect(ativarFrentesPorArea(f.caixaria!, { L: 800, A: 720, esp: 18 })).toBeNull();
    const grade = gradeDaCaixaria(f.caixaria!, 800, 720, 560, 18);
    const frente = f.caixaria!.frentes!.frentes.find((x) => x.id === `folha-${vao}`)!;
    expect(definirFrente(f.caixaria!, { ...frente, tipo: 'porta', folhas: 1, abre: 'esquerda' }, grade.xs.length - 1, grade.zs.length - 1)).toBeNull();
    sincronizarCaixaria(f);

    const r = conferir(f);
    const cobrindo = r.achados.filter((a) => a.tipo === 'porta_cobre_gaveta');
    expect(cobrindo.length).toBe(2);
    expect(cobrindo.every((a) => a.pecaId?.startsWith('cx_frente_'))).toBe(true);
    expect(r.contagem.atravessa).toBe(0);
  });

  it('porta sobreposta e porta embutida no mesmo espaço batem ao abrir', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'giro_1', montagem: 'sobreposta', dobradicaLado: 'esquerda' })).toBeNull();
    expect(ativarFrentesPorArea(f.caixaria!, { L: 800, A: 720, esp: 18 })).toBeNull();
    const grade = gradeDaCaixaria(f.caixaria!, 800, 720, 560, 18);
    const frente = f.caixaria!.frentes!.frentes.find((x) => x.id === 'folha-raiz')!;
    expect(definirFrente(f.caixaria!, { ...frente, tipo: 'porta', folhas: 1, abre: 'esquerda', sobreposicao: 'embutida' }, grade.xs.length - 1, grade.zs.length - 1)).toBeNull();
    sincronizarCaixaria(f);

    const r = conferir(f);
    const bate = r.achados.find((a) => a.tipo === 'porta_bate');
    expect(bate).toBeDefined();
    expect(bate!.pecas.some((id) => id.startsWith('cx_porta_'))).toBe(true);
    expect(bate!.pecas.some((id) => id.startsWith('cx_frente_'))).toBe(true);
    expect(bate!.mm).toBeGreaterThan(0);
  });
});

describe('conferência: medidas inválidas', () => {
  it('parâmetro fora da faixa entra como medida inválida com o lugar do problema', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    f.parametros.find((p) => p.id === 'L')!.padrao = 5000;
    const r = conferir(f);
    const invalida = r.achados.find((a) => a.tipo === 'medida_invalida');
    expect(invalida).toBeDefined();
    expect(invalida!.detalhe).toContain('parametro:L');
    expect(invalida!.gravidade).toBe('erro');
  });
});
