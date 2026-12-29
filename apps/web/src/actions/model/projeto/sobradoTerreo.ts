/** Térreo do sobrado `central` e divisão do estar em sala e jantar. */

import { cabeQuadrado, SALA_LIVRE } from '@hestia/model';
import { H, LARG_GARAGEM, Montagem, ligarServico } from './montagem.ts';
import { FRESTA, PASSO_PORTA, PROF_LAVABO, SALA_QUE_SE_DIVIDE, WS, area, ligarFrente } from './sobradoBase.ts';
import type { Central } from './sobradoCentral.ts';
import { r4, ret, subtrair, type Programa, type Ret } from './tipos.ts';

/** Faixa dos fundos do térreo: serviço, cozinha, lavabo, quartos térreos, jantar e varanda. */
function fundosDoTerreo(p: Programa, m: Montagem, W: number, yh: number, yH: number, D: number, comLavabo: boolean): boolean {
  const fundo = D - yH;
  const quartos = p.quartosTerreo;
  let x = 0;
  if (p.lavanderia) {
    m.add('servico', 'Área de Serviço', 'servico', ret(0, yH, 1.7, D));
    x = 1.7;
  }
  // Sem sobra para despensa, o lavabo vai até o fundo e alarga para não virar um tubo.
  const larguraLavabo = fundo - 2.4 < 1.2 ? r4(Math.max(1.4, fundo / 1.85)) : 1.4;
  const reservado = (comLavabo ? larguraLavabo : 0) + (quartos > 0 ? quartos * 2.75 + 1.7 : 0);
  const paraCozinha = W - x - reservado;
  if (paraCozinha < 2.4) return false;
  // Com quartos no térreo a cozinha fica com a folga que não dá uma varanda usável.
  const larguraQuarto = quartos > 0 ? Math.max(2.75, Math.min(3.9, (W - x - 1.7 - 2.6) / quartos)) : 0;
  const folgaCozinha = W - x - (comLavabo ? larguraLavabo : 0) - 1.7 - quartos * larguraQuarto;
  const Wk = r4(quartos > 0 ? (folgaCozinha >= 3.6 + 1.6 ? 3.6 : folgaCozinha) : paraCozinha >= 6.8 ? 4.2 : paraCozinha >= 5.2 ? paraCozinha - 2.6 : paraCozinha);
  m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH, x + Wk, D));
  ligarServico(m);
  m.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
  x = r4(x + Wk);
  const prof = Math.min(fundo, 2.4);
  const comDespensa = comLavabo && fundo - prof >= 1.2;
  // Com despensa atrás, o lavabo só tem janela se ficar na ponta, contra a parede lateral.
  const lavaboNaPonta = comDespensa && quartos === 0 && W - x - larguraLavabo <= 6;
  const fim = lavaboNaPonta ? r4(W - larguraLavabo) : W;
  if (comLavabo) {
    const em = lavaboNaPonta ? fim : x;
    m.add('lavabo', 'Lavabo', 'lavabo', ret(em, yH, em + larguraLavabo, yH + prof));
    // Atrás do lavabo fica a despensa, não um braço da cozinha.
    if (comDespensa) m.add('despensa', 'Despensa', 'despensa', ret(em, yH + prof, em + larguraLavabo, D));
    else if (fundo - prof > 0.05) m.add('lavabo', 'Lavabo', 'lavabo', ret(x, yH + prof, x + larguraLavabo, D));
    if (comDespensa && !lavaboNaPonta) m.liga('despensa', 'cozinha', 'interna');
    if (!lavaboNaPonta) x = r4(x + larguraLavabo);
  }
  if (quartos > 0) {
    const inicio = x;
    const largura = larguraQuarto;
    for (let i = 1; i <= quartos; i++) {
      const chave = `quarto_t${i}`;
      // O banheiro vem antes do primeiro quarto: o último quarto fica livre para a varanda dos fundos.
      if (i === 1) {
        m.add('banho_t', 'Banheiro Térreo', 'banho', ret(x, yH, x + 1.7, D));
        m.liga('banho_t', 'circulacao_t', 'banho');
        x = r4(x + 1.7);
      }
      m.add(chave, quartos === 1 ? 'Quarto Térreo' : `Quarto Térreo ${i}`, 'quarto', ret(x, yH, x + largura, D));
      m.liga(chave, 'circulacao_t', 'interna');
      x = r4(x + largura);
    }
    if (W - x > 0.05) {
      if (W - x >= 1.6) {
        m.add('jardim_fundos', 'Varanda dos Fundos', 'varanda', ret(x, yH, W, D));
        m.liga(`quarto_t${quartos}`, 'jardim_fundos', 'correr');
        m.liga('jardim_fundos', 'exterior', 'aberta');
      } else return false;
    }
    // O hall vai só da primeira à última porta: o resto da faixa continua sala.
    const portas = m.comodos.filter((c) => c.chave === 'banho_t' || c.chave.startsWith('quarto_t')).map((c) => c.rets[0]!);
    const de = Math.max(inicio, Math.min(...portas.map((r) => r.x1)) - PASSO_PORTA);
    const ate = Math.min(W, Math.max(...portas.map((r) => r.x0)) + PASSO_PORTA);
    m.add('circulacao_t', 'Circulação Térreo', 'circulacao', ret(de, yh, ate, yH));
    m.liga('circulacao_t', 'sala', 'aberta');
    return true;
  }
  const resto = fim - x;
  if (resto <= 0.05 || resto < 2.4) {
    if (resto > 0.05) m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH, fim, D));
    if (lavaboNaPonta) m.liga('despensa', 'cozinha', 'interna');
    return true;
  }
  const larguraJantar = resto > 6 ? 4.4 : resto;
  m.add('jantar', 'Sala de Jantar', 'jantar', ret(x, yH, x + larguraJantar, D));
  m.liga('jantar', 'sala', 'aberta');
  if (lavaboNaPonta) m.liga('despensa', 'jantar', 'interna');
  if (resto - larguraJantar > 0.05) {
    m.add('gourmet_fundos', 'Varanda Gourmet', 'varanda', ret(x + larguraJantar, yH, fim, D));
    m.liga('jantar', 'gourmet_fundos', 'correr');
    m.liga('gourmet_fundos', 'exterior', 'aberta');
  }
  return true;
}

