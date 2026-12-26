/**
 * Mobília da planta abstrata, antes das janelas: cada cômodo recebe os móveis do seu uso contra as paredes certas e
 * diz quais trechos de parede ficaram cegos. As janelas entram depois, no que sobrou, compondo a fachada.
 */

import { defaultUnits, formatQuantity } from '@hestia/model';
import type { GeometriaPavimento } from '../geometria.ts';
import type { Comodo, Planta, Programa, Ret } from '../tipos.ts';
import { caixaDoMovel, crescer, cruza, Espaco, movel, type Movel } from './espaco.ts';
import { arranjarCloset, arranjarDespensa, arranjarEscritorio, arranjarQuarto } from './intimo.ts';
import { arranjarBanho, arranjarCozinha, arranjarServico, porBancadaDeRefeicao } from './molhados.ts';
import { arranjarJantar, arranjarVaranda, completarEstar, MESAS, opcoesDeEstar, porAparador } from './social.ts';

export type { Movel } from './espaco.ts';
export { caixaDoMovel } from './espaco.ts';

export interface PlantaMobiliada {
  /** Por pavimento. */
  readonly moveis: readonly (readonly Movel[])[];
  /** O que não coube, para a conferência e a escolha da planta. */
  readonly faltas: readonly string[];
  /** Pontos perdidos na escolha. */
  readonly perda: number;
}

/** Trecho de sala sem móvel que ainda passa por circulação (m²). */ // units-ok: comentário do código, não é texto de interface
const VAZIO_ACEITO = 5;
const ABERTOS = new Set(['varanda', 'garagem']);
/** Opções de estar tentadas até a mesa de jantar também caber. */
const TENTATIVAS_DE_ESTAR = 90;

function luzes(e: Espaco, c: Comodo): void {
  if (c.uso === 'jantar') return;
  for (const r of c.rets) {
    const w = r.x1 - r.x0;
    const h = r.y1 - r.y0;
    if (w * h < 1.8 || Math.min(w, h) < 0.9) continue;
    const nx = Math.max(1, Math.round(w / 3));
    const ny = Math.max(1, Math.round(h / 3));
    for (let i = 0; i < nx; i++) {
      for (let j = 0; j < ny; j++) {
        const x = r.x0 + (w * (i + 0.5)) / nx;
        const y = r.y0 + (h * (j + 0.5)) / ny;
        if (e.moveis.some((m) => m.familia === 'fam_luz_pendente' && Math.hypot(m.x - x, m.y - y) < 1.3)) continue;
        e.por(movel(e.chave, 'fam_luz_plafon', { x0: x - 0.2, x1: x + 0.2, y0: y - 0.2, y1: y + 0.2 }, 'S', { solto: true, doTeto: 0 }));
      }
    }
  }
}

