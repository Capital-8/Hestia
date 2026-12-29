/**
 * Sobrado mínimo (um dormitório, sem garagem). A escada fica na lateral, atrás da varanda da frente, e a entrada
 * contorna a caixa dela por um alpendre até a porta do hall, no pé da escada. Em cima, a varanda repete o desenho e é
 * alcançada pela chegada, sem passar pelo quarto. Cozinha, serviço e lavabo ficam nos fundos, sob o banho.
 */

import { LARGURA_VAO_ESCADA as VAO } from '../bloco.ts';
import { Montagem } from '../montagem.ts';
import { r4, ret, type Planta, type Programa, type Ret } from '../tipos.ts';
import { itensDoPrograma } from './itens.ts';
import { salaDeCima } from './sobradoSuperior.ts';

/** Largura do hall ao lado da escada e espaço diante do primeiro degrau, de eixo a eixo (m). */
const FAIXA = 1.35;
const CHEGADA = 1.3;
const LAVABO = 1.35;
const SERVICO = 1.6;
/** Largura do closet atrás do quarto, de eixo a eixo (m). */
const CLOSET = 2.2;
/** Cozinha e serviço nos fundos pedem pelo menos isto de profundidade (m). */
const FUNDOS_MINIMO = 2.2;

export function* sobradoMinimo(p: Programa): Generator<Planta> {
  if (p.quartos !== 1 || p.garagem > 0 || p.quartosTerreo > 0 || p.escritorio) return;
  // Folga do vão além do lance: a chegada.
  const L = r4(p.comprimentoEscada + 0.25);
  const { quartos, banhos } = itensDoPrograma(p);
  const q = quartos[0]!;
  const suite = q.tipo === 'suite';
  const xh = r4(VAO + FAIXA);
  const Ws = p.larguraFixa ? [p.larguraMax] : [6.8, 7.2, 7.6].filter((w) => w <= p.larguraMax + 1e-6);
  for (const W of Ws) {
    if (W < 6.4 || W > 8.2) continue;
    for (const D of new Set([8.4, 8.6, 9, 9.4, p.profundidadeMax].map((d) => Math.min(d, p.profundidadeMax)))) {
      // `ys`: fundo da varanda da frente, onde a escada começa. Sem varanda, ela encosta na fachada.
      for (const ys of p.varanda ? [1.2, 1.55] : [0]) {
        const yPe = r4(ys + L);
        const yl = r4(yPe + CHEGADA);
        if (D - yl < FUNDOS_MINIMO - 1e-6 || D - yl > 3.4) continue;
        const vao: Ret = ret(0, ys, VAO, yPe);
        // Sem varanda pedida, a faixa de entrada fica dentro do hall.
        const faixa = ret(VAO, ys, xh, yPe);
        const hall = [vao, ret(0, yPe, xh, yl), ...(p.varanda ? [] : [faixa])];

        const inf = new Montagem();
        inf.add('hall', 'Hall', 'circulacao', ...hall);
        inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(xh, 0, W, yl));
        inf.liga('hall', 'sala', 'vao');
        if (p.varanda) {
          inf.add('varanda', 'Varanda', 'varanda', ret(0, 0, xh, ys), faixa);
          inf.liga('hall', 'varanda', 'entrada');
          inf.liga('varanda', 'exterior', 'aberta');
        } else inf.liga('hall', 'exterior', 'entrada');
        const xk = p.lavabo ? LAVABO : 0;
        const xs = p.lavanderia ? r4(W - SERVICO) : W;
        if (p.lavabo) {
          inf.add('lavabo', 'Lavabo', 'lavabo', ret(0, yl, xk, D));
          inf.liga('lavabo', 'hall', 'banho');
        }
        inf.add('cozinha', 'Cozinha', 'cozinha', ret(xk, yl, xs, D));
        inf.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
        if (p.lavanderia) {
          inf.add('servico', 'Área de Serviço', 'servico', ret(xs, yl, W, D));
          inf.liga('servico', 'cozinha', 'interna');
          inf.liga('servico', 'exterior', 'entrada');
        } else inf.ligacoes.push({ a: 'cozinha', b: 'exterior', tipo: 'entrada', opcional: true });
        // Porta do quintal na ponta dos fundos da lateral: a parede que sobra é a da TV, e a frente fica com a janela.
        inf.ligacoes.push({ a: 'sala', b: 'exterior', tipo: 'correr', opcional: true, alinhamento: 'fim' });

        const m = new Montagem();
        // Na suíte, o quarto contorna o closet até os fundos: o closet não herda a largura toda dele.
        const xc = r4(VAO + CLOSET);
        const quarto = m.add(q.chave, q.nome, 'quarto', ret(xh, ys, W, yl), ...(suite ? [ret(xc, yl, W, D)] : []));
        m.add('circulacao', 'Circulação', 'circulacao', ...hall);
        m.liga(q.chave, 'circulacao', 'interna');
        if (p.varanda) {
          m.add('varanda_sup', 'Varanda', 'varanda', ret(0, 0, W, ys), faixa);
          m.liga('circulacao', 'varanda_sup', 'entrada');
          m.liga(q.chave, 'varanda_sup', 'correr');
          m.liga('varanda_sup', 'exterior', 'aberta');
        }
        if (suite) {
          // Banho e closet em sequência atrás da chegada e do quarto.
          const closet = m.add(`closet_${q.chave}`, 'Closet', 'closet', ret(VAO, yl, xc, D));
          const banho = m.add(`banho_${q.chave}`, 'Banheiro Suíte', 'banho', ret(0, yl, VAO, D));
          closet.suite = banho.suite = quarto.suite = true;
          m.liga(closet.chave, q.chave, 'vao');
          m.liga(banho.chave, closet.chave, 'banho');
        } else {
          // Atrás do quarto, o banho e uma sala pequena, os dois abertos para a chegada.
          m.add(banhos[0]!.chave, banhos[0]!.nome, 'banho', ret(0, yl, VAO, D));
          m.liga(banhos[0]!.chave, 'circulacao', 'banho');
          salaDeCima(m, ret(VAO, yl, W, D));
        }
        yield {
          tipologia: 'composta-sobrado-minimo',
          pavimentos: [inf.pavimento(), m.pavimento()],
          escada: { vao },
        };
      }
    }
  }
}
