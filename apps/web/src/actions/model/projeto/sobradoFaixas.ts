/**
 * Sobrado em faixas, para lotes rasos ou largos: a escada ocupa uma baia lateral, o corredor corre na horizontal a
 * partir da chegada e os cômodos se distribuem em uma faixa na frente e outra nos fundos, todos com janela. No
 * térreo a sala passa pela escada e a faixa dos fundos recebe serviço, cozinha, lavabo e os quartos térreos.
 */

import { LARGURA_VAO_ESCADA } from './bloco.ts';
import { H, LARG_GARAGEM, Montagem, PROF_GARAGEM, ligarServico } from './montagem.ts';
import { areaRet, limitarA, r4, ret, type Planta, type Programa, type Ret } from './tipos.ts';

const LARGURA_BANHO_SUITE = 1.75;
const PROF_BANHO = 2.5;
const PROF_VARANDA = 1.8;
/** Frente e jantar acima destas larguras viram varanda gourmet: a sala não incha em lote largo. */
const SALA_FRENTE_MAX = 6.8;
const JANTAR_MAX = 4.4;

interface Item {
  chave: string;
  nome: string;
  tipo: 'suite' | 'quarto' | 'banho' | 'escritorio';
  min: number;
  max: number;
  closet?: boolean;
}

function itensDoSuperior(p: Programa): Item[] {
  const itens: Item[] = [];
  for (let i = 1; i <= p.quartos; i++) {
    const suite = i <= p.suites;
    const nome = suite
      ? p.suites === 1
        ? 'Suíte Master'
        : i === 1
          ? 'Suíte 1 (Master)'
          : `Suíte ${i}`
      : p.quartos === 1
        ? 'Quarto'
        : `Quarto ${i}`;
    itens.push(
      suite
        ? { chave: `quarto_${i}`, nome, tipo: 'suite', min: 2.75 + LARGURA_BANHO_SUITE, max: i === 1 ? 5.8 : 5.2, closet: p.closet && i === 1 }
        : { chave: `quarto_${i}`, nome, tipo: 'quarto', min: 2.75, max: 4.3 },
    );
  }
  const sociais = Math.max(p.quartos > p.suites ? 1 : 0, p.banheiros - p.suites);
  for (let i = 1; i <= sociais; i++) {
    itens.push({ chave: `banho_${i}`, nome: sociais === 1 ? 'Banheiro Social' : `Banheiro ${i}`, tipo: 'banho', min: 1.7, max: 2.1 });
  }
  if (p.escritorio) itens.push({ chave: 'escritorio', nome: 'Escritório', tipo: 'escritorio', min: 2.4, max: 3.6 });
  return itens;
}

/** Área de eixo a eixo que deixa perto de 9 m² úteis num quarto. */ // units-ok: comentário do código, não é texto de interface
const AREA_MIN_QUARTO = 9.9;

/** Numa faixa rasa o quarto precisa de mais largura para ter área. */
function naProfundidade(i: Item, prof: number): Item {
  if (i.tipo !== 'quarto' && i.tipo !== 'suite') return i;
  const min = r4(Math.max(i.min, AREA_MIN_QUARTO / prof + (i.tipo === 'suite' ? LARGURA_BANHO_SUITE : 0)));
  return { ...i, min, max: Math.max(i.max, min) };
}

/** Divisões dos cômodos entre a faixa da frente e a dos fundos que cabem, das que sobram menos para as que sobram mais. */
function divisoes(itens: readonly Item[], frente: number, fundos: number, profFrente: number, profFundos: number): { a: Item[]; b: Item[] }[] {
  const out: { a: Item[]; b: Item[]; custo: number }[] = [];
  const soma = (l: readonly Item[], campo: 'min' | 'max'): number => l.reduce((s, i) => s + i[campo], 0);
  for (let mascara = 0; mascara < 1 << itens.length; mascara++) {
    const a = itens.filter((_, i) => mascara & (1 << i)).map((i) => naProfundidade(i, profFrente));
    const b = itens.filter((_, i) => !(mascara & (1 << i))).map((i) => naProfundidade(i, profFundos));
    if (a.length === 0 || soma(a, 'min') > frente + 1e-6 || soma(b, 'min') > fundos + 1e-6) continue;
    // A área molhada do térreo fica nos fundos: banheiro na frente pede desvio de prumada.
    const molhadosNaFrente = a.filter((i) => i.tipo === 'banho' || i.tipo === 'suite').length;
    out.push({ a, b, custo: Math.max(0, frente - soma(a, 'max')) + Math.max(0, fundos - soma(b, 'max')) + molhadosNaFrente });
  }
  return out.sort((x, y) => x.custo - y.custo).slice(0, 6);
}

