import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  barramentoPadraoNoLado,
  barramentosPadraoNovosDoQuadro,
  barramentosDoQuadro,
  comprimentoDoBarramentoMm,
  createEmptyProject,
  dimensoesBasicasDoQuadro,
  distribuirAlturasDosTrilhos,
  idDoPontoTerminal,
  infoDoBarramento,
  ligarAutomaticamenteQuadro,
  materiaisDosBarramentosQuadro,
  migrateProject,
  normalizarInteriorDosQuadros,
  pontosDoBarramento,
  pontosDeConexaoDoQuadro,
  trilhosDoQuadro,
  validarBarramentosQuadro,
  validarPosicaoVerticalDoTrilho,
  vistaDoInteriorQuadro,
  MATERIAL_BARRAMENTO_POR_TIPO,
  type BarramentoQuadro,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(
  extra: Partial<Component> = {},
  values: Component['values'] = {},
  modulos?: ModuloQuadro[],
): { p: Project; c: Component } {
  const p = createEmptyProject('trilhos-barramentos-2');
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

describe('trilhos distribuídos na altura útil e posição editável', () => {
  it('distribui 1, 2, 3 e 4 trilhos por igual na altura útil, com margem de topo e faixa de base', () => {
    const casos = [
      [12, 286, 1],
      [24, 436, 2],
      [36, 436, 2],
      [54, 626, 3],
      [72, 776, 4],
      [96, 776, 4],
    ] as const;
    for (const [din, A, n] of casos) {
      const { p, c } = projetoCom({}, { modulosDIN: din });
      const trilhos = trilhosDoQuadro(p, c);
      expect(trilhos, `${din}`).toHaveLength(n);
      const alturas = trilhos.map((t) => t.z);
      expect(Math.max(...alturas), `${din} topo`).toBeLessThan(A - 40);
      expect(Math.min(...alturas), `${din} base`).toBeGreaterThan(40);
      if (n > 1) {
        const passos = alturas.slice(1).map((z, i) => alturas[i]! - z);
        for (const passo of passos) {
          expect(passo, `${din} espaçamento`).toBeGreaterThanOrEqual(143);
          expect(Math.abs(passo - passos[0]!), `${din} equilíbrio`).toBeLessThan(1e-6);
        }
      }
      // Nunca no padrão antigo colado no topo (A − 70, A − 190...).
      expect(alturas[0], `${din} antigo`).not.toBe(A - 70);
      expect(distribuirAlturasDosTrilhos(A, n)[0]).toBeCloseTo(alturas[0]!, 6);
    }
  });

  it('edita a altura do trilho com limites de espelho e de vizinho, e os módulos acompanham o trilho', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 }, [
      modulo('m1', { trilho: 1, slot: 0 }),
      modulo('m2', { trilho: 2, slot: 0 }),
    ]);
    const trilhos = trilhosDoQuadro(p, c);
    const [t1, t2] = trilhos;
    expect(t1!.z).toBeGreaterThan(t2!.z);
    expect(validarPosicaoVerticalDoTrilho(trilhos, t1!.id, 0, { A: 360 }).ok).toBe(false);
    expect(validarPosicaoVerticalDoTrilho(trilhos, t1!.id, 360, { A: 360 }).ok).toBe(false);
    expect(validarPosicaoVerticalDoTrilho(trilhos, t1!.id, t2!.z + 50, { A: 360 })).toMatchObject({ ok: false, codigo: 'quadro-trilhos-proximos' });
    const alvoValido = t1!.z + 10;
    expect(validarPosicaoVerticalDoTrilho(trilhos, t1!.id, alvoValido, { A: 360 }).ok).toBe(true);

    const vistaAntes = vistaDoInteriorQuadro(p, c);
    const zModuloAntes = vistaAntes.modulos.find((m) => m.moduloId === 'm1')!.zCentroMm;
    expect(zModuloAntes).toBeCloseTo(t1!.z, 6);
    const novosTrilhos = trilhos.map((t) => (t.id === t1!.id ? { ...t, z: alvoValido } : t));
    const c2 = { ...c, trilhosQuadro: novosTrilhos };
    const vistaDepois = vistaDoInteriorQuadro(p, c2);
    expect(vistaDepois.modulos.find((m) => m.moduloId === 'm1')!.zCentroMm).toBeCloseTo(alvoValido, 6);
    const c3 = { ...c, trilhosQuadro: novosTrilhos };
    expect(vistaDoInteriorQuadro(p, c3).modulos).toEqual(vistaDepois.modulos);
  });

  it('projetos antigos no layout colado no topo ganham a distribuição na leitura; personalizados são preservados', () => {
    const { p } = projetoCom({}, { modulosDIN: 24 });
    const legado = [
      { id: 't1', z: 290, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35' as const, rotulo: '' },
      { id: 't2', z: 170, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35' as const, rotulo: '' },
    ];
    p.elements.qd = { ...(p.elements.qd as Component), trilhosQuadro: legado } as Component;
    const migrado = migrateProject(JSON.parse(JSON.stringify(p)));
    const c = migrado.elements.qd as Component;
    // Sem L/A escolhidos à mão, a caixa passa à medida atual e os trilhos gravados sozinhos acompanham.
    expect(c.trilhosQuadro!.map((t) => t.z)).toEqual([293, 143]);
    // Idempotente: segunda leitura não muda nada.
    expect(normalizarInteriorDosQuadros(migrado)).toBe(migrado);

    // Quem escolheu L/A mantém a caixa: o layout antigo vira o padrão daquela altura.
    const { p: p3 } = projetoCom({ trilhosQuadro: legado }, { modulosDIN: 24, L: 330, A: 360 });
    const migrado3 = migrateProject(JSON.parse(JSON.stringify(p3)));
    expect((migrado3.elements.qd as Component).trilhosQuadro!.map((t) => t.z)).toEqual([280, 130]);

    // Gravado pela tabela anterior (distribuído na altura de 360, sem L/A): também acompanha a caixa nova.
    const anteriores = [{ ...legado[0]!, z: 280 }, { ...legado[1]!, z: 130 }];
    const { p: p4 } = projetoCom({ trilhosQuadro: anteriores }, { modulosDIN: 24 });
    const migrado4 = migrateProject(JSON.parse(JSON.stringify(p4)));
    expect((migrado4.elements.qd as Component).trilhosQuadro!.map((t) => t.z)).toEqual([293, 143]);
    expect(normalizarInteriorDosQuadros(migrado4)).toBe(migrado4);

    const custom = [{ ...legado[0]!, z: 250 }, { ...legado[1]!, z: 140 }];
    const { p: p2 } = projetoCom({ trilhosQuadro: custom }, { modulosDIN: 24 });
    const migrado2 = migrateProject(JSON.parse(JSON.stringify(p2)));
    // Ajustado à mão: recentralizado na caixa nova (346 x 436), com o mesmo afastamento entre fileiras.
    expect((migrado2.elements.qd as Component).trilhosQuadro).toEqual(custom.map((t) => ({ ...t, z: t.z + 38, recuoEsquerdo: 65, recuoDireito: 65 })));
  });
});

