import { createEmptyProject, familiaDaBiblioteca, makeWall, ProjectStore, wallThicknessOf, wallType, type Component, type Id, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { chaveDeAltura, hInstDoCentro } from './alturasPontos.ts';
import { localizarParedeNoPonto } from './paredeEletrica.ts';
import { comandosDoPlano, planejarPontoNaParede, type OpcoesPontoNaParede, type PlanoPontoNaParede } from './pontoNaParede.ts';

/*
 * Ponto elétrico na parede, dentro de uma caixa (ficha M51). Parede w1 de (0, 0) a (4, 0) no pavimento lv_0; as alturas vêm das notas
 * de projeto (tomada baixa 300, interruptor 1100) e são a cota do CENTRO do ponto: `hInst = centro − A / 2`. Os planos são gravados
 * com `comandosDoPlano` numa transação, como a interface faz.
 */

let contador = 0;
const ids = (prefixo: string): string => `${prefixo}_t${++contador}`;

function cena(extra: Partial<Parameters<typeof makeWall>[0]> = {}): ProjectStore {
  const s = new ProjectStore(createEmptyProject('t'));
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8, ...extra }) });
  return s;
}

const opcoes = (o: Partial<OpcoesPontoNaParede> & Pick<OpcoesPontoNaParede, 'familiaId' | 'posicaoAoLongo'>): OpcoesPontoNaParede => ({
  paredeId: 'w1', nivelId: 'lv_0', agrupar: true, separado: true, novoId: ids, ...o,
});

/** Planeja e grava o plano numa transação (um passo de desfazer). */
function colocar(s: ProjectStore, o: Partial<OpcoesPontoNaParede> & Pick<OpcoesPontoNaParede, 'familiaId' | 'posicaoAoLongo'>): PlanoPontoNaParede {
  const plano = planejarPontoNaParede(s.project, opcoes(o));
  if (plano.ok) s.transaction('Ponto elétrico', () => comandosDoPlano(plano).forEach((c) => s.exec(c)));
  return plano;
}
const el = (p: Project, id: string | undefined): Component => p.elements[id ?? ''] as Component;
const hInst = (p: Project, id: string | undefined): number => el(p, id).values?.hInst as number;

describe('alturas por tipo de ponto', () => {
  it('cada ponto lê a nota certa e o centro vira a base da família', () => {
    expect(chaveDeAltura('fam_tomada_2p_t', null)).toBe('altura.tomadaBaixa');
    expect(chaveDeAltura('fam_tomada_dupla', 'dn20')).toBe('altura.tomadaBaixa');
    expect(chaveDeAltura('fam_tomada_especifica', 'ar_condicionado')).toBe('altura.tomadaArCondicionado');
    expect(chaveDeAltura('fam_tomada_especifica', 'forno')).toBe('altura.tomadaMedia');
    expect(chaveDeAltura('fam_interruptor_simples', 'simples')).toBe('altura.interruptor');
    expect(chaveDeAltura('fam_interruptor_paralelo', null)).toBe('altura.interruptor');
    expect(chaveDeAltura('fam_ponto_tv', null)).toBe('altura.pontoTv');
    expect(chaveDeAltura('fam_sensor_presenca', null)).toBeUndefined();
    expect(chaveDeAltura('fam_tomada_2p_t', null, 'media')).toBe('altura.tomadaMedia');
    expect(chaveDeAltura('fam_tomada_2p_t', null, 'alta')).toBe('altura.tomadaAlta');
    expect(hInstDoCentro(300, 80)).toBe(260);
    expect(hInstDoCentro(10, 80)).toBe(0);
  });
});

