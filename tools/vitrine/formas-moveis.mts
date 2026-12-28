/**
 * Folhas de conferência das formas avançadas do gerador de móveis (só CPU).
 *   npx vite-node tools/vitrine/formas-moveis.mts -- <pasta-saida> [B1|B2|B3|B4 ...]
 * Os objetos são escritos à mão neste arquivo (não são criação de IA). Para cada corpo: triângulos e arestas abertas.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { FAMILIA_FORMATO, FAMILIA_VERSAO, validarFamilia, type Corpo, type Familia } from '../../packages/model/src/index.ts';
import { resolverFamilia } from '../../packages/engine/src/componentes/resolver.ts';
import { malhaDosCorpos } from '../../packages/engine/src/componentes/corposMalha.ts';
import { malhaAletas } from '../../packages/engine/src/componentes/corposMalhaAletas.ts';
import { malhaExtrusao } from '../../packages/engine/src/componentes/corposMalhaExtrusao.ts';
import { desenhar, gravarPng, type Camera, type Solido, type V } from './render-cpu.mts';
import { FOLHAS } from './formas-moveis-objetos.mts';

export function familiaDe(corpos: Corpo[]): Familia {
  return {
    formato: FAMILIA_FORMATO, versao: FAMILIA_VERSAO, id: 'fam_formas', nome: 'Formas', categoria: 'movel', unidade: 'mm',
    hospedagem: 'nivel', origem: 'centro', parametros: [], tipos: [], planos: [], pecas: [], aninhados: [], ferragens: [], corpos,
  } as unknown as Familia;
}

/** Arestas usadas por um só triângulo (ou em número ímpar) depois de soldar por posição: 0 = malha fechada. */
function arestasAbertas(pos: number[], ind: number[]): number {
  const chave = (i: number): string => [0, 1, 2].map((e) => Math.round(pos[i * 3 + e]! * 2e5)).join(',');
  const usos = new Map<string, number>();
  for (let t = 0; t < ind.length; t += 3) {
    const v = [chave(ind[t]!), chave(ind[t + 1]!), chave(ind[t + 2]!)];
    for (let k = 0; k < 3; k++) {
      const a = v[k]!, b = v[(k + 1) % 3]!;
      if (a === b) continue;
      const id = a < b ? `${a}|${b}` : `${b}|${a}`;
      usos.set(id, (usos.get(id) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...usos.values()].filter((n) => n !== 0).length;
}

export function solidosDe(corpos: Corpo[], cores: Record<string, V>, relatar = false): Solido[] {
  const familia = familiaDe(corpos);
  const problemas = validarFamilia(familia).filter((p) => p.onde.startsWith('corpos'));
  if (problemas.length) console.log('validação:', problemas.map((p) => `${p.onde}: ${p.mensagem}`).join('; '));
  const res = resolverFamilia(familia);
  if (res.erros.length) console.log('erros:', res.erros.map((e) => `${e.onde}: ${e.mensagem}`).join('; '));
  const malha = malhaDosCorpos(res.corpos);
  if (malha.erros.length) console.log('malha:', malha.erros.join('; '));
  if (relatar) {
    // Peças aplicadas sobre a frente (face em y = −24): quanto entram nela.
    for (const [indice, c] of res.corpos.entries()) {
      if (c.id !== 'filete' && c.id !== 'puxador') continue;
      let fundo = -Infinity;
      malha.solidas.indices.forEach((v, k) => {
        if (malha.solidas.pecaDoTriangulo[Math.floor(k / 3)] === indice) fundo = Math.max(fundo, malha.solidas.positions[v * 3 + 1]!);
      });
      console.log(`  ${c.id}: entra ${((fundo + 0.024) * 1000).toFixed(1)} mm na frente`);
    }
  }
  if (relatar) medirEncaixes(res.corpos);
  return res.corpos.flatMap((c, indice): Solido[] => {
    if (c.vazio) return [];
    const s: Solido = { positions: [], normals: [], indices: [], cor: cores[c.material ?? ''] ?? [0.78, 0.76, 0.72] };
    const m = malha.solidas;
    for (let t = 0; t < m.pecaDoTriangulo.length; t++) {
      if (m.pecaDoTriangulo[t] !== indice) continue;
      for (let k = 0; k < 3; k++) {
        const v = m.indices[t * 3 + k]!;
        s.indices.push(s.positions.length / 3);
        s.positions.push(m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!);
        s.normals.push(m.normals[v * 3]!, m.normals[v * 3 + 1]!, m.normals[v * 3 + 2]!);
      }
    }
    if (relatar) console.log(`  ${c.id}: ${s.indices.length / 3} triângulos, ${arestasAbertas(s.positions, s.indices)} arestas abertas`);
    return [s];
  });
}

/** Distância (m) de um ponto à borda de um anel plano [u, v, u, v, ...]; negativa se o ponto está dentro dele. */
function alemDaBorda(x: number, y: number, anel: number[]): number {
  let menor = Infinity, dentro = false;
  for (let i = 0, j = anel.length - 2; i < anel.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [anel[j]!, anel[j + 1]!, anel[i]!, anel[i + 1]!];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)));
    menor = Math.min(menor, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) dentro = !dentro;
  }
  return dentro ? -menor : menor;
}