export function mobiliarPlanta(planta: Planta, geometrias: readonly Pick<GeometriaPavimento, 'trechos' | 'portas'>[], p: Programa): PlantaMobiliada {
  const faltas: string[] = [];
  let perda = 0;
  const falta = (o: string, pontos: number): void => {
    faltas.push(o);
    perda += pontos;
  };
  const temJantar = planta.pavimentos.some((pav) => pav.comodos.some((c) => c.uso === 'jantar'));
  const moveisPorPav = planta.pavimentos.map((pav, i) => {
    const abertos = new Set(pav.comodos.filter((c) => ABERTOS.has(c.uso)).map((c) => c.chave));
    const garagens = new Set(pav.comodos.filter((c) => c.uso === 'garagem').map((c) => c.chave));
    const rua = Math.min(...pav.comodos.filter((c) => !ABERTOS.has(c.uso)).flatMap((c) => c.rets.map((r) => r.y0)));
    const vao: Ret | undefined = planta.escada?.vao;
    return pav.comodos.flatMap((c) => {
      const e = new Espaco(c, geometrias[i]!, abertos, garagens, vao, rua);
      const mestre = c.nome.includes('Master') || (c.suite === true && p.suites === 1);
      if (c.uso === 'sala') {
        const comJantar = i === 0 && !temJantar;
        const opcoes = opcoesDeEstar(e, comJantar);
        const alvo = pontoDaMesa(e, pav.comodos);
        let reserva: (typeof opcoes)[number] | undefined;
        let melhor: { total: number; lugares: number; moveis: Movel[] } | null = null;
        const avaliar = (o: (typeof opcoes)[number]): { total: number; lugares: number; moveis: Movel[] } | null => {
          if (!o.aplicar()) return null;
          reserva ??= o;
          e.zonas.push(o.cone);
          const lugares = arranjarJantar(e, alvo);
          e.zonas.pop();
          const mesa = e.moveis.find((m) => MESAS.has(m.familia));
          const total = mesa
            ? o.pontos - Math.hypot(mesa.x - alvo.x, mesa.y - alvo.y) * 0.7 + lugares * 0.4 - (cruza(caixaDoMovel(mesa), crescer(o.cone, 0.5)) ? 2 : 0) - Math.max(0, e.maiorVazio() - VAZIO_ACEITO) * 0.35
            : -99;
          const r = mesa ? { total, lugares, moveis: [...e.moveis] } : null;
          e.desfazer(0);
          return r;
        };
        for (const o of opcoes.slice(0, comJantar ? TENTATIVAS_DE_ESTAR : 40)) {
          if (melhor && o.pontos <= melhor.total) break;
          if (!o.aplicar()) continue;
          reserva ??= o;
          if (!comJantar) break;
          // Estar e jantar se decidem juntos: conta a distância da mesa à cozinha.
          e.zonas.push(o.cone);
          const lugares = arranjarJantar(e, alvo);
          e.zonas.pop();
          const mesa = e.moveis.find((m) => MESAS.has(m.familia));
          const total = mesa
            ? o.pontos - Math.hypot(mesa.x - alvo.x, mesa.y - alvo.y) * 0.7 + lugares * 0.4 - (cruza(caixaDoMovel(mesa), crescer(o.cone, 0.5)) ? 2 : 0) - Math.max(0, e.maiorVazio() - VAZIO_ACEITO) * 0.35
            : -99;
          if (mesa && (!melhor || total > melhor.total)) melhor = { total, lugares, moveis: [...e.moveis] };
          e.desfazer(0);
        }
        // Quando o arranjo escolhido só comporta uma mesa de dois lugares, procura outro que deixe a mesa de quatro
        // lugares sem bloquear a passagem; os demais cômodos mantêm exatamente a escolha anterior.
        if (comJantar && melhor && melhor.lugares < 4) {
          let melhor4: { total: number; moveis: Movel[] } | null = null;
          for (const o of opcoes.slice(0, TENTATIVAS_DE_ESTAR)) {
            if (melhor4 && o.pontos + 6 * 0.4 <= melhor4.total) break;
            const r = avaliar(o);
            if (r && r.lugares >= 4 && (!melhor4 || r.total > melhor4.total)) melhor4 = { total: r.total, moveis: r.moveis };
          }
          if (melhor4) melhor = { ...melhor4, lugares: Math.max(melhor.lugares, 4) };
        }
        const feito = !comJantar || melhor !== null;
        if (melhor) e.por(...melhor.moveis);
        else if (comJantar) reserva?.aplicar();
        if (!reserva) falta(`${c.nome}: sofá de frente para a TV`, 2);
        else if (!feito) falta(`${c.nome}: mesa de jantar`, 1.5);
        completarEstar(e);
      } else if (c.uso === 'jantar') {
        const lugares = arranjarJantar(e);
        if (lugares === 0) falta(`${c.nome}: mesa`, 2);
        porAparador(e, [1.6, 1.2]);
      } else if (c.uso === 'cozinha') {
        const fixa = arranjarCozinha(e, false);
        const refeicao = fixa > 0 && p.cozinhaIntegrada ? porBancadaDeRefeicao(e) : 0;
        // Sem lugar para sentar, a bancada solta ainda serve de preparo quando a fixa é curta.
        const m = fixa + (refeicao || (fixa > 0 && fixa < 3 ? porBancadaDeRefeicao(e, false) : 0));
        if (m === 0) falta(`${c.nome}: bancada`, 2.5);
        else if (m < 2.4) falta(`${c.nome}: bancada de ${formatQuantity(p.unidades ?? defaultUnits(), 'length', m, { decimals: 1 })}`, 0.8);
        else perda += Math.max(0, 3 - m) * 0.5;
      } else if (c.uso === 'servico') {
        if (!arranjarServico(e)) falta(`${c.nome}: máquina e tanque`, 0.6);
      } else if (c.uso === 'banho' || c.uso === 'lavabo') {
        if (arranjarBanho(e, c.uso === 'banho') === 0) falta(`${c.nome}: louças`, 1);
      } else if (c.uso === 'quarto') {
        const temCloset = pav.ligacoes.some((l) => l.a.startsWith('closet') && l.b === c.chave);
        const q = arranjarQuarto(e, { mestre, temCloset });
        if (q.cama === 0) falta(`${c.nome}: cama de casal e armário — ${q.motivo ?? 'não couberam sem bloquear porta, janela ou passagem'}`, 2);
        else if (q.armario === 0 && !temCloset) falta(`${c.nome}: ${q.motivo ?? 'armário não coube sem bloquear porta, janela ou passagem'}`, 1.5);
        else if (mestre && q.cama < 1.55) falta(`${c.nome}: cama maior`, 0.5);
      } else if (c.uso === 'despensa') {
        arranjarDespensa(e);
      } else if (c.uso === 'closet') {
        if (arranjarCloset(e) < 1.45) falta(`${c.nome}: armário`, 0.6);
      } else if (c.uso === 'escritorio') {
        if (!arranjarEscritorio(e)) falta(`${c.nome}: mesa`, 0.6);
      } else if (c.uso === 'varanda') arranjarVaranda(e, c.chave === 'gourmet');
      else if (c.uso === 'circulacao' && i === 0 && c.chave === 'hall') porAparador(e, [1.2, 0.9], 0.35);
      luzes(e, c);
      return e.moveis;
    });
  });
  // Ambiente obrigatório que saiu sem o essencial também vira falta: a escolha desconta e os alertas avisam.
  const essenciais: Partial<Record<string, (f: string) => boolean>> = {
    banho: (f) => f === 'fam_vaso_sanitario' || f === 'fam_bancada_banheiro' || f === 'fam_box_reto' || f === 'fam_box_canto',
    lavabo: (f) => f === 'fam_vaso_sanitario' || f === 'fam_bancada_banheiro',
    cozinha: (f) => f === 'fam_geladeira' || f === 'fam_base_pia' || f === 'fam_base_cooktop',
    sala: (f) => f === 'fam_sofa' || f === 'fam_tv',
    quarto: (f) => f === 'fam_cama',
    jantar: (f) => f === 'fam_mesa_cadeiras' || f === 'fam_mesa_jantar',
  };
  planta.pavimentos.forEach((pav, i) => {
    const moveis = moveisPorPav[i] ?? [];
    for (const c of pav.comodos) {
      const verificar = essenciais[c.uso];
      if (!verificar) continue;
      const meus = moveis.filter((m) => m.ambiente === c.chave).map((m) => m.familia);
      const temCloset =
        c.uso === 'quarto' &&
        pav.ligacoes.some(
          (l) =>
            ((l.b === c.chave && l.a.startsWith('closet')) || (l.a === c.chave && l.b.startsWith('closet'))) &&
            moveis.some((m) => m.ambiente === (l.a === c.chave ? l.b : l.a) && m.familia === 'fam_closet_aberto'),
        );
      if (meus.some(verificar) && (c.uso !== 'quarto' || temCloset || meus.includes('fam_guarda_roupa_conjunto'))) continue;
      if (!faltas.some((f) => f.startsWith(`${c.nome}:`))) falta(`${c.nome}: mobiliário essencial`, 1.5);
    }
  });
  return { moveis: moveisPorPav, faltas, perda };
}

/** No estar com jantar, a mesa procura o lado da cozinha. */
function pontoDaMesa(e: Espaco, comodos: readonly Comodo[]): { x: number; y: number } {
  const r = e.principal();
  const k = comodos.find((c) => c.uso === 'cozinha')?.rets[0];
  if (!k) return { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  return { x: Math.max(r.x0, Math.min(r.x1, (k.x0 + k.x1) / 2)), y: Math.max(r.y0, Math.min(r.y1, (k.y0 + k.y1) / 2)) };
}
