import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  barramentoPadraoNoLado,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  duplicarTrilhoQuadro,
  podePosicionarBarramento,
  removerTrilhoQuadro,
  validarBarramentosQuadro,
  type BarramentoQuadro,
  type Component,
  type LigacaoInternaQuadro,
  type ModuloQuadro,
  type Project,
  type TrilhoQuadro,
} from './index.ts';

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(
  extra: Partial<Component> = {},
  values: Component['values'] = {},
  modulos?: ModuloQuadro[],
): { p: Project; c: Component } {
  const p = createEmptyProject('revisao-quadro-031');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    ...(modulos ? { modulos } : {}),
    ...(Object.keys(values).length > 0 ? { values } : {}),
    ...extra,
  };
  p.elements.qd = c;
  return { p, c };
}

const modulo = (id: string, extra: Partial<ModuloQuadro> = {}): ModuloQuadro => ({
  id, tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, ...extra,
});

const trilho = (id: string, z: number, comprimentoModulos = 8): TrilhoQuadro => ({
  id, z, recuoEsquerdo: 93, recuoDireito: 93, comprimentoModulos, tipo: 'din35', rotulo: '',
});

describe('revisão 031: remoção e duplicação de trilhos', () => {
  it('remove trilho movendo módulos e barramentos para slots livres no destino, inclusive ao subir a numeração', () => {
    const trilhos = [trilho('t1', 280, 8), trilho('t2', 130, 8)];
    const m1 = modulo('m1', { trilho: 1, slot: 0 });
    const m2 = modulo('m2', { trilho: 2, slot: 0 });
    const barra: BarramentoQuadro = {
      id: 'b1', funcao: 'neutro', terminais: 4, montagem: 'trilho', trilho: 1, slot: 4, lado: 'livre', rotulo: '',
    };
    const r = removerTrilhoQuadro(
      trilhos,
      't1',
      {
        modulos: [m1, m2],
        barramentos: [barra],
        pentes: [{ trilho: 1, inicio: 0, comprimento: 2 }, { trilho: 2, inicio: 0, comprimento: 2 }],
      },
      2,
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.trilhos.map((t) => t.id)).toEqual(['t2']);
    expect(r.modulos.map((m) => m.trilho)).toEqual([1, 1]);
    const slotsM1 = r.modulos[0]!.slot!;
    const slotsM2 = r.modulos[1]!.slot!;
    expect(slotsM2).toBe(0);
    expect(slotsM1).not.toBe(0);
    const barraMovida = r.barramentos[0]!;
    expect(barraMovida.trilho).toBe(1);
    // Módulo de 1 posição e barramento de 3 posições (4 terminais) sem sobreposição no trilho de 8 posições.
    const ocupados = new Set<number>();
    for (const m of r.modulos) {
      for (let k = 0; k < 1; k++) {
        const s = m.slot! + k;
        expect(ocupados.has(s)).toBe(false);
        ocupados.add(s);
      }
    }
    for (let k = 0; k < 3; k++) {
      const s = barraMovida.slot! + k;
      expect(ocupados.has(s)).toBe(false);
      ocupados.add(s);
    }
    expect(r.pentes).toEqual([{ trilho: 1, inicio: 0, comprimento: 2 }]);
    expect(r.aviso).toMatch(/pente/i);
    expect(r.aviso).toMatch(/1/);
  });

  it('recusa mover quando o trilho de destino não tem slots livres e recusa barramento clipado sem destino', () => {
    const trilhos = [trilho('t1', 280, 1), trilho('t2', 130, 1)];
    const r = removerTrilhoQuadro(
      trilhos,
      't1',
      { modulos: [modulo('m1', { trilho: 1, slot: 0 }), modulo('m2', { trilho: 2, slot: 0 })] },
      2,
    );
    expect(r).toMatchObject({ ok: false, codigo: 'trilho-sem-espaco' });

    const barra: BarramentoQuadro = {
      id: 'b1', funcao: 'neutro', terminais: 4, montagem: 'trilho', trilho: 1, slot: 0, lado: 'livre', rotulo: '',
    };
    const semDestino = removerTrilhoQuadro(trilhos, 't1', { barramentos: [barra] });
    expect(semDestino).toMatchObject({ ok: false, codigo: 'trilho-com-barramentos' });
  });

  it('duplica trilho só dentro da caixa e a 143 mm dos existentes, sem esmagar contra o teto', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const dim = dimensoesBasicasDoQuadro(p, c);
    expect(dim.L).toBe(346);
    expect(dim.A).toBe(436);

    // Dois trilhos ocupando as faixas válidas: não há onde duplicar.
    expect(duplicarTrilhoQuadro([trilho('t1', 280), trilho('t2', 130)], 't1', dim)).toBeNull();

    // Caixa baixa (A = 210): abaixo não cabe e acima passa do teto; não pode devolver colado no trilho.
    const dimBaixa = { ...dim, A: 210 };
    expect(duplicarTrilhoQuadro([trilho('t1', 120)], 't1', dimBaixa)).toBeNull();

    // Abaixo colide com o trilho existente, mas acima há faixa livre de um passo mínimo: usa a faixa livre.
    const dimAlta = { ...dim, A: 460 };
    const duplicado = duplicarTrilhoQuadro([trilho('t1', 250), trilho('t2', 100)], 't1', dimAlta);
    expect(duplicado).not.toBeNull();
    expect(duplicado!.z).toBe(393);
    expect(duplicado!.z - 250).toBe(143);
    expect(duplicado!.id).toBe('t3');

    // Caso simples: copia dados e desce um passo mínimo entre fileiras (143 mm).
    const normal = duplicarTrilhoQuadro([trilho('t1', 280)], 't1', dim);
    expect(normal).toMatchObject({ id: 't2', z: 137, recuoEsquerdo: 93, recuoDireito: 93, comprimentoModulos: 8, tipo: 'din35' });
    expect(280 - normal!.z).toBe(143);
  });
});