describe('planejarPontoNaParede: criar caixa e dispositivo', () => {
  it('tomada na parede: caixa 4x2 atrás, caixaId preenchido, altura 300 no centro e um Ctrl+Z desfaz tudo', () => {
    const s = cena();
    const antes = JSON.stringify(s.project.elements);
    const plano = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    expect(plano.ok).toBe(true);
    expect(plano.alturaMm).toBe(300);
    expect(plano.agrupou).toBe(false);
    const tomada = el(s.project, plano.dispositivoId);
    const caixa = el(s.project, plano.caixaId);
    expect(caixa.familyId).toBe('fam_caixa_4x2');
    expect(tomada.caixaId).toBe(caixa.id);
    expect(hInst(s.project, plano.dispositivoId)).toBe(243);
    // A face da esquerda de a→b fica em y = +meia espessura; a peça de 76 mm gira para a frente apontar para y positivo.
    const meia = wallThicknessOf(wallType(s.project, s.project.elements.w1 as never)) / 2;
    expect(tomada.rotation).toBeCloseTo(Math.atan2(0, -1), 9);
    expect(tomada.y).toBeCloseTo(meia, 9);
    expect(tomada.x).toBeCloseTo(1 + 0.038, 9);
    expect(s.project.componentFamilies?.fam_tomada_2p_t).toBeDefined();
    s.undo();
    expect(JSON.stringify(s.project.elements)).toBe(antes);
    expect(s.project.componentFamilies?.fam_tomada_2p_t).toBeUndefined();
  });

  it('o plano é puro: planejar não cria nada no projeto', () => {
    const s = cena();
    const antes = JSON.stringify(s.project);
    const plano = planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 }));
    expect(plano.criar).toHaveLength(2);
    expect(JSON.stringify(s.project)).toBe(antes);
  });

  it('face da direita: o ponto entra do outro lado da parede, virado para o outro lado', () => {
    const s = cena();
    const plano = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1, lado: 'direita' });
    const meia = wallThicknessOf(wallType(s.project, s.project.elements.w1 as never)) / 2;
    const tomada = el(s.project, plano.dispositivoId);
    expect(tomada.y).toBeCloseTo(-meia, 9);
    expect(tomada.rotation).toBeCloseTo(0, 9);
  });
});

describe('agrupar na mesma caixa', () => {
  it('interruptor perto da tomada (dentro de 60 mm) entra na mesma caixa, que vira 4x4, na mesma altura', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.03 });
    expect(i.agrupou).toBe(true);
    expect(i.trocouCaixa).toBe(true);
    expect(i.caixaId).toBe(t.caixaId);
    const caixa = el(s.project, t.caixaId);
    expect(caixa.familyId).toBe('fam_caixa_4x4');
    expect(el(s.project, i.dispositivoId).caixaId).toBe(caixa.id);
    // Ficha elet-fix-placa-aparencia: as placas 4×2 retrato da tomada e do interruptor medem 76 × 114 mm; alinhadas pelo
    // centro em 300 mm, a base hInst fica em 300 − 114 / 2 = 243 mm nos dois casos.
    expect(hInst(s.project, i.dispositivoId)).toBe(243);
    expect(hInst(s.project, t.dispositivoId)).toBe(243);
    // o segundo fica ao lado do primeiro, afastado em L (76 mm) ao longo da parede
    expect(Math.abs(el(s.project, i.dispositivoId).x - el(s.project, t.dispositivoId).x)).toBeCloseTo(0.076, 9);
    expect(s.project.componentFamilies?.fam_caixa_4x4).toBeDefined();
    s.undo();
    expect(el(s.project, t.caixaId).familyId).toBe('fam_caixa_4x2');
    expect(s.project.elements[i.dispositivoId ?? '']).toBeUndefined();
  });

  it('interruptor a mais de 60 mm da caixa: caixa nova, na altura do interruptor (1100)', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.5 });
    expect(i.agrupou).toBe(false);
    expect(i.caixaId).not.toBe(t.caixaId);
    expect(i.alturaMm).toBe(1100);
    expect(hInst(s.project, i.dispositivoId)).toBe(1043);
  });

  it('com a altura do clique conhecida (3D), caixa a mais de 60 mm de altura não recebe o ponto', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const longe = planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.01, alturaCliqueMm: 1100 }));
    expect(longe.agrupou).toBe(false);
    const perto = planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.01, alturaCliqueMm: 310 }));
    expect(perto.agrupou).toBe(true);
    expect(perto.caixaId).toBe(t.caixaId);
  });

  it('com agrupar falso (tecla Ctrl) nunca agrupa', () => {
    const s = cena();
    colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.01, agrupar: false });
    expect(i.agrupou).toBe(false);
  });

  it('Shift empilha em cima da caixa existente: altura + 100 mm, na mesma posição ao longo', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.01, empilhar: true });
    expect(i.agrupou).toBe(true);
    expect(i.alturaMm).toBe(400);
    expect(el(s.project, i.dispositivoId).x).toBeCloseTo(el(s.project, t.dispositivoId).x, 9);
  });

  it('acima do limite da caixa 4x4 (6): o sétimo vai para caixa nova, com aviso', () => {
    const s = cena();
    let ultimo: PlanoPontoNaParede | null = null;
    for (let k = 0; k < 7; k++) ultimo = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 + k * 0.001 });
    expect(ultimo?.agrupou).toBe(false);
    expect(ultimo?.avisos.join(' ')).toMatch(/limite 6/);
    const primeira = Object.values(s.project.elements).filter((c) => c.kind === 'component' && c.familyId === 'fam_caixa_4x4' && c.caixaId === undefined);
    expect(primeira).toHaveLength(1);
  });

  it('caixa 4x2 com eletroduto ligado não é trocada: o ponto entra nela e o plano avisa', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const p: Project = structuredClone(s.project);
    (p.elements[t.caixaId ?? ''] as Component).ligacoes = { a: { componenteId: 'eletroduto_qualquer', ligacaoId: 'a' } };
    const plano = planejarPontoNaParede(p, opcoes({ familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.01 }));
    expect(plano.agrupou).toBe(true);
    expect(plano.trocouCaixa).toBe(false);
    expect(plano.trocar).toEqual([]);
    expect(plano.avisos.join(' ')).toMatch(/mantida/);
  });
});

