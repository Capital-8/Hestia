/** Sobrado da tipologia `meio`: lotes estreitos e fundos, com corredor curto e coluna de banheiros. */

import { H, LARG_GARAGEM, Montagem, ligarServico } from './montagem.ts';
import {
  AREA_MIN_QUARTO,
  PASSO_PORTA,
  PROF_GARAGEM,
  PROF_LAVABO,
  PROF_PORCH,
  WS,
  comodoSimples,
  eQuarto,
  itensDoSuperior,
  ligarFrente,
  nomeDoBanho,
  quartosProporcionais,
} from './sobradoBase.ts';
import { r4, ret, type Planta, type Programa } from './tipos.ts';

/** Fim do corredor vertical da tipologia `meio`: a largura dos cômodos da esquerda. */
const XC = r4(WS + 1.1);

export function* meio(p: Programa): Generator<Planta> {
  const itens = itensDoSuperior(p);
  const quartos = itens.filter(eQuarto);
  const banhos = itens.filter((i) => i.tipo === 'banho');
  if (quartos.length < 3 || quartos.length > 4 || p.escritorio || p.quartosTerreo > 0 || p.garagem > 1) return;
  const L = r4(p.comprimentoEscada + 0.25);
  const teto = Math.min(8.6, p.larguraMax);
  const larguras = [...new Set([6.6, 7, 7.6, r4(teto)])].filter((w) => w >= 6.55 && w <= teto + 1e-6);
  const suites = quartos.filter((q) => q.tipo === 'suite');
  const comuns = quartos.filter((q) => q.tipo === 'quarto');
  // Suítes à direita (a coluna de banheiros encosta nelas); os demais quartos à esquerda.
  const F2 = suites[0] ?? comuns[0] ?? null;
  const B2 = suites[1] ?? comuns.find((q) => q !== F2) ?? null;
  const restantes = quartos.filter((q) => q !== F2 && q !== B2);
  const F1 = restantes[0] ?? null;
  const B1 = restantes[1] ?? null;
  if (!F2 || !B2 || !F1) return;
  for (const W of larguras) {
    for (const f of [3.0, 3.5, 4.1, 4.5]) {
      for (const g of [0, 1.6, 2.6, 3.4]) {
        for (const fundo of [3.0, 3.5, 4.1, 4.5]) {
          const yh = r4(f + g + L);
          const yH = r4(yh + H);
          const D = r4(yH + fundo);
          const porch = p.varanda && D + PROF_PORCH <= p.profundidadeMax + 1e-6;
          if (D + (porch ? PROF_PORCH : 0) > p.profundidadeMax + 1e-6) continue;
          const Wr = r4(W - XC);
          if (Wr < Math.max(2.75, AREA_MIN_QUARTO / (f + 1))) continue;
          // ---- superior
          const sup = new Montagem();
          sup.add('circulacao', 'Circulação', 'circulacao', ret(0, yh - L, WS, yh), ret(0, yh, XC, yH), ret(WS, f, XC, yh));
          comodoSimples(sup, F1, ret(0, 0, XC, f));
          sup.liga(F1.chave, 'circulacao', 'interna');
          if (B1) {
            comodoSimples(sup, B1, ret(0, yH, XC, D));
            sup.liga(B1.chave, 'circulacao', 'interna');
          } else {
            sup.add('varanda_fundos', 'Varanda Íntima', 'varanda', ret(0, yH, XC, D));
            sup.liga('circulacao', 'varanda_fundos', 'correr');
            sup.liga('varanda_fundos', 'exterior', 'aberta');
          }
          comodoSimples(sup, F2, ret(XC, 0, W, f + PASSO_PORTA));
          comodoSimples(sup, B2, ret(XC, yH - PASSO_PORTA, W, D));
          sup.liga(F2.chave, 'circulacao', 'interna');
          sup.liga(B2.chave, 'circulacao', 'interna');
          // Frente da escada: banheiro da suíte da esquerda, ou nada.
          const banhoNoPe = F1.tipo === 'suite';
          if (banhoNoPe) {
            if (g < 1.5) continue;
            const b = sup.add(`banho_${F1.chave}`, nomeDoBanho(F1.nome), 'banho', ret(0, f, WS, yh - L));
            b.suite = true;
            sup.liga(`banho_${F1.chave}`, F1.chave, 'banho');
          } else if (g > 0.05) {
            // A baia antes da escada vira closet: somada ao quarto, ele sairia recortado.
            if (g < 1.2) continue;
            const k = sup.add(`closet_${F1.chave}`, `Closet ${F1.chave.slice(-1)}`, 'closet', ret(0, f, WS, yh - L));
            sup.liga(k.chave, F1.chave, 'vao', 'centro');
          }
          // Coluna de banheiros entre os dois quartos da direita.
          const coluna: { chave: string; nome: string; dono: string | null }[] = [
            ...(F2.tipo === 'suite' ? [{ chave: `banho_${F2.chave}`, nome: nomeDoBanho(F2.nome), dono: F2.chave }] : []),
            ...banhos.map((b) => ({ chave: b.chave, nome: b.nome, dono: null })),
            ...(B2.tipo === 'suite' ? [{ chave: `banho_${B2.chave}`, nome: nomeDoBanho(B2.nome), dono: B2.chave }] : []),
          ];
          const y0 = f + PASSO_PORTA;
          const altura = yH - PASSO_PORTA - y0;
          if (coluna.length === 0 || altura / coluna.length < 1.55 || altura / coluna.length > 2.9) continue;
          const passo = altura / coluna.length;
          const larguraBanho = Wr - 2.6 >= 1.3 ? 2.6 : Wr;
          coluna.forEach((u, k) => {
            const b = sup.add(u.chave, u.nome, 'banho', ret(XC, y0 + k * passo, XC + larguraBanho, y0 + (k + 1) * passo));
            if (u.dono) b.suite = true;
            sup.liga(u.chave, u.dono ?? 'circulacao', 'banho');
          });
          if (Wr - larguraBanho > 0.05) {
            const r = ret(XC + larguraBanho, y0, W, yH - PASSO_PORTA);
            const dono = F2;
            const closet = sup.add(`closet_${dono.chave}`, 'Closet', 'closet', r);
            closet.suite = dono.tipo === 'suite';
            sup.liga(closet.chave, dono.chave, 'vao', 'centro');
          }
          if (!quartosProporcionais(sup)) continue;
          // ---- térreo
          const inf = new Montagem();
          const vagas = p.garagem;
          const Wg = LARG_GARAGEM[vagas]!;
          // Fresta entre o corredor e a garagem não vira sala: entra na garagem.
          const gx0 = W - Wg - XC < 0.6 ? XC : r4(W - Wg);
          const Gd = vagas > 0 ? PROF_GARAGEM : 0;
          if (vagas > 0 && (W - Wg < XC - 0.01 || Gd > yH - 1.4)) continue;
          let yc = r4(Math.max(Gd, f + 1, yH - 2.2));
          if (vagas > 0 && yc - Gd < 0.6) yc = Gd;
          if (vagas > 0) inf.add('garagem', 'Garagem', 'garagem', ret(gx0, 0, W, Gd));
          // Ao pé da escada o lavabo encosta na parede lateral e ganha janela; sem ele, a sobra funda vira escritório.
          const lavaboNoPe = p.lavabo && g >= 1.2;
          const escritorio = g >= 2 && !p.lavabo;
          const yl = r4(Math.max(f, yh - L - PROF_LAVABO));
          const salaDoMeio = lavaboNoPe ? [ret(1.4, yl, XC, yh - L), ret(0, f, XC, yl), ret(0, yh - L, XC, yH)] : [ret(0, escritorio ? yh - L : f, XC, yH)];
          inf.add('sala', 'Sala de Estar', 'sala', ret(0, 0, vagas > 0 ? gx0 : W, f), ...salaDoMeio);
          if (lavaboNoPe) inf.add('lavabo', 'Lavabo', 'lavabo', ret(0, yl, 1.4, yh - L));
          if (escritorio) {
            inf.add('escritorio', 'Escritório', 'escritorio', ret(0, f, WS, yh - L));
            inf.add('sala', 'Sala de Estar', 'sala', ret(WS, f, XC, yh - L));
            inf.liga('escritorio', 'sala', 'interna');
          }
          if (vagas === 0) inf.add('sala', 'Sala de Estar', 'sala', ret(XC, f, W, yc));
          else {
            if (gx0 - XC > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(XC, f, gx0, yc));
            if (yc - Gd > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(gx0 > XC ? gx0 : XC, Gd, W, yc));
          }
          const comLavabo = p.lavabo && !lavaboNoPe;
          if (comLavabo) inf.add('lavabo', 'Lavabo', 'lavabo', ret(XC, yc, XC + 1.4, yH));
          const xsv = comLavabo ? XC + 1.4 : XC;
          if (p.lavanderia && W - xsv >= 1.5) inf.add('servico', 'Área de Serviço', 'servico', ret(xsv, yc, W, yH));
          else if (W - xsv > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(xsv, yc, W, yH));
          const resto = W >= 5.6;
          const Wk = r4(resto ? Math.max(3.2, W - 3.6) : W);
          const xk = r4(W - Wk);
          inf.add('cozinha', 'Cozinha', 'cozinha', ret(xk, yH, W, D));
          if (xk > 0.05) {
            inf.add('jantar', 'Sala de Jantar', 'jantar', ret(0, yH, xk, D));
            inf.liga('jantar', 'sala', 'aberta');
            inf.liga('cozinha', 'jantar', p.cozinhaIntegrada ? 'aberta' : 'vao');
          } else inf.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
          ligarServico(inf);
          // A varanda para antes da parede da garagem: as portas das duas não podem disputar o mesmo canto.
          ligarFrente(inf, porch ? p : { ...p, varanda: false }, vagas, 0, Math.min(vagas > 0 ? gx0 - 1 : W, 3.6));
          yield { tipologia: 'sobrado-meio', pavimentos: [inf.pavimento(), sup.pavimento()], escada: { vao: ret(0, yh - L, WS, yh) } };
        }
      }
    }
  }
}
