import { describe, expect, it, vi } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { ajustarLampadaAoSoquete, soqueteMaisProximo } from './encaixeSoquete.ts';
import { CONFIG_ELETRODUTO } from './eletrodutoTool.ts';
import { ligacoesAbertas } from './tuboApoio.ts';

const espiao = vi.hoisted(() => ({ resolucoes: 0 }));
vi.mock('@hestia/engine', async (orig) => {
  const m = await orig<typeof import('@hestia/engine')>();
  return {
    ...m,
    resolverComponente: (...a: Parameters<typeof m.resolverComponente>) => {
      espiao.resolucoes += 1;
      return m.resolverComponente(...a);
    },
  };
});

const CAIXA = 'fam_eletrica_caixa_4x4';
const LAMPADA = 'fam_lampada';
const FAM_SOQUETE = 'fam_soquete_revisao031';

function componente(id: string, familyId: string, tipoId: string | null, x: number, y: number, z: number, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId, typeId: tipoId, levelId: 'lv_0', order: 1,
    x, y, z, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function familiaComSoqueteLocal(): Familia {
  const base = structuredClone(familiaDaBiblioteca('fam_luminaria_plafon_redondo')!);
  base.id = FAM_SOQUETE;
  base.ligacoes = [
    {
      id: 'soquete', nome: 'Soquete', dominio: 'eletrica_forca', secao: 'redonda',
      posicao: ['0', '0', '0'], direcao: ['0', '0', '-1'], diametro: '20', fluxo: 'ambos',
    },
    // Luminária de verdade: além do soquete tem o ponto de força (só a lâmpada avulsa tem apenas o soquete).
    {
      id: 'forca', nome: 'Ponto de força', dominio: 'eletrica_forca', secao: 'redonda',
      posicao: ['0', '0', '100'], direcao: ['0', '0', '1'], diametro: '20', fluxo: 'entrada',
    },
  ];
  return base;
}

function projetoDeSoquetes(): { p: Project; lum: Familia; lamp: Familia; tipoLum: string | null } {
  const p = createEmptyProject('encaixe-soquete-031');
  const lum = familiaComSoqueteLocal();
  const lamp = structuredClone(familiaDaBiblioteca(LAMPADA)!);
  p.componentFamilies = { [lum.id]: lum, [lamp.id]: lamp };
  return { p, lum, lamp, tipoLum: lum.tipoPadrao ?? lum.tipos[0]?.id ?? null };
}

describe('revisão 031: encaixe de lâmpada no soquete considera Z e não guarda cache velho do projeto', () => {
  it('não encaixa lâmpada/abajur em soquete de altura diferente', () => {
    const { p, lamp } = projetoDeSoquetes();
    p.elements.lum = componente('lum', FAM_SOQUETE, null, 2, 2, 2.5);
    const lampada = componente('lamp', LAMPADA, null, 2, 2, 0.75);
    const solta = ajustarLampadaAoSoquete(p, lamp, lampada, { levelId: 'lv_0' });
    expect(solta).toBe(lampada);
    const alta = { ...lampada, z: 2.45 };
    const encaixada = ajustarLampadaAoSoquete(p, lamp, alta, { levelId: 'lv_0' });
    expect(encaixada.x).toBe(2);
    expect(encaixada.y).toBe(2);
    expect(encaixada.z).toBe(2.5);
  });

  it('vê posição trocada e luminária adicionada no mesmo objeto Project', () => {
    const { p, lamp } = projetoDeSoquetes();
    p.elements.lum = componente('lum', FAM_SOQUETE, null, 2, 2, 2.5);
    const lampada = componente('lamp', LAMPADA, null, 2, 2, 2.5);
    expect(ajustarLampadaAoSoquete(p, lamp, lampada, { levelId: 'lv_0' })).toMatchObject({ x: 2, y: 2, z: 2.5 });

    // Mesmo objeto Project: troca o componente do soquete por outro na mesma posição/id, deslocado em X.
    p.elements.lum = { ...(p.elements.lum as Component), x: 5 };
    const noNovo = ajustarLampadaAoSoquete(p, lamp, { ...lampada, x: 5, y: 2 }, { levelId: 'lv_0' });
    expect(noNovo).toMatchObject({ x: 5, y: 2, z: 2.5 });

    // Mesmo objeto Project: adiciona outra luminária com soquete.
    p.elements.lum2 = componente('lum2', FAM_SOQUETE, null, 10, 2, 2.5);
    const noAdicionado = ajustarLampadaAoSoquete(p, lamp, { ...lampada, x: 10, y: 2 }, { levelId: 'lv_0' });
    expect(noAdicionado).toMatchObject({ x: 10, y: 2, z: 2.5 });
  });

  it('em cenário grande, mover a prévia reusa as portas cacheadas sem resolver as luminárias de novo', () => {
    const { p, lamp } = projetoDeSoquetes();
    const TOTAL = 200;
    for (let i = 0; i < TOTAL; i++) {
      p.elements[`lum${i}`] = componente(`lum${i}`, FAM_SOQUETE, null, (i % 20) * 2 + 1, Math.floor(i / 20) * 2 + 1, 2.5);
    }
    espiao.resolucoes = 0;
    const lampada = componente('lamp', LAMPADA, null, 1, 1, 2.5);
    const primeira = ajustarLampadaAoSoquete(p, lamp, lampada, { levelId: 'lv_0' });
    expect(primeira).toMatchObject({ x: 1, y: 1, z: 2.5 });
    // O filtro pelo alcance local resolve só as luminárias perto do cursor, não as 200.
    expect(espiao.resolucoes).toBeLessThan(TOTAL / 4);

    const varrer = (): void => {
      for (let k = 0; k < 60; k++) {
        const x = (k % 20) * 2 + 1;
        const y = Math.floor(k / 20) * 2 + 1;
        const r = soqueteMaisProximo(p, 'lv_0', { x, y, z: 2.5 }, 0.4, { id: 'lamp', familyId: LAMPADA });
        expect(r).not.toBeNull();
        expect(r![0]).toBeCloseTo(x, 6);
        expect(r![1]).toBeCloseTo(y, 6);
      }
    };
    // Primeira varredura: cada luminária é resolvida no máximo uma vez (cache por componente).
    espiao.resolucoes = 0;
    varrer();
    expect(espiao.resolucoes).toBeLessThanOrEqual(TOTAL);
    // Segunda varredura sobre as mesmas posições: tudo vem do cache, nenhuma resolução nova.
    espiao.resolucoes = 0;
    const t0 = performance.now();
    varrer();
    const ms = performance.now() - t0;
    expect(espiao.resolucoes).toBe(0);
    expect(ms).toBeLessThan(1000);
    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] encaixe de lâmpada 200 soquetes: 60 prévias ${ms.toFixed(1)} ms, 0 resoluções repetidas`);
  });
});

function projetoComCaixas(n: number): Project {
  const p = createEmptyProject('eletroduto-avisos-031');
  const base = familiaDaBiblioteca(CAIXA)!;
  p.componentFamilies = { [CAIXA]: structuredClone(base) };
  const tipo = base.tipoPadrao ?? base.tipos[0]?.id ?? null;
  for (let i = 0; i < n; i++) {
    const id = `cx${i}`;
    p.elements[id] = componente(id, CAIXA, tipo, (i % 40) * 3 + 1, Math.floor(i / 40) * 3 + 1, 0.5, {
      values: { L: 100, A: 100, P: 50 },
      order: i + 1,
    });
  }
  return p;
}

describe('revisão 031: avisos do eletroduto indexados por célula espacial', () => {
  it('aponta ponta aberta ao lado de entrada sem ligar (comportamento preservado)', () => {
    const p = projetoComCaixas(2);
    // Duas caixas na mesma posição: as pontas abertas coincidem no espaço.
    const c1 = p.elements.cx0 as Component;
    p.elements.cx1 = { ...(p.elements.cx1 as Component), x: c1.x, y: c1.y, z: c1.z };
    const avisos = CONFIG_ELETRODUTO.avisosDepois!(p, ['cx0']);
    expect(avisos.some((a) => /ponta aberta/i.test(a))).toBe(true);
  });

  it('em projeto grande consulta o índice espacial: pouquíssimas distâncias para os mesmos avisos', () => {
    const TOTAL = 800;
    const p = projetoComCaixas(TOTAL);
    const ids = Array.from({ length: TOTAL / 2 }, (_, i) => `cx${i}`);
    // Aquece o cache de ligações abertas fora do espião de distância.
    const abertas = ligacoesAbertas(p);
    expect(abertas.length).toBeGreaterThan(TOTAL);

    const spy = vi.spyOn(Math, 'hypot');
    const t0 = performance.now();
    const avisos = CONFIG_ELETRODUTO.avisosDepois!(p, ids);
    const ms = performance.now() - t0;
    const chamadas = spy.mock.calls.length;
    spy.mockRestore();

    expect(avisos.filter((a) => /ponta aberta/i.test(a))).toHaveLength(0);
    expect(chamadas).toBeLessThan(100);
    expect(ms).toBeLessThan(1000);
    // units-ok: medida de diagnóstico do teste de desempenho (ms e chamadas de distância)
    console.log(`[desempenho] avisos do eletroduto (${TOTAL} caixas, ${abertas.length} pontas abertas): ${ms.toFixed(1)} ms, ${chamadas} distâncias`);
  });
});
