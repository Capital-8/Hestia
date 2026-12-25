/**
 * Armadura e folha da rampa reta: o mesmo cálculo da escada, sem degraus. Projetos criados pela ferramenta Rampa, salvos
 * e reabertos; o corte é comparado com o corpo 3D e cada barra com a barra do modelo.
 */
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { pointInRing } from '@hestia/geom';
import {
  barrasDoElemento,
  createEmptyProject,
  encontroDoLance,
  gerarArmaduraEstrutural,
  lancesDaEscada,
  MENSAGEM_RAMPA_NAO_RETA,
  posicoesComBarrasDoElemento,
  ProjectStore,
  projetoComRampas,
  stairBaseZ,
  stairTopZ,
  vigaNoCanto,
  vizinhosDaEscada,
  type ArmaduraBarra,
  type Project,
  type Ramp,
  type Stair,
} from '@hestia/model';
import { rampBody, resolveRamps } from '../packages/engine/src/index.ts';
import { detalharEscada } from '../packages/render/src/detalhamento/escada.ts';
import { scheduleTableContent } from '../packages/render/src/sheet/scheduleTables.ts';
import { coletarArmadurasDoProjeto } from '../packages/render/src/model3d/armaduraOverlay.ts';
import { clickAt, makeEnv, tool } from '../packages/tools/src/testEnv.ts';
import { CASOS } from './escada/basicos.ts';
import { concretoDe, conferirCobrimento, distancia, TOL } from './escada/cobrimento.ts';
import { salvarEReabrir } from './escada/projetos.ts';
import { PALETAS, larguraTextoMm } from '../packages/render/src/detalhamento/estilo.ts';
import { problemasDeTexto } from './escada/textos.ts';
import { CASOS_RAMPA, CASOS_RAMPA_SUPERIOR, comSuperior, NEGATIVA } from './escada/rampas.ts';

const comprimento = (b: ArmaduraBarra): number =>
  b.pontos.slice(1).reduce((t, q, i) => t + Math.hypot(q[0] - b.pontos[i]![0], q[1] - b.pontos[i]![1], q[2] - b.pontos[i]![2]), 0);
const semId = (barras: ArmaduraBarra[]) => barras.map((b) => ({ ...b, id: '' }));

function lancesDe(projeto: Project, id: string) {
  const p = projetoComRampas(projeto);
  const s = p.elements[id] as Stair;
  const tipo = p.stairTypes[s.typeId]!;
  const z0 = stairBaseZ(p, s);
  const z1 = stairTopZ(p, s);
  const lances = lancesDaEscada(s, tipo, z0, z1);
  return { s, tipo, z0, lances, viz: vizinhosDaEscada(p, s, z0, z1) };
}

/** Faixa de cotas do concreto desenhado na vertical `x`. */
function faixa(aneis: Vec2[][], x: number): [number, number] {
  const ys = aneis.flatMap((r) => r.flatMap((a, i) => {
    const b = r[(i + 1) % r.length]!;
    return (a.x - x) * (b.x - x) < 0 ? [a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)] : [];
  }));
  return [Math.min(...ys), Math.max(...ys)];
}

