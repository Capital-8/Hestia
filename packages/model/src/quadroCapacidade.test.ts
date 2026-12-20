import { describe, expect, it } from 'vitest';
import {
  DIMENSOES_TIPICAS_QUADRO,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  MODULOS_DIN,
  createEmptyProject,
  dimensoesModuloQuadro,
  dimensoesMontagemDoQuadro,
  dimensoesTipicasQuadro,
  disporModulosQuadro,
  familiaDaBiblioteca,
  gerarAutoMontagem,
  modulosCabemNoQuadro,
  podeColocarModulo,
  reacomodarModulosNoQuadro,
  trilhosDistribuidosDoQuadro,
  validarMontagemQuadro,
  validateProject,
  alturaMinimaParaFileiras,
  capacidadeTotal,
  conferirCapacidadeGeometricaQuadro,
  fiosParalelosNoCanal,
  larguraMinimaParaPosicoes,
  larguraUtilDoTrilho,
  passoMinimoEntreFileiras,
  posicoesQueCabemNoTrilho,
  relatorioCanalDeFios,
  sugerirDimensoesMinimas,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/* Testes puros da capacidade física dos trilhos e fileiras (ficha elet-trilhos-capacidade). */

const QUADRO = ID_QUADRO_ELETRICO;
const MARGENS = { margemLateralMm: 8, faixaFiacaoMm: 18 };
const BANDAS = { topo: 45, base: 45 };

function projetoCom(modulos: ModuloQuadro[], values: Component['values'], circuitos: Record<string, CircuitoEletrico> = {}): Project {
  const p = createEmptyProject('quadro-capacidade');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  p.circuitosEletricos = circuitos;
  return p;
}

function retangulosSobrepoem(a: { x: number; z: number; largura: number; altura: number }, b: { x: number; z: number; largura: number; altura: number }): boolean {
  return a.x < b.x + b.largura - 1e-6 && b.x < a.x + a.largura - 1e-6 && a.z < b.z + b.altura - 1e-6 && b.z < a.z + a.altura - 1e-6;
}

function preencherPorLargura(larguras: readonly number[], posicoesPorFileira: number, fileiras: number): ModuloQuadro[] {
  const modulos: ModuloQuadro[] = [];
  let i = 0;
  for (let f = 0; f < fileiras; f++) {
    let restante = posicoesPorFileira;
    let ciclo = 0;
    while (restante > 0) {
      const base = larguras[i % larguras.length]!;
      // Para fechar cada fileira exatamente, a última peça usa o que resta (1 a 4 polos) e o ciclo se ajusta.
      const polos = ciclo === 0 && restante >= base
        ? (restante - base === 0 || restante >= base + 1 ? base : restante)
        : Math.min(base, restante);
      if (polos === 3) modulos.push({ id: `m${i}`, tipo: '3P', polos: 3, corrente: 32 });
      else if (polos === 2) modulos.push({ id: `m${i}`, tipo: '2P', polos: 2, corrente: 20 });
      else if (polos === 4) modulos.push({ id: `m${i}`, tipo: '4P', polos: 4, corrente: 40 });
      else modulos.push({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 16 });
      restante -= polos;
      i += 1;
      ciclo += 1;
    }
  }
  return modulos;
}

describe('capacidade física do quadro: constantes, fórmulas e inverso', () => {
  it('largura útil, posições por fileira, passo mínimo, altura e sugestão inversa conferem com números literais', () => {
    expect(larguraUtilDoTrilho(380, MARGENS)).toBe(328);
    expect(posicoesQueCabemNoTrilho(380, MARGENS)).toBe(18);
    expect(larguraUtilDoTrilho(275, MARGENS)).toBe(223);
    expect(posicoesQueCabemNoTrilho(275, MARGENS)).toBe(12);
    expect(passoMinimoEntreFileiras()).toBe(143);
    expect(passoMinimoEntreFileiras({ alturaModuloMm: 90 })).toBe(150);
    expect(alturaMinimaParaFileiras(3, BANDAS)).toBe(459);
    expect(alturaMinimaParaFileiras(1, BANDAS)).toBe(173);
    expect(larguraMinimaParaPosicoes(18, MARGENS)).toBe(376);
    const sugestao = sugerirDimensoesMinimas(3, 18);
    expect(sugestao).toMatchObject({ L: 376, A: 459, fileiras: 3, posicoesPorFileira: 18, capacidade: 54 });
    expect(capacidadeTotal(380, 460, 3)).toBe(54);
    const geo = conferirCapacidadeGeometricaQuadro({ L: 330, A: 360, trilhos: 5, posicoesPorTrilho: 18 });
    expect(geo.ok).toBe(false);
    expect(geo.mensagem).toBe('Este quadro não comporta 5 fileiras de 18 posições com 330 × 360 mm; sugestão: L >= 376, A >= 745.');
  });
});

describe('tabela típica revisada: todos os tamanhos', () => {
  it('(i)-(iii) L/A comportam fileiras × passo, posições × 18 + margens e capacidade >= nominal', () => {
    expect(MODULOS_DIN).toEqual([4, 8, 12, 18, 24, 36, 54, 72, 96]);
    for (const n of MODULOS_DIN) {
      const t = DIMENSOES_TIPICAS_QUADRO[n];
      expect(t.trilhos, `${n} fileiras`).toBe(trilhosDistribuidosDoQuadro({ L: t.L, A: t.A, modulosDIN: n }).length);
      expect(larguraUtilDoTrilho(t.L, MARGENS), `${n} largura útil`).toBeGreaterThanOrEqual(t.posicoesPorTrilho * 18 - 1e-6);
      expect(alturaMinimaParaFileiras(t.trilhos, BANDAS), `${n} altura`).toBeLessThanOrEqual(t.A + 1e-6);
      expect(capacidadeTotal(t.L, t.A, t.trilhos), `${n} capacidade`).toBeGreaterThanOrEqual(n);
      expect(dimensoesTipicasQuadro(n, 'embutir')).toEqual({ ...t, posicoes: n });
    }
    expect(DIMENSOES_TIPICAS_QUADRO[18]).toMatchObject({ L: 380, A: 210, trilhos: 1, posicoesPorTrilho: 18 });
    expect(DIMENSOES_TIPICAS_QUADRO[54]).toMatchObject({ L: 380, A: 460, trilhos: 3, posicoesPorTrilho: 18 });
    expect(DIMENSOES_TIPICAS_QUADRO[72]).toMatchObject({ L: 380, A: 610, trilhos: 4, posicoesPorTrilho: 18 });
    expect(DIMENSOES_TIPICAS_QUADRO[96]).toMatchObject({ L: 490, A: 610, trilhos: 4, posicoesPorTrilho: 24 });
  });

  it('(iv) quadro 100% cheio de 1, 2, 3, 4 polos e mistos não ultrapassa trilho nem sobrepõe caixas (mm)', () => {
    const larguras = [[1], [2], [3], [4], [1, 2, 3, 4, 1, 3]] as const;
    for (const n of MODULOS_DIN) {
      const t = DIMENSOES_TIPICAS_QUADRO[n];
      const trilhos = trilhosDistribuidosDoQuadro({ L: t.L, A: t.A, modulosDIN: n });
      const d = { L: t.L, A: t.A, P: t.P, trilhos: t.trilhos, posicoesPorTrilho: t.posicoesPorTrilho, trilhosConfig: trilhos };
      for (const seq of larguras) {
        const preenchimento = preencherPorLargura(seq, t.posicoesPorTrilho, t.trilhos);
        expect(preenchimento.reduce((s, m) => s + m.polos, 0), `${n}/${seq}`).toBe(n);
        const disp = disporModulosQuadro(preenchimento, d);
        expect(disp, `${n}/${seq} todos`).toHaveLength(preenchimento.length);
        const caixas = disp.map((x) => {
          const tr = trilhos[x.trilho - 1]!;
          expect(x.slot + Math.ceil(x.larguraMm / 18), `${n}/${seq} fim do trilho`).toBeLessThanOrEqual(Math.round(tr.comprimentoModulos));
          expect(x.xInicioMm, `${n}/${seq} x`).toBeGreaterThanOrEqual(tr.recuoEsquerdo - 1e-6);
          expect(x.xInicioMm + x.larguraMm, `${n}/${seq} x+largura`).toBeLessThanOrEqual(tr.recuoEsquerdo + tr.comprimentoModulos * 18 + 1e-6);
          const zBase = x.zCentroMm - x.alturaMm / 2;
          expect(zBase, `${n}/${seq} base`).toBeGreaterThanOrEqual(-1e-6);
          expect(zBase + x.alturaMm, `${n}/${seq} topo`).toBeLessThanOrEqual(t.A + 1e-6);
          return { x: x.xInicioMm, z: zBase, largura: x.larguraMm, altura: x.alturaMm };
        });
        for (let i = 0; i < caixas.length; i++) {
          for (let j = i + 1; j < caixas.length; j++) {
            expect(retangulosSobrepoem(caixas[i]!, caixas[j]!), `${n}/${seq} sobreposição ${i}/${j}`).toBe(false);
          }
        }
      }
    }
  });

  it('(v) trilhos padrão distribuídos respeitam o passo mínimo entre fileiras', () => {
    const minPasso = passoMinimoEntreFileiras();
    for (const n of MODULOS_DIN) {
      const t = DIMENSOES_TIPICAS_QUADRO[n];
      const trilhos = trilhosDistribuidosDoQuadro({ L: t.L, A: t.A, modulosDIN: n });
      expect(trilhos, `${n}`).toHaveLength(t.trilhos);
      for (let i = 1; i < trilhos.length; i++) {
        expect(Math.abs(trilhos[i]!.z - trilhos[i - 1]!.z), `${n} passo ${i}`).toBeGreaterThanOrEqual(minPasso - 1e-6);
      }
    }
  });

  it('(vi) relatório do canal de fio documenta fios paralelos para o condutor típico', () => {
    expect(fiosParalelosNoCanal(30, 3.5, 1.5)).toBe(6);
    expect(fiosParalelosNoCanal(60, 3.5, 1.5)).toBe(12);
    for (const n of MODULOS_DIN) {
      const t = DIMENSOES_TIPICAS_QUADRO[n];
      const r = relatorioCanalDeFios(t.posicoesPorTrilho, 30, 3.5, 1.5);
      expect(r.fiosPorCanal, `${n}`).toBeGreaterThanOrEqual(2);
      expect(r.fiosPorModulo, `${n}`).toBeGreaterThan(0);
      void r.atendeDoisPorModulo;
    }
  });
});

describe('módulos: limites, barramento e auto-montagem aleatória', () => {
  it('recusa módulo de N polos que passa do fim do trilho ou invade barramento e reacomoda sem apagar', () => {
    const p = projetoCom([], { modulosDIN: 12 });
    const c = p.elements.qd as Component;
    const d = dimensoesMontagemDoQuadro(p, c);
    expect(podeColocarModulo([], { tipo: '3P', polos: 3, trilho: 1, slot: 10 }, d)).toMatchObject({ ok: false, codigo: 'quadro-trilho-excede' });
    expect(podeColocarModulo([], { tipo: '3P', polos: 3, trilho: 1, slot: 10 }, d).ok ? '' : (podeColocarModulo([], { tipo: '3P', polos: 3, trilho: 1, slot: 10 }, d) as { mensagem: string }).mensagem).toContain('posição(ões) livre');

    // Módulo sobre barramento clipado no trilho é recusado pela ação e pela validação.
    const comBarra: Component = { ...c, barramentosQuadro: [{ id: 'bp', funcao: 'neutro', terminais: 4, montagem: 'trilho', trilho: 1, slot: 0, rotulo: 'N trilho' }] };
    const pBarra = { ...p, elements: { qd: comBarra } };
    const probs = validarMontagemQuadro(pBarra, { ...comBarra, modulos: [{ id: 'm1', tipo: '2P', polos: 2, corrente: 20, trilho: 1, slot: 0 }] });
    expect(probs.some((x) => x.codigo === 'quadro-modulo-invade-barramento')).toBe(true);

    // Editar L/A/trilhos/posições sinaliza módulos que deixariam de caber (não apaga).
    const mods: ModuloQuadro[] = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 16, trilho: 1, slot: i }));
    const pequeno = projetoCom(mods, { modulosDIN: 12, L: 180, A: 120 });
    const probsPequeno = validarMontagemQuadro(pequeno, pequeno.elements.qd as Component);
    expect(probsPequeno.some((x) => x.codigo === 'quadro-capacidade-geometria')).toBe(true);
    expect(probsPequeno.some((x) => x.codigo === 'quadro-trilho-excede')).toBe(true);
    const cPeq = pequeno.elements.qd as Component;
    const reac = reacomodarModulosNoQuadro(cPeq.modulos!, dimensoesMontagemDoQuadro(pequeno, cPeq));
    expect(reac.naoCabem.length).toBeGreaterThan(0);
    expect(reac.modulos).toHaveLength(12);
  });

  it('(vii) auto-montagem com sementes aleatórias nunca devolve disposição inválida', () => {
    let estado = 0x2f6e2b1;
    const rnd = (): number => {
      estado = (Math.imul(estado, 1103515245) + 12345) & 0x7fffffff;
      return estado / 0x80000000;
    };
    const tiposCircuito = ['iluminacao', 'tomadas_uso_geral', 'tomadas_uso_especifico', 'alarme', 'emergencia'] as const;
    const tensoes = [127, 220, 380] as const;
    for (let s = 0; s < 40; s++) {
      const n = MODULOS_DIN[Math.floor(rnd() * MODULOS_DIN.length)]!;
      const circuitos: Record<string, CircuitoEletrico> = {};
      const qtd = 1 + Math.floor(rnd() * 14);
      for (let i = 0; i < qtd; i++) {
        const tensao = tensoes[Math.floor(rnd() * tensoes.length)]!;
        const pot = 100 + Math.floor(rnd() * 5000);
        circuitos[`c${i}`] = {
          id: `c${i}`, nome: `C${i}`, tipo: tiposCircuito[Math.floor(rnd() * tiposCircuito.length)]!,
          quadroId: 'qd', tensao, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: pot }],
        };
      }
      const values: Component['values'] = { modulosDIN: n, montagem: rnd() < 0.5 ? 'embutir' : 'sobrepor' };
      const p = projetoCom([], values, circuitos);
      const c = p.elements.qd as Component;
      const r = gerarAutoMontagem(p, 'qd');
      const d = dimensoesMontagemDoQuadro(p, c);
      const trilhos = trilhosDistribuidosDoQuadro({ L: d.L, A: d.A, modulosDIN: n });
      const dDisp = { ...d, trilhosConfig: trilhos };
      const disp = disporModulosQuadro(r.modulos, dDisp);
      const porId = new Map(r.modulos.map((m) => [m.id, m] as const));
      const ocupados = new Set<string>();
      const caixas: Array<{ x: number; z: number; largura: number; altura: number }> = [];
      for (const x of disp) {
        const m = porId.get(x.moduloId);
        if (!m) continue;
        if (m.tipo === 'CAIXA_MOLDADA') continue;
        const tr = trilhos[x.trilho - 1]!;
        const polos = Math.max(1, Math.ceil(dimensoesModuloQuadro(m.tipo, m.polos, m).larguraMm / 18));
        expect(x.slot + polos, `semente ${s} ${m.id} fim`).toBeLessThanOrEqual(Math.round(tr.comprimentoModulos));
        expect(x.xInicioMm, `semente ${s} ${m.id} x`).toBeGreaterThanOrEqual(tr.recuoEsquerdo - 1e-6);
        expect(x.xInicioMm + x.larguraMm, `semente ${s} ${m.id} x+largura`).toBeLessThanOrEqual(tr.recuoEsquerdo + tr.comprimentoModulos * 18 + 1e-6);
        const zBase = x.zCentroMm - x.alturaMm / 2;
        expect(zBase, `semente ${s} ${m.id} base`).toBeGreaterThanOrEqual(-1e-6);
        expect(zBase + x.alturaMm, `semente ${s} ${m.id} topo`).toBeLessThanOrEqual(d.A + 1e-6);
        for (let k = 0; k < polos; k++) {
          const chave = `${x.trilho}:${x.slot + k}`;
          expect(ocupados.has(chave), `semente ${s} sobreposição ${chave}`).toBe(false);
          ocupados.add(chave);
        }
        caixas.push({ x: x.xInicioMm, z: zBase, largura: x.larguraMm, altura: x.alturaMm });
      }
      for (let i = 0; i < caixas.length; i++) for (let j = i + 1; j < caixas.length; j++) expect(retangulosSobrepoem(caixas[i]!, caixas[j]!)).toBe(false);
      expect(modulosCabemNoQuadro(r.modulos, n, { L: d.L, A: d.A, trilhos: d.trilhos, posicoesPorTrilho: d.posicoesPorTrilho }), `semente ${s} cabem`).toBe(true);
      const erros = validarMontagemQuadro(p, { ...c, modulos: r.modulos }).filter((x) => x.severidade === 'erro' && x.codigo !== 'quadro-circuito-sem-modulo');
      expect(erros, `semente ${s}`).toEqual([]);
    }
  });

  it('(viii) instância antiga de 54 (5×11, 330×680) e de 18 (2×9, 275×330) preservam dimensões e posições explícitas', () => {
    const old54: ModuloQuadro[] = Array.from({ length: 54 }, (_, i) => ({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 16, trilho: Math.floor(i / 11) + 1, slot: i % 11 }));
    const p54 = projetoCom(old54, { modulosDIN: 54, L: 330, A: 680, P: 95, posicoes: 54 });
    const c54 = p54.elements.qd as Component;
    const d54 = dimensoesMontagemDoQuadro(p54, c54);
    expect(d54).toMatchObject({ L: 330, A: 680, trilhos: 5, posicoesPorTrilho: 11, posicoes: 54 });
    const disp54 = disporModulosQuadro(old54, d54);
    expect(disp54).toHaveLength(54);
    expect(disp54.find((x) => x.moduloId === 'm53')).toMatchObject({ trilho: 5, slot: 9 });
    expect(modulosCabemNoQuadro(old54, 54)).toBe(true);
    const probs54 = validateProject(p54).filter((i) => i.code === 'quadro-modulos-excedem' || i.code === 'quadro-colisao-modulo');
    expect(probs54).toEqual([]);

    const old18: ModuloQuadro[] = Array.from({ length: 18 }, (_, i) => ({ id: `m${i}`, tipo: '1P', polos: 1, corrente: 16, trilho: Math.floor(i / 9) + 1, slot: i % 9 }));
    const p18 = projetoCom(old18, { modulosDIN: 18, L: 275, A: 330, P: 95, posicoes: 18 });
    const d18 = dimensoesMontagemDoQuadro(p18, p18.elements.qd as Component);
    expect(d18).toMatchObject({ L: 275, A: 330, trilhos: 2, posicoesPorTrilho: 9, posicoes: 18 });
    expect(disporModulosQuadro(old18, d18).find((x) => x.moduloId === 'm17')).toMatchObject({ trilho: 2, slot: 8 });

    // Quadro NOVO de 54 usa a tabela revisada (3×18, 380×460).
    const pNovo = projetoCom([], { modulosDIN: 54 });
    expect(dimensoesMontagemDoQuadro(pNovo, pNovo.elements.qd as Component)).toMatchObject({ L: 380, A: 460, trilhos: 3, posicoesPorTrilho: 18 });
  });
});