/** Larguras dos itens numa faixa: parte do mínimo e reparte a folga sem passar do máximo; devolve o que sobrou. */
function larguraDosItens(itens: readonly Item[], total: number): { larguras: number[]; sobra: number } {
  const larguras = itens.map((i) => i.min);
  let sobra = total - larguras.reduce((s, v) => s + v, 0);
  for (let volta = 0; volta < 4 && sobra > 0.01; volta++) {
    const abertos = itens.map((it, i) => ({ i, folga: it.max - larguras[i]! })).filter((x) => x.folga > 0.01);
    if (!abertos.length) break;
    const parte = sobra / abertos.length;
    for (const { i, folga } of abertos) {
      const ganho = Math.min(parte, folga);
      larguras[i] = larguras[i]! + ganho;
      sobra -= ganho;
    }
  }
  return { larguras: larguras.map(r4), sobra: r4(Math.max(0, sobra)) };
}

interface Faixa {
  readonly x0: number;
  readonly x1: number;
  readonly ya: number;
  readonly yb: number;
  /** A fachada está em `ya` (faixa da frente) ou em `yb` (fundos); o corredor fica do outro lado. */
  readonly fachada: 'ya' | 'yb';
}

/** Monta uma faixa do superior; devolve até onde o corredor precisa chegar. */
function montarFaixa(m: Montagem, itens: readonly Item[], f: Faixa): number {
  const { larguras, sobra } = larguraDosItens(itens, f.x1 - f.x0);
  const prof = f.yb - f.ya;
  const naFachada = (d: number): [number, number] => (f.fachada === 'ya' ? [f.ya, f.ya + d] : [f.yb - d, f.yb]);
  const noCorredor = (d: number): [number, number] => (f.fachada === 'ya' ? [f.ya + d, f.yb] : [f.ya, f.yb - d]);
  let x = f.x0;
  let fimCorredor = 0;
  let ultimoQuarto: string | null = null;
  itens.forEach((it, i) => {
    const vaiAteOFim = i === itens.length - 1 && sobra > 0.01 && sobra < 1.6;
    const x1 = r4(x + larguras[i]! + (vaiAteOFim ? sobra : 0));
    if (it.tipo === 'banho') {
      if (prof > PROF_BANHO + 0.2) {
        const [a, b] = naFachada(PROF_BANHO);
        m.add(it.chave, it.nome, 'banho', ret(x, a, x1, b));
        const [c, d] = noCorredor(PROF_BANHO);
        m.add('circulacao', 'Circulação', 'circulacao', ret(x, c, x1, d));
      } else m.add(it.chave, it.nome, 'banho', ret(x, f.ya, x1, f.yb));
      m.liga(it.chave, 'circulacao', 'banho');
    } else if (it.tipo === 'suite') {
      const xb = r4(x1 - LARGURA_BANHO_SUITE);
      const inteira = prof - PROF_BANHO < 0.8;
      const [ba, bb] = inteira ? [f.ya, f.yb] : naFachada(PROF_BANHO);
      const q = m.add(it.chave, it.nome, 'quarto', ret(x, f.ya, xb, f.yb));
      q.suite = true;
      const chaveBanho = `banho_${it.chave}`;
      const banho = m.add(chaveBanho, it.nome.replace(/^Suíte/, 'Banheiro Suíte'), 'banho', ret(xb, ba, x1, bb));
      banho.suite = true;
      let comCloset = false;
      if (!inteira) {
        const [c, d] = noCorredor(PROF_BANHO);
        if (it.closet && d - c >= 1.3) {
          const closet = m.add('closet', 'Closet', 'closet', ret(xb, c, x1, d));
          closet.suite = true;
          m.liga('closet', it.chave, 'vao', 'centro');
          m.liga(chaveBanho, 'closet', 'banho');
          comCloset = true;
        } else q.rets.push(ret(xb, c, x1, d));
      }
      if (!comCloset) m.liga(chaveBanho, it.chave, 'banho');
      m.liga(it.chave, 'circulacao', 'interna');
      fimCorredor = Math.max(fimCorredor, x + 1.15);
      ultimoQuarto = it.chave;
    } else {
      m.add(it.chave, it.nome, it.tipo === 'escritorio' ? 'escritorio' : 'quarto', ret(x, f.ya, x1, f.yb));
      m.liga(it.chave, 'circulacao', 'interna');
      ultimoQuarto = it.chave;
    }
    if (it.tipo !== 'suite') fimCorredor = Math.max(fimCorredor, x + 1.15);
    x = x1;
  });
  if (sobra >= 1.6) {
    const chave = `varanda_${f.fachada}`;
    m.add(chave, 'Varanda Íntima', 'varanda', ret(x, f.ya, f.x1, f.yb));
    if (ultimoQuarto) m.liga(ultimoQuarto, chave, 'correr');
    else {
      m.liga('circulacao', chave, 'correr');
      fimCorredor = Math.max(fimCorredor, x + 1.9);
    }
    m.liga(chave, 'exterior', 'aberta');
  }
  return fimCorredor;
}

