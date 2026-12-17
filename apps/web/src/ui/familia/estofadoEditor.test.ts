import { FAMILIA_ARMARIO, problemaDaMalha, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  PRESETS_ESTOFADO,
  criarEstofadoNoEditor,
  materialPadraoDaFamilia,
  normalizarDivisoes,
  opcoesDeEstofado,
  PARAMETROS_ESTOFADO_PADRAO,
} from './familiaEstofado.ts';
import { selecionarCorpo, useCorpoSel } from './familiaCorpo.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

const familia = (): Familia => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

beforeEach(() => {
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
});

describe('gerador de estofado: criação num passo de desfazer', () => {
  it('cria a almofada de assento como malha editável comum, com papel estofado, material e medidas', () => {
    const p = PRESETS_ESTOFADO.find((x) => x.id === 'assento')!.parametros;
    expect(criarEstofadoNoEditor(p, 'Almofada de assento', 'comp_tecido_linho')).toBeNull();
    const id = useCorpoSel.getState().id!;
    expect(id).toBe('corpo_1');
    const corpo = useFamilia.getState().familia().corpos!.find((c) => c.id === id)!;
    expect(corpo.papel).toBe('estofado');
    expect(corpo.material).toBe('comp_tecido_linho');
    expect(corpo.estofado).toBeUndefined();
    expect(corpo.forma.tipo).toBe('malhaEditavel');
    if (corpo.forma.tipo === 'malhaEditavel') {
      expect(corpo.forma.largura).toBe('500');
      expect(corpo.forma.profundidade).toBe('500');
      expect(corpo.forma.altura).toBe('180');
      expect(problemaDaMalha({ vertices: corpo.forma.vertices, faces: corpo.forma.faces, ...(corpo.forma.vincos !== undefined ? { vincos: corpo.forma.vincos } : {}) })).toBeNull();
      // 12 divisões: 2×12² faces de topo/base + 4×12 laterais
      expect(corpo.forma.faces).toHaveLength(2 * 12 * 12 + 4 * 12);
    }
    expect(resolucaoCorrente().erros).toEqual([]);
    expect(resolucaoCorrente().corpos?.some((c) => c.id === id && c.forma.tipo === 'malha')).toBe(true);
  });

  it('é UM passo de desfazer: desfazer remove o corpo; refazer traz de volta', () => {
    expect(criarEstofadoNoEditor(PARAMETROS_ESTOFADO_PADRAO, 'Assento', 'comp_tecido_linho')).toBeNull();
    const historico = useFamilia.getState().historico;
    expect(historico.rotuloDesfazer).toBe('Estofado');
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(1);
    expect(useFamilia.getState().desfazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(0);
    expect(useFamilia.getState().refazer()).toBe(true);
    expect(useFamilia.getState().familia().corpos ?? []).toHaveLength(1);
  });

  it('travesseiro infla topo e base e pufe usa o contorno circular', () => {
    const travesseiro = PRESETS_ESTOFADO.find((x) => x.id === 'travesseiro')!.parametros;
    expect(criarEstofadoNoEditor(travesseiro, 'Travesseiro', 'comp_tecido_algodao')).toBeNull();
    const pufe = PRESETS_ESTOFADO.find((x) => x.id === 'pufe')!.parametros;
    expect(criarEstofadoNoEditor(pufe, 'Pufe', 'comp_tecido_chenille')).toBeNull();
    const corpos = useFamilia.getState().familia().corpos ?? [];
    expect(corpos).toHaveLength(2);
    expect(corpos[0]!.forma.tipo === 'malhaEditavel' && corpos[0]!.forma.altura).toBe('280');
    expect(corpos[1]!.forma.tipo === 'malhaEditavel' && corpos[1]!.forma.altura).toBe('360');
    expect(resolucaoCorrente().erros).toEqual([]);
  });

  it('converte mm para metros e normaliza as divisões pares', () => {
    const o = opcoesDeEstofado({ ...PARAMETROS_ESTOFADO_PADRAO, larguraMm: 500, profundidadeMm: 400, espessuraBordaMm: 100, pressaoMm: 25, divisoes: 5 });
    expect(o.larguraM).toBe(0.5);
    expect(o.profundidadeM).toBe(0.4);
    expect(o.espessuraBordaM).toBe(0.1);
    expect(o.pressaoM).toBe(0.025);
    expect(o.divisoes).toBe(6);
    expect(normalizarDivisoes(1)).toBe(4);
    expect(normalizarDivisoes(99)).toBe(44);
    expect(normalizarDivisoes(13)).toBe(14);
    expect(normalizarDivisoes(15)).toBe(16);
  });

  it('material padrão segue a biblioteca de móveis e a de instalações', () => {
    expect(materialPadraoDaFamilia('marcenaria')).toBe('comp_tecido_linho');
    expect(materialPadraoDaFamilia('mobiliario')).toBe('comp_tecido_linho');
    expect(materialPadraoDaFamilia('tubulacao')).toBe('mat_estofado');
  });
});