describe('fluidez: capacidade/disposição de 100 quadros não recalcula os outros', () => {
  it('mantém referência das instâncias não alteradas e resolve disposição de um quadro em tempo folgado', () => {
    const p = createEmptyProject('quadro-capacidade-grande');
    const familia = structuredClone(familiaDaBiblioteca(QUADRO)!);
    p.componentFamilies = { [familia.id]: familia };
    const modulos = Array.from({ length: 54 }, (_, i) => ({
      id: `m${i}`, tipo: '1P' as const, polos: 1, corrente: 16, curva: 'C' as const, ligado: true, trilho: Math.floor(i / 18) + 1, slot: i % 18,
    }));
    for (let i = 0; i < 100; i++) {
      p.elements[`q${i}`] = {
        id: `q${i}`, kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: i + 1,
        x: i, y: 0, z: 0, rotation: 0, mirrored: false, mark: `q${i}`, modulos: structuredClone(modulos),
        values: { modulosDIN: 54, montagem: 'embutir' },
      };
    }
    const refs = new Map(Object.keys(p.elements).map((id) => [id, p.elements[id]]));
    const alvo = p.elements.q0 as Component;
    const t0 = performance.now();
    for (let k = 0; k < 30; k++) {
      const d = dimensoesMontagemDoQuadro(p, alvo);
      const disp = disporModulosQuadro(alvo.modulos ?? [], d);
      expect(disp).toHaveLength(54);
    }
    expect(performance.now() - t0).toBeLessThan(2000);
    for (const id of Object.keys(p.elements).slice(1)) expect(p.elements[id]).toBe(refs.get(id));
  });
});