interface Medidas {
  readonly W: number;
  /** Fim da faixa da frente (início do corredor). */
  readonly yh: number;
  /** Profundidade da faixa dos fundos. */
  readonly fundo: number;
  /** Comprimento do vão da escada. */
  readonly L: number;
}

/** A suíte master é a maior: troca os nomes quando outra posição ficou mais folgada (o closet prende a master). */
function masterNaMaior(m: Montagem, suites: number): void {
  if (suites < 2 || m.tem('closet')) return;
  const area = (chave: string): number => m.comodos.find((c) => c.chave === chave)?.rets.reduce((s, r) => s + areaRet(r), 0) ?? 0;
  let maior = 1;
  for (let i = 2; i <= suites; i++) if (area(`quarto_${i}`) > area(`quarto_${maior}`) + 0.5) maior = i;
  if (maior === 1) return;
  const troca = new Map([
    ['quarto_1', `quarto_${maior}`],
    [`quarto_${maior}`, 'quarto_1'],
    ['banho_quarto_1', `banho_quarto_${maior}`],
    [`banho_quarto_${maior}`, 'banho_quarto_1'],
  ]);
  const nomes = new Map(m.comodos.map((c) => [c.chave, c.nome] as const));
  const de = (chave: string): string => troca.get(chave) ?? chave;
  m.comodos = m.comodos.map((c) => (troca.has(c.chave) ? { ...c, chave: de(c.chave), nome: nomes.get(de(c.chave))! } : c));
  m.ligacoes = m.ligacoes.map((l) => ({ ...l, a: de(l.a), b: de(l.b) }));
}

function superior(p: Programa, a: readonly Item[], b: readonly Item[], { W, yh, fundo, L }: Medidas): Montagem {
  const Ws = LARGURA_VAO_ESCADA;
  const yH = r4(yh + H);
  const D = r4(yH + fundo);
  const m = new Montagem();
  m.add('circulacao', 'Circulação', 'circulacao', ret(0, yh - L, Ws, yh));
  const fimA = montarFaixa(m, a, { x0: Ws, x1: W, ya: 0, yb: yh, fachada: 'ya' });
  const fimB = montarFaixa(m, b, { x0: 0, x1: W, ya: yH, yb: D, fachada: 'yb' });
  const fim = r4(Math.min(W, Math.max(Ws, fimA, fimB)));
  m.add('circulacao', 'Circulação', 'circulacao', ret(0, yh, fim, yH));
  // Depois da última porta o corredor vira cômodo.
  if (W - fim > 0.05) {
    const dono = [...m.comodos].reverse().find((c) => (c.uso === 'quarto' || c.uso === 'escritorio') && c.rets.some((r) => r.x1 > fim + 0.5 && (Math.abs(r.y0 - yH) < 0.01 || Math.abs(r.y1 - yh) < 0.01)));
    if (dono) dono.rets.push(ret(fim, yh, W, yH));
    else m.add('circulacao', 'Circulação', 'circulacao', ret(fim, yh, W, yH));
  }
  // Canto da frente, antes da escada.
  const antes = r4(yh - L);
  if (antes > 0.05) {
    const primeiro = m.comodos.find((c) => c.uso === 'quarto' && c.rets.some((r) => Math.abs(r.x0 - Ws) < 0.01 && r.y0 < 0.01));
    if (antes >= 1.6 && primeiro && p.varanda) {
      m.add('varanda_frente', 'Varanda', 'varanda', ret(0, 0, Ws, antes));
      m.liga(primeiro.chave, 'varanda_frente', 'correr');
      m.liga('varanda_frente', 'exterior', 'aberta');
    } else if (primeiro) primeiro.rets.push(ret(0, 0, Ws, antes));
    else m.add('circulacao', 'Circulação', 'circulacao', ret(0, 0, Ws, antes));
  }
  masterNaMaior(m, p.suites);
  return m;
}

