import { describe, expect, it } from 'vitest';
import { createEmptyProject, migrateProject } from '../index.ts';
import { definirFitaDaPeca } from './caixariaAcabamento.ts';
import { compilarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, definirTamponamentosCaixaria, definirTampoCaixaria } from './caixariaEstrutura.ts';
import { criarFamiliaCaixaria, dividirVaoEmIguais, preencherVao } from './caixaria.ts';
import { modelosDePartida } from './modelosPartida.ts';
import type { Familia, Peca } from './tipos.ts';

type FitaPeca = NonNullable<Peca['fita']>;

const lados = (f: Familia, id: string): string => {
  const p = f.pecas.find((x) => x.id === id);
  expect(p, id).toBeDefined();
  return Object.keys(p!.fita ?? {}).sort().join('');
};
const novo = (patch: Parameters<typeof alterarEstruturaCaixaria>[1] = {}): Familia => {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(alterarEstruturaCaixaria(f, patch)).toBeNull();
  return f;
};
const TAMPO = { espessura: 25, avancoFrente: 20, avancoFundo: 0, avancoEsq: 0, avancoDir: 0 };
const RODAPE = { tipo: 'recuado', altura: 100, recuo: 50 } as const;

/** O mesmo móvel como era gravado antes: fita em `n` nas peças da frente. */
function salvoAntes(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(alterarEstruturaCaixaria(f, { estrutura: 'sem_topo', rodape: { tipo: 'recuado', altura: 100, recuo: 50 } })).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
  for (const p of f.pecas) {
    if (p.id === 'cx_trF') delete p.fita;
    else if (p.fita !== undefined || p.id === 'cx_rodape') p.fita = { n: 'fita_pvc' };
  }
  return f;
}

