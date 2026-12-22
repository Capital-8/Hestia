/**
 * Tipologias de planta: cada uma monta candidatas completas (ambientes, portas e escada) a partir do programa,
 * variando largura, profundidade social, fileira e ordem dos cômodos íntimos. Frente da casa em `y = 0`.
 *
 * - `nucleo`: garagem e varanda na frente, social no meio, bloco íntimo com corredor curto nos fundos;
 *   opcionalmente com varanda gourmet ao lado do bloco (planta em L).
 * - `ala`: social de um lado e ala íntima com corredor horizontal do outro (lotes largos).
 * - `compacta`: até um quarto.
 * - `sobrado`: térreo social e superior íntimo sobre o mesmo contorno, com a escada no bloco.
 * - `sobrado-faixas` (`sobradoFaixas.ts`): escada numa baia lateral e cômodos em duas faixas (lotes rasos).
 */

import { sobradoEstreito, sobradoLargo, sobradoMinimo } from './composicao/sobrado.ts';
import { terreaEstreita, terreaLarga, terreaMinima, terreaSemGaragem } from './composicao/terrea.ts';
import { LARGURA_VAO_ESCADA, montarBloco, profundidadeModulo, type Modulo } from './bloco.ts';
import { H, LARG_GARAGEM, Montagem, PROF_GARAGEM, PROF_VARANDA_FRENTE, ligarSocial } from './montagem.ts';
import { sobradoNucleo } from './sobradoNucleo.ts';
import { sobradoFaixas } from './sobradoFaixas.ts';
import { limitarA, r4, ret, subtrair, type Comodo, type Planta, type Programa, type Ret } from './tipos.ts';

/** Larguras candidatas entre o mínimo e o máximo do programa. */
function larguras(p: Programa, min: number, max: number, passo = 0.45): number[] {
  const teto = Math.min(max, p.larguraMax);
  if (p.larguraFixa) return p.larguraMax >= min - 1e-6 ? [p.larguraMax] : [];
  const out: number[] = [];
  for (let w = min; w <= teto + 1e-6; w += passo) out.push(r4(w));
  if (teto >= min && (out.length === 0 || teto - out[out.length - 1]! > 0.15)) out.push(r4(teto));
  return out;
}

export const nomeQuarto = (i: number, total: number, suites: number): string => {
  if (i <= suites) return suites === 1 ? 'Suíte' : `Suíte ${i}`;
  return total === 1 ? 'Quarto' : `Quarto ${i}`;
};

/** Cômodos que vão no bloco íntimo. `faixa` é a largura `c` da fileira. */
function modulosIntimos(p: Programa, c: number, opcoes: { pular?: number; banheirosSociais: number; compacto?: boolean }): Modulo[] {
  const out: Modulo[] = [];
  const profQuarto = r4(opcoes.compacto ? 2.95 : limitarA(11 / c, 2.95, 3.6));
  const profSuite = r4(opcoes.compacto ? 3.0 : limitarA(14 / c, 3.2, 4.2));
  for (let i = (opcoes.pular ?? 0) + 1; i <= p.quartos; i++) {
    const nome = nomeQuarto(i, p.quartos, p.suites);
    if (i <= p.suites) {
      out.push({
        tipo: 'suite',
        chave: `quarto_${i}`,
        nome,
        prof: profSuite,
        closet: p.closet && i === 1,
        ...(opcoes.compacto ? { faixa: 1.85 } : {}),
        nomeBanho: p.suites === 1 ? 'Banheiro Suíte' : `Banheiro Suíte ${i}`,
      });
    } else out.push({ tipo: 'quarto', chave: `quarto_${i}`, nome, prof: profQuarto });
  }
  for (let i = 1; i <= opcoes.banheirosSociais; i++) {
    out.push({ tipo: 'banho', chave: `banho_${i}`, nome: opcoes.banheirosSociais === 1 ? 'Banheiro Social' : `Banheiro ${i}`, prof: r4(limitarA(c / 1.9, 1.65, 2.2)) });
  }
  if (p.escritorio) out.push({ tipo: 'escritorio', chave: 'escritorio', nome: 'Escritório', prof: r4(limitarA(8 / c, 2.45, 2.9)) });
  return out;
}

interface Arranjo {
  a: Modulo[];
  b: Modulo[];
}

