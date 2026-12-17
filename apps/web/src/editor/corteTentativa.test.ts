import { describe, expect, it } from 'vitest';
import { agendarNovaTentativaDoCorte, ESPERAS_CORTE_MS } from './corteTentativa.ts';

/** Relógio falso: `agendar` guarda os disparos; `avancar` roda os que venceram. */
function relogio() {
  const pendentes: { f: () => void; ms: number; ativo: boolean }[] = [];
  const agendar = (f: () => void, ms: number) => {
    const item = { f, ms, ativo: true };
    pendentes.push(item);
    return item;
  };
  const cancelar = (h: unknown) => { (h as { ativo: boolean }).ativo = false; };
  const disparar = () => { for (const p of pendentes) if (p.ativo) { p.ativo = false; p.f(); } };
  return { pendentes, agendar, cancelar, disparar };
}

/** Ouvinte falso do kernel: guarda o callback e devolve o cancelamento. */
function kernel() {
  const ouvintes = new Set<() => void>();
  const ouvir = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
  const avisar = () => { for (const f of [...ouvintes]) f(); };
  return { ouvir, avisar, quantos: () => ouvintes.size };
}

describe('nova tentativa de um corte que falhou', () => {
  it('tenta de novo após a espera da tentativa', () => {
    const r = relogio();
    const k = kernel();
    let tentou = 0;
    agendarNovaTentativaDoCorte(0, () => { tentou++; }, k.ouvir, r.agendar, r.cancelar);
    expect(r.pendentes[0]!.ms).toBe(ESPERAS_CORTE_MS[0]);
    expect(tentou).toBe(0);
    r.disparar();
    expect(tentou).toBe(1);
    expect(k.quantos()).toBe(0);
  });

  it('o aviso de kernel pronto dispara antes e cancela a espera', () => {
    const r = relogio();
    const k = kernel();
    let tentou = 0;
    agendarNovaTentativaDoCorte(1, () => { tentou++; }, k.ouvir, r.agendar, r.cancelar);
    k.avisar();
    expect(tentou).toBe(1);
    r.disparar();
    expect(tentou).toBe(1);
    expect(k.quantos()).toBe(0);
  });

  it('o cancelamento manual impede a tentativa e solta o ouvinte', () => {
    const r = relogio();
    const k = kernel();
    let tentou = 0;
    const cancelar = agendarNovaTentativaDoCorte(0, () => { tentou++; }, k.ouvir, r.agendar, r.cancelar);
    cancelar();
    r.disparar();
    k.avisar();
    expect(tentou).toBe(0);
    expect(k.quantos()).toBe(0);
  });

  it('sem tentativas restantes não agenda nada', () => {
    const r = relogio();
    const k = kernel();
    agendarNovaTentativaDoCorte(ESPERAS_CORTE_MS.length, () => undefined, k.ouvir, r.agendar, r.cancelar);
    expect(r.pendentes).toHaveLength(0);
    expect(k.quantos()).toBe(0);
  });

  it('as esperas crescem a cada tentativa', () => {
    for (let i = 1; i < ESPERAS_CORTE_MS.length; i++) expect(ESPERAS_CORTE_MS[i]!).toBeGreaterThan(ESPERAS_CORTE_MS[i - 1]!);
  });
});
