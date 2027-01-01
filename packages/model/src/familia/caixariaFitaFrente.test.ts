import { describe, expect, it } from 'vitest';
import { createEmptyProject, migrateProject } from '../index.ts';
import { compilarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, definirTamponamentosCaixaria, definirTampoCaixaria } from './caixariaEstrutura.ts';
import { criarFamiliaCaixaria, dividirVaoEmIguais, preencherVao } from './caixaria.ts';
import { modelosDePartida } from './modelosPartida.ts';
import type { Familia, FitaPeca, Peca } from './tipos.ts';

/** Borda da frente do móvel (y = 0) no plano da chapa, por eixo. A caixa da gaveta leva a fita em cima. */
const FRENTE = { x: ['o'], z: ['s'] } as const;
const lados = (p: Peca): string[] => Object.keys(p.fita ?? {}).sort();
const daGaveta = (p: Peca): boolean => p.id.startsWith('cx_gav_') || /gaveta/i.test(p.nome);

function conferir(f: Familia): number {
  let conferidas = 0;
  for (const p of f.pecas) {
    if (p.fita === undefined || p.eixo === 'y') continue;
    expect(lados(p), `${f.nome}: ${p.nome}`).toEqual(daGaveta(p) ? ['n'] : [...FRENTE[p.eixo]]);
    conferidas += 1;
  }
  return conferidas;
}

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
  it('fica na frente em todos os modelos de partida', () => {
    for (const f of modelosDePartida()) expect(conferir(f), f.nome).toBeGreaterThan(2);
  });

  it('fica na frente nos tamponamentos, no tampo, no ripado e na sapateira', () => {
    const f = criarFamiliaCaixaria({ L: 1200, A: 900, P: 500 });
    expect(definirTamponamentosCaixaria(f, { esquerda: true, direita: true, topo: true, base: true, espessura: 18 })).toBeNull();
    expect(definirTampoCaixaria(f, { espessura: 25, avancoFrente: 20, avancoFundo: 0, avancoEsq: 0, avancoDir: 0 })).toBeNull();
    expect(dividirVaoEmIguais(f, 'raiz', 'x', 3)).toBeNull();
    const [a, b, c] = f.caixaria!.raiz.filhos!;
    expect(preencherVao(f, a!.id, { tipo: 'ripado', direcao: 'vertical', larguraRipa: 20, espacamento: 10 })).toBeNull();
    expect(preencherVao(f, b!.id, { tipo: 'ripado', direcao: 'horizontal', larguraRipa: 20, espacamento: 10 })).toBeNull();
    expect(preencherVao(f, c!.id, { tipo: 'sapateira', quantidade: 3 })).toBeNull();
    for (const id of ['cx_tamp_esq', 'cx_tamp_dir', 'cx_tamp_topo', 'cx_tamp_base', 'cx_tampo']) {
      expect(f.pecas.some((p) => p.id === id), id).toBe(true);
    }
    expect(f.pecas.filter((p) => /^cx_(ripado|sapateira)_/.test(p.id))).toHaveLength(3);
    expect(conferir(f)).toBe(14);
  });

  it('a travessa da frente tem fita na borda que aparece, e o rodapé não tem fita', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(alterarEstruturaCaixaria(f, { estrutura: 'sem_topo', rodape: { tipo: 'recuado', altura: 100, recuo: 50 } })).toBeNull();
    const de = (id: string): Peca => f.pecas.find((p) => p.id === id)!;
    expect(de('cx_trF').fita).toEqual({ s: 'fita_pvc' });
    expect(de('cx_trT').fita).toBeUndefined();
    expect(de('cx_rodape').papel).toBe('rodape');
    expect(de('cx_rodape').fita).toBeUndefined();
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
    expect(de('cx_latE')).toEqual({ o: 'fita_pvc' });
    expect(de('cx_trF')).toEqual({ s: 'fita_pvc' });
    expect(de('cx_rodape')).toBeUndefined();
    expect(de('cx_base')).toEqual(aMao);
    expect(compilarCaixaria(f).pecas.find((p) => p.id === 'cx_base')?.fita).toEqual(aMao);
  });
});
