import { diagnosticarRede, ligacaoNoMundo, resolverComponente } from '@hestia/engine';
import {
  arcFromSagitta,
  arcLocal,
} from '@hestia/geom';
import {
  familiaDaBiblioteca,
  isComponent,
  makeBeam,
  makeSlab,
  makeWall,
  type Component,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { EletrodutoTool, FAMILIA_ELETRODUTO, opcoesEletroduto } from './eletrodutoTool.ts';
import { clickAt, makeEnv, P } from './testEnv.ts';
import { TuboTool, opcoesTubo } from './tuboTool.ts';

function errosDeRede(p: Project) {
  return diagnosticarRede(p).filter((d) =>
    ['conexao_afastada', 'incompativel', 'curvatura_fechada', 'conexoes_coladas'].includes(d.codigo),
  );
}

describe('Iniciar na porta e seguir eixo de parede inclinada, curva, viga e laje (T4)', () => {
  it('inicia na porta de caixa/aparelho montado em parede a 30° mesmo com a linha da parede perto e fecha sem erro de rede', () => {
    const ctx = makeEnv();
    const rad30 = Math.PI / 6;
    ctx.store.exec({
      type: 'addWall',
      wall: makeWall({
        id: 'w_inc',
        typeId: 'wt_alv14',
        levelId: 'lv_0',
        a: { x: 0, y: 0 },
        b: { x: Math.cos(rad30) * 6, y: Math.sin(rad30) * 6 },
      }),
    });

    const famCaixa = familiaDaBiblioteca('fam_eletrica_caixa_4x2')!;
    ctx.store.exec({ type: 'upsertFamily', family: structuredClone(famCaixa) });
    const posCaixa = { x: Math.cos(rad30) * 1.5, y: Math.sin(rad30) * 1.5 };
    const caixa: Component = {
      id: 'cx_30',
      kind: 'component',
      familyId: famCaixa.id,
      typeId: famCaixa.tipos[0]?.id ?? null,
      levelId: 'lv_0',
      x: posCaixa.x,
      y: posCaixa.y,
      z: 0,
      rotation: rad30,
      mirrored: false,
      mark: '',
      order: 0,
    };
    ctx.store.exec({ type: 'addComponent', component: caixa });

    const ligs = resolverComponente(ctx.store.project, caixa).ligacoes ?? [];
    const lMundo = ligacaoNoMundo(ligs[0]!, caixa);
    const [px, py, pz] = lMundo.posicaoMundo;

    opcoesEletroduto.familiaId = FAMILIA_ELETRODUTO;
    opcoesEletroduto.dn = 20;
    opcoesEletroduto.z = pz;
    const t = new EletrodutoTool(ctx.env);
    t.start();

    // Clica levemente deslocado perto da parede e porta -> captura prioritária da porta sem ser roubada pelo snap da parede.
    clickAt(t, px + 0.012, py - 0.012);
    const destinoX = px + Math.cos(rad30) * 1.5 - Math.sin(rad30) * 0.8;
    const destinoY = py + Math.sin(rad30) * 1.5 + Math.cos(rad30) * 0.8;
    clickAt(t, destinoX, destinoY);

    const eletrodutos = Object.values(ctx.store.project.elements).filter(
      (e): e is Component => isComponent(e) && e.familyId === FAMILIA_ELETRODUTO,
    );
    expect(eletrodutos.length).toBeGreaterThanOrEqual(1);
    const caixaDepois = ctx.store.project.elements[caixa.id] as Component;
    expect(Object.keys(caixaDepois.ligacoes ?? {}).length).toBe(1);
    expect(errosDeRede(ctx.store.project)).toEqual([]);
  });

  it('oferece snap "Paralelo ao eixo" ao traçar próximo a parede inclinada (35°), viga (25°) e borda de laje', () => {
    const ctx = makeEnv();
    const rad35 = (35 * Math.PI) / 180;
    ctx.store.exec({
      type: 'addWall',
      wall: makeWall({
        id: 'w_35',
        typeId: 'wt_alv14',
        levelId: 'lv_0',
        a: { x: 0, y: 0 },
        b: { x: Math.cos(rad35) * 6, y: Math.sin(rad35) * 6 },
      }),
    });

    const rad25 = (25 * Math.PI) / 180;
    const viga = makeBeam({
      id: 'v_25',
      typeId: 'bt_conc_15x40',
      levelId: 'lv_0',
      a: { x: 0, y: 5 },
      b: { x: Math.cos(rad25) * 6, y: 5 + Math.sin(rad25) * 6 },
    });
    ctx.store.exec({ type: 'addBeam', beam: viga });

    const rad50 = (50 * Math.PI) / 180;
    const laje = makeSlab({
      id: 'l_50',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: [
        { x: 10, y: 0 },
        { x: 10 + Math.cos(rad50) * 5, y: Math.sin(rad50) * 5 },
        { x: 10 + Math.cos(rad50) * 5 - Math.sin(rad50) * 4, y: Math.sin(rad50) * 5 + Math.cos(rad50) * 4 },
        { x: 10 - Math.sin(rad50) * 4, y: Math.cos(rad50) * 4 },
      ],
    });
    ctx.store.exec({ type: 'addSlab', slab: laje });

    ctx.options.componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0;

    // 1) Parede inclinada 35° (desvio intencional de ~3° deve travar no eixo de 35°).
    const t = new TuboTool(ctx.env);
    t.start();
    clickAt(t, 0.2, 0.2);
    const rad38 = (38 * Math.PI) / 180;
    t.move(P(0.2 + Math.cos(rad38) * 3, 0.2 + Math.sin(rad38) * 3));
    expect(t.preview().some((item) => item.kind === 'label' && /Paralelo ao eixo da parede/i.test(item.text))).toBe(true);
    t.click(P(0.2 + Math.cos(rad38) * 3, 0.2 + Math.sin(rad38) * 3));
    const tub1 = Object.values(ctx.store.project.elements).filter(isComponent).at(-1)!;
    expect(Math.abs(tub1.rotation - rad35)).toBeLessThan(0.02);
    t.cancel();

    // 2) Viga inclinada 25°.
    const t2 = new TuboTool(ctx.env);
    t2.start();
    clickAt(t2, 0.1, 5.1);
    const rad28 = (28 * Math.PI) / 180;
    t2.move(P(0.1 + Math.cos(rad28) * 3, 5.1 + Math.sin(rad28) * 3));
    expect(t2.preview().some((item) => item.kind === 'label' && /Paralelo ao eixo da viga/i.test(item.text))).toBe(true);
    t2.cancel();

    // 3) Laje borda a 50°.
    const t3 = new TuboTool(ctx.env);
    t3.start();
    clickAt(t3, 10.05, 0.05);
    const rad53 = (53 * Math.PI) / 180;
    t3.move(P(10.05 + Math.cos(rad53) * 3, 0.05 + Math.sin(rad53) * 3));
    expect(t3.preview().some((item) => item.kind === 'label' && /Paralelo ao eixo da laje/i.test(item.text))).toBe(true);
    t3.cancel();

    // 4) Vista 3D: também trava no eixo da parede inclinada (trecho livre sobre a parede).
    const t3d = new TuboTool(ctx.env);
    t3d.start();
    t3d.click(P(3.2, 2.2, { ray3d: { origem: [3.2, 2.2, 5], direcao: [0, 0, -1] }, hitZ: 2.8 }));
    const fx = 3.2 + Math.cos(rad38) * 2.2;
    const fy = 2.2 + Math.sin(rad38) * 2.2;
    t3d.move(P(fx, fy, { ray3d: { origem: [fx, fy, 5], direcao: [0, 0, -1] }, hitZ: 2.8 }));
    expect(t3d.preview().some((item) => item.kind === 'label' && /Paralelo ao eixo da parede/i.test(item.text))).toBe(true);
  });

  it('segue o arco de parede curva com eletroduto flexível (suave) e com tubo rígido (45°/90°) sem erros de rede', () => {
    const ctx = makeEnv();
    // Parede curva de (0,0) até (4,0) com sag = +0.8 (arco abaulado em Y+).
    const paredeCurva = makeWall({
      id: 'w_curva',
      typeId: 'wt_alv14',
      levelId: 'lv_0',
      a: { x: 0, y: 0 },
      b: { x: 4, y: 0 },
      sag: 0.8,
    });
    ctx.store.exec({ type: 'addWall', wall: paredeCurva });
    const arc = arcFromSagitta(paredeCurva.a, paredeCurva.b, paredeCurva.sag!)!;

    // 1) Eletroduto flexível acompanha o arco da parede em múltiplos trechos ligados sem erro.
    opcoesEletroduto.familiaId = 'fam_eletroduto_corrugado_amarelo';
    opcoesEletroduto.dn = 20;
    opcoesEletroduto.z = 1.2;
    const flex = new EletrodutoTool(ctx.env);
    flex.start();
    clickAt(flex, 0.2, 0.15);
    clickAt(flex, 3.8, 0.15);
    flex.cancel();

    const flexComps = Object.values(ctx.store.project.elements).filter(
      (e): e is Component => isComponent(e) && e.familyId === 'fam_eletroduto_corrugado_amarelo',
    );
    expect(flexComps.length).toBeGreaterThanOrEqual(2);
    // Todos os nós ficam sobre o arco da parede curva (s pequeno).
    for (const c of flexComps) {
      const loc = arcLocal(arc, { x: c.x, y: c.y });
      expect(Math.abs(loc.s)).toBeLessThan(0.25);
    }
    expect(errosDeRede(ctx.store.project)).toEqual([]);

    // 2) Tubo rígido soldável (com curva45/curva90): acompanha um arco de ~90° com curvas automáticas e 0 erros.
    const paredeCurva90 = makeWall({
      id: 'w_curva90',
      typeId: 'wt_alv14',
      levelId: 'lv_0',
      a: { x: 10, y: 0 },
      b: { x: 14, y: 0 },
      // Para semicírculo de 90° em corda 4 m: R = 2 / sin(45°) = 2.8284 m, sag = R * (1 - cos 45°) = 0.8284 m.
      sag: 0.8284,
    });
    ctx.store.exec({ type: 'addWall', wall: paredeCurva90 });
    ctx.options.componentFamilyId = 'fam_pvc_soldavel_tubo_corte';
    opcoesTubo.dn = 25;
    opcoesTubo.z = 0.6;
    const rig = new TuboTool(ctx.env);
    rig.start();
    clickAt(rig, 10, 0);
    clickAt(rig, 14, 0);

    const tubosRig = Object.values(ctx.store.project.elements).filter(
      (e): e is Component => isComponent(e) && e.familyId === 'fam_pvc_soldavel_tubo_corte',
    );
    expect(tubosRig).toHaveLength(2);
    expect(
      Object.values(ctx.store.project.elements).some(
        (e) => isComponent(e) && (e.familyId === 'fam_pvc_soldavel_joelho45' || e.familyId === 'fam_pvc_soldavel_joelho90'),
      ),
    ).toBe(true);
    expect(errosDeRede(ctx.store.project)).toEqual([]);
  });
});
