/**
 * Prova dos defeitos de planta gerada que derrubam a nota: pilar na boca da garagem (>= 2,4 m livres por vaga),
 * ilha a menos de 0,9 m nas pontas, escrivaninha a menos de 1,25 m da cama e dente de fachada entre 0 e 0,9 m.
 * Mede as plantas geradas de vários programas e variações, nos dois tipos (térrea e sobrado).
 */
import { createActionRegistry, type ActionContext, type JsonValue, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, isColumn, type Command, type Project } from '@hestia/model';
import { resolveRooms } from '@hestia/engine';
import { beforeAll, describe, expect, it } from 'vitest';
import { modelActions } from '../index.ts';
import { comprimentoEscadaU, lerProgramaDaCasa } from './programa.ts';
import { gerarPlantas, pilaresDeTransicao, type Solucao } from './gerar.ts';
import { movel, type Movel } from './mobilia/espaco.ts';
import { defeitosDaPlanta, dentes } from './medidas.ts';
import type { GeometriaPavimento } from './geometria.ts';
import type { Planta, Ret } from './tipos.ts';

const registry = createActionRegistry(modelActions);

interface PlantaGerada {
  readonly tipo: 'térrea' | 'sobrado';
  readonly programa: string;
  readonly variacao: number;
  readonly solucao: Solucao;
}

const caixaDoMovel = (m: Movel): Ret => {
  const emPe = m.frente === 'L' || m.frente === 'O';
  const w = emPe ? m.P : m.L;
  const h = emPe ? m.L : m.P;
  return { x0: m.x - w / 2, y0: m.y - h / 2, x1: m.x + w / 2, y1: m.y + h / 2 };
};

const distanciaEntre = (a: Ret, b: Ret): number =>
  Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));

const plantas: PlantaGerada[] = [];

beforeAll(() => {
  const vazio = createEmptyProject('prova-casas', 'pt');
  const escada = comprimentoEscadaU(vazio, 3);
  const programas: { nome: string; tipo: 'térrea' | 'sobrado'; params: Record<string, JsonValue> }[] = [
    {
      nome: 'C2',
      tipo: 'térrea',
      params: { quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true, lavanderia: true, telhado: true, largura: 14, profundidade: 10 },
    },
    {
      nome: 'C4',
      tipo: 'térrea',
      params: { quartos: 4, suites: 3, banheiros: 4, cozinhaIntegrada: true, lavanderia: false, telhado: true, largura: 18.5, profundidade: 11.5 },
    },
    {
      nome: 'S2',
      tipo: 'sobrado',
      params: { quartosSuperior: 2, suites: 1, banheirosSuperior: 2, cozinhaIntegrada: true, lavabo: true, lavanderia: true, telhado: true },
    },
    {
      nome: 'S4',
      tipo: 'sobrado',
      params: { quartosSuperior: 4, suites: 2, banheirosSuperior: 4, cozinhaIntegrada: true, lavabo: true, lavanderia: false, telhado: true },
    },
  ];
  for (const { nome, tipo, params } of programas) {
    const pavimentos: 1 | 2 = tipo === 'sobrado' ? 2 : 1;
    const base = lerProgramaDaCasa(params, pavimentos).programa;
    const largura = params['largura'] as number | undefined;
    const profundidade = params['profundidade'] as number | undefined;
    const programa = {
      ...base,
      larguraMax: largura ?? 16,
      profundidadeMax: profundidade ?? 24,
      ...(largura !== undefined && profundidade !== undefined ? { larguraFixa: true } : {}),
      comprimentoEscada: escada,
    };
    gerarPlantas(programa, 6).forEach((solucao, variacao) => plantas.push({ tipo, programa: nome, variacao, solucao }));
  }
}, 120_000);

interface ProjetoGerado {
  readonly id: string;
  readonly tipo: 'térrea' | 'sobrado';
  readonly vagas: number;
  readonly projeto: Project;
  readonly nivel: string;
}