/** Divisões dos módulos nas duas fileiras, com algumas ordens úteis e os dois lados da faixa da suíte. */
function arranjos(mods: readonly Modulo[], fixoA: readonly Modulo[] = [], fixoB: readonly Modulo[] = []): Arranjo[] {
  const vistos = new Set<string>();
  const out: Arranjo[] = [];
  const peso = (m: Modulo): number => (m.tipo === 'banho' ? 1 : m.tipo === 'suite' ? 3 : m.tipo === 'escritorio' ? 0 : 2);
  const ordens = [
    (l: Modulo[]) => [...l].sort((x, y) => peso(x) - peso(y)),
    (l: Modulo[]) => [...l].sort((x, y) => peso(y) - peso(x)),
    (l: Modulo[]) => {
      // Banhos no meio, entre os quartos.
      const secos = l.filter((m) => m.tipo !== 'banho');
      const banhos = l.filter((m) => m.tipo === 'banho');
      return [...secos.slice(0, 1), ...banhos, ...secos.slice(1)];
    },
  ];
  const n = mods.length;
  for (let mascara = 0; mascara < 1 << n; mascara++) {
    const ladoA = mods.filter((_, i) => mascara & (1 << i));
    const ladoB = mods.filter((_, i) => !(mascara & (1 << i)));
    const soma = (l: Modulo[], fixos: readonly Modulo[]): number => [...fixos, ...l].reduce((s, m) => s + profundidadeModulo(m), 0);
    if (Math.abs(soma(ladoA, fixoA) - soma(ladoB, fixoB)) > (n <= 3 ? 7 : 4.2)) continue;
    for (const oa of ordens) {
      for (const ob of ordens) {
        for (const faixaPrimeiro of [false, true]) {
          const lado = (l: Modulo[]) => l.map((m) => (m.tipo === 'suite' ? { ...m, faixaPrimeiro } : m));
          const a = [...fixoA, ...lado(oa(ladoA))];
          const b = [...fixoB, ...lado(ob(ladoB))];
          const id = `${a.map((m) => m.chave + (m.faixaPrimeiro ? '^' : '')).join(',')}|${b.map((m) => m.chave + (m.faixaPrimeiro ? '^' : '')).join(',')}`;
          if (vistos.has(id)) continue;
          vistos.add(id);
          out.push({ a, b });
        }
      }
    }
  }
  return out;
}

/** Banheiros além dos das suítes: os sociais e, se o programa pedir ou sobrar um, o lavabo. */
function banheirosDe(p: Programa): { sociais: number; lavabo: boolean } {
  const resto = Math.max(0, p.banheiros - p.suites);
  if (p.quartos === 0) return { sociais: 0, lavabo: p.banheiros >= 1 || p.lavabo };
  const comuns = p.quartos - p.suites;
  const sociais = Math.min(resto, Math.max(comuns > 0 ? 1 : 0, resto - 1));
  return { sociais: Math.max(sociais, comuns > 0 ? 1 : 0), lavabo: p.lavabo || resto > Math.max(1, sociais) };
}

