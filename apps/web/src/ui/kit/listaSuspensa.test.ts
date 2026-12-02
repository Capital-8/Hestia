// @vitest-environment node
import { readFileSync } from 'node:fs';
import { chDoMaiorRotulo } from '../SeletorEstavel.tsx';
import { describe, expect, it } from 'vitest';
import {
  cliqueEscolhe,
  indiceAposTecla,
  indicePorTexto,
  LISTA_FECHADA,
  posicionarLista,
  reduzirLista,
} from './listaSuspensaOps.ts';

const ops = [
  { valor: 'a', rotulo: 'Alta' },
  { valor: 'b', rotulo: 'Baixa', desabilitada: true },
  { valor: 'c', rotulo: 'Média' },
  { valor: 'd', rotulo: 'Mínima' },
];
const janela = { largura: 1000, altura: 700 };

describe('posicionarLista', () => {
  it('abre abaixo do gatilho quando cabe', () => {
    const p = posicionarLista({ left: 100, top: 100, right: 180, bottom: 120 }, { largura: 120, altura: 150 }, janela);
    expect(p.lado).toBe('abaixo');
    expect(p.top).toBeGreaterThan(120);
    expect(p.left).toBe(100);
    expect(p.minWidth).toBe(80);
  });
  it('perto da borda inferior (barra de vista) abre ACIMA e sem cobrir o gatilho', () => {
    const g = { left: 300, top: 676, right: 380, bottom: 696 };
    const p = posicionarLista(g, { largura: 120, altura: 150 }, janela);
    expect(p.lado).toBe('acima');
    expect(p.top + 150).toBeLessThanOrEqual(g.top);
    expect(p.top).toBeGreaterThanOrEqual(0);
  });
  it('lista mais alta que o espaço: limita a altura ao lado maior, dentro da janela', () => {
    const g = { left: 10, top: 600, right: 90, bottom: 620 };
    const p = posicionarLista(g, { largura: 80, altura: 900 }, janela);
    expect(p.lado).toBe('acima');
    expect(p.maxHeight).toBeLessThanOrEqual(g.top);
    expect(p.top).toBeGreaterThanOrEqual(0);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(g.top);
  });
  it('não sai pela direita nem pela esquerda', () => {
    const dir = posicionarLista({ left: 950, top: 100, right: 990, bottom: 120 }, { largura: 200, altura: 100 }, janela);
    expect(dir.left + 200).toBeLessThanOrEqual(1000);
    const esq = posicionarLista({ left: -20, top: 100, right: 20, bottom: 120 }, { largura: 100, altura: 100 }, janela);
    expect(esq.left).toBeGreaterThanOrEqual(0);
  });
});

describe('teclado', () => {
  it('setas pulam as opções desabilitadas e não passam das pontas', () => {
    expect(indiceAposTecla(ops, 0, 'ArrowDown')).toBe(2);
    expect(indiceAposTecla(ops, 2, 'ArrowUp')).toBe(0);
    expect(indiceAposTecla(ops, 3, 'ArrowDown')).toBe(3);
    expect(indiceAposTecla(ops, 0, 'ArrowUp')).toBe(0);
  });
  it('Home e End vão à primeira e à última habilitadas; outras teclas não navegam', () => {
    expect(indiceAposTecla(ops, 2, 'Home')).toBe(0);
    expect(indiceAposTecla(ops, 0, 'End')).toBe(3);
    expect(indiceAposTecla(ops, 0, 'x')).toBeNull();
  });
  it('digitar pula para a próxima opção que começa com o texto (com volta, sem desabilitadas)', () => {
    expect(indicePorTexto(ops, 0, 'm')).toBe(2);
    expect(indicePorTexto(ops, 2, 'm')).toBe(3);
    expect(indicePorTexto(ops, 3, 'm')).toBe(2);
    expect(indicePorTexto(ops, 0, 'mi')).toBe(3);
    expect(indicePorTexto(ops, 0, 'me')).toBe(2);
    expect(indicePorTexto(ops, 0, 'b')).toBe(-1);
    expect(indicePorTexto(ops, 0, '')).toBe(-1);
  });
});

describe('abrir e escolher', () => {
  it('o soltar do clique que abriu NÃO escolhe: sem aperto na opção depois de aberta, nada é escolhido', () => {
    const aberta = reduzirLista(LISTA_FECHADA, { tipo: 'abrir', ativa: 2 });
    expect(aberta.aberta).toBe(true);
    expect(cliqueEscolhe(aberta, 2, ops)).toBe(false);
    expect(cliqueEscolhe(aberta, 3, ops)).toBe(false);
  });
  it('aperto + clique na mesma opção escolhe; aperto numa e clique em outra não', () => {
    const aberta = reduzirLista(LISTA_FECHADA, { tipo: 'abrir', ativa: 0 });
    const apertada = reduzirLista(aberta, { tipo: 'pressionar', indice: 3 });
    expect(cliqueEscolhe(apertada, 3, ops)).toBe(true);
    expect(cliqueEscolhe(apertada, 2, ops)).toBe(false);
  });
  it('opção desabilitada nunca é escolhida; lista fechada ignora aperto', () => {
    const aberta = reduzirLista(LISTA_FECHADA, { tipo: 'abrir', ativa: 0 });
    expect(cliqueEscolhe(reduzirLista(aberta, { tipo: 'pressionar', indice: 1 }), 1, ops)).toBe(false);
    expect(reduzirLista(LISTA_FECHADA, { tipo: 'pressionar', indice: 0 })).toBe(LISTA_FECHADA);
  });
  it('reabrir zera o aperto; fechar volta ao estado fechado', () => {
    const a = reduzirLista(reduzirLista(LISTA_FECHADA, { tipo: 'abrir', ativa: 0 }), { tipo: 'pressionar', indice: 3 });
    expect(reduzirLista(a, { tipo: 'abrir', ativa: 0 }).pressionada).toBeNull();
    expect(reduzirLista(a, { tipo: 'fechar' })).toEqual(LISTA_FECHADA);
    expect(reduzirLista(a, { tipo: 'mover', ativa: 2 }).ativa).toBe(2);
  });
});

describe('largura por rótulo', () => {
  it('chDoMaiorRotulo é o comprimento do maior rótulo', () => {
    expect(chDoMaiorRotulo(ops)).toBe(6);
    expect(chDoMaiorRotulo([])).toBe(0);
  });
});

describe('fonte do componente', () => {
  const tsx = readFileSync(new URL('./ListaSuspensa.tsx', import.meta.url), 'utf8');
  it('lista em portal com papéis listbox/option e fecha com Esc e clique fora', () => {
    expect(tsx).toContain('createPortal');
    expect(tsx).toContain('role="listbox"');
    expect(tsx).toContain('role="option"');
    expect(tsx).toContain("e.key === 'Escape'");
    expect(tsx).toContain("'pointerdown'");
  });
  it('a escolha vem do clique (cliqueEscolhe), nunca de mouseup/pointerup', () => {
    expect(tsx).not.toMatch(/onMouseUp|onPointerUp/);
    expect(tsx).toContain('cliqueEscolhe(');
  });
});