describe('revisão 031: validação de barramentos sem pares repetidos e indexada por ponto', () => {
  it('acusa cada par sobreposto uma vez só e mantém o bloqueio ao posicionar', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const a = barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b1', 'base', 6);
    const b = { ...a, id: 'b2' };
    const colisoes = validarBarramentosQuadro(p, { ...c, barramentosQuadro: [a, b] }).filter((x) => x.codigo === 'quadro-barramento-colisao');
    expect(colisoes).toHaveLength(1);
    expect(colisoes[0]!.barramentoId).toBe('b2');
    expect(podePosicionarBarramento(p, { ...c, barramentosQuadro: [a, b] }, a)).toMatchObject({ ok: false, codigo: 'quadro-barramento-colisao' });

    const tres = [a, b, { ...a, id: 'b3' }];
    const colisoesTres = validarBarramentosQuadro(p, { ...c, barramentosQuadro: tres }).filter((x) => x.codigo === 'quadro-barramento-colisao');
    expect(colisoesTres).toHaveLength(3);
  });

  it('indexa as ligações uma vez (acessos lineares no número de ligações), não por terminal', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const contador = { acessos: 0 };
    const barras: BarramentoQuadro[] = [];
    const ligacoes: LigacaoInternaQuadro[] = [];
    const TOTAL_BARRAS = 12;
    const TERMINAIS = 12;
    const TOTAL_LIGACOES = 3600;
    for (let i = 0; i < TOTAL_BARRAS; i++) {
      barras.push({
        id: `b${i + 1}`, funcao: 'terra', terminais: TERMINAIS, montagem: 'fundo', lado: 'livre',
        xMm: 20 + (i % 6) * 50, zMm: 30 + Math.floor(i / 6) * 120, rotacao: 0, rotulo: `B${i + 1}`,
      } as BarramentoQuadro);
    }
    for (let k = 0; k < TOTAL_LIGACOES; k++) {
      const bi = k % TOTAL_BARRAS;
      const ti = (k % TERMINAIS) + 1;
      const origem = `bus_b${bi + 1}_t${ti}`;
      const destino = `borne_terra_m${(k % 54) + 1}`;
      const obj = {
        id: `l${k}`,
        tipo: 'terra' as const,
        secaoMm2: 1.5,
        get origem() {
          contador.acessos += 1;
          return origem;
        },
        get destino() {
          contador.acessos += 1;
          return destino;
        },
      };
      ligacoes.push(obj as unknown as LigacaoInternaQuadro);
    }
    const t0 = performance.now();
    const problemas = validarBarramentosQuadro(p, { ...c, barramentosQuadro: barras, ligacoesQuadro: ligacoes });
    const ms = performance.now() - t0;
    expect(problemas.some((x) => x.codigo === 'quadro-terminal-sobrecarregado')).toBe(true);
    // Antes: 12 × 12 × 3600 filtros (mais de 1 milhão de leituras). Depois: indexação única.
    expect(contador.acessos).toBeLessThan(TOTAL_LIGACOES * 12);
    expect(ms).toBeLessThan(2000);
    // units-ok: medida de diagnóstico do teste de desempenho (ms e acessos)
    console.log(`[desempenho] validarBarramentosQuadro 12 barramentos × 12 terminais × 3600 ligações: ${ms.toFixed(1)} ms, ${contador.acessos} acessos`);
  });
});