function* nucleo(p: Programa): Generator<Planta> {
  if (p.quartos < 1) return;
  const { sociais, lavabo } = banheirosDe(p);
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];
  const minW = p.quartos >= 1 ? 7.0 : 6.0;
  for (const W of larguras(p, minW, 15.5)) {
    for (const vagas of vagasOpcoes) {
      const Wg = LARG_GARAGEM[vagas]!;
      if (vagas > 0 && W - Wg < 2.2) continue;
      // Largura do bloco: ocupa tudo, ou deixa uma faixa lateral para a varanda gourmet (planta em L).
      const blocos = [
        ...(W <= 9.7 ? [{ c: (W - H) / 2, gourmet: 0 }] : []),
        ...[3.0, 3.4, 3.8].map((c) => ({ c, gourmet: W - (2 * c + H) })).filter((b) => b.gourmet >= 2.6 && b.gourmet <= 6.2),
      ];
      for (const { c, gourmet } of blocos) {
        if (c < 2.9 || c > 4.3) continue;
        const Wn = r4(2 * c + H);
        const mods = modulosIntimos(p, c, { banheirosSociais: sociais });
        for (const Ds of [3.9, 4.6]) {
          const comVaranda = p.varanda;
          const Gd = vagas > 0 ? PROF_GARAGEM : comVaranda ? PROF_VARANDA_FRENTE : 0;
          const yB = r4(Gd + Ds);
          for (const arr of arranjos(mods)) {
            const altura = Math.max(
              arr.a.reduce((s, m) => s + profundidadeModulo(m), 0),
              arr.b.reduce((s, m) => s + profundidadeModulo(m), 0),
            );
            if (yB + altura > p.profundidadeMax + 1e-6) continue;
            for (const alinhar of ['fundos', 'frente'] as const) {
              const bloco = montarBloco({ x0: 0, y0: yB, c: r4(c), h: H, horizontal: false, a: arr.a, b: arr.b, alinhar });
              const m = new Montagem();
              const Wk = r4(limitarA(c - 0.1, 2.6, 3.6));
              if (vagas > 0) {
                m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(0, 0, Wg, Gd));
                if (comVaranda) m.add('varanda', 'Varanda', 'varanda', ret(Wg, 0, W, PROF_VARANDA_FRENTE));
                m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wg, comVaranda ? PROF_VARANDA_FRENTE : 0, W, Gd));
              } else if (comVaranda) {
                m.add('varanda', 'Varanda', 'varanda', ret(Wk, 0, W, PROF_VARANDA_FRENTE));
              }
              const temServico = p.lavanderia;
              const sw = Math.min(1.8, Math.max(1.65, Wk - 1.1));
              const sd = 2.2;
              const salaTopo = lavabo ? yB - 2.0 : yB;
              m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, Gd, W, salaTopo));
              if (lavabo) {
                m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, salaTopo, W - 1.45, yB));
                m.add('lavabo', 'Lavabo', 'lavabo', ret(W - 1.45, salaTopo, W, yB));
              }
              // Sobra da fileira do lado da cozinha: vira área de serviço quando tem o tamanho dela.
              const sobraA = bloco.sobras.find((s) => s.fileira === 0 && s.onde === 'inicio');
              const profSobraA = sobraA ? sobraA.ret.y1 - sobraA.ret.y0 : 0;
              const servicoNaSobra = temServico && profSobraA >= 2.2 && profSobraA <= 2.6;
              if (temServico && !servicoNaSobra) {
                // O serviço encosta no bloco íntimo: acima dele não sobra um braço estreito de cozinha sem uso.
                const topo = sobraA ? sobraA.ret.y1 : yB;
                const pe = r4(topo - sd);
                m.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, Math.min(pe, yB)));
                if (pe < yB - 1e-6) m.add('cozinha', 'Cozinha', 'cozinha', ret(sw, pe, Wk, yB));
                if (sobraA) {
                  if (pe > yB + 1e-6) m.add('cozinha', 'Cozinha', 'cozinha', ret(0, yB, sobraA.ret.x1, pe));
                  m.add('cozinha', 'Cozinha', 'cozinha', ret(sw, Math.max(pe, yB), sobraA.ret.x1, topo));
                }
                m.add('servico', 'Área de Serviço', 'servico', ret(0, pe, sw, topo));
              } else m.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, yB));
              for (const s of bloco.sobras) {
                const prof = s.ret.y1 - s.ret.y0;
                if (s.onde === 'inicio') {
                  if (s === sobraA && servicoNaSobra) m.add('servico', 'Área de Serviço', 'servico', s.ret);
                  else if (s === sobraA && temServico) continue;
                  else if (s.fileira === 0) m.add('cozinha', 'Cozinha', 'cozinha', s.ret);
                  else m.add('sala', 'Sala de Estar e Jantar', 'sala', s.ret);
                } else if (prof >= 1.6 && s.vizinho) {
                  const chave = `varanda_${s.fileira}`;
                  m.add(chave, 'Varanda Íntima', 'varanda', s.ret);
                  m.liga(s.vizinho, chave, 'correr');
                  m.liga(chave, 'exterior', 'aberta');
                } else if (s.vizinho) {
                  bloco.comodos.find((x) => x.chave === s.vizinho)?.rets.push(s.ret);
                } else m.add('sala', 'Sala de Estar e Jantar', 'sala', s.ret);
              }
              m.unir(bloco);
              if (gourmet > 0) {
                const Dv = Math.min(Math.max(3.0, bloco.comprimento * 0.6), bloco.comprimento, 4.8);
                m.add('gourmet', 'Varanda Gourmet', 'varanda', ret(Wn, yB, W, yB + Dv));
                m.liga('sala', 'gourmet', 'correr');
                m.liga('gourmet', 'exterior', 'aberta');
              }
              ligarSocial(m, p);
              yield { tipologia: gourmet > 0 ? 'nucleo-L' : 'nucleo', pavimentos: [m.pavimento()] };
            }
          }
        }
      }
    }
  }
}