describe('lista de barramentos por lado, tipo, cor e terminais', () => {
  it('quadro novo nasce com 1 neutro e 1 terra no painel persistente e os trilhos distribuídos', () => {
    const p = createEmptyProject('novo');
    p.componentFamilies = { [QUADRO]: structuredClone(FAMILIA_QUADRO_ELETRICO) };
    const s = new ProjectStore(p);
    s.exec({
      type: 'addComponent',
      component: { id: 'q1', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'Q1', values: { modulosDIN: 24 } },
    });
    const c = s.project.elements.q1 as Component;
    expect(c.barramentosQuadro).toHaveLength(2);
    expect(c.barramentosQuadro!.map((b) => b.funcao)).toEqual(['neutro', 'terra']);
    // Duas fileiras: neutro e terra deitados embaixo, em cima das bocas por onde saem os circuitos (os corredores
    // laterais ficam para as alimentações).
    expect(c.barramentosQuadro![0]).toMatchObject({ lado: 'base', montagem: 'fundo', orientacao: 'horizontal' });
    expect(c.barramentosQuadro![1]).toMatchObject({ lado: 'base', montagem: 'fundo', orientacao: 'horizontal' });
    expect(c.trilhosQuadro!.map((t) => t.z)).toEqual([293, 143]);
    expect(c.barramentosQuadro!.map((b) => b.id)).toEqual(['b1', 'b2']);
  });

  it('resolve os lados topo/base/laterais/livre com orientação automática, distância editável e 4 a 36 terminais', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const dim = dimensoesBasicasDoQuadro(p, c);
    expect(dim.L).toBe(346);
    expect(dim.A).toBe(436);
    const topo = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, 'faseR', 'bo', 'topo', 36);
    const infoTopo = infoDoBarramento(p, c, topo);
    expect(infoTopo.lado).toBe('topo');
    expect(infoTopo.orientacao).toBe('horizontal');
    expect(infoTopo.eixo).toBe('x');
    expect(comprimentoDoBarramentoMm(topo.terminais)).toBe(432);
    expect(infoTopo.retangulo.largura).toBe(432);
    expect(infoTopo.retangulo.z + infoTopo.retangulo.altura).toBeLessThanOrEqual(dim.A + 1e-6);
    expect(infoTopo.retangulo.x + infoTopo.retangulo.largura).toBeGreaterThan(dim.L - 30); // pode estourar e a validação acusa
    expect(validarBarramentosQuadro(p, { ...c, barramentosQuadro: [topo] }).some((x) => x.codigo === 'quadro-barramento-fora-caixa')).toBe(true);

    const base = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, 'neutro', 'bn', 'base', 8);
    const infoBase = infoDoBarramento(p, c, base);
    expect(infoBase.orientacao).toBe('horizontal');
    expect(infoBase.retangulo.z).toBeCloseTo((base.distanciaMm ?? 20), 6);
    const baseLonge = infoDoBarramento(p, c, { ...base, distanciaMm: 60 });
    expect(baseLonge.retangulo.z).toBeCloseTo(60, 6);

    const esq = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, 'faseS', 'bl', 'esquerda', 6);
    const infoEsq = infoDoBarramento(p, c, esq);
    expect(infoEsq.orientacao).toBe('vertical');
    expect(infoEsq.eixo).toBe('z');
    expect(infoEsq.retangulo.largura).toBeLessThan(infoEsq.retangulo.altura);
    expect(infoEsq.retangulo.x).toBeCloseTo((esq.distanciaMm ?? 12), 6);
    const dir = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, 'faseT', 'br', 'direita', 6);
    const infoDir = infoDoBarramento(p, c, dir);
    expect(infoDir.orientacao).toBe('vertical');
    expect(infoDir.retangulo.x + infoDir.retangulo.largura).toBeCloseTo(dim.L - (dir.distanciaMm ?? 12), 6);

    const livre = barramentoPadraoNoLado({ L: dim.L, A: dim.A }, 'outro', 'bx', 'livre', 4);
    const infoLivre = infoDoBarramento(p, c, { ...livre, xMm: 100, zMm: 150, orientacao: 'vertical', rotacao: 90 });
    expect(infoLivre.orientacao).toBe('vertical');
    expect(infoLivre.xCentroMm).toBe(100);
    expect(infoLivre.zCentroMm).toBe(150);
    expect(infoLivre.comprimentoMm).toBe(48);
  });

  it('cada terminal é um ponto de ligação bus_<id>_t<n> e a cor automática vem do catálogo único', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const neutro = barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b1', 'base', 4);
    const info = infoDoBarramento(p, c, neutro);
    const pontos = pontosDoBarramento(info);
    expect(pontos.filter((x) => !x.entrada).map((x) => x.id)).toEqual(['bus_b1_t1', 'bus_b1_t2', 'bus_b1_t3', 'bus_b1_t4']);
    expect(idDoPontoTerminal('b1', 3)).toBe('bus_b1_t3');
    expect(pontos.find((x) => x.entrada)!.id).toBe('bus_b1_entrada');
    for (const pt of pontos.filter((x) => !x.entrada)) {
      expect(pt.posicao[0]).toBeGreaterThanOrEqual(info.retangulo.x - 1e-6);
      expect(pt.posicao[0]).toBeLessThanOrEqual(info.retangulo.x + info.retangulo.largura + 1e-6);
    }
    const noQuadro = pontosDeConexaoDoQuadro(p, { ...c, barramentosQuadro: [neutro] });
    expect(noQuadro.some((pt) => pt.id === 'bus_b1_t1' && pt.barramentoId === 'b1')).toBe(true);

    expect(MATERIAL_BARRAMENTO_POR_TIPO.neutro).toBe('comp_barramento_neutro_azul_claro');
    expect(MATERIAL_BARRAMENTO_POR_TIPO.terra).toBe('comp_barramento_terra_verde');
    expect(MATERIAL_BARRAMENTO_POR_TIPO.faseR).toBe('comp_terminal_fase_vermelho');
    expect(MATERIAL_BARRAMENTO_POR_TIPO.faseS).toBe('comp_terminal_fase_branco');
    expect(MATERIAL_BARRAMENTO_POR_TIPO.faseT).toBe('comp_terminal_fase_marrom');
    expect(MATERIAL_BARRAMENTO_POR_TIPO.ponte).toBe('comp_cobre_barramento_pente');
  });

  it('valida colisão entre barramentos, sobreposição de módulos, espelho e cor fora do catálogo', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const a = barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b1', 'base', 6);
    const b = { ...a, id: 'b2' };
    const colide = validarBarramentosQuadro(p, { ...c, barramentosQuadro: [a, b] });
    expect(colide.some((x) => x.codigo === 'quadro-barramento-colisao')).toBe(true);

    const fora = { ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'terra', 'b3', 'livre', 6), xMm: -20, zMm: 20 };
    expect(validarBarramentosQuadro(p, { ...c, barramentosQuadro: [fora] }).some((x) => x.codigo === 'quadro-barramento-fora-caixa' && x.severidade === 'erro')).toBe(true);

    const corInvalida = { ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'outro', 'b4', 'livre', 4), corMaterial: 'material_inexistente' };
    expect(validarBarramentosQuadro(p, { ...c, barramentosQuadro: [corInvalida] }).some((x) => x.codigo === 'quadro-barramento-cor')).toBe(true);

    const mod = modulo('m1', { trilho: 1, slot: 0 });
    const sobreModulo = { ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b5', 'livre', 4), xMm: 70, zMm: 280 };
    const comModulo = validarBarramentosQuadro(p, { ...c, modulos: [mod], barramentosQuadro: [sobreModulo] });
    expect(comModulo.some((x) => x.codigo === 'quadro-barramento-colisao-trilho' || x.codigo === 'quadro-barramento-colisao-modulo')).toBe(true);
  });

  it('lista de materiais traz cada barramento com tipo e número de terminais', () => {
    const { c } = projetoCom({}, {}, []);
    const bars: BarramentoQuadro[] = [
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b1', 'base', 8),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'terra', 'b2', 'base', 8),
      { ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'terra', 'b3', 'livre', 12), xMm: 80, zMm: 250 },
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'ponte', 'b4', 'topo', 4),
      { ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'outro', 'b5', 'esquerda', 4), rotulo: 'Auxiliar' },
    ];
    const lista = materiaisDosBarramentosQuadro({ ...c, barramentosQuadro: bars });
    expect(lista.barramentos).toEqual(expect.arrayContaining([
      { funcao: 'neutro', terminais: 8, quantidade: 1 },
      { funcao: 'terra', terminais: 8, quantidade: 1 },
      { funcao: 'terra', terminais: 12, quantidade: 1 },
      { funcao: 'ponte', terminais: 4, quantidade: 1 },
      { funcao: 'outro', terminais: 4, quantidade: 1 },
    ]));
    expect(lista.isoladores).toBe(10);
  });
});

