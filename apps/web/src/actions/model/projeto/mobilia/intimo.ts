/** Arranjos do setor íntimo: cama de casal com passagem dos dois lados, armário, closet e escritório. */

import type { Ret } from '../tipos.ts';
import { caixaDoMovel, cruza, movel, naFace, OPOSTA, type Espaco, type Movel } from './espaco.ts';
import { dianteDaPeca, frenteLivre } from './molhados.ts';

const COMPRIMENTO_CAMA = 1.94;
const LADO = 0.6;
const PROF_ESCRIVANINHA = 0.52;
/** Distância livre entre a escrivaninha e a cama (m): a cadeira precisa girar. */
const LIVRE_ESCRIVANINHA_CAMA = 1.25;

export interface QuartoPronto {
  readonly cama: number;
  readonly armario: number;
  /** Quando falta cama ou armário, o motivo vai para o aviso do gerador. */
  readonly motivo?: string;
}

/** Cama no meio de uma parede cega, criados dos lados, armário na parede de passagem; `mestre` ganha a cama maior. */
export function arranjarQuarto(e: Espaco, o: { mestre: boolean; temCloset: boolean }): QuartoPronto {
  interface Opcao {
    pontos: number;
    cama: Movel;
    criados: Movel[];
    armario: Movel | null;
  }
  let melhor = null as Opcao | null;
  let camaSemArmario = null as Opcao | null;
  const antes = e.marca();
  // Primeiro a mesma busca de sempre; só quando ela não acha arranjo é que cabem cama e armário menores.
  const fases: { camas: readonly number[]; armarios: readonly number[] }[] = [
    { camas: o.mestre ? [1.8, 1.6, 1.4] : [1.6, 1.4], armarios: [2.7, 2.4, 1.8, 1.6, 1.4] },
    { camas: o.mestre ? [1.2, 1.0] : [1.2, 1.0, 0.9], armarios: [1.2, 1.0, 0.9] },
  ];
  for (const fase of fases) {
    for (const apertado of [false, true]) {
      for (const Lc of fase.camas) {
        for (const f of e.faces) {
          const min = f.de + Lc / 2 + LADO + 0.1;
          const max = f.ate - Lc / 2 - LADO - 0.1;
          if (max < min - 1e-6) continue;
          const n = Math.max(1, Math.round((max - min) / 0.2));
          const centros = new Set([(min + max) / 2, ...Array.from({ length: n + 1 }, (_, k) => min + ((max - min) * k) / n)]);
          for (const s of centros) {
            const caixa = naFace(f, s, Lc, COMPRIMENTO_CAMA, 0.02);
            if (!e.cabe(caixa)) continue;
            // Passagem dos dois lados e no pé.
            const lados = [-1, 1].map((d) => naFace(f, s + d * (Lc / 2 + LADO / 2), LADO - 0.02, COMPRIMENTO_CAMA, 0.02));
            const pe = naFace(f, s, Lc, LADO, COMPRIMENTO_CAMA + 0.02);
            if (![...lados, pe].every((r) => e.cabe(r, { zonas: false }))) continue;
            const cama = movel(e.chave, 'fam_cama', caixa, f.n, { cega: true });
            const criados = [-1, 1].map((d) => movel(e.chave, 'fam_criado_mudo', naFace(f, s + d * (Lc / 2 + 0.27), 0.45, 0.4, 0.02), f.n));
            const semCriado = criados.filter((c) => !e.cabe(caixaDoMovel(c))).length;
            const base =
              10 +
              (Lc - 1.4) * 5 +
              (f.externa ? (f.daRua ? -3 : -1) : 1.5) -
              Math.abs(s - (f.de + f.ate) / 2) * 0.8 -
              semCriado * (o.mestre ? 3 : 1.5);
            if (o.temCloset) {
              if (melhor && base <= melhor.pontos) continue;
              e.por(cama, ...criados.filter((c) => e.cabe(caixaDoMovel(c))));
              if (e.passa() && e.temOndeAbrir(1.2)) melhor = { pontos: base, cama, criados, armario: null };
              e.desfazer(antes);
              continue;
            }
            // Criados já no lugar: o armário precisa de passagem também diante deles; sem vaga assim, cede um criado.
            const criadosPostos = apertado ? [] : criados.filter((c) => e.cabe(caixaDoMovel(c)));
            e.por(cama, ...criadosPostos);
            // A cama sozinha ainda fica quando nenhum armário couber: o quarto nunca fica sem cama.
            if (!melhor && (!camaSemArmario || base > camaSemArmario.pontos) && e.passa() && e.temOndeAbrir(1.2)) {
              camaSemArmario = { pontos: base, cama, criados: criadosPostos, armario: null };
            }
            for (const La of fase.armarios) {
              if (melhor && base + La * 2 + 1 <= melhor.pontos) break;
              for (const [g, P] of e.faces.flatMap((q) => [[q, 0.6], [q, 0.52]] as const)) {
                for (const [a, b] of e.livres(g, P + 0.02, La + 0.02)) {
                  for (const q of [a + La / 2 + 0.01, b - La / 2 - 0.01]) {
                    const pontos = base + La * 2 + (g.externa ? -0.8 : 0.4) + (g.daRua ? -1.5 : 0) + (g === f ? -0.6 : 0) + (P - 0.6) * 4;
                    if (melhor && pontos <= melhor.pontos) continue;
                    const armario = movel(e.chave, 'fam_guarda_roupa_conjunto', naFace(g, q, La, P, 0.01), g.n, { cega: true, valores: modulos(La) });
                    const m = e.marca();
                    e.por(armario);
                    if (frenteLivre(e, armario, LADO) && e.passa() && e.temOndeAbrir(1.2)) melhor = { pontos, cama, criados, armario };
                    e.desfazer(m);
                  }
                }
              }
            }
            e.desfazer(antes);
          }
        }
        if (melhor && Lc <= melhor.cama.L) break;
      }
      if (melhor) break;
    }
    if (melhor) break;
  }
  const escolhido = melhor ?? camaSemArmario;
  if (!escolhido) {
    return { cama: 0, armario: 0, motivo: 'cama não coube sem bloquear porta, janela ou passagem' };
  }
  e.por(escolhido.cama);
  if (escolhido.armario) {
    e.por(escolhido.armario);
    // A porta do armário precisa abrir: nada mais entra diante dele.
    e.zonas.push(dianteDaPeca(escolhido.armario, LADO));
  }
  for (const c of escolhido.criados) e.tentar(c);
  completarQuarto(e, escolhido.cama);
  const semArmario = !escolhido.armario && !o.temCloset;
  return {
    cama: escolhido.cama.L,
    armario: escolhido.armario?.L ?? 0,
    ...(semArmario ? { motivo: 'armário não coube sem bloquear porta, janela ou passagem' } : {}),
  };
}