describe('caixa com eletroduto ligado (M51/M55)', () => {
  /** Altura (m) da face do lado esquerdo da parede e a cota (m) da porta da caixa (P/2 = 25 mm para dentro). */
  function alturaDaFace(s: ProjectStore): { y: number; yPorta: number } {
    const meia = wallThicknessOf(wallType(s.project, s.project.elements.w1 as never)) / 2;
    return { y: meia, yPorta: meia - 0.025 };
  }

  /** Eletroduto reto horizontal de `x0` a `x1` ligado à porta `a` da caixa, numa transação só de preparação. */
  function ligarEletroduto(s: ProjectStore, caixaId: Id, x0: number, x1: number, y: number, z: number): Id {
    const id = `e${++contador}`;
    s.transaction('Eletroduto de teste', () => {
      s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca('fam_eletroduto_rigido')!) });
      s.exec({
        type: 'addComponent',
        component: {
          id, kind: 'component', familyId: 'fam_eletroduto_rigido', typeId: 'dn20', levelId: 'lv_0',
          x: x0, y, z, rotation: x1 >= x0 ? 0 : Math.PI, inclinacao: [Math.PI / 2, 0], mirrored: false,
          values: { L: Math.abs(x1 - x0) * 1000, DN: 20 }, mark: id,
        },
      });
      s.exec({ type: 'connectComponents', a: id, ligacaoA: 'a', b: caixaId, ligacaoB: 'a' });
    });
    return id;
  }

  it('4x2 vira 4x4 com eletroduto ligado: a ponta vai para a porta nova, em 1 Ctrl+Z', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const { yPorta } = alturaDaFace(s);
    const e = ligarEletroduto(s, t.caixaId!, 1.05, 2.05, yPorta, 0.3);
    const antes = { x: el(s.project, e).x, L: el(s.project, e).values?.L };

    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.03 });
    expect(i.trocouCaixa).toBe(true);
    expect(i.avisos.join(' ')).not.toMatch(/mantida/);
    expect(el(s.project, t.caixaId).familyId).toBe('fam_caixa_4x4');
    expect(i.trocar.map((x) => x.id)).toEqual([t.caixaId, e]);
    const eletroduto = el(s.project, e);
    // Ficha elet-fix-placa-aparencia: placa 4×2 de 76 mm de largura desloca a caixa 4×4 e a porta do eletroduto;
    // a outra ponta fica em x = 2,05 m, então o trecho acompanha de 1,00 m para (2,05 − 1,124) = 0,926 m.
    expect(eletroduto.x).toBeCloseTo(1.124, 9);
    expect(eletroduto.values?.L).toBeCloseTo(926, 6);
    expect(eletroduto.ligacoes?.a?.componenteId).toBe(t.caixaId);

    s.undo();
    expect(el(s.project, t.caixaId).familyId).toBe('fam_caixa_4x2');
    expect(el(s.project, e).x).toBeCloseTo(antes.x!, 9);
    expect(el(s.project, e).values?.L).toBeCloseTo(antes.L as number, 6);
    expect(s.project.elements[i.dispositivoId ?? '']).toBeUndefined();
  });

  it('a 4x4 com eletroduto ligado cresce para o terceiro ponto e o trecho acompanha', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.03 });
    const { yPorta } = alturaDaFace(s);
    // Ficha elet-fix-placa-aparencia: a porta da caixa 4×4 com as placas 4×2 de 76 mm fica em x = 1,124 m.
    const e = ligarEletroduto(s, t.caixaId!, 1.124, 2.124, yPorta, 0.3);

    const terceiro = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1.03 });
    expect(terceiro.trocouCaixa).toBe(false);
    expect(terceiro.agrupou).toBe(true);
    expect(terceiro.caixaId).toBe(t.caixaId);
    expect(el(s.project, t.caixaId).familyId).toBe('fam_caixa_4x4');
    // A porta nova vai para x = 1,20 m e a outra ponta fica em 2,124 m: o trecho acompanha para 0,924 m.
    expect(el(s.project, e).x).toBeCloseTo(1.2, 9);
    expect(el(s.project, e).values?.L).toBeCloseTo(924, 6);
  });

  it('eletroduto que ficaria de costas para a porta nova: a caixa é mantida e o plano avisa', () => {
    const s = cena();
    const t = colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 });
    const { yPorta } = alturaDaFace(s);
    const e = ligarEletroduto(s, t.caixaId!, 1.05, 1.1, yPorta, 0.3);

    const i = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1.03 });
    expect(i.agrupou).toBe(true);
    expect(i.trocouCaixa).toBe(false);
    expect(i.trocar).toEqual([]);
    expect(i.avisos.join(' ')).toMatch(/mantida/);
    expect(el(s.project, t.caixaId).familyId).toBe('fam_caixa_4x2');
    expect(el(s.project, e).x).toBeCloseTo(1.05, 9);
    expect(el(s.project, e).values?.L).toBeCloseTo(50, 6);
    expect(el(s.project, i.dispositivoId).caixaId).toBe(t.caixaId);
  });
});