function* ala(p: Programa): Generator<Planta> {
  if (p.quartos < 2) return;
  const { sociais, lavabo } = banheirosDe(p);
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];
  for (const [c, compacto] of [[3.0, false], [3.3, false], [3.6, false], [3.2, true], [3.5, true]] as const) {
    const Di = r4(2 * c + H);
    if (Di > p.profundidadeMax + 1e-6) continue;
    if (compacto && !p.larguraFixa && p.profundidadeMax > 10) continue;
    const mods = modulosIntimos(p, c, { banheirosSociais: sociais, compacto });
    for (const arr of arranjos(mods)) {
      const comp = Math.max(
        arr.a.reduce((s, m) => s + profundidadeModulo(m), 0),
        arr.b.reduce((s, m) => s + profundidadeModulo(m), 0),
      );
      for (const vagas of vagasOpcoes) {
        const Wg = LARG_GARAGEM[vagas]!;
        const sobraLargura = p.larguraMax - comp;
        // Cozinha ao lado da sala (social larga) ou atrás dela (social estreita).
        for (const atras of [false, true]) {
        const minWs = atras ? Math.max(compacto ? 4.0 : 4.2, Wg + (vagas > 0 ? 2.2 : 0)) : Math.max(6.2, Wg + 2.2);
        if (sobraLargura < minWs - 1e-6) continue;
        const opcoesWs = p.larguraFixa ? [sobraLargura] : [minWs, Math.min(sobraLargura, minWs + 1.1)];
        for (const Ws of opcoesWs) {
          if (Ws > 9) continue;
          for (const fundo of [0, 2.4]) {
            if (fundo > 0 && !p.varanda) continue;
            const Gd = vagas > 0 ? PROF_GARAGEM : p.varanda ? PROF_VARANDA_FRENTE : 0;
            const D = r4(Math.min(Math.max(Gd + (!atras && p.lavanderia ? 4.4 : 3.6), Di + (vagas > 0 ? 1.0 : 0)), p.profundidadeMax - fundo));
            if (D < Di - 1e-6 || D < Gd + 3.0) continue;
            // Cozinha ao lado com o serviço no canto: sem 1,90 m à frente dele ela vira um corredor.
            if (!atras && p.lavanderia && D - 2.2 - Gd < 2.15) continue;
            const yW = r4(D - Di);
            for (const alinhar of ['fundos', 'frente'] as const) {
              const bloco = montarBloco({ x0: Ws, y0: yW, c, h: H, horizontal: true, a: arr.a, b: arr.b, alinhar });
              const m = new Montagem();
              const Wk = r4(limitarA(Ws - 3.5, 2.4, 3.6));
              if (vagas > 0) {
                m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(0, 0, Wg, Gd));
                if (p.varanda) m.add('varanda', 'Varanda', 'varanda', ret(Wg, 0, Ws, PROF_VARANDA_FRENTE));
                m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wg, p.varanda ? PROF_VARANDA_FRENTE : 0, Ws, Gd));
              } else if (p.varanda) m.add('varanda', 'Varanda', 'varanda', ret(Wk, 0, Ws, PROF_VARANDA_FRENTE));
              const salaTopo = lavabo ? D - 2.0 : D;
              if (atras) {
                const yK = r4(D - 3.0);
                const xSala = vagas > 0 ? Wg : 0;
                if (yK - Math.max(Gd, 2.0) < 2.8) continue;
                if (lavabo) {
                  m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(1.45, Gd, Ws, yK), ret(0, Gd + 2.0, 1.45, yK));
                  m.add('lavabo', 'Lavabo', 'lavabo', ret(0, Gd, 1.45, Gd + 2.0));
                } else m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(0, Gd, Ws, yK));
                if (Gd > 0 && vagas === 0 && !p.varanda) m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(xSala, 0, Ws, Gd));
                if (p.lavanderia) {
                  m.add('servico', 'Área de Serviço', 'servico', ret(0, yK, 1.7, D));
                  m.add('cozinha', 'Cozinha', 'cozinha', ret(1.7, yK, Ws, D));
                } else m.add('cozinha', 'Cozinha', 'cozinha', ret(0, yK, Ws, D));
              } else {
              m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, Gd, Ws, D - 2.0));
              if (lavabo) {
                // Lavabo nos fundos, do lado da cozinha, sem tomar a parede da ala.
                m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk + 1.45, salaTopo, Ws, D));
                m.add('lavabo', 'Lavabo', 'lavabo', ret(Wk, salaTopo, Wk + 1.45, D));
              } else m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, D - 2.0, Ws, D));
              if (p.lavanderia) {
                const sw = Math.min(1.9, Wk);
                m.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, D - 2.2), ret(sw, D - 2.2, Wk, D));
                m.add('servico', 'Área de Serviço', 'servico', ret(0, D - 2.2, sw, D));
              } else m.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, D));
              }
              for (const s of bloco.sobras) {
                const prof = s.ret.x1 - s.ret.x0;
                if (s.onde === 'inicio') m.add('sala', 'Sala de Estar e Jantar', 'sala', s.ret);
                else if (prof >= 1.6 && s.vizinho) {
                  const chave = `varanda_${s.fileira}`;
                  m.add(chave, 'Varanda Íntima', 'varanda', s.ret);
                  m.liga(s.vizinho, chave, 'correr');
                  m.liga(chave, 'exterior', 'aberta');
                } else if (s.vizinho) bloco.comodos.find((x) => x.chave === s.vizinho)?.rets.push(s.ret);
              }
              m.unir(bloco);
              if (fundo > 0) {
                m.add('gourmet', 'Varanda Gourmet', 'varanda', ret(atras ? 0 : Wk, D, Ws, D + fundo));
                m.liga(atras ? 'cozinha' : 'sala', 'gourmet', 'correr');
                m.liga('gourmet', 'exterior', 'aberta');
              }
              ligarSocial(m, p);
              yield { tipologia: 'ala', pavimentos: [m.pavimento()] };
            }
          }
        }
        }
      }
    }
  }
}

