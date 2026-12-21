import { PARAM_ORIENTACAO_CAIXA, type Env, type Familia } from '@hestia/model';
import type { CorpoResolvido, LigacaoResolvida } from './corposTipos.ts';
import { resolverLigacoes } from './corposLigacoes.ts';
import type { ErroResolucao } from './pecas.ts';

/**
 * Orientação deitada (ficha elet-caixa-encaixe): gira os corpos resolvidos e as ligações 90° em torno do eixo Y local,
 * mantendo o centro da família (L/2, hInst + A/2). Só age quando a família tem o parâmetro `orientacao` e ele vale
 * `deitada`; peças antigas sem o parâmetro ficam exatamente como estavam.
 */
export function orientarCorposELigacoes(
  f: Familia,
  env: Env,
  corpos: CorpoResolvido[],
  ligacoes: LigacaoResolvida[],
): { corpos: CorpoResolvido[]; ligacoes: LigacaoResolvida[] } {
  if (!f.parametros.some((p) => p.id === PARAM_ORIENTACAO_CAIXA) || env[PARAM_ORIENTACAO_CAIXA] !== 'deitada') return { corpos, ligacoes };
  const L = env.L;
  const A = env.A;
  const hInstBruto = env.hInst;
  if (typeof L !== 'number' || typeof A !== 'number' || !Number.isFinite(L) || !Number.isFinite(A)) return { corpos, ligacoes };
  const hInst = typeof hInstBruto === 'number' && Number.isFinite(hInstBruto) ? hInstBruto : 0;
  const px = L / 2000;
  const pz = (hInst + A / 2) / 1000;
  // Ry(+90°): x' = z, z' = -x; em torno do pivô (px, pz) no plano X-Z.
  const girarPonto = (x: number, z: number): [number, number] => [px + (z - pz), pz - (x - px)];
  const Ry = [0, 0, 1, 0, 1, 0, -1, 0, 0];
  const mul = (a: number[], b: number[]): number[] =>
    Array.from({ length: 9 }, (_, k) => {
      const i = Math.floor(k / 3);
      const j = k % 3;
      return (a[i * 3] ?? 0) * (b[j] ?? 0) + (a[i * 3 + 1] ?? 0) * (b[3 + j] ?? 0) + (a[i * 3 + 2] ?? 0) * (b[6 + j] ?? 0);
    });
  const corposGirados = corpos.map((c): CorpoResolvido => {
    const [x, z] = girarPonto(c.origem[0], c.origem[2]);
    return { ...c, origem: [x, c.origem[1], z], rotacao: mul(Ry, c.rotacao) };
  });
  const ligacoesGiradas = ligacoes.map((l): LigacaoResolvida => {
    const [x, z] = girarPonto(l.posicao[0], l.posicao[2]);
    // Direção é vetor: Ry(+90°) leva (dx, dz) em (dz, -dx).
    return { ...l, posicao: [x, l.posicao[1], z], direcao: [l.direcao[2], l.direcao[1], -l.direcao[0]] };
  });
  return { corpos: corposGirados, ligacoes: ligacoesGiradas };
}

/** Resolve as ligações, acrescenta os diagnósticos aos erros e aplica a orientação da caixa a corpos e ligações. */
export function resolverLigacoesOrientadas(
  f: Familia,
  env: Env,
  corpos: CorpoResolvido[],
  erros: ErroResolucao[],
): { corpos: CorpoResolvido[]; ligacoes: LigacaoResolvida[] } {
  const resolvidas = resolverLigacoes(f, env);
  for (const d of resolvidas.diagnosticos) erros.push({ onde: d.onde, mensagem: d.mensagem });
  return orientarCorposELigacoes(f, env, corpos, resolvidas.ligacoes);
}