async function gerarProjeto(id: string, acao: string, params: Record<string, unknown>, tipo: 'térrea' | 'sobrado', vagas: number, nivel: string): Promise<ProjetoGerado> {
  const p = createEmptyProject('prova', 'pt');
  let seq = 0;
  const ctx: ActionContext = { sessionId: 'prova', pluginId: null, rev: 1, read: () => structuredClone(p) as unknown as ProjectSnapshot, newId: (x) => `${x}_${++seq}` };
  const saida = await registry.run(acao, params as never, ctx);
  for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(p, c);
  return { id, tipo, vagas, projeto: p, nivel };
}

const C2 = { levelId: 'lv_0', quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true, lavanderia: true, telhado: true, largura: 14, profundidade: 10 };
const S2 = { terreoLevelId: 'lv_0', superiorLevelId: 'lv_1', quartosSuperior: 2, suites: 1, banheirosSuperior: 2, cozinhaIntegrada: true, lavabo: true, lavanderia: true, telhado: true };

describe('defeitos de planta gerada', () => {
  it('1. garagem com pelo menos 2,4 m livres por vaga na boca, sem pilar no meio', async () => {
    const casos: ProjetoGerado[] = [];
    for (const variacao of [0, 1, 2, 3]) {
      casos.push(await gerarProjeto(`C2-v${variacao}`, 'casa.criar', { ...C2, variacao }, 'térrea', 1, 'lv_0'));
      casos.push(await gerarProjeto(`S2-v${variacao}`, 'sobrado.criar', { ...S2, variacao }, 'sobrado', 1, 'lv_0'));
    }
    casos.push(await gerarProjeto('C-dupla', 'casa.criar', { levelId: 'lv_0', quartos: 3, suites: 1, banheiros: 2, cozinhaIntegrada: true, lavanderia: true, telhado: true, largura: 16, profundidade: 11, garagem: 2, variacao: 0 }, 'térrea', 2, 'lv_0'));

    for (const caso of casos) {
      const ambientes = resolveRooms(caso.projeto, caso.nivel);
      const garagem = ambientes.find((a) => String((caso.projeto.elements[a.roomId] as { name?: string } | undefined)?.name ?? '').toLowerCase().includes('garagem'));
      expect(garagem, `${caso.id}: garagem`).toBeDefined();
      const contorno = garagem!.polygon![0]!;
      const x0 = Math.min(...contorno.map((q) => q.x));
      const x1 = Math.max(...contorno.map((q) => q.x));
      const yFrente = Math.min(...contorno.map((q) => q.y));
      const pilares = Object.values(caso.projeto.elements)
        .filter(isColumn)
        .filter((c) => c.levelId === caso.nivel)
        .filter((c) => c.at.y >= yFrente - 1.2 && c.at.y <= yFrente + 0.45);
      let livres: [number, number][] = [[x0, x1]];
      for (const p of pilares) {
        const a = Math.max(x0, p.at.x - 0.15);
        const b = Math.min(x1, p.at.x + 0.15);
        if (b <= a) continue;
        livres = livres.flatMap(([u, v]): [number, number][] => {
          if (b <= u || a >= v) return [[u, v]];
          const partes: [number, number][] = [[u, Math.min(v, a)], [Math.max(u, b), v]];
          return partes.filter(([p0, p1]) => p1 - p0 > 1e-6);
        });
      }
      const capacidade = livres.reduce((s, [a, b]) => s + Math.floor((b - a + 1e-6) / 2.4), 0);
      expect(capacidade, `${caso.id}: ${caso.vagas} vaga(s) de 2,4 m livres`).toBeGreaterThanOrEqual(caso.vagas);
    }

    // A avaliação abstrata acompanha a viga: sem pilar na boca nas plantas geradas, e reprovando quando há um.
    for (const { solucao } of plantas) {
      if (!solucao.planta.pavimentos[0]!.comodos.some((c) => c.uso === 'garagem')) continue;
      expect(pilaresDeTransicao(solucao.planta, solucao.geometrias).bloqueiaGaragem).toBe(false);
    }
    const planta: Planta = {
      tipologia: 'teste',
      pavimentos: [
        { comodos: [{ chave: 'garagem', nome: 'Garagem', uso: 'garagem', rets: [{ x0: 0, y0: 0, x1: 3.6, y1: 5 }] }], ligacoes: [] },
        { comodos: [], ligacoes: [] },
      ],
    };
    const base: GeometriaPavimento = { trechos: [], portas: [], janelas: [], falhas: [] };
    const cima: GeometriaPavimento = {
      ...base,
      trechos: [{ chave: 't', a: { x: 1.8, y: 0 }, b: { x: 1.8, y: 4 }, entre: ['quarto', 'exterior'], tipo: 'externa' }],
    };
    const obstruida = pilaresDeTransicao(planta, [base, cima]);
    expect(obstruida.bloqueiaGaragem).toBe(true);
    expect(obstruida.naGaragem).toBe(1);
  }, 180_000);

  it('2. ilha da cozinha livre nas pontas (>= 0,9 m) ou encostada de vez (península)', () => {
    let ilhas = 0;
    for (const { tipo, programa, variacao, solucao } of plantas) {
      for (const [pi, moveis] of (solucao.moveis ?? []).entries()) {
        const comodos = solucao.planta.pavimentos[pi]!.comodos;
        for (const ilha of moveis.filter((m) => m.familia === 'fam_bancada_alta')) {
          ilhas++;
          const caixa = caixaDoMovel(ilha);
          const comodo = comodos.find((c) => c.chave === ilha.ambiente)!;
          const sala = comodo.rets.find((r) => ilha.x > r.x0 && ilha.x < r.x1 && ilha.y > r.y0 && ilha.y < r.y1) ?? comodo.rets[0]!;
          const outros = moveis.filter((m) => m !== ilha && !m.solto && m.ambiente === ilha.ambiente).map(caixaDoMovel);
          const aoLongoX = ilha.frente === 'N' || ilha.frente === 'S';
          const folgas: number[] = [];
          for (const dir of [-1, 1] as const) {
            if (aoLongoX) {
              const cruzando = outros.filter((o) => o.y0 < caixa.y1 && o.y1 > caixa.y0);
              const parede = dir < 0 ? caixa.x0 - sala.x0 : sala.x1 - caixa.x1;
              const obstaculos = dir < 0 ? cruzando.filter((o) => o.x1 <= caixa.x0 + 1e-6).map((o) => caixa.x0 - o.x1) : cruzando.filter((o) => o.x0 >= caixa.x1 - 1e-6).map((o) => o.x0 - caixa.x1);
              folgas.push(Math.min(parede, ...obstaculos));
            } else {
              const cruzando = outros.filter((o) => o.x0 < caixa.x1 && o.x1 > caixa.x0);
              const parede = dir < 0 ? caixa.y0 - sala.y0 : sala.y1 - caixa.y1;
              const obstaculos = dir < 0 ? cruzando.filter((o) => o.y1 <= caixa.y0 + 1e-6).map((o) => caixa.y0 - o.y1) : cruzando.filter((o) => o.y0 >= caixa.y1 - 1e-6).map((o) => o.y0 - caixa.y1);
              folgas.push(Math.min(parede, ...obstaculos));
            }
          }
          for (const g of folgas) {
            expect(g <= 0.02 || g >= 0.9, `${tipo} ${programa} v${variacao} ${ilha.ambiente}: folga ${g.toFixed(3)} m na ponta da ilha`).toBe(true);
          }
        }
      }
    }
    expect(ilhas).toBeGreaterThan(0);
  });

  it('3. escrivaninha a pelo menos 1,25 m da cama (ou não é posta)', () => {
    let mesas = 0;
    for (const { tipo, programa, variacao, solucao } of plantas) {
      for (const moveis of solucao.moveis ?? []) {
        for (const mesa of moveis.filter((m) => m.familia === 'fam_escrivaninha')) {
          mesas++;
          const camas = moveis.filter((m) => m.familia === 'fam_cama' && m.ambiente === mesa.ambiente);
          for (const cama of camas) {
            const folga = distanciaEntre(caixaDoMovel(mesa), caixaDoMovel(cama));
            expect(folga, `${tipo} ${programa} v${variacao} ${mesa.ambiente}: mesa a ${folga.toFixed(2)} m da cama`).toBeGreaterThanOrEqual(1.25 - 1e-6);
          }
        }
      }
    }
    expect(mesas).toBeGreaterThan(0);
  });

  it('4. frente sem dente: recuo entre volumes é 0 ou >= 0,9 m', () => {
    for (const { tipo, programa, variacao, solucao } of plantas) {
      for (const [pi, pav] of solucao.planta.pavimentos.entries()) {
        const ys = pav.comodos.flatMap((c) => c.rets.map((r) => r.y0));
        const frente = Math.min(...ys);
        for (const y of ys) {
          const recuo = y - frente;
          expect(recuo <= 1e-6 || recuo >= 0.9 - 1e-6, `${tipo} ${programa} v${variacao} pav${pi}: recuo de ${recuo.toFixed(3)} m na frente`).toBe(true);
        }
      }
    }
  });

  it('5. banheiro na frente, cozinha curta e TV diante de janela viram defeitos medidos', () => {
    const planta: Planta = {
      tipologia: 'teste',
      pavimentos: [
        {
          comodos: [
            { chave: 'sala', nome: 'Sala', uso: 'sala', rets: [{ x0: 0, y0: 0, x1: 4, y1: 5 }] },
            { chave: 'banho', nome: 'Banheiro Social', uso: 'banho', rets: [{ x0: 4, y0: 0, x1: 6, y1: 2.5 }] },
            { chave: 'cozinha', nome: 'Cozinha', uso: 'cozinha', rets: [{ x0: 4, y0: 2.5, x1: 7, y1: 5 }] },
          ],
          ligacoes: [],
        },
      ],
    };
    const frente = (entre: [string, string], x0: number, x1: number) => ({ chave: entre[1], a: { x: x0, y: 0 }, b: { x: x1, y: 0 }, entre, tipo: 'externa' as const });
    const daSala = frente(['exterior', 'sala'], 0, 4);
    const geometria: GeometriaPavimento = {
      trechos: [daSala, frente(['exterior', 'banho'], 4, 6)],
      portas: [],
      janelas: [{ trecho: daSala, ambiente: 'sala', tipoId: 'ot_j200', largura: 2, area: 2.4, posicao: 2 }],
      falhas: [],
    };
    const moveis = [
      movel('sala', 'fam_sofa', { x0: 1, y0: 0.1, x1: 3, y1: 1 }, 'N'),
      movel('cozinha', 'fam_base_pia', { x0: 4.1, y0: 4.3, x1: 5.1, y1: 4.9 }, 'S'),
    ];
    const programa = { ...lerProgramaDaCasa({ quartos: 1 }, 1).programa, larguraMax: 16, profundidadeMax: 24, larguraFixa: false, comprimentoEscada: comprimentoEscadaU(createEmptyProject('t', 'pt'), 3) };
    const regras = defeitosDaPlanta({ planta, geometrias: [geometria], moveis: [moveis] }, programa).map((d) => d.regra);
    expect(regras).toContain('banho.na_frente');
    expect(regras).toContain('cozinha.bancada');
    expect(regras).toContain('estar.janela_atras');
    // O degrau de 0,5 m entre dois volumes é dente; o de 1 m não.
    const volumes = (y: number): Planta => ({
      tipologia: 'teste',
      pavimentos: [{ comodos: [{ chave: 'a', nome: 'A', uso: 'sala', rets: [{ x0: 0, y0: 0, x1: 3, y1: 5 }, { x0: 3, y0: y, x1: 6, y1: 5 }] }], ligacoes: [] }],
    });
    expect(dentes(volumes(0.5))).toBe(1);
    expect(dentes(volumes(1))).toBe(0);
  });

  it('6. nas plantas escolhidas há jantar posto, sem TV ou sofá diante de janela', () => {
    for (const { programa, variacao, solucao } of plantas.filter((q) => q.variacao === 0)) {
      const regras = (solucao.defeitos ?? []).map((d) => d.regra);
      expect(regras, `${programa} v${variacao}`).not.toContain('estar.janela_atras');
      expect(solucao.faltas?.some((f) => f.includes('mesa de jantar')), `${programa} v${variacao}`).toBe(false);
    }
  });
});