function* compacta(p: Programa): Generator<Planta> {
  if (p.quartos > 1) return;
  const temQuarto = p.quartos === 1;
  const suite = p.suites >= 1;
  const lavaboSocial = temQuarto ? suite && (p.lavabo || p.banheiros > p.suites) : p.banheiros >= 1 || p.lavabo;
  const vagasOpcoes = p.garagem >= 1 ? [1, 0] : [0];
  for (const W of larguras(p, 5.6, 11, 0.4)) {
    for (const vagas of vagasOpcoes) {
      const Wg = LARG_GARAGEM[vagas]!;
      for (const Ds of [3.6, 4.2, 4.8]) {
        for (const recuoVaranda of p.varanda ? [1.8, 1.2, 0] : [0]) {
          const Wk = r4(limitarA(W * 0.42, 2.4, 3.2));
          if (W - Wk < 2.9) continue;
          const Wx = vagas > 0 ? Wg : 0;
          if (vagas > 0 && W - Wg < 2.6) continue;
          const y0 = vagas > 0 ? PROF_GARAGEM - 1.4 : 0;
          const yS = r4(y0 + Ds);
          const Dq = temQuarto ? r4(limitarA(12 / (W - 2.1), 3.0, 3.8)) : lavaboSocial || p.escritorio ? 2.0 : 0;
          if (yS + Dq > p.profundidadeMax + 1e-6) continue;
          // Varanda que deixaria a sala sem fundo para os móveis não vale a pena.
          if (recuoVaranda > 0 && Ds - recuoVaranda < 2.9) continue;
          const m = new Montagem();
          if (vagas > 0) m.add('garagem', 'Garagem', 'garagem', ret(0, -0 + y0 - (PROF_GARAGEM - 1.4), Wx, y0 + 0));
          if (vagas > 0 && y0 <= 0) continue;
          const yVaranda = r4(y0 + recuoVaranda);
          if (recuoVaranda > 0) m.add('varanda', 'Varanda', 'varanda', ret(vagas > 0 ? Wg : Wk, y0, W, yVaranda));
          if (vagas > 0 && recuoVaranda === 0) continue;
          m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, recuoVaranda > 0 ? yVaranda : y0, W, yS));
          const temServico = p.lavanderia;
          if (temServico) {
            m.add('cozinha', 'Cozinha', 'cozinha', ret(0, y0, Wk, yS - 2.2), ret(Math.min(1.7, Wk), yS - 2.2, Wk, yS));
            m.add('servico', 'Área de Serviço', 'servico', ret(0, yS - 2.2, Math.min(1.7, Wk), yS));
          } else m.add('cozinha', 'Cozinha', 'cozinha', ret(0, y0, Wk, yS));
          if (temQuarto) {
            const xH = r4(W - 2.1);
            m.add('circulacao', 'Circulação', 'circulacao', ret(xH, yS, W, yS + 1.15));
            const q = m.add('quarto_1', suite ? 'Suíte' : 'Quarto', 'quarto', ret(0, yS, xH, yS + Dq));
            if (suite) q.suite = true;
            const b = m.add('banho_1', suite ? 'Banheiro Suíte' : 'Banheiro', 'banho', ret(xH, yS + 1.15, W, yS + Dq));
            if (suite) b.suite = true;
            m.liga('quarto_1', 'circulacao', 'interna');
            m.liga('banho_1', suite ? 'quarto_1' : 'circulacao', 'banho');
            m.liga('circulacao', 'sala', 'vao');
            if (lavaboSocial) {
              // Lavabo junto da entrada, tirado do canto da sala.
              const sala = m.comodos.find((x) => x.chave === 'sala')!;
              const base = sala.rets[0]!;
              sala.rets = [ret(base.x0, base.y0, base.x1 - 1.4, base.y0 + 1.9), ret(base.x0, base.y0 + 1.9, base.x1, base.y1)];
              m.add('lavabo', 'Lavabo', 'lavabo', ret(base.x1 - 1.4, base.y0, base.x1, base.y0 + 1.9));
            }
          } else if (Dq > 0) {
            if (p.escritorio) {
              m.add('escritorio', 'Escritório', 'escritorio', ret(0, yS, W - 1.6, yS + Dq));
              m.liga('escritorio', 'cozinha', 'interna');
            }
            if (lavaboSocial) {
              m.add('lavabo', 'Lavabo', 'lavabo', ret(W - 1.6, yS, W, yS + Dq));
            }
          }
          ligarSocial(m, p);
          yield { tipologia: 'compacta', pavimentos: [m.pavimento()] };
        }
      }
    }
  }
}

/** Profundidade do lavabo encostado no pé da escada. */
const PROF_LAVABO_ESCADA = 1.35;

