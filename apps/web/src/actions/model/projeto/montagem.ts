/** Base comum das tipologias: medidas fixas, ambientes em montagem e as ligações do setor social. */

import type { Bloco } from './bloco.ts';
import { ret, type Comodo, type Ligacao, type Programa, type Ret } from './tipos.ts';

export const H = 1.2;
export const PROF_VARANDA_FRENTE = 2.0;
export const PROF_GARAGEM = 5.3;
export const LARG_GARAGEM: Record<number, number> = { 0: 0, 1: 3.1, 2: 5.4 };

/** Ambientes e ligações de um pavimento em montagem. */
export class Montagem {
  comodos: Comodo[] = [];
  ligacoes: Ligacao[] = [];
  add(chave: string, nome: string, uso: Comodo['uso'], ...rets: Ret[]): Comodo {
    let c = this.comodos.find((x) => x.chave === chave);
    if (!c) {
      c = { chave, nome, uso, rets: [] };
      this.comodos.push(c);
    }
    c.rets.push(...rets.filter((r) => r.x1 - r.x0 > 0.05 && r.y1 - r.y0 > 0.05));
    return c;
  }
  liga(a: string, b: string, tipo: Ligacao['tipo'], alinhamento?: Ligacao['alinhamento']): void {
    this.ligacoes.push({ a, b, tipo, ...(alinhamento ? { alinhamento } : {}) });
  }
  tem(chave: string): boolean {
    return this.comodos.some((c) => c.chave === chave);
  }
  unir(b: Bloco): void {
    for (const c of b.comodos) {
      const atual = this.comodos.find((x) => x.chave === c.chave);
      if (atual) atual.rets.push(...c.rets);
      else this.comodos.push(c);
    }
    this.ligacoes.push(...b.ligacoes);
  }
  espelhar(W: number): void {
    for (const c of this.comodos) c.rets = c.rets.map((r) => ret(W - r.x1, r.y0, W - r.x0, r.y1));
  }
  pavimento(): { comodos: Comodo[]; ligacoes: Ligacao[] } {
    return { comodos: this.comodos, ligacoes: this.ligacoes };
  }
}

/** Portas fixas do setor social: entrada, cozinha, serviço, garagem e passagem para o íntimo. */
export function ligarSocial(m: Montagem, p: Programa): void {
  if (m.tem('varanda')) {
    m.liga('sala', 'varanda', 'entrada');
    m.liga('varanda', 'exterior', 'aberta');
  } else m.liga('sala', 'exterior', 'entrada');
  m.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
  ligarServico(m);
  if (m.tem('garagem')) {
    m.liga('garagem', 'exterior', 'aberta');
    m.liga('cozinha', 'garagem', 'interna');
  }
  if (m.tem('lavabo')) m.liga('lavabo', 'sala', 'banho');
  if (m.tem('circulacao') && !m.ligacoes.some((l) => l.a === 'circulacao' && l.b === 'sala')) m.liga('circulacao', 'sala', 'aberta');
}

/** Saída de serviço: pela área de serviço quando há uma; senão, direto pela cozinha. */
export function ligarServico(m: Montagem): void {
  if (m.tem('servico')) {
    m.liga('servico', 'cozinha', 'interna');
    m.liga('servico', 'exterior', 'entrada');
  } else m.ligacoes.push({ a: 'cozinha', b: 'exterior', tipo: 'entrada', opcional: true });
}