const modulos = (L: number): Record<string, number> => {
  const n = Math.max(2, Math.round(L / 0.9));
  return { nModulos: n, larguraModulo: Math.round((L * 1000) / n) };
};

/** Menor distância entre as bordas de duas caixas (0 quando encostam). */
function distanciaEntreCaixas(a: Ret, b: Ret): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}

/** Tapete sob a cama; TV diante dela ou, no quarto comum, escrivaninha onde sobrar parede. */
function completarQuarto(e: Espaco, cama: Movel): void {
  const c = caixaDoMovel(cama);
  const t: Ret = cama.frente === 'N' ? { x0: c.x0 - 0.45, x1: c.x1 + 0.45, y0: c.y0 + 0.9, y1: c.y1 + 0.35 } : cama.frente === 'S' ? { x0: c.x0 - 0.45, x1: c.x1 + 0.45, y0: c.y0 - 0.35, y1: c.y1 - 0.9 } : cama.frente === 'L' ? { x0: c.x0 + 0.9, x1: c.x1 + 0.35, y0: c.y0 - 0.45, y1: c.y1 + 0.45 } : { x0: c.x0 - 0.35, x1: c.x1 - 0.9, y0: c.y0 - 0.45, y1: c.y1 + 0.45 };
  if (e.cabe(t, { zonas: false, moveis: false })) e.por(movel(e.chave, 'fam_bloco_caixa', t, 'S', { solto: true, valores: { A: 12, material: 'comp_tecido_la' } }));
  // Escrivaninha com cadeira.
  const caixaCama = caixaDoMovel(cama);
  for (const L of [1.2, 1.0]) {
    for (const f of [...e.faces].sort((a, b) => Number(b.externa) - Number(a.externa))) {
      // Sem 1,25 m livres diante da mesa (até a cama), a cadeira não gira: não põe a escrivaninha.
      for (const [a, b] of e.livres(f, PROF_ESCRIVANINHA + LIVRE_ESCRIVANINHA_CAMA, L + 0.04)) {
        for (const s of [a + L / 2 + 0.02, b - L / 2 - 0.02]) {
          const mesa = movel(e.chave, 'fam_escrivaninha', naFace(f, s, L, PROF_ESCRIVANINHA, 0.01), f.n);
          if (distanciaEntreCaixas(caixaDoMovel(mesa), caixaCama) < LIVRE_ESCRIVANINHA_CAMA - 1e-6) continue;
          const cadeira = movel(e.chave, 'fam_cadeira', naFace(f, s, 0.45, 0.46, 0.5), OPOSTA[f.n]);
          // A cadeira puxada também não fica diante do armário.
          if (e.zonas.some((z) => cruza(z, caixaDoMovel(cadeira)))) continue;
          const antes = e.marca();
          e.por(mesa);
          if (e.passa()) {
            e.por({ ...cadeira, solto: true });
            return;
          }
          e.desfazer(antes);
        }
      }
    }
  }
}