export function terreoCentral(p: Programa, vagas: number, c: Central): Montagem | null {
  const { W, yh, L, xs } = c;
  const yH = r4(yh + H);
  const D = r4(yH + c.fundo);
  const antes = r4(yh - L);
  const Wg = LARG_GARAGEM[vagas]!;
  // A garagem vai até a faixa dos fundos, para se entrar na cozinha ou no serviço sem passar pela sala. Com quartos
  // no térreo entre elas fica o corredor deles.
  const Gd = p.quartosTerreo > 0 ? yh : yH;
  let gx0 = 0;
  if (vagas > 0) {
    if (Gd < 4.85) return null;
    if (W - Wg >= xs + WS - 1e-6) gx0 = r4(W - Wg);
    else if (xs >= Wg - 1e-6) gx0 = 0;
    else return null;
  }
  const gx1 = r4(gx0 + Wg);
  const m = new Montagem();
  if (vagas > 0) m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(gx0, 0, gx1, Gd));
  const lavaboNaFrente = p.lavabo && antes >= 1.5;
  let base: Ret[] = [ret(0, 0, W, yH)];
  const tirar = (r: Ret): void => {
    base = base.flatMap((q) => {
      if (q.x1 <= r.x0 || q.x0 >= r.x1 || q.y1 <= r.y0 || q.y0 >= r.y1) return [q];
      const x0 = Math.max(q.x0, r.x0);
      const x1 = Math.min(q.x1, r.x1);
      return [ret(q.x0, q.y0, x0, q.y1), ret(x1, q.y0, q.x1, q.y1), ret(x0, q.y0, x1, r.y0), ret(x0, r.y1, x1, q.y1)].filter((s) => s.x1 - s.x0 > 0.05 && s.y1 - s.y0 > 0.05);
    });
  };
  if (vagas > 0) tirar(ret(gx0, 0, gx1, Gd));
  if (lavaboNaFrente) {
    // Só o comprimento de um lavabo: o resto da baia continua sala.
    const prof = Math.min(antes, PROF_LAVABO);
    m.add('lavabo', 'Lavabo', 'lavabo', ret(xs, 0, xs + 1.5, prof));
    tirar(ret(xs, 0, xs + 1.5, prof));
  }
  // Retalho estreito entre a garagem e a parede vira parte da garagem.
  base = base.filter((q) => q.x1 - q.x0 > 0.3 || q.y0 >= Gd - 0.01);
  m.add('sala', p.quartosTerreo > 0 ? 'Sala de Estar e Jantar' : 'Sala de Estar', 'sala', ...base);
  if (!fundosDoTerreo(p, m, W, yh, yH, D, p.lavabo && !lavaboNaFrente)) return null;
  // Garagem à direita: a cozinha e o serviço ficam sobre ela e o jantar ou os quartos sobre a sala.
  if (vagas > 0 && gx0 > 0) {
    for (const x of m.comodos) if (x.chave === 'circulacao_t' || (x.rets.length > 0 && x.rets.every((r) => r.y0 >= yH - 0.01))) x.rets = x.rets.map((r) => ret(W - r.x1, r.y0, W - r.x0, r.y1));
  }
  // Sala sem espaço de estar fora da projeção da escada não serve: outra posição da escada é tentada.
  const sala = m.comodos.find((x) => x.chave === 'sala');
  const escada = ret(xs, yh - L, xs + WS, yh);
  if (!sala || !cabeQuadrado(sala.rets, [escada], SALA_LIVRE)) return null;
  const hallT = m.comodos.find((x) => x.chave === 'circulacao_t');
  const cozinha = m.comodos.find((x) => x.chave === 'cozinha')!;
  // O corredor dos quartos térreos se estende até a cozinha e até a garagem.
  if (hallT) {
    const porta = PASSO_PORTA + FRESTA;
    const alvos: [number, number][] = [[cozinha.rets[0]!.x0, cozinha.rets[0]!.x1], ...(vagas > 0 ? ([[gx0, gx1]] as [number, number][]) : [])];
    let { x0, x1 } = hallT.rets[0]!;
    for (const [de, ate] of alvos) {
      x1 = Math.max(x1, Math.min(W, de + porta));
      x0 = Math.min(x0, Math.max(0, ate - porta));
    }
    hallT.rets = [ret(x0, yh, x1, yH)];
  }
  // A garagem abre para o corredor dos quartos térreos; sem eles, para a cozinha ou o serviço.
  const sobre = (rets: readonly Ret[], linha: number): boolean => rets.some((r) => Math.abs(r.y0 - linha) < 0.01 && Math.min(r.x1, gx1) - Math.max(r.x0, gx0) >= PASSO_PORTA - 1e-6);
  const porta = vagas > 0 ? (hallT ? ['circulacao_t'] : ['cozinha', 'servico']).find((k) => m.comodos.some((c) => c.chave === k && sobre(c.rets, Gd))) : undefined;
  if (vagas > 0 && !porta) return null;
  if (hallT) {
    for (const r of hallT.rets) sala.rets = subtrair(sala.rets, r);
    // Pedaço de sala que o hall separou do resto passa a ser hall.
    const toca = (a: Ret, b: Ret): boolean => {
      const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      return (dx >= -0.01 && dy >= 0.5) || (dy >= -0.01 && dx >= 0.5);
    };
    const principal = new Set<Ret>([...sala.rets].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 1));
    for (let volta = 0; volta < sala.rets.length; volta++) {
      for (const r of sala.rets) if ([...principal].some((q) => toca(r, q))) principal.add(r);
    }
    // Sobra que o hall separa da sala vai para o cômodo vizinho quando há um; só vira hall se não houver.
    const anexar = (r: Ret): boolean => {
      for (const chave of ['servico', 'garagem'] as const) {
        const alvo = m.comodos.find((x) => x.chave === chave);
        if (alvo?.rets.some((q) => toca(r, q))) {
          alvo.rets.push(r);
          return true;
        }
      }
      return false;
    };
    for (const r of sala.rets.filter((q) => !principal.has(q))) if (!anexar(r)) hallT.rets.push(r);
    sala.rets = sala.rets.filter((r) => principal.has(r));
  }
  // Cozinha que não encosta na sala (sobre a garagem, com quartos no térreo) abre para o corredor deles.
  const encosta = (rets: readonly Ret[]): boolean => rets.some((r) => Math.abs(r.y1 - yH) < 0.01 && cozinha.rets.some((c) => Math.abs(c.y0 - yH) < 0.01 && Math.min(r.x1, c.x1) - Math.max(r.x0, c.x0) >= PASSO_PORTA));
  if (hallT && !encosta(m.comodos.find((x) => x.chave === 'sala')!.rets) && encosta(hallT.rets)) {
    m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'cozinha' && l.b === 'sala'));
    m.liga('cozinha', 'circulacao_t', 'vao');
  }
  dividirEstar(m, p, W, yH, xs);
  // Entrada pelo maior pano livre da frente.
  const livres: [number, number][] = vagas > 0 ? (gx0 > 0 ? [[0, gx0]] : [[gx1, W]]) : [[0, W]];
  const [f0, f1] = livres[0]!;
  const vx0 = Math.abs(f0 - xs) < 0.01 || f1 <= xs + WS ? f0 : Math.max(f0, xs + WS);
  // A varanda termina num canto de parede: é junto dele que fica a porta de entrada.
  const porch: [number, number] = f1 - vx0 >= 2 ? [r4(Math.max(vx0, f1 - 3.6)), f1] : [f0, f1];
  ligarFrente(m, p, vagas, porch[0], porch[1]);
  // A porta de entrada fica junto do canto em que a varanda termina.
  const entrada = m.ligacoes.find((l) => l.a === 'sala' && l.b === 'varanda' && l.tipo === 'entrada');
  if (entrada) entrada.alinhamento = 'fim';
  if (porta) {
    // Uma porta só entre casa e garagem, pela cozinha: na sala ela disputaria o canto da porta de entrada.
    m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'sala' && l.b === 'garagem'));
    m.liga(porta, 'garagem', 'interna');
  }
  return m;
}

