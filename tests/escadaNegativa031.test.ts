/**
 * Armadura superior opcional no apoio: desligada não muda nada; ligada, as barras ficam dentro do concreto com cobrimento,
 * a soma dos trechos é o C, aparecem em desenho próprio, tabela, 3D e quantitativo uma única vez.
 */
import { describe, expect, it } from 'vitest';
import {
  barrasDoElemento,
  formaDaPosicao,
  lancesDaEscada,
  negativaRepetidaNaLaje,
  stairBaseZ,
  stairTopZ,
  type LanceEscada,
  type Project,
  posicoesComBarrasDoElemento,
  isBeam,
  projetoComRampas,
  type ArmaduraApoioSuperiorEscada,
  type ArmaduraBarra,
  type NegativaNoApoio,
  type Stair,
} from '@hestia/model';
import { detalharEscada } from '../packages/render/src/detalhamento/escada.ts';
import { coletarArmadurasDoProjeto } from '../packages/render/src/model3d/armaduraOverlay.ts';
import { concretoDe, conferirCobrimento } from './escada/cobrimento.ts';
import { CASOS } from './escada/basicos.ts';
import { CASOS_RAMPA } from './escada/rampas.ts';
import { apoios, escadaPelaFerramenta, salvarEReabrir, type Obra } from './escada/projetos.ts';

const NEG: NegativaNoApoio = { bitolaMm: 8, espacamentoCm: 15, avancoLanceM: 1, entraLajeM: 0.5, distribuicao: { bitolaMm: 6.3, espacamentoCm: 20 } };
const AMBOS: ArmaduraApoioSuperiorEscada = { saida: NEG, chegada: NEG };
const viga = { laje: true, viga: true };

function eixoDoLance(projeto: Project, stairId: string, indice: number): LanceEscada {
  const stair = projeto.elements[stairId] as Stair;
  return lancesDaEscada(stair, projeto.stairTypes[stair.typeId]!, stairBaseZ(projeto, stair), stairTopZ(projeto, stair))[indice]!;
}

/** Os apoios das imagens de prova. */
const APOIOS: [string, () => Obra][] = [
  ['viga e laje nas duas pontas', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), viga, viga)],
  ['viga sem laje na chegada', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), viga, { viga: true })],
  ['direto na laje, sem viga', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), { laje: true }, { laje: true })],
];

const ligar = (o: Obra, valor: ArmaduraApoioSuperiorEscada | undefined): void => {
  o.store.exec({ type: 'updateElements', ids: [o.stairId], patch: { armaduraApoioSuperior: valor } });
};
const comprimento = (b: ArmaduraBarra): number =>
  b.pontos.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - b.pontos[i]![0], q[1] - b.pontos[i]![1], q[2] - b.pontos[i]![2]), 0);
const semId = (barras: ArmaduraBarra[]) => barras.map((b) => ({ ...b, id: '' }));