describe('fita dos móveis feitos no criador', () => {
  it('a frente tem fita em todos os modelos de partida', () => {
    const FRENTE = { x: 'o', z: 's' } as const;
    for (const f of modelosDePartida()) {
      const pecas = f.pecas.filter((p) => p.eixo !== 'y' && p.fita !== undefined && !/gaveta/i.test(p.nome));
      expect(pecas.length, f.nome).toBeGreaterThan(2);
      for (const p of pecas) expect(p.fita?.[FRENTE[p.eixo as 'x' | 'z']], `${f.nome}: ${p.nome}`).toBe('fita_pvc');
    }
  });

  it('base e topo de ponta a ponta têm fita nas pontas, menos na que o acabamento lateral cobre', () => {
    const f = novo({ rodape: RODAPE });
    expect([lados(f, 'cx_base'), lados(f, 'cx_topo'), lados(f, 'cx_latE'), lados(f, 'cx_rodape')]).toEqual(['los', 'los', 'o', 'lo']);
    expect(definirTamponamentosCaixaria(f, { esquerda: true, espessura: 18 })).toBeNull();
    expect([lados(f, 'cx_base'), lados(f, 'cx_topo'), lados(f, 'cx_tamp_esq')]).toEqual(['ls', 'ls', 'no']);
    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: true, topo: true, base: true, espessura: 18 })).toBeNull();
    expect([lados(f, 'cx_base'), lados(f, 'cx_tamp_esq'), lados(f, 'cx_tamp_topo'), lados(f, 'cx_tamp_base')]).toEqual(['s', 'o', 'los', 'los']);
  });

  it('o alto das laterais tem fita só quando aparece', () => {
    for (const estrutura of ['laterais_passantes', 'sem_topo', 'aberta'] as const) {
      const f = novo({ estrutura });
      expect(lados(f, 'cx_latE'), estrutura).toBe('no');
      expect(definirTampoCaixaria(f, TAMPO)).toBeNull();
      expect(lados(f, 'cx_latE'), estrutura).toBe('o');
      expect(lados(f, 'cx_tampo')).toBe('los');
    }
    const semTopo = novo({ estrutura: 'sem_topo', rodape: RODAPE });
    expect([lados(semTopo, 'cx_trF'), lados(semTopo, 'cx_trT')]).toEqual(['s', '']);
    expect(lados(novo({ estrutura: 'laterais_passantes' }), 'cx_base')).toBe('s');
  });

  it('no móvel aberto em cima, fundo grosso, divisória e ripas em pé têm fita em cima', () => {
    const f = novo({ estrutura: 'aberta', fundo: { tipo: 'espesso', espessura: 18, recuo: 0 } });
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 3)).toBeNull();
    const [a, b, c] = f.caixaria!.raiz.filhos!;
    expect(preencherVao(f, a!.id, { tipo: 'ripado', direcao: 'vertical', larguraRipa: 20, espacamento: 10 })).toBeNull();
    expect(preencherVao(f, b!.id, { tipo: 'ripado', direcao: 'horizontal', larguraRipa: 20, espacamento: 10 })).toBeNull();
    expect(preencherVao(f, c!.id, { tipo: 'sapateira', quantidade: 3 })).toBeNull();
    const ids = ['cx_fundo', f.pecas.find((p) => p.papel === 'divisoria')!.id, `cx_ripado_${a!.id}`, `cx_ripado_${b!.id}`, `cx_sapateira_${c!.id}`];
    expect(ids.map((id) => lados(f, id))).toEqual(['n', 'no', 'no', 's', 's']);
    expect(definirTampoCaixaria(f, TAMPO)).toBeNull();
    expect(ids.map((id) => lados(f, id))).toEqual(['', 'o', 'o', 's', 's']);
  });

  it('a gaveta tem fita em cima na traseira, e a interna também na ponta da frente das laterais', () => {
    const f = novo();
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    expect([lados(f, 'cx_gav_latE_raiz'), lados(f, 'cx_gav_tras_raiz')]).toEqual(['n', 'n']);
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 2, montagem: 'embutida', interna: { recuo: 50 } })).toBeNull();
    expect([lados(f, 'cx_gav_latE_raiz_1'), lados(f, 'cx_gav_tras_raiz_1'), lados(f, 'cx_gav_fint_raiz_1')]).toEqual(['no', 'n', 'n']);
  });

  it('a sapata tem fita só nas pontas que aparecem', () => {
    const base = { tipo: 'sapata', altura: 100, recuo: 30 } as const;
    expect(lados(novo({ rodape: base }), 'cx_sapata')).toBe('lo');
    expect(lados(novo({ rodape: { ...base, sapataSentido: 'profundidade' } }), 'cx_sapata')).toBe('o');
    const f = novo({ rodape: { ...base, sapataLados: ['frente', 'esquerda'] } });
    expect([lados(f, 'cx_sapata_frente'), lados(f, 'cx_sapata_esq')]).toEqual(['lo', '']);
  });

  it('a fita tirada de uma ponta no painel da peça continua fora depois de editar o móvel', () => {
    const f = novo();
    expect(definirFitaDaPeca(f, 'cx_base', 'o', undefined)).toBeNull();
    expect(definirFitaDaPeca(f, 'cx_topo', 'o', undefined)).toBeNull();
    expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
    expect([lados(f, 'cx_base'), lados(f, 'cx_topo')]).toEqual(['ls', 'ls']);
  });

  it('móvel salvo não muda ao abrir o projeto', () => {
    const f = salvoAntes();
    const projeto = { ...createEmptyProject(), componentFamilies: { [f.id]: f } };
    const aberto = migrateProject(JSON.parse(JSON.stringify(projeto)));
    expect(aberto.componentFamilies?.[f.id]).toEqual(JSON.parse(JSON.stringify(f)));
  });

  it('móvel salvo passa a ter a fita na frente quando é editado, e a escolha feita à mão fica', () => {
    const f = salvoAntes();
    const aMao: FitaPeca = { l: 'fita_pvc_1' };
    f.caixaria!.acabamentos = { cx_base: { fita: aMao } };
    expect(dividirVaoEmIguais(f, f.caixaria!.raiz.filhos![0]!.id, 'x', 2)).toBeNull();
    const de = (id: string): FitaPeca | undefined => f.pecas.find((p) => p.id === id)?.fita;
    expect(de('cx_latE')).toEqual({ n: 'fita_pvc', o: 'fita_pvc' });
    expect(de('cx_trF')).toEqual({ s: 'fita_pvc' });
    expect(de('cx_rodape')).toEqual({ l: 'fita_pvc', o: 'fita_pvc' });
    expect(de('cx_base')).toEqual(aMao);
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_base')?.fita).toEqual(aMao);
  });
});