describe('rampa reta no detalhamento estrutural', () => {
  it.each([...CASOS_RAMPA, ...CASOS_RAMPA_SUPERIOR])('%s: corte igual ao 3D, barras com cobrimento, C e tabela', (_nome, criar) => {
    const o = criar();
    const { projeto } = salvarEReabrir(o.store.project);
    const { tipo, s: stair, z0, lances, viz } = lancesDe(projeto, o.stairId);
    const corpo = rampBody(resolveRamps(projeto).find((r) => r.id === o.stairId)!).pieces;
    const folha = detalharEscada(projeto, o.stairId, { lang: 'pt', perfil: 'cor' });
    expect(folha.avisos).toEqual([]);
    const cortes = folha.desenhos.filter((d) => d.tipo === 'corte');
    expect(cortes).toHaveLength(lances.length);
    const todas = barrasDoElemento(projeto, o.stairId);
    expect(todas.length).toBeGreaterThan(0);

    cortes.forEach((corte, i) => {
      const l = lances[i]!;
      const aneis = concretoDe(corte);
      const canto = (lado: 'ini' | 'fim') => vigaNoCanto(encontroDoLance(stair, tipo, lances, viz, l, lado).naLinha(0.5));
      const [vIni, vFim] = [canto('ini'), canto('fim')];
      let amostras = 0;
      for (let x = 0.0061; x < l.L - 0.004; x += 0.0137) {
        if ((vIni && x < -vIni.u0 + 0.002) || (vFim && x > l.L + vFim.u0 - 0.002)) continue;
        const q = l.ponto(x, 0.5);
        const peca = corpo.find((c) => c.kind === 'flight' && c.componentIndex === l.ci && pointInRing(q, c.polygon));
        if (!peca) continue;
        const fundo = peca.bottom.a * q.x + peca.bottom.b * q.y + peca.bottom.c - z0;
        const topo = peca.top.a * q.x + peca.top.b * q.y + peca.top.c - z0;
        const d = faixa(aneis, x);
        amostras++;
        expect(Math.abs(d[1] - topo), `${corte.id} topo em s=${x.toFixed(3)}`).toBeLessThan(TOL);
        // Abaixo do piso de saída o corte mostra a laje ou a viga, que são outros elementos.
        expect(Math.abs(Math.max(d[0], 0) - Math.max(fundo, 0)), `${corte.id} fundo em s=${x.toFixed(3)}`).toBeLessThan(TOL);
      }
      expect(amostras).toBeGreaterThan(50);

      const modelo = todas.map((b) => ({ b, pts: b.pontos.map((q) => ({ x: (q[0] - l.origem.x) * l.eixo.x + (q[1] - l.origem.y) * l.eixo.y, y: q[2] - z0 })) }));
      const linhas = corte.lista.strokes.filter((x) => x.role === 'barra' || x.role === 'barra-negativa');
      expect(linhas.length).toBeGreaterThan(0);
      conferirCobrimento(corte, linhas, aneis, modelo);
      // Nenhum ponto de barra atravessada encosta em outro.
      const pontos = corte.lista.fills.filter((f) => f.color === PALETAS.cor.barra || f.color === PALETAS.cor.negativa).map((f) => {
        const pts = f.polygons[0]![0]!;
        const c = { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length };
        return { ...c, r: Math.hypot(pts[0]!.x - c.x, pts[0]!.y - c.y) };
      });
      pontos.forEach((a, k) => {
        for (const b of pontos.slice(k + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y), `${corte.id} pontos se tocam em ${a.x.toFixed(3)},${a.y.toFixed(3)}`).toBeGreaterThan(a.r + b.r);
      });
      for (const linha of linhas) for (const q of linha.pts) expect(Math.min(...modelo.map((m) => distancia(q, m.pts))), `${corte.id} barra solta`).toBeLessThan(0.006);
    });

    for (const b of todas) expect(Math.abs(b.comprimentoM - comprimento(b)), 'soma dos trechos').toBeLessThan(0.006);
    expect(coletarArmadurasDoProjeto(projeto).barras.filter((b) => b.elementoKind === 'stair')).toHaveLength(todas.length);
    const posicoes = posicoesComBarrasDoElemento(projeto, o.stairId);
    expect(posicoes.reduce((n, p) => n + p.posicao.quantidade, 0)).toBe(todas.length);
    const soma = todas.reduce((t, b) => t + b.comprimentoM, 0);
    const naTabela = posicoes.reduce((t, p) => t + p.posicao.quantidade * p.posicao.comprimentoUnitarioM, 0);
    expect(Math.abs(naTabela - soma) / soma).toBeLessThan(0.01);
  });

  it.each([...CASOS_RAMPA, ...CASOS_RAMPA_SUPERIOR])('%s: textos, marcas de corte e níveis livres na planta', (_nome, criar) => {
    const o = criar();
    const { projeto } = salvarEReabrir(o.store.project);
    const desenhos = detalharEscada(projeto, o.stairId, { lang: 'pt', perfil: 'cor' }).desenhos.filter((d) => d.tipo === 'corte' || d.tipo === 'planta');
    expect(desenhos.flatMap((d) => problemasDeTexto(d).map((x) => `${d.id}: ${x}`)).join('\n')).toBe('');
    const { lances } = lancesDe(projeto, o.stairId);
    const girada = Math.abs(lances[0]!.eixo.y) > 1e-6;
    const ys = lances.flatMap((l) => [l.ponto(0, 0).y, l.ponto(0, 1).y]);
    const largura = Math.max(...ys) - Math.min(...ys);
    const achados: string[] = [];
    for (const planta of desenhos.filter((d) => d.tipo === 'planta')) {
      const barras = planta.lista.strokes.filter((s) => s.role === 'barra' || s.role === 'barra-negativa').flatMap((s) => s.pts.slice(1).map((b, i) => [s.pts[i]!, b] as const));
      for (const t of planta.lista.labels.filter((x) => x.papel?.fontMm && x.rotation === undefined)) {
        const m = t.papel!.escala! / 1000;
        const w = larguraTextoMm(t.text, t.papel!.fontMm!) * m;
        const x0 = t.center ? t.at.x - w / 2 : t.at.x;
        // Meio milímetro de respiro entre a barra e o texto deitado (letras de corte, níveis, nomes dos lances).
        const sobre = barras.some(([a, b]) => Array.from({ length: 201 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / 200, y: a.y + ((b.y - a.y) * k) / 200 }))
          .some((q) => q.x > x0 - m / 2 && q.x < x0 + w + m / 2 && q.y > t.at.y - m / 2 && q.y < t.at.y + t.papel!.fontMm! * 0.7 * m + m / 2));
        if (sobre) achados.push(`${planta.id}: barra encosta em "${t.text}"`);
      }
      // A chamada da barra atravessada fica dentro da largura da rampa (a planta começa no canto dela).
      if (girada) continue;
      for (const t of planta.lista.labels.filter((x) => Math.abs(Math.abs(x.rotation ?? 0) - 90) < 1 && / N\d+ /.test(x.text))) {
        const meia = (larguraTextoMm(t.text, t.papel!.fontMm!) * t.papel!.escala!) / 2000;
        if (t.at.y - meia < -0.001 || t.at.y + meia > largura + 0.001) achados.push(`${planta.id}: "${t.text}" fora da rampa`);
      }
    }
    expect(achados.join('\n')).toBe('');
  });

  it('o quadro de aço de uma folha só de rampas (ou só de escadas) diz de quem é a soma', () => {
    for (const [criar, grupo] of [[CASOS_RAMPA[1]![1], 'Rampas'], [CASOS[1]![1], 'Escadas']] as const) {
      const o = criar();
      const titulo = scheduleTableContent(o.store.project, { kind: 'scheduleTable', table: 'resumoAco', elementoIds: [o.stairId] }, 'pt').title;
      expect(titulo).toBe(`Resumo de aço - ${grupo}, Térreo (1 peça)`);
    }
  });

  it('armadura superior desligada por padrão; ligar e desligar volta ao que era, e sem o campo nada é gravado', () => {
    const o = CASOS_RAMPA[1]![1]();
    const antes = { barras: barrasDoElemento(o.store.project, o.stairId), folha: detalharEscada(o.store.project, o.stairId, { lang: 'pt' }) };
    expect(antes.barras.some((b) => b.negativaApoio)).toBe(false);
    comSuperior(o, { saida: NEGATIVA, chegada: NEGATIVA });
    const ligada = barrasDoElemento(o.store.project, o.stairId);
    expect(ligada.some((b) => b.negativaApoio)).toBe(true);
    expect(semId(ligada.filter((b) => !b.negativaApoio))).toEqual(semId(antes.barras));
    comSuperior(o, undefined);
    const { texto, projeto } = salvarEReabrir(o.store.project);
    expect(texto).not.toContain('armaduraApoioSuperior');
    expect(texto).not.toContain('rampa:');
    expect(barrasDoElemento(projeto, o.stairId)).toEqual(antes.barras);
    expect(detalharEscada(projeto, o.stairId, { lang: 'pt' })).toEqual(antes.folha);
  });

  it('a própria da rampa substitui a do tipo; copiar leva e desfazer volta', () => {
    const o = CASOS_RAMPA[1]![1]();
    const antes = barrasDoElemento(o.store.project, o.stairId);
    o.store.exec({ type: 'updateElements', ids: [o.stairId], patch: { armaduraApoioSuperior: { saida: NEGATIVA } } });
    const apoiosUsados = [...new Set(barrasDoElemento(o.store.project, o.stairId).flatMap((b) => (b.negativaApoio ? [b.negativaApoio] : [])))];
    expect(apoiosUsados).toEqual(['saida']);
    o.store.exec({ type: 'transform', ids: [o.stairId], transform: { kind: 'translate', d: { x: 0, y: 5 } }, copy: { idMap: { [o.stairId]: 'rp_copia' } } } as never);
    expect((o.store.project.elements['rp_copia'] as Ramp).armaduraApoioSuperior).toEqual({ saida: NEGATIVA });
    o.store.undo();
    o.store.undo();
    expect(barrasDoElemento(o.store.project, o.stairId)).toEqual(antes);
  });

  it('chegada com viga: a barra superior fica só na viga, com a perna para baixo', () => {
    const o = comSuperior(CASOS_RAMPA[1]![1](), { chegada: NEGATIVA });
    const l = lancesDe(o.store.project, o.stairId).lances[0]!;
    const u = (q: readonly number[]): number => (q[0]! - l.origem.x) * l.eixo.x + (q[1]! - l.origem.y) * l.eixo.y - l.L;
    const principais = barrasDoElemento(o.store.project, o.stairId).filter((b) => b.negativaApoio && b.papel === 'longitudinal');
    expect(principais.length).toBeGreaterThan(0);
    for (const b of principais) {
      // Sobe no lance, deita no topo, atravessa a viga e só desce junto da face oposta.
      expect(b.pontos).toHaveLength(4);
      const [, deita, dobra, fim] = b.pontos as unknown as [number[], number[], number[], number[]];
      expect(dobra[2]!).toBeCloseTo(deita[2]!, 6);
      expect(fim[2]!).toBeLessThan(dobra[2]! - 0.05);
      expect(u(dobra)).toBeGreaterThan(0.15 - 0.025 - 3 * 0.008);
      expect(Math.max(...b.pontos.map(u))).toBeLessThan(0.15 - 0.025);
    }
  });

  it('rampa em L não tem detalhamento: avisa e não gera barras; sem rampa o projeto é o mesmo', () => {
    const store = new ProjectStore(createEmptyProject());
    expect(projetoComRampas(store.project)).toBe(store.project);
    const ctx = makeEnv(store);
    ctx.options.ramp = { shape: 'lshape', turn: 'left', mode: 'length', width: 1.2 } as never;
    const t = tool('ramp', ctx.env);
    for (const [x, y] of [[0, 0], [8, 0], [8, 8]] as const) clickAt(t, x, y);
    const rampa = Object.values(store.project.elements).find((e): e is Ramp => e.kind === 'ramp')!;
    expect(rampa.shape).toBe('lshape');
    expect(gerarArmaduraEstrutural(store.project, rampa).avisos).toEqual([MENSAGEM_RAMPA_NAO_RETA]);
    expect(barrasDoElemento(store.project, rampa.id)).toEqual([]);
    expect(detalharEscada(store.project, rampa.id, { lang: 'pt' })).toMatchObject({ desenhos: [], avisos: ['rampa-nao-reta'] });
  });
});