/** Quanto cada ponta de aleta e cada montante passam da abertura para dentro da moldura (negativo = ponta solta). */
function medirEncaixes(corpos: ReturnType<typeof resolverFamilia>['corpos']): void {
  for (const c of corpos) {
    const f = c.forma;
    if (f.tipo !== 'aletas') continue;
    const m = malhaAletas(f);
    const util = f.moldura.furos[0]!;
    const linhas = new Map<number, [number, number][]>();
    for (let i = malhaExtrusao(f.moldura, f.espessura).positions.length; i < m.positions.length; i += 3) {
      const [x, y, z] = [m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!];
      if (Math.abs(z - f.espessura * 0.06) > 1e-6) continue;
      const k = Math.round(y * 1e4);
      linhas.set(k, [...(linhas.get(k) ?? []), [x, y]]);
    }
    const pontas = [...linhas.values()].flatMap((l) => {
      l.sort((a, b) => a[0] - b[0]);
      return [l[0]!, l[l.length - 1]!].map(([x, y]) => alemDaBorda(x, y, util) * 1000);
    });
    console.log(`  ${c.id}: ${pontas.length} pontas entram de ${Math.min(...pontas).toFixed(2)} a ${Math.max(...pontas).toFixed(2)} mm na moldura`);
    for (const [i, montante] of f.montantes.entries()) {
      const ys = montante.map((_, k) => k).filter((k) => k % 2 === 0).map((k) => alemDaBorda(montante[k]!, montante[k + 1]!, util) * 1000);
      console.log(`  ${c.id}: montante ${i + 1} entra ${Math.min(...ys).toFixed(2)} mm na moldura; atravessa as lâminas (z ${(f.espessura * 10).toFixed(1)} a ${(f.espessura * 975).toFixed(1)} mm, lâminas ${(f.espessura * 60).toFixed(1)} a ${(f.espessura * 940).toFixed(1)} mm)`);
    }
  }
}

export interface Quadro {
  titulo: string;
  corpos: Corpo[];
  cores?: Record<string, V>;
  camera: Camera;
}

const args = process.argv.slice(2).filter((a) => a !== '--');
const pasta = args[0]!;
const quais = args.slice(1);
mkdirSync(pasta, { recursive: true });
const L = 900, A = 640;
for (const [nome, folha] of Object.entries(FOLHAS)) {
  if (quais.length && !quais.includes(nome.slice(0, 2))) continue;
  console.log(nome);
  const relatados = new Set<Corpo[]>();
  const partes: string[] = [];
  folha.quadros.forEach((q, i) => {
    const solidos = solidosDe(q.corpos, q.cores ?? {}, !relatados.has(q.corpos));
    relatados.add(q.corpos);
    const png = path.join(pasta, `.${nome}-${i}.png`);
    gravarPng(png, desenhar(solidos, q.camera, L, A), L, A);
    const x = (i % 2) * (L + 12), y = 56 + Math.floor(i / 2) * (A + 46);
    partes.push(`<text x="${x + 8}" y="${y + 24}" font-size="22">${q.titulo}</text><image x="${x}" y="${y + 36}" width="${L}" height="${A}" href="data:image/png;base64,${readFileSync(png).toString('base64')}"/>`);
  });
  const w = 2 * L + 12, h = 56 + Math.ceil(folha.quadros.length / 2) * (A + 46);
  const svg = path.join(pasta, `${nome}.svg`);
  writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="sans-serif" fill="#222"><rect width="${w}" height="${h}" fill="#fff"/><text x="8" y="36" font-size="30" font-weight="bold">${folha.titulo}</text>${partes.join('')}</svg>`);
  spawnSync('node', [path.resolve('tools/vitrine/svg-png.mjs'), svg], { stdio: 'inherit' });
}