/** Closet aberto na parede mais comprida, com 80 cm de passagem; o segundo lado entra quando sobra largura. */
export function arranjarCloset(e: Espaco): number {
  let total = 0;
  for (let vez = 0; vez < 2; vez++) {
    let melhor: { m: Movel; L: number; valor: number } | null = null;
    for (const f of e.faces) {
      for (const P of [0.55, 0.45]) {
        for (const [a, b] of e.livres(f, P + 0.01, 0.9)) {
          const L = Math.min(b - a - 0.02, 3.6);
          // Armário na parede da rua deixa a fachada cega: só ganha se for bem maior.
          const valor = L - (f.daRua ? 1.2 : 0);
          if (melhor && valor <= melhor.valor + 0.01) continue;
          const m = movel(e.chave, 'fam_closet_aberto', naFace(f, (a + b) / 2, L, P, 0.01), f.n, { cega: true, valores: { vaos: Math.max(2, Math.round(L / 0.7)) } });
          const antes = e.marca();
          e.por(m);
          if (e.passa() && (frenteLivre(e, m, 0.78) || (vez === 0 && frenteLivre(e, m, 0.65)))) melhor = { m, L, valor };
          e.desfazer(antes);
        }
      }
    }
    if (!melhor) break;
    e.por(melhor.m);
    total += melhor.L;
  }
  return total;
}

/** Escritório: mesa com a cadeira de costas para uma parede quando cabe; estante ao lado. */
export function arranjarEscritorio(e: Espaco): boolean {
  let posta = false;
  busca: for (const L of [1.6, 1.4, 1.2]) {
    for (const f of [...e.faces].sort((a, b) => Number(b.externa) - Number(a.externa))) {
      for (const [a, b] of e.livres(f, 1.2, L + 0.04)) {
        for (const s of [(a + b) / 2, a + L / 2 + 0.02, b - L / 2 - 0.02]) {
          const mesa = movel(e.chave, 'fam_mesa_escritorio_gavetas', naFace(f, s, L, 0.68, 0.01), f.n);
          if (!e.tentar(mesa)) continue;
          e.por(movel(e.chave, 'fam_cadeira_bracos', naFace(f, s, 0.58, 0.54, 0.62), OPOSTA[f.n], { solto: true }));
          posta = true;
          break busca;
        }
      }
    }
  }
  for (const L of [1.6, 1.2, 0.8]) {
    const f = [...e.faces].sort((a, b) => Number(a.externa) - Number(b.externa)).find((q) =>
      e.livres(q, 0.34, L + 0.02).some(([a, b]) => e.tentar(movel(e.chave, 'fam_estante', naFace(q, (a + b) / 2, L, 0.3, 0.01), q.n, { cega: true, valores: { A: 2000, nPrat: 5 } }))),
    );
    if (f) break;
  }
  for (const f of e.faces) {
    const ok = e.livres(f, 0.9, 0.86).some(([a, b]) => [a + 0.43, b - 0.43].some((s) => e.tentar(movel(e.chave, 'fam_poltrona', naFace(f, s, 0.8, 0.85, 0.04), f.n))));
    if (ok) break;
  }
  return posta;
}

/** Despensa: estantes na parede mais comprida e, quando sobra largura, também na oposta. */
export function arranjarDespensa(e: Espaco): void {
  for (let vez = 0; vez < 2; vez++) {
    const vagas = e.faces.flatMap((f) => e.livres(f, 0.4, 0.8).map(([a, b]) => ({ f, a, b }))).sort((p, q) => q.b - q.a - (p.b - p.a));
    const posta = vagas.some(({ f, a, b }) => {
      const L = Math.min(b - a - 0.02, 3);
      return e.tentar(movel(e.chave, 'fam_estante', naFace(f, (a + b) / 2, L, 0.38, 0.01), f.n, { cega: true, valores: { A: 2000, nPrat: 5 } }));
    });
    if (!posta) return;
  }
}
