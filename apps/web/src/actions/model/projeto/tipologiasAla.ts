/**
 * Auxiliares e tipologia `ala` das plantas térreas: distribuição dos cômodos íntimos em duas fileiras.
 * Extraído de `tipologias.ts` para manter o arquivo do gerador dentro do limite de linhas.
 */

import { montarBloco, profundidadeModulo, type Modulo } from './bloco.ts';
import { H, LARG_GARAGEM, Montagem, PROF_GARAGEM, PROF_VARANDA_FRENTE, ligarSocial } from './montagem.ts';
import { limitarA, r4, ret, type Planta, type Programa } from './tipos.ts';

/** Larguras candidatas entre o mínimo e o máximo do programa. */
export function larguras(p: Programa, min: number, max: number, passo = 0.45): number[] {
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
export function modulosIntimos(p: Programa, c: number, opcoes: { pular?: number; banheirosSociais: number; compacto?: boolean }): Modulo[] {
  const out: Modulo[] = [];
  const profQuarto = r4(opcoes.compacto ? 2.95 : limitarA(11 / c, 2.95, 3.6));
  const profSuite = r4(opcoes.compacto ? 3.0 : limitarA(14 / c, 3.2, 4.2));
  for (let i = (opcoes.pular ?? 0) + 1; i <= p.quartos; i++) {
    const nome = nomeQuarto(i, p.quartos, p.suites);
    if (i <= p.suites) {
      // Compacta e funda: a principal pega 5 cm da faixa do banho e chega ao piso de área dela.
      const folga = opcoes.compacto && p.suites === 1 && c >= 3.5 ? 0.05 : 0;
      out.push({
        tipo: 'suite',
        chave: `quarto_${i}`,
        nome,
        prof: r4(profSuite + folga),
        closet: p.closet && i === 1,
        ...(opcoes.compacto ? { faixa: r4(1.85 - folga) } : {}),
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
export function arranjos(mods: readonly Modulo[], fixoA: readonly Modulo[] = [], fixoB: readonly Modulo[] = []): Arranjo[] {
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
export function banheirosDe(p: Programa): { sociais: number; lavabo: boolean } {
  const resto = Math.max(0, p.banheiros - p.suites);
  if (p.quartos === 0) return { sociais: 0, lavabo: p.banheiros >= 1 || p.lavabo };
  const comuns = p.quartos - p.suites;
  const sociais = Math.min(resto, Math.max(comuns > 0 ? 1 : 0, resto - 1));
  return { sociais: Math.max(sociais, comuns > 0 ? 1 : 0), lavabo: p.lavabo || resto > Math.max(1, sociais) };
}

export function* ala(p: Programa): Generator<Planta> {
  if (p.quartos < 2) return;
  const { sociais, lavabo } = banheirosDe(p);
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];
  for (const [c, compacto] of [[3.0, false], [3.3, false], [3.6, false], [3.2, true], [3.5, true]] as const) {
    const Di = r4(2 * c + H);
    if (Di > p.profundidadeMax + 1e-6) continue;
    if (compacto && !p.larguraFixa && p.profundidadeMax > 10) continue;
    const mods = modulosIntimos(p, c, { banheirosSociais: sociais, compacto });
    const todosArranjos = arranjos(mods);
    const semMolhadoNaFrente = todosArranjos.filter((a) => !a.a.some((m) => m.tipo === 'banho'));
    for (const arr of semMolhadoNaFrente.length ? semMolhadoNaFrente : todosArranjos) {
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