describe('conversão de projetos antigos e ligações pela lista', () => {
  it('sem lista converte na leitura em 1 neutro + 1 terra da caixa, sem perder ligações', () => {
    const { p } = projetoCom({}, { modulosDIN: 24 }, [modulo('m1', { circuitoId: 'c1' })]);
    // Ligação antiga de módulo (persistida sem barras) e id legado de barramento para conferir reescrita.
    p.elements.qd = {
      ...(p.elements.qd as Component),
      ligacoesQuadro: [
        { id: 'l1', origem: 'entrada_geral', destino: 'borne_entrada_m1', tipo: 'fase', secaoMm2: 1.5 },
      ],
    } as Component;
    const migrado = migrateProject(JSON.parse(JSON.stringify(p)));
    const c = migrado.elements.qd as Component;
    // Sem L/A próprios, o quadro adota a caixa atual com os barramentos do quadro novo.
    expect(c.barramentosQuadro).toEqual(barramentosPadraoNovosDoQuadro(dimensoesBasicasDoQuadro(migrado, c)));
    expect(c.ligacoesQuadro).toEqual([{ id: 'l1', origem: 'entrada_geral', destino: 'borne_entrada_m1', tipo: 'fase', secaoMm2: 1.5 }]);

    // Projeto da ficha anterior (com lista e links bar_): troca para bus_ sem perder as ligações.
    const anterior = {
      ...projetoCom({}, { modulosDIN: 24 }),
    };
    const cAnt = anterior.c;
    anterior.p.elements.qd = {
      ...cAnt,
      barramentosQuadro: [{ ...barramentoPadraoNoLado({ L: 330, A: 360 }, 'fase', 'b1', 'livre', 4), xMm: 60, zMm: 60 }],
      ligacoesQuadro: [{ id: 'l1', origem: 'bar_b1_t1', destino: 'borne_neutro_m1', tipo: 'neutro', secaoMm2: 1.5 }],
    } as Component;
    const mig2 = normalizarInteriorDosQuadros(anterior.p);
    const c2 = mig2.elements.qd as Component;
    expect(c2.barramentosQuadro![0]!.funcao).toBe('faseR');
    expect(c2.ligacoesQuadro![0]).toMatchObject({ origem: 'bus_b1_t1', destino: 'borne_neutro_m1' });
  });

  it('ligação automática escolhe o neutro e o terra mais próximos com terminal livre e a ponte liga dois barramentos', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 54, L: 600, A: 680 }, [
      ...Array.from({ length: 9 }, (_, i) => modulo(`m${i + 1}`, { trilho: 1, slot: i, circuitoId: `c${i + 1}` })),
    ]);
    const barras: BarramentoQuadro[] = [
      { ...barramentoPadraoNoLado({ L: 600, A: 680 }, 'neutro', 'n1', 'livre', 4), xMm: 250, zMm: 250 },
      { ...barramentoPadraoNoLado({ L: 600, A: 680 }, 'neutro', 'n2', 'livre', 4), xMm: 560, zMm: 250 },
      { ...barramentoPadraoNoLado({ L: 600, A: 680 }, 'terra', 't1', 'livre', 8), xMm: 150, zMm: 100 },
      { ...barramentoPadraoNoLado({ L: 600, A: 680 }, 'terra', 't2', 'livre', 8), xMm: 350, zMm: 100 },
      { ...barramentoPadraoNoLado({ L: 600, A: 680 }, 'ponte', 'p1', 'livre', 4), xMm: 300, zMm: 600 },
    ];
    const comBarras = { ...c, barramentosQuadro: barras };
    const r = ligarAutomaticamenteQuadro(p, comBarras);
    const lig = r.ligacoes;
    // Nove módulos usam o neutro n1 até 8 condutores; o nono vai para n2 (terminal livre).
    const paraN1 = lig.filter((l) => (l.origem.startsWith('bus_n1_t') || l.destino.startsWith('bus_n1_t')) && /borne_neutro_m\d+$/.test(l.origem + l.destino));
    const paraN2 = lig.filter((l) => (l.origem.startsWith('bus_n2_t') || l.destino.startsWith('bus_n2_t')) && /borne_neutro_m\d+$/.test(l.origem + l.destino));
    expect(paraN1).toHaveLength(8);
    expect(paraN2).toHaveLength(1);
    // Terra de cada circuito vai ao terra mais próximo (t1 para os módulos à esquerda; t2 para os da direita).
    const terraT1 = lig.filter((l) => (l.origem.startsWith('bus_t1_t') || l.destino.startsWith('bus_t1_t')) && /borne_terra_m\d+$/.test(l.origem + l.destino));
    const terraT2 = lig.filter((l) => (l.origem.startsWith('bus_t2_t') || l.destino.startsWith('bus_t2_t')) && /borne_terra_m\d+$/.test(l.origem + l.destino));
    expect(terraT1.length).toBeGreaterThan(0);
    expect(terraT2.length).toBeGreaterThan(0);
    // Ponte liga dois barramentos distintos (por entrada de cada um).
    const ligPonte = lig.filter((l) => l.origem.startsWith('bus_p1_t') || l.destino.startsWith('bus_p1_t'));
    const destinos = new Set(ligPonte.map((l) => (l.origem.startsWith('bus_p1_t') ? l.destino : l.origem).split('_')[1]));
    expect(destinos.size).toBe(2);
    expect(ligPonte.every((l) => l.tipo === 'terra')).toBe(true);
    // A lista de barramentos do resultado contém todos os existentes (sem perder os múltiplos).
    expect(r.barramentos.filter((b) => b.funcao === 'neutro')).toHaveLength(2);
    expect(r.barramentos.filter((b) => b.funcao === 'terra')).toHaveLength(2);
    expect(r.barramentos.filter((b) => b.funcao === 'ponte')).toHaveLength(1);
  });

  it('a vista 2D do interior reflete tipo, lado e retângulo dos barramentos da lista', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 24 });
    const barras = [
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'neutro', 'b1', 'base', 8),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'faseR', 'b2', 'topo', 8),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'terra', 'b3', 'esquerda', 6),
    ];
    const vista = vistaDoInteriorQuadro(p, { ...c, barramentosQuadro: barras });
    expect(vista.barramentos).toHaveLength(3);
    expect(vista.barramentos.map((b) => [b.id, b.funcao, b.montagem])).toEqual([
      ['b1', 'neutro', 'fundo'],
      ['b2', 'faseR', 'fundo'],
      ['b3', 'terra', 'fundo'],
    ]);
    const n = vista.barramentos.find((b) => b.id === 'b1')!;
    const f = vista.barramentos.find((b) => b.id === 'b2')!;
    expect(n.rect.z).toBeLessThan(f.rect.z);
    expect(vista.barramentos.find((b) => b.id === 'b3')!.rect.altura).toBeGreaterThan(vista.barramentos.find((b) => b.id === 'b3')!.rect.largura);
  });

  it('barramentosDoQuadro e infoDoBarramento continuam aceitando os campos antigos (xMm/zMm, lateral)', () => {
    const { p, c } = projetoCom({}, { modulosDIN: 12 });
    const antigo: BarramentoQuadro = { id: 'old', funcao: 'neutro', terminais: 4, montagem: 'fundo', xMm: 60, zMm: 45, rotacao: 0 };
    const lista = barramentosDoQuadro({ ...c, barramentosQuadro: [antigo] });
    expect(lista).toHaveLength(1);
    const info = infoDoBarramento(p, c, antigo);
    expect(info.lado).toBe('livre');
    expect(info.xCentroMm).toBe(60);
    expect(info.zCentroMm).toBe(45);
  });
});