function* sobrado(p: Programa): Generator<Planta> {
  const sociais = Math.max(p.quartos > p.suites ? 1 : 0, p.banheiros - p.suites);
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];
  const comSuiteMaster = p.suites >= 1;
  const lancamento = r4(p.comprimentoEscada + 0.25);
  const PROF_MASTER = 3.8;
  for (const W of larguras(p, 7.0, 11.4)) {
    const c = r4(Math.min((W - H) / 2, 4.1));
    if (c < 2.9 || c < LARGURA_VAO_ESCADA) continue;
    const Wn = r4(2 * c + H);
    const folga = r4(W - Wn);
    for (const vagas of vagasOpcoes) {
      const Wg = LARG_GARAGEM[vagas]!;
      if (vagas > 0 && W - Wg < 2.2) continue;
      const mods = modulosIntimos(p, c, { pular: comSuiteMaster ? 1 : 0, banheirosSociais: sociais });
      const compactos = modulosIntimos(p, c, { pular: comSuiteMaster ? 1 : 0, banheirosSociais: sociais, compacto: true });
      const escada: Modulo = { tipo: 'escada', chave: 'escada', nome: 'Escada', prof: lancamento };
      for (const ladoEscada of [0, 1] as const) {
        const listar = (l: readonly Modulo[]) => (ladoEscada === 0 ? arranjos(l, [escada], []) : arranjos(l, [], [escada]));
        const lista = [...listar(mods), ...(p.profundidadeMax < 17 && p.suites > 1 ? listar(compactos) : [])];
        for (const arr of lista) {
          for (const alinhar of ['frente', 'fundos'] as const) {
            const Bv = p.varanda ? PROF_VARANDA_FRENTE : 0;
            const yB = r4(Bv + (comSuiteMaster ? PROF_MASTER : 0));
            const bloco = montarBloco({ x0: 0, y0: yB, c, h: H, horizontal: false, a: arr.a, b: arr.b, alinhar });
            const vao = bloco.vaoEscada!;
            // Térreo: a sala vai até passar da escada; a cozinha fica do lado oposto a ela.
            const Gd = vagas > 0 ? PROF_GARAGEM : p.varanda ? PROF_VARANDA_FRENTE : 0;
            const Yk = r4(Math.max(Gd + 3.4, vao.y1 + 1.0));
            const precisaFundo = p.quartosTerreo > 0 ? 4.25 : 2.6;
            const D = r4(Math.max(yB + bloco.comprimento, Yk + precisaFundo));
            if (D > p.profundidadeMax + 1e-6) continue;

            const sup = new Montagem();
            const inf = new Montagem();
            // ---- superior
            if (comSuiteMaster) {
              const Wb = r4(limitarA(W - 5.0, 1.9, 2.3));
              const xM = r4(Math.max(0, Math.min(c, W - Wb - 4.6)));
              const nome = p.suites === 1 ? 'Suíte Master' : 'Suíte 1 (Master)';
              const q = sup.add('quarto_1', nome, 'quarto', ret(xM, Bv, W - Wb, yB));
              q.suite = true;
              const b = sup.add('banho_quarto_1', p.suites === 1 ? 'Banheiro Suíte' : 'Banheiro Suíte 1', 'banho', ret(W - Wb, yB - 2.2, W, yB));
              b.suite = true;
              // O que sobra ao lado do banheiro é closet: somado ao quarto, ele sairia em L.
              const k = sup.add('closet_quarto_1', 'Closet', 'closet', ret(W - Wb, Bv, W, yB - 2.2));
              k.suite = true;
              sup.liga('closet_quarto_1', 'quarto_1', 'vao', 'centro');
              sup.liga('banho_quarto_1', 'closet_quarto_1', 'banho');
              sup.liga('quarto_1', 'circulacao', 'interna');
              if (xM >= 1.2 && p.varanda) sup.add('varanda_sup', 'Varanda', 'varanda', ret(0, Bv, xM, yB));
              else if (xM > 0) q.rets.push(ret(0, Bv, xM, yB));
            }
            if (p.varanda) {
              sup.add('varanda_sup', 'Varanda', 'varanda', ret(0, 0, W, Bv));
              sup.liga(comSuiteMaster ? 'quarto_1' : 'circulacao', 'varanda_sup', 'correr');
              sup.liga('varanda_sup', 'exterior', 'aberta');
            }
            for (const s of bloco.sobras) {
              const prof = s.ret.y1 - s.ret.y0;
              const areaSobra = prof * (s.ret.x1 - s.ret.x0);
              if (areaSobra >= 7 && prof >= 2.2 && !sup.tem('estar_intimo')) {
                sup.add('estar_intimo', 'Estar Íntimo', 'sala', s.ret);
                sup.liga('estar_intimo', 'circulacao', 'aberta');
              } else if (s.onde === 'inicio') {
                // Junto da suíte master (ou da varanda): entra no quarto master ou no corredor.
                if (comSuiteMaster) sup.add('quarto_1', 'Suíte Master', 'quarto', s.ret);
                else sup.add('circulacao', 'Circulação', 'circulacao', s.ret);
              } else if (prof >= 1.6 && s.vizinho && s.vizinho !== 'escada') {
                const chave = `varanda_${s.fileira}`;
                sup.add(chave, 'Varanda Íntima', 'varanda', s.ret);
                sup.liga(s.vizinho, chave, 'correr');
                sup.liga(chave, 'exterior', 'aberta');
              } else if (s.vizinho && s.vizinho !== 'escada') bloco.comodos.find((x) => x.chave === s.vizinho)?.rets.push(s.ret);
              else sup.add('circulacao', 'Circulação', 'circulacao', s.ret);
            }
            sup.unir(bloco);
            const sobraLado = (m: Montagem, chave: string, nome: string, uso: Comodo['uso'], y0: number, y1: number): void => {
              if (folga > 0.05) m.add(chave, nome, uso, ret(Wn, y0, W, y1));
            };
            if (folga > 0.05) {
              // Faixa lateral que o bloco não usa: varanda quando larga, senão entra nos quartos da fileira.
              if (folga >= 1.6) {
                sobraLado(sup, 'varanda_lado', 'Varanda Íntima', 'varanda', yB, D);
                const vizinho = sup.comodos.find((x) => x.uso === 'quarto' && x.rets.some((r) => Math.abs(r.x1 - Wn) < 0.01 && r.y1 > yB));
                if (vizinho) sup.liga(vizinho.chave, 'varanda_lado', 'correr');
                else sup.liga('circulacao', 'varanda_lado', 'correr');
                sup.liga('varanda_lado', 'exterior', 'aberta');
              } else {
                for (const comodo of sup.comodos) {
                  const extras = comodo.rets.filter((r) => Math.abs(r.x1 - Wn) < 0.01 && r.y0 >= yB - 0.01).map((r) => ret(Wn, r.y0, W, r.y1));
                  comodo.rets.push(...extras);
                }
              }
            }
            const fimBloco = r4(yB + bloco.comprimento);
            if (D - fimBloco > 0.05) {
              if (D - fimBloco >= 1.3) {
                sup.add('varanda_fundos', 'Varanda dos Fundos', 'varanda', ret(0, fimBloco, folga >= 1.6 ? Wn : W, D));
                const vizinho = sup.comodos.find((x) => x.uso === 'quarto' && x.rets.some((r) => Math.abs(r.y1 - fimBloco) < 0.01));
                sup.liga(vizinho?.chave ?? 'circulacao', 'varanda_fundos', 'correr');
                sup.liga('varanda_fundos', 'exterior', 'aberta');
              } else {
                for (const comodo of sup.comodos) {
                  const extras = comodo.rets.filter((r) => Math.abs(r.y1 - fimBloco) < 0.01).map((r) => ret(r.x0, fimBloco, r.x1, D));
                  comodo.rets.push(...extras);
                }
              }
            }

            // ---- térreo (mesmo contorno), montado com a escada à direita e espelhado quando preciso
            const escadaDireita = ladoEscada === 1;
            const xv = (r: Ret): Ret => (escadaDireita ? r : ret(W - r.x1, r.y0, W - r.x0, r.y1));
            const vaoT = xv(vao);
            const Wk = r4(limitarA(Math.min(vaoT.x0 - 2.4, W * 0.42), 2.6, 3.6));
            if (vaoT.x0 < Wk + 0.2) continue;
            if (vagas > 0) inf.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(0, 0, Wg, Gd));
            const xF = vagas > 0 ? Wg : Wk;
            if (p.varanda) inf.add('varanda', 'Varanda', 'varanda', ret(xF, 0, W, PROF_VARANDA_FRENTE));
            const y1f = p.varanda ? PROF_VARANDA_FRENTE : 0;
            const temLavabo = p.lavabo;
            if (vagas > 0 || y1f > 0) {
              const x0s = vagas > 0 ? Wg : Wk;
              if (temLavabo) {
                inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(x0s, y1f, W - 1.45, y1f + 2.0));
                inf.add('lavabo', 'Lavabo', 'lavabo', ret(W - 1.45, y1f, W, y1f + 2.0));
                inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(x0s, y1f + 2.0, W, Math.max(Gd, y1f + 2.0)));
              } else inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(x0s, y1f, W, Gd));
            }
            const salaDe = vagas > 0 ? Gd : Math.max(Gd, y1f + (temLavabo ? 2.0 : 0));
            inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, salaDe, W, Yk));
            const profCozinha = Yk - Gd;
            if (p.lavanderia && profCozinha >= 4.6) {
              inf.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, Yk - 2.2));
              inf.add('servico', 'Área de Serviço', 'servico', ret(0, Yk - 2.2, Wk, Yk));
            } else inf.add('cozinha', 'Cozinha', 'cozinha', ret(0, Gd, Wk, Yk));
            const temServicoFundo = p.lavanderia && !inf.tem('servico');
            let xFundo = 0;
            if (temServicoFundo) {
              xFundo = r4(Math.min(Wk, 2.2));
              let profServ = p.quartosTerreo > 0 ? D - Yk : Math.min(D - Yk, 2.4);
              // Sobra rasa demais para varanda fica no serviço.
              if (D - Yk - profServ < 1.2) profServ = D - Yk;
              inf.add('servico', 'Área de Serviço', 'servico', ret(0, Yk, xFundo, Yk + profServ));
              if (D - Yk - profServ > 0.05) {
                inf.add('gourmet', 'Varanda Gourmet', 'varanda', ret(0, Yk + profServ, xFundo, D));
                inf.liga('servico', 'gourmet', 'entrada');
                inf.liga('gourmet', 'exterior', 'aberta');
              }
            }
            if (p.quartosTerreo > 0) {
              inf.add('circulacao_t', 'Circulação Térreo', 'circulacao', ret(xFundo, Yk, W, Yk + 1.15));
              inf.liga('circulacao_t', 'sala', 'aberta');
              const nq = p.quartosTerreo;
              const Wbt = 1.7;
              let larg = Math.min(3.8, (W - xFundo - Wbt) / nq);
              // Retalho estreito ao lado não vira cômodo: os quartos absorvem.
              if (W - xFundo - Wbt - larg * nq < 1.4) larg = (W - xFundo - Wbt) / nq;
              let yQ = Math.min(D, Yk + 1.15 + 3.9);
              if (D - yQ < 1.4) yQ = D;
              const yBanho = yQ - (Yk + 3.75) < 1.4 ? yQ : Yk + 3.75;
              if (larg < 2.75 || D - Yk - 1.15 < 2.9) continue;
              let x = xFundo;
              for (let i = 1; i <= nq; i++) {
                const chave = `quarto_t${i}`;
                inf.add(chave, nq === 1 ? 'Quarto Térreo' : `Quarto Térreo ${i}`, 'quarto', ret(x, Yk + 1.15, x + larg, yQ));
                inf.liga(chave, 'circulacao_t', 'interna');
                x += larg;
                if (i === 1) {
                  inf.add('banho_t', 'Banheiro Térreo', 'banho', ret(x, Yk + 1.15, x + Wbt, yBanho));
                  inf.liga('banho_t', 'circulacao_t', 'banho');
                  x += Wbt;
                }
              }
              // O que sobra do térreo vira varanda dos fundos, nunca cômodo inchado.
              const livres = [
                ...(W - x > 0.05 ? [ret(x, Yk + 1.15, W, D)] : []),
                ...(D - yQ > 0.05 ? [ret(xFundo, yQ, x, D)] : []),
                ...(yQ - yBanho > 0.05 ? [ret(xFundo + larg, yBanho, xFundo + larg + Wbt, yQ)] : []),
              ];
              if (livres.length > 0) {
                // A varanda tem de ser alcançada por dentro: pelo hall ou, se não encosta nele, por um quarto.
                const porHall = W - x >= 1.4;
                if (!porHall && D - yQ <= 0.05) continue;
                const jaExiste = inf.tem('gourmet');
                inf.add('gourmet', 'Varanda Gourmet', 'varanda', ...livres);
                inf.liga(porHall ? 'circulacao_t' : 'quarto_t1', 'gourmet', porHall ? 'entrada' : 'correr');
                if (!jaExiste) inf.liga('gourmet', 'exterior', 'aberta');
              }
            } else {
              inf.add('gourmet', 'Varanda Gourmet', 'varanda', ret(xFundo, Yk, W, D));
              inf.liga('sala', 'gourmet', 'correr');
              inf.liga('gourmet', 'exterior', 'aberta');
            }
            // Escada solta no meio da sala: o lavabo passa para o pé dela e a encaixa entre duas paredes.
            const lavabo = inf.comodos.find((x) => x.chave === 'lavabo');
            const encaixe = ret(vaoT.x0, vaoT.y0 - PROF_LAVABO_ESCADA, W, vaoT.y0);
            const passagem = encaixe.x0 - (vagas > 0 ? Wg : Wk);
            if (lavabo && encaixe.y0 - y1f >= 1.5 && passagem >= 1.2) {
              const sala = inf.comodos.find((x) => x.chave === 'sala')!;
              sala.rets = subtrair([...sala.rets, ...lavabo.rets], encaixe);
              lavabo.rets = [encaixe];
            }
            if (!escadaDireita) inf.espelhar(W);
            ligarSocial(inf, p);
            yield {
              tipologia: 'sobrado',
              pavimentos: [inf.pavimento(), sup.pavimento()],
              escada: { vao },
            };
          }
        }
      }
    }
  }
}

/** Casas compostas por inteiro em volta dos móveis e da escada: a primeira escolha. */
export function* composicoes(p: Programa): Generator<Planta> {
  if (p.pavimentos === 2) {
    yield* sobradoLargo(p);
    yield* sobradoEstreito(p);
    yield* sobradoMinimo(p);
    return;
  }
  yield* terreaLarga(p);
  yield* terreaSemGaragem(p);
  yield* terreaEstreita(p);
  yield* terreaMinima(p);
}

/** Tipologias por faixas e núcleos, para o programa ou o terreno em que nenhuma composição cabe. */
export function* candidatas(p: Programa): Generator<Planta> {
  if (p.pavimentos === 2) {
    yield* sobradoNucleo(p);
    yield* sobrado(p);
    yield* sobradoFaixas(p);
    return;
  }
  yield* compacta(p);
  yield* nucleo(p);
  yield* ala(p);
}
