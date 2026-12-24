import { createEmptyProject } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { ICONES_MEP } from './iconesMep.ts';
import { filtrarItensDaPaleta, montarItensDaPaleta, type FiltroPaleta } from './paletaMoveis.ts';
import { painelHidraulica } from './ribbon/sistemas/hidraulica.ts';

/* A7 e interface da ficha hidro-restante: cada botão da Hidráulica abre a Biblioteca na família pedida, com ícone próprio. */

interface Botao { action?: string; arg?: string; icon?: string }

function botoes(no: unknown, saida: Botao[] = []): Botao[] {
  if (Array.isArray(no)) for (const x of no) botoes(x, saida);
  else if (no && typeof no === 'object') {
    if ((no as Botao).action === 'familiasHidro') saida.push(no as Botao);
    else for (const x of Object.values(no)) botoes(x, saida);
  }
  return saida;
}

describe('A7: botões da faixa Hidráulica', () => {
  const todos = botoes(painelHidraulica());
  const itens = montarItensDaPaleta(createEmptyProject('t'));

  it('cada filtro acha ao menos uma família e não devolve o grupo inteiro', () => {
    const grupo = filtrarItensDaPaleta(itens, 'grupo:hidraulica', '');
    const filtros = todos.map((b) => b.arg).filter((a): a is FiltroPaleta => a !== undefined);
    expect(filtros.length).toBeGreaterThanOrEqual(7);
    for (const f of filtros) {
      const achados = filtrarItensDaPaleta(itens, 'grupo:hidraulica', '', f);
      expect(achados.length, f).toBeGreaterThan(0);
      expect(achados.length, f).toBeLessThan(grupo.length);
    }
  });

  it('os ícones existem e são todos diferentes', () => {
    const icones = todos.map((b) => b.icon!);
    expect(new Set(icones).size).toBe(icones.length);
    for (const i of icones) expect(ICONES_MEP[i], i).toBeDefined();
  });
});