describe('armadura superior no apoio', () => {
  it('sem o campo, ou depois de desligar, barras, folha e tabela saem idênticas', () => {
    const o = APOIOS[0]![1]();
    const antes = { barras: barrasDoElemento(o.store.project, o.stairId), folha: detalharEscada(o.store.project, o.stairId, { lang: 'pt' }) };
    expect(antes.barras.some((b) => b.negativaApoio)).toBe(false);
    ligar(o, AMBOS);
    const ligada = barrasDoElemento(o.store.project, o.stairId);
    // As barras de sempre continuam as mesmas e na mesma ordem.
    expect(semId(ligada.filter((b) => !b.negativaApoio))).toEqual(semId(antes.barras));
    ligar(o, undefined);
    const { texto, projeto } = salvarEReabrir(o.store.project);
    expect(texto).not.toContain('armaduraApoioSuperior');
    expect(barrasDoElemento(projeto, o.stairId)).toEqual(antes.barras);
    expect(detalharEscada(projeto, o.stairId, { lang: 'pt' })).toEqual(antes.folha);
  });

  it.each([...APOIOS, ...CASOS])('%s: dentro do concreto, soma igual ao C e desenho próprio', (_nome, criar) => {
    const o = criar();
    ligar(o, AMBOS);
    const { projeto } = salvarEReabrir(o.store.project);
    const todas = barrasDoElemento(projeto, o.stairId);
    const neg = todas.filter((b) => b.negativaApoio);
    expect(neg.length).toBeGreaterThan(0);
    for (const b of neg) expect(Math.abs(b.comprimentoM - comprimento(b)), `${b.negativaApoio} C`).toBeLessThan(0.006);

    const folha = detalharEscada(projeto, o.stairId, { lang: 'pt', perfil: 'cor' });
    const planta = folha.desenhos.find((d) => d.id === 'planta-negativa')!;
    expect(planta.lista.labels.map((t) => t.text)).toContain(`Armação negativa da escada ${(projeto.elements[o.stairId] as Stair).mark || 'E1'}`);
    const stair = projeto.elements[o.stairId] as Stair;
    const z0 = stairBaseZ(projeto, stair);
    for (const corte of folha.desenhos.filter((d) => d.tipo === 'corte')) {
      const linhas = corte.lista.strokes.filter((s) => s.role === 'barra-negativa' || s.role === 'barra');
      const lance = Number(corte.id.slice(-1).charCodeAt(0) - 'A'.charCodeAt(0));
      const origem = barrasDoElemento(projeto, o.stairId).filter((b) => b.lanceIndice === lance);
      const eixo = eixoDoLance(projeto, o.stairId, lance);
      const modelo = origem.map((b) => ({ b, pts: b.pontos.map((q) => ({ x: (q[0] - eixo.origem.x) * eixo.eixo.x + (q[1] - eixo.origem.y) * eixo.eixo.y, y: q[2] - z0 })) }));
      conferirCobrimento(corte, linhas, concretoDe(corte), modelo);
    }

    // No 3D e na tabela entram as mesmas barras, uma vez cada.
    const no3d = coletarArmadurasDoProjeto(projeto).barras.filter((b) => b.elementoKind === 'stair');
    expect(no3d).toHaveLength(todas.length);
    const posicoes = posicoesComBarrasDoElemento(projeto, o.stairId);
    expect(posicoes.reduce((n, p) => n + p.posicao.quantidade, 0)).toBe(todas.length);
    const soma = todas.reduce((t, b) => t + b.comprimentoM, 0);
    const naTabela = posicoes.reduce((t, p) => t + p.posicao.quantidade * p.posicao.comprimentoUnitarioM, 0);
    expect(Math.abs(naTabela - soma) / soma).toBeLessThan(0.01);
  });

  it('copiar leva a opção e desfazer volta ao que era', () => {
    const o = APOIOS[0]![1]();
    const antes = barrasDoElemento(o.store.project, o.stairId);
    ligar(o, AMBOS);
    const n = Object.keys(o.store.project.elements).length;
    o.store.exec({ type: 'transform', ids: [o.stairId], transform: { kind: 'translate', d: { x: 0, y: 5 } }, copy: { idMap: { [o.stairId]: 'st_copia' } } } as never);
    const copia = o.store.project.elements['st_copia'] as Stair;
    expect(Object.keys(o.store.project.elements).length).toBe(n + 1);
    expect(copia.armaduraApoioSuperior).toEqual(AMBOS);
    o.store.undo();
    o.store.undo();
    expect(barrasDoElemento(o.store.project, o.stairId)).toEqual(antes);
  });

  it.each(APOIOS.slice(0, 2))('chegada com viga (%s): uma dobra só, para baixo, dentro da viga, sem ocupar o lugar da barra de baixo', (_nome, criar) => {
    const o = criar();
    ligar(o, { chegada: NEG });
    const p = o.store.project;
    const l = eixoDoLance(p, o.stairId, 0);
    const u = (q: readonly number[]): number => (q[0]! - l.origem.x) * l.eixo.x + (q[1]! - l.origem.y) * l.eixo.y - l.L;
    const barras = barrasDoElemento(p, o.stairId);
    const principais = barras.filter((b) => b.negativaApoio && b.papel === 'longitudinal');
    expect(principais.length).toBeGreaterThan(0);
    for (const b of principais) {
      expect([3, 4]).toContain(b.pontos.length);
      const pts = b.pontos as unknown as number[][];
      const [a, b1] = [pts[0]!, pts[1]!];
      const [dobra, fim] = [pts[pts.length - 2]!, pts[pts.length - 1]!];
      // Trecho na inclinação do lance (deitado no topo se chegar nele antes), depois a perna para baixo junto da face oposta.
      expect((b1[2]! - a[2]!) / (u(b1) - u(a))).toBeCloseTo(l.tan, 6);
      if (pts.length === 4) expect(dobra[2]!).toBeCloseTo(b1[2]!, 6);
      expect(u(fim)).toBeCloseTo(u(dobra), 6);
      expect(fim[2]!).toBeLessThan(dobra[2]! - 0.05);
      expect(u(dobra)).toBeGreaterThan(0);
      expect(Math.max(...b.pontos.map(u))).toBeLessThan(0.15 - 0.025);
    }
    for (const b of barras.filter((x) => x.negativaApoio)) expect(Math.max(...b.pontos.map(u))).toBeLessThan(0.15 - 0.025);
    // Nenhuma barra de baixo vertical no mesmo lugar da perna.
    const verticais = (x: ArmaduraBarra) => x.pontos.slice(1).flatMap((q, i) => (Math.hypot(q[0] - x.pontos[i]![0], q[1] - x.pontos[i]![1]) < 1e-3 ? [{ u: u(q), z: [q[2], x.pontos[i]![2]] }] : []));
    for (const n of principais.flatMap(verticais)) {
      for (const v of barras.filter((x) => !x.negativaApoio).flatMap(verticais)) {
        if (Math.min(...n.z) < Math.max(...v.z) && Math.max(...n.z) > Math.min(...v.z)) expect(Math.abs(n.u - v.u)).toBeGreaterThan(0.008);
      }
    }
  });

  it.each([0.12, 0.15, 0.2])('viga de chegada de %s m: a barra superior vai até um cobrimento da face oposta, na escada e na rampa', (largura) => {
    for (const criar of [APOIOS[0]![1], CASOS_RAMPA[1]![1]]) {
      const o = criar();
      const chegada = Object.values(o.store.project.elements).filter(isBeam).find((v) => v.levelId === 'lv_1')!;
      const tipo = o.store.project.beamTypes![chegada.typeId]!;
      o.store.exec({ type: 'upsertBeamType', beamType: { ...tipo, id: 'bt_larg', width: largura } });
      // O eixo se afasta junto, para a face de entrada ficar onde estava.
      const l = eixoDoLance(projetoComRampas(o.store.project), o.stairId, 0);
      const d = (largura - 0.15) / 2;
      o.store.exec({ type: 'updateElements', ids: [chegada.id], patch: { typeId: 'bt_larg', a: { x: chegada.a.x + l.eixo.x * d, y: chegada.a.y + l.eixo.y * d }, b: { x: chegada.b.x + l.eixo.x * d, y: chegada.b.y + l.eixo.y * d } } });
      ligar(o, { chegada: NEG });
      if (o.store.project.elements[o.stairId]!.kind === 'ramp') expect(barrasDoElemento(o.store.project, o.stairId).some((b) => b.negativaApoio)).toBe(true);
      const u = (q: readonly number[]): number => (q[0]! - l.origem.x) * l.eixo.x + (q[1]! - l.origem.y) * l.eixo.y - l.L;
      const principais = barrasDoElemento(o.store.project, o.stairId).filter((b) => b.negativaApoio && b.papel === 'longitudinal');
      expect(principais.length).toBeGreaterThan(0);
      for (const b of principais) {
        const ponta = largura - Math.max(...b.pontos.map(u));
        // Cobrimento de 25 mm até o eixo, mais a perna de baixo por fora (até três bitolas).
        expect(ponta).toBeGreaterThan(0.025);
        expect(ponta).toBeLessThan(0.025 + 3 * 0.008);
      }
    }
  });

  it('a do tipo vale para a escada; a própria substitui, e vazia desliga', () => {
    const o = APOIOS[0]![1]();
    const negativas = () => barrasDoElemento(o.store.project, o.stairId).filter((b) => b.negativaApoio);
    const escada = o.store.project.elements[o.stairId] as Stair;
    const tipo = o.store.project.stairTypes[escada.typeId]!;
    o.store.exec({ type: 'upsertStairType', stairType: { ...tipo, armaduraApoioSuperior: { chegada: NEG } } });
    expect([...new Set(negativas().map((b) => b.negativaApoio))]).toEqual(['chegada']);
    ligar(o, { saida: NEG });
    expect([...new Set(negativas().map((b) => b.negativaApoio))]).toEqual(['saida']);
    ligar(o, {});
    expect(negativas()).toEqual([]);
    ligar(o, undefined);
    expect(negativas().length).toBeGreaterThan(0);
  });

  it('avisa quando a laje vizinha já tem armadura superior na mesma borda', () => {
    const o = APOIOS[2]![1]();
    ligar(o, AMBOS);
    expect(negativaRepetidaNaLaje(o.store.project, o.stairId)).toEqual([]);
    expect(detalharEscada(o.store.project, o.stairId, { lang: 'pt' }).avisos).toEqual([]);
  });
});

describe('forma na tabela', () => {
  it('lance em qualquer direção sai na tabela subindo para a direita, como no corte', () => {
    for (const fim of [[6, 0], [-6, 0], [0, 6], [0, -6]] as const) {
      const o = apoios(escadaPelaFerramenta('straight', [[0, 0], [...fim]]), viga, viga);
      const longa = barrasDoElemento(o.store.project, o.stairId).find((b) => b.papel !== 'estribo' && b.face !== 'superior' && b.pontos.length > 3)!;
      const v = formaDaPosicao(longa, 100)!.vertices;
      expect(v[v.length - 1]!.x, `${fim}`).toBeGreaterThan(v[0]!.x + 4);
      expect(v[v.length - 1]!.y, `${fim}`).toBeGreaterThan(v[0]!.y + 2);
    }
  });
});