/**
 * Faixa estreita que sobra entre a garagem e os cômodos dos fundos viraria um nicho da sala: passa para eles. Só
 * quando a sala não continua nos fundos por cima dela.
 */
function entregarFaixaEstreita(m: Montagem, faixa: Ret): void {
  const prof = faixa.y1 - faixa.y0;
  if (prof <= 0.05 || prof >= 1.05) return;
  const sala = m.comodos.find((c) => c.chave === 'sala')!;
  if (sala.rets.some((r) => r.y1 > faixa.y1 + 0.05 && r.x1 > faixa.x0 + 0.05)) return;
  const vizinhos = m.comodos.flatMap((c) =>
    c === sala ? [] : c.rets.filter((r) => Math.abs(r.y0 - faixa.y1) < 0.01 && r.x1 > faixa.x0 + 0.05 && r.x0 < faixa.x1 - 0.05).map((r) => ({ c, r })),
  );
  if (vizinhos.length === 0) return;
  sala.rets = sala.rets.flatMap((r) => {
    if (r.x1 <= faixa.x0 || r.y1 <= faixa.y0) return [r];
    // Fica o que está à esquerda da faixa e o que está abaixo dela.
    return [
      ...(r.x0 < faixa.x0 ? [ret(r.x0, r.y0, faixa.x0, r.y1)] : []),
      ...(r.y0 < faixa.y0 ? [ret(Math.max(r.x0, faixa.x0), r.y0, r.x1, faixa.y0)] : []),
    ];
  });
  for (const { c, r } of vizinhos) c.rets.push(ret(Math.max(r.x0, faixa.x0), faixa.y0, Math.min(r.x1, faixa.x1), faixa.y1));
}

