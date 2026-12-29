import type { MaterialExportavel, MovelExportavel } from './exportarMovelMalha.ts';

/*
 * Exportador Wavefront OBJ + MTL do móvel: um `o` e um `g` por peça, `usemtl` por material (por peça ou por face),
 * vértices em metros por padrão (ou milímetros quando pedido), normais e UV da mesma malha do 3D. Determinístico.
 */

export interface OpcoesObjetoMovel {
  /** Multiplicador de escala aplicado às coordenadas (padrão 1). */
  escala: number;
  /** Unidade numérica do OBJ: `m` (metros) ou `mm` (coordenadas ×1000; o MTL não muda). */
  unidade: 'm' | 'mm';
  /** Nome do arquivo `.obj` (sem caminho); o MTL usa o mesmo nome com `.mtl`. */
  nomeArquivo: string;
}

export interface ResultadoObjMovel {
  obj: string;
  mtl: string;
  nomeArquivoObj: string;
  nomeArquivoMtl: string;
}

const nomeArquivoSeguro = (nome: string): string => {
  const base = nome.trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\.(obj|mtl)$/i, '') || 'movel';
  return base;
};

function limparLinha(texto: string): string {
  return texto.replace(/[\r\n]+/g, ' ').trim();
}

function chavesDeMaterial(materiais: readonly MaterialExportavel[]): Map<string, string> {
  const mapa = new Map<string, string>();
  const usados = new Set<string>();
  for (const m of materiais) {
    const limpo = limparLinha(m.id).replace(/[^A-Za-z0-9_.-]+/g, '_') || 'material';
    let chave = limpo;
    let n = 2;
    while (usados.has(chave)) {
      chave = `${limpo}_${n}`;
      n++;
    }
    usados.add(chave);
    mapa.set(m.id, chave);
  }
  return mapa;
}

function hexRgb(cor: string): [number, number, number] {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(cor.trim());
  if (!m) return [0.8, 0.8, 0.8];
  const v = Number.parseInt(m[1]!, 16);
  return [((v >>> 16) & 0xff) / 255, ((v >>> 8) & 0xff) / 255, (v & 0xff) / 255];
}

function numero(v: number): string {
  const limpo = Math.abs(v) < 5e-7 ? 0 : v;
  // units-ok: coordenada numérica do arquivo OBJ (formato de máquina, não texto de interface)
  return limpo.toFixed(6);
}

function montarMtl(materiais: readonly MaterialExportavel[], chaves: ReadonlyMap<string, string>): string {
  const linhas: string[] = ['# Hestia - materiais do movel'];
  for (const m of materiais) {
    const chave = chaves.get(m.id) ?? m.id;
    const [r, g, b] = hexRgb(m.cor);
    const brilho = Number.isFinite(m.gloss) ? Math.min(1, Math.max(0, m.gloss)) : 0;
    const opacidade = Number.isFinite(m.opacity) ? Math.min(1, Math.max(0, m.opacity)) : 1;
    linhas.push('', `newmtl ${chave}`, `# ${limparLinha(m.nome)}`, 'Ka 0.000000 0.000000 0.000000');
    linhas.push(`Kd ${numero(r)} ${numero(g)} ${numero(b)}`, 'Ks 0.040000 0.040000 0.040000');
    linhas.push(`Ns ${Math.round(8 + 120 * brilho)}`);
    linhas.push(`d ${numero(opacidade)}`, 'illum 2');
  }
  return `${linhas.join('\n')}\n`;
}

function montarObj(movel: MovelExportavel, opcoes: OpcoesObjetoMovel, chaves: ReadonlyMap<string, string>, nomeMtl: string): string {
  const fator = (Number.isFinite(opcoes.escala) && opcoes.escala > 0 ? opcoes.escala : 1) * (opcoes.unidade === 'mm' ? 1000 : 1);
  const v: string[] = [];
  const vt: string[] = [];
  const vn: string[] = [];
  const objetos: string[] = [];
  let baseV = 1;
  for (const parte of movel.partes) {
    for (let i = 0; i + 2 < parte.positions.length; i += 3) {
      v.push(`v ${numero(parte.positions[i]! * fator)} ${numero(parte.positions[i + 1]! * fator)} ${numero(parte.positions[i + 2]! * fator)}`);
    }
    for (let i = 0; i + 1 < parte.uvs.length; i += 2) {
      vt.push(`vt ${numero(parte.uvs[i]!)} ${numero(parte.uvs[i + 1]!)}`);
    }
    for (let i = 0; i + 2 < parte.normals.length; i += 3) {
      vn.push(`vn ${numero(parte.normals[i]!)} ${numero(parte.normals[i + 1]!)} ${numero(parte.normals[i + 2]!)}`);
    }
    const temUv = vt.length > 0 && parte.uvs.length === (parte.positions.length / 3) * 2;
    const temNormal = vn.length > 0 && parte.normals.length === parte.positions.length;
    objetos.push(`o ${limparLinha(parte.nome) || parte.id}`);
    objetos.push(`g ${limparLinha(parte.id).replace(/\s+/g, '_')}`);
    for (const grupo of parte.grupos) {
      const material = chaves.get(grupo.materialId) ?? grupo.materialId;
      objetos.push(`usemtl ${material}`);
      for (let k = grupo.start; k < grupo.start + grupo.count; k += 3) {
        const a = parte.indices[k]!;
        const b = parte.indices[k + 1]!;
        const c = parte.indices[k + 2]!;
        const vert = (i: number): string => {
          const vi = baseV + i;
          if (temUv && temNormal) return `${vi}/${baseV + i}/${baseV + i}`;
          if (temUv) return `${vi}/${baseV + i}`;
          if (temNormal) return `${vi}//${baseV + i}`;
          return `${vi}`;
        };
        objetos.push(`f ${vert(a)} ${vert(b)} ${vert(c)}`);
      }
    }
    baseV += parte.positions.length / 3;
  }
  const cabecalho = [
    '# Hestia - movel exportado do editor',
    `# nome: ${limparLinha(movel.nome)}`,
    `# unidade: ${opcoes.unidade}`,
    `# escala: ${numero(opcoes.escala)}`,
    `mtllib ${nomeMtl}`,
  ];
  return `${[...cabecalho, ...v, ...vt, ...vn, ...objetos].join('\n')}\n`;
}

/** Gera o `.obj` e o `.mtl` do móvel a partir da malha já resolvida/cacheada. */
export function escreverObjMtl(movel: MovelExportavel, opcoes: OpcoesObjetoMovel): ResultadoObjMovel {
  const nomeArquivoObj = `${nomeArquivoSeguro(opcoes.nomeArquivo)}.obj`;
  const nomeArquivoMtl = nomeArquivoObj.replace(/\.obj$/i, '.mtl');
  const chaves = chavesDeMaterial(movel.materiais);
  const mtl = montarMtl(movel.materiais, chaves);
  const obj = montarObj(movel, opcoes, chaves, nomeArquivoMtl);
  return { obj, mtl, nomeArquivoObj, nomeArquivoMtl };
}