/**
 * Estar grande com a escada no meio: o lado junto da cozinha vira a sala de jantar, e a parede entre os dois
 * encosta a escada.
 */
function dividirEstar(m: Montagem, p: Programa, W: number, yH: number, xs: number): void {
  const sala = m.comodos.find((x) => x.chave === 'sala')!;
  const cozinha = m.comodos.find((x) => x.chave === 'cozinha');
  if (!cozinha || m.tem('jantar') || area(sala.rets) < SALA_QUE_SE_DIVIDE || xs < 3 || W - xs - WS < 1) return;
  const lado = sala.rets.flatMap((r) => (r.x0 < xs - 0.05 ? [ret(r.x0, r.y0, Math.min(r.x1, xs), r.y1)] : []));
  const resto = sala.rets.flatMap((r) => (r.x1 > xs + 0.05 ? [ret(Math.max(r.x0, xs), r.y0, r.x1, r.y1)] : []));
  const juntoDaCozinha = lado.some((r) => r.y1 >= yH - 0.01 && cozinha.rets.some((c) => Math.min(r.x1, c.x1) - Math.max(r.x0, c.x0) >= PASSO_PORTA + FRESTA));
  if (!juntoDaCozinha || !cabeQuadrado(resto, [], SALA_LIVRE) || !cabeQuadrado(lado, [], SALA_LIVRE)) return;
  sala.rets = resto;
  sala.nome = 'Sala de Estar';
  m.add('jantar', 'Sala de Jantar', 'jantar', ...lado);
  m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'cozinha' && l.b === 'sala'));
  m.liga('cozinha', 'jantar', p.cozinhaIntegrada ? 'aberta' : 'vao');
  m.liga('jantar', 'sala', 'vao', 'fim');
}