function terreo(p: Programa, vagas: number, { W, yh, fundo, L }: Medidas): Montagem | null {
  const Ws = LARGURA_VAO_ESCADA;
  const yH = r4(yh + H);
  const D = r4(yH + fundo);
  const Wg = LARG_GARAGEM[vagas]!;
  const Gd = Math.min(PROF_GARAGEM, yH);
  if (vagas > 0 && (W - Wg - Ws < 2.5 || Gd < 4.9)) return null;
  const m = new Montagem();
  const xg = r4(W - Wg);
  const xs = xg - Ws > SALA_FRENTE_MAX + 0.8 ? r4(Ws + SALA_FRENTE_MAX) : xg;
  const comVaranda = p.varanda && yh >= 4.6;
  const yv = comVaranda ? PROF_VARANDA : 0;
  if (vagas > 0) m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(xg, 0, W, Gd));
  if (comVaranda) m.add('varanda', 'Varanda', 'varanda', ret(Ws, 0, xs, yv));
  if (xg - xs > 0.05) m.add('gourmet', 'Varanda Gourmet', 'varanda', ret(xs, 0, xg, yh));
  const quartos = p.quartosTerreo;
  // Em casa larga, o que sobra nos fundos vira jantar próprio (aberto para a sala) em vez de inchar o estar.
  const comJantar = quartos === 0 && W * yh > 36 && W - (p.lavanderia ? 1.7 : 0) >= 9;
  const sala = (...r: ReturnType<typeof ret>[]) => m.add('sala', comJantar ? 'Sala de Estar' : 'Sala de Estar e Jantar', 'sala', ...r);
  sala(ret(Ws, yv, xs, yh), ret(0, yh - L, Ws, yh));
  if (vagas > 0 && yH - Gd > 0.05) sala(ret(xg, Gd, W, yH));

  // Faixa dos fundos, da esquerda para a direita.
  let x = 0;
  if (p.lavanderia) {
    const prof = Math.min(fundo, 3);
    m.add('servico', 'Área de Serviço', 'servico', ret(0, yH, 1.7, yH + prof));
    if (D - yH - prof > 0.05) m.add('jardim', 'Terraço de Serviço', 'varanda', ret(0, yH + prof, 1.7, D));
    x = 1.7;
  }
  const lavaboNaFrente = p.lavabo && yh - L >= 1.5;
  const lavaboNosFundos = p.lavabo && !lavaboNaFrente;
  const larguraLavabo = r4(Math.max(1.4, Math.min(fundo, 3) / 1.9));
  const reservado = (lavaboNosFundos ? larguraLavabo : 0) + (quartos > 0 ? quartos * 2.75 + 1.7 : 0);
  const paraCozinha = W - x - reservado;
  if (paraCozinha < 2.4) return null;
  let Wk = r4(paraCozinha > 6.4 ? 4.2 : quartos > 0 || lavaboNosFundos ? Math.min(paraCozinha, 4) : paraCozinha > 4.6 ? 3.6 : paraCozinha);
  // Sobra estreita depois do lavabo ficaria separada da cozinha por ele: a cozinha já nasce com ela.
  if (quartos === 0 && lavaboNosFundos && paraCozinha - Wk < 2) Wk = paraCozinha;
  m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH, x + Wk, D));
  ligarServico(m);
  m.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
  x = r4(x + Wk);
  if (lavaboNosFundos) {
    // Toda a profundidade da faixa: a porta fica no corredor e a janela na fachada.
    const prof = fundo < 3.6 ? fundo : 3;
    m.add('lavabo', 'Lavabo', 'lavabo', ret(x, yH, x + larguraLavabo, yH + prof));
    if (D - yH - prof > 0.05) m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH + prof, x + larguraLavabo, D));
    x = r4(x + larguraLavabo);
  }
  if (quartos > 0) {
    const largura = limitarA((W - x - 1.7) / quartos, 2.75, 3.9);
    const inicio = x;
    for (let i = 1; i <= quartos; i++) {
      const chave = `quarto_t${i}`;
      m.add(chave, quartos === 1 ? 'Quarto Térreo' : `Quarto Térreo ${i}`, 'quarto', ret(x, yH, x + largura, D));
      m.liga(chave, 'circulacao_t', 'interna');
      x = r4(x + largura);
      if (i === 1) {
        const prof = Math.min(fundo, PROF_BANHO + 0.2);
        m.add('banho_t', 'Banheiro Térreo', 'banho', ret(x, D - prof, x + 1.7, D));
        m.liga('banho_t', 'circulacao_t', 'banho');
        x = r4(x + 1.7);
      }
    }
    const banho = m.comodos.find((c) => c.chave === 'banho_t')!.rets[0]!;
    const fimHall = r4(Math.min(W, x));
    // Garagem avançando sobre o corredor dos quartos deixaria uma fresta no lugar dele.
    if (vagas > 0 && fimHall > xg + 0.05 && Gd > yh + 0.05) return null;
    m.add('circulacao_t', 'Circulação Térreo', 'circulacao', ret(inicio, yh, fimHall, yH));
    if (banho.y0 - yH > 0.05) m.add('circulacao_t', 'Circulação Térreo', 'circulacao', ret(banho.x0, yH, banho.x1, banho.y0));
    m.liga('circulacao_t', 'sala', 'aberta');
    sala(ret(0, yh, inicio, yH));
  } else sala(ret(0, yh, W, yH));
  // Depois do bloco dos quartos a sala só continua se ainda encosta nela por baixo; senão a sobra é varanda.
  const salaSegue = quartos === 0 || xs - x >= 1;
  if (quartos > 0 && salaSegue && W - x > 0.05) sala(ret(x, yh, W, yH));
  if (!salaSegue && W - x > 0.05) {
    // A faixa atrás da garagem também ficaria solta da sala: vai para a garagem.
    if (vagas > 0 && yH - Gd > 0.05) {
      const s = m.comodos.find((c) => c.chave === 'sala')!;
      s.rets = s.rets.filter((r) => !(r.x0 >= xg - 0.01 && r.y0 >= Gd - 0.01));
      m.comodos.find((c) => c.chave === 'garagem')!.rets.push(ret(xg, Gd, W, yh));
    }
    if (W - x >= 1.2) {
      m.add('jardim_fundos', 'Varanda dos Fundos', 'varanda', ret(x, yh, W, D));
    } else {
      const ultimo = [...m.comodos].reverse().find((c) => c.uso === 'quarto' || c.chave === 'banho_t')!;
      ultimo.rets.push(ret(x, yH, W, D));
      m.comodos.find((c) => c.chave === 'circulacao_t')!.rets.push(ret(x, yh, W, yH));
    }
  } else if (W - x > 0.05) {
    // O resto dos fundos é o jantar, aberto para a sala; retalho estreito entra na cozinha.
    const jantar = (largura: number): void => {
      if (!comJantar) sala(ret(x, yH, x + largura, D));
      else {
        m.add('jantar', 'Sala de Jantar', 'jantar', ret(x, yH, x + largura, D));
        m.liga('jantar', 'sala', 'aberta');
      }
    };
    if (W - x >= JANTAR_MAX + 1.6) {
      jantar(JANTAR_MAX);
      m.add('gourmet_fundos', 'Varanda dos Fundos', 'varanda', ret(x + JANTAR_MAX, yH, W, D));
      m.liga('gourmet_fundos', 'exterior', 'aberta');
    } else if (W - x >= 2.6) jantar(r4(W - x));
    else if (W - x >= 2) sala(ret(x, yH, W, D));
    else if (quartos > 0) m.add('jardim_fundos', 'Varanda dos Fundos', 'varanda', ret(x, yH, W, D));
    else m.comodos.find((c) => c.chave === 'cozinha')!.rets.push(ret(x, yH, W, D));
  }

  // Canto da frente, antes da escada: lavabo junto da entrada ou parte da sala.
  const antes = r4(yh - L);
  if (antes > 0.05) {
    if (lavaboNaFrente) {
      const prof = Math.min(antes, 2.2);
      m.add('lavabo', 'Lavabo', 'lavabo', ret(0, 0, 1.5, prof));
      sala(ret(1.5, 0, Ws, prof));
      if (antes - prof > 0.05) sala(ret(0, prof, Ws, antes));
    } else sala(ret(0, 0, Ws, antes));
  }
  if (vagas > 0) entregarFaixaEstreita(m, ret(xg, Gd, W, yH));
  if (p.lavabo) m.liga('lavabo', 'sala', 'banho');
  // A porta da garagem tem uma parede só para encostar: escolhe o lugar antes da porta de entrada.
  if (vagas > 0) m.liga('sala', 'garagem', 'interna');

  if (comVaranda) {
    m.liga('sala', 'varanda', 'entrada');
    m.liga('varanda', 'exterior', 'aberta');
  } else m.liga('sala', 'exterior', 'entrada');
  if (vagas > 0) m.liga('garagem', 'exterior', 'aberta');
  if (m.tem('gourmet')) {
    m.liga('sala', 'gourmet', 'correr');
    m.liga('gourmet', 'exterior', 'aberta');
  }
  if (m.tem('jardim')) m.liga('jardim', 'exterior', 'aberta');
  if (m.tem('jardim_fundos')) m.liga('jardim_fundos', 'exterior', 'aberta');
  return m;
}