describe('notas de projeto e recusas', () => {
  it('mudar a altura do interruptor nas notas afeta só o novo', () => {
    const s = cena();
    const a = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 1 });
    s.exec({ type: 'setNotaProjeto', chave: 'altura.interruptor', valor: 1200 });
    const b = colocar(s, { familiaId: 'fam_interruptor_simples', posicaoAoLongo: 2 });
    expect(a.alturaMm).toBe(1100);
    expect(b.alturaMm).toBe(1200);
    expect(hInst(s.project, a.dispositivoId)).toBe(1043);
    expect(hInst(s.project, b.dispositivoId)).toBe(1143);
  });

  it('tecla Alt (média) e Shift (alta) usam as notas de bancada e de tomada alta', () => {
    const s = cena();
    expect(colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1, nivelAltura: 'media' }).alturaMm).toBe(1100);
    expect(colocar(s, { familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 3, nivelAltura: 'alta' }).alturaMm).toBe(1700);
  });

  it('parede curva ou inclinada, posição fora da parede e família inexistente recusam com o motivo', () => {
    const curva = cena({ sag: 0.5 });
    expect(planejarPontoNaParede(curva.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 })).motivo).toMatch(/curva/);
    const inclinada = cena({ tilt: 10 });
    expect(planejarPontoNaParede(inclinada.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1 })).motivo).toMatch(/inclinada/);
    const s = cena();
    expect(planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 9 })).ok).toBe(false);
    expect(planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_que_nao_existe', posicaoAoLongo: 1 })).ok).toBe(false);
    expect(planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 1, paredeId: 'nao_existe' })).motivo).toMatch(/parede/i);
    expect(comandosDoPlano(planejarPontoNaParede(s.project, opcoes({ familiaId: 'fam_tomada_2p_t', posicaoAoLongo: 9 })))).toEqual([]);
  });
});

describe('localizarParedeNoPonto', () => {
  it('acha a parede, a posição ao longo e o lado do clique', () => {
    const s = cena();
    expect(localizarParedeNoPonto(s.project, 'lv_0', { x: 2, y: 0.2 })).toEqual({ paredeId: 'w1', posicaoAoLongo: 2, lado: 'esquerda' });
    expect(localizarParedeNoPonto(s.project, 'lv_0', { x: 2, y: -0.2 })?.lado).toBe('direita');
    expect(localizarParedeNoPonto(s.project, 'lv_0', { x: 2, y: 3 })).toBeNull();
  });
});