export function* sobradoFaixas(p: Programa): Generator<Planta> {
  if (p.pavimentos !== 2) return;
  const Ws = LARGURA_VAO_ESCADA;
  const L = r4(p.comprimentoEscada + 0.25);
  const itens = itensDoSuperior(p);
  const teto = Math.min(16, p.larguraMax);
  const larguras: number[] = [];
  for (let w = 6.6; w < teto - 0.2; w += 0.7) larguras.push(r4(w));
  if (teto >= 6.6) larguras.push(r4(teto));
  const frentes = [...new Set([L, Math.max(L, 3.9), Math.max(L, 4.6), Math.max(L, 5.2)].map(r4))];
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];

  for (const W of p.larguraFixa ? [p.larguraMax].filter((w) => w >= 6.6) : larguras) {
    for (const yh of frentes) {
      for (const fundo of [2.9, 3.4, 4.1]) {
        if (yh + H + fundo > p.profundidadeMax + 1e-6) continue;
        const medidas: Medidas = { W, yh, fundo, L };
        for (const { a, b } of divisoes(itens, W - Ws, W, yh, fundo)) {
          for (const invertida of [false, true]) {
            // Suíte master na ponta: junto da escada ou na outra extremidade da casa.
            const ordem = (l: readonly Item[]) => (invertida ? [...l].reverse() : [...l]);
            const sup = superior(p, ordem(a), ordem(b), medidas);
            for (const vagas of vagasOpcoes) {
              const inf = terreo(p, vagas, medidas);
              if (!inf) continue;
              const vao = ret(0, yh - L, Ws, yh);
              yield { tipologia: 'sobrado-faixas', pavimentos: [inf.pavimento(), sup.pavimento()], escada: { vao } };
            }
          }
        }
      }
    }
  }
}
