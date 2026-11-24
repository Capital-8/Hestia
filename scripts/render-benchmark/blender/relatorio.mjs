// W23a — relatório da bancada do Blender (`relatorio.json` + `relatorio.md`).
//
// Puro e determinístico: nenhuma data/hora é gravada (só os tempos medidos, que são dados da
// execução), nenhuma ordem de `Map` decide saída e o Markdown é montado linha a linha.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { ErroDeUso, garantirPasta } from '../comum.mjs';

const TIPO = 'render.benchmark.blender';

/** Mediana de uma lista de números finitos (não altera a entrada). Vazia -> NaN. */
export function mediana(valores) {
  const limpos = (valores ?? []).filter((v) => Number.isFinite(v));
  if (limpos.length === 0) return Number.NaN;
  const ordenado = Float64Array.from(limpos).sort();
  const meio = ordenado.length >> 1;
  return ordenado.length % 2 === 1 ? ordenado[meio] : (ordenado[meio - 1] + ordenado[meio]) / 2;
}

function fmt(valor, casas = 2) {
  return Number.isFinite(valor) ? valor.toFixed(casas) : '—';
}

function ms(valor) {
  return Number.isFinite(valor) ? `${Math.round(valor)} ms` : '—';
}

/** Tabela de um motor (ciclos/eevee). */
function linhasDeMotor(rotulo, motor) {
  if (!motor) return [`| ${rotulo} | — | — | — | — | — |`];
  const tempos = (motor.temposMs ?? []).map((v) => Math.round(v)).join(' · ') || '—';
  return [
    `| ${rotulo} | ${motor.amostras ?? '—'} | ${ms(motor.aquecimentoMs)} | ${tempos} | ${ms(motor.medianaMs)} | ${ms(motor.tempoRenderMedianoMs)} |`,
  ];
}

/** Monta o Markdown do relatório a partir do objeto JSON. */
export function relatorioMarkdown(relatorio) {
  const r = relatorio;
  const linhas = [];
  linhas.push(`# Bancada Blender — ${r.cena?.nome ?? r.cena?.arquivo ?? '?'} · ${r.shot?.id ?? '?'}`);
  linhas.push('');
  linhas.push(`**Estado:** ${r.estado}`);
  linhas.push('');
  linhas.push(
    r.blender?.versao
      ? `**Blender:** ${r.blender.versao} (\`${r.blender.binario}\`)`
      : '**Blender:** não executado (modo seco)',
  );
  linhas.push('');
  linhas.push(`**Resolução:** ${r.resolucao?.width ?? '?'}×${r.resolucao?.height ?? '?'} · **câmera:** FOV vertical ${fmt(r.camera?.fovYDeg, 2)}°`);
  linhas.push('');
  linhas.push(
    `**Sol:** elevação ${fmt(r.sol?.elevacaoGraus, 2)}° · azimute (projeto) ${fmt(r.sol?.azimuteProjetoGraus, 2)}° · rotação Nishita ${fmt(r.sol?.rotacaoNishitaGraus, 2)}° · data ${r.sol?.date ?? '—'} ${String(r.sol?.timeOfDay ?? '—')} h (UTC${r.sol?.timeZone ?? '?'})`,
  );
  linhas.push('');
  linhas.push(
    `**Cycles:** ${r.configuracoes?.amostrasCiclos ?? '—'} amostras, denoise ${r.configuracoes?.denoise ? 'OpenImageDenoise ligado' : 'desligado'}, EV ${fmt(r.configuracoes?.exposicaoEv, 2)}, semente 42 · **EEVEE:** ${r.configuracoes?.eeveeAmostras ?? '—'} amostras`,
  );
  linhas.push('');
  linhas.push('## Tempos de parede (mediana de 3 execuções, a primeira descartada)');
  linhas.push('');
  linhas.push('| Motor | Amostras | Aquecimento | Execuções medidas | Mediana (processo) | Mediana (render) |');
  linhas.push('|---|---|---|---|---|---|');
  linhas.push(...linhasDeMotor('Cycles CPU', r.motores?.cycles));
  linhas.push(...linhasDeMotor('EEVEE', r.motores?.eevee));
  linhas.push('');
  linhas.push('O tempo de processo inclui a inicialização do Blender, a montagem da cena e a escrita do PNG; o de render é o trecho de `bpy.ops.render.render`.');
  linhas.push('');
  linhas.push('## Comparação com a imagem do Hestia');
  linhas.push('');
  if (!r.comparacao) {
    linhas.push('Não comparada (sem render do Cycles ou sem `--nossa`).');
  } else {
    linhas.push(`**Fator global de exposição aplicado ao Cycles:** ${fmt(r.comparacao.fatorExposicao, 6)} (${r.comparacao.metodo ?? '—'}; ${r.comparacao.pixelsUsados ?? '?'}/${r.comparacao.pixelsTotais ?? '?'} pixels usados)`);
    linhas.push('');
    linhas.push('| Métrica | Valor |');
    linhas.push('|---|---|');
    linhas.push(`| SSIM (Y BT.709) | ${fmt(r.comparacao.ssim, 6)} |`);
    linhas.push(`| ΔE00 médio | ${fmt(r.comparacao.deltaE?.media, 4)} |`);
    linhas.push(`| ΔE00 P95 | ${fmt(r.comparacao.deltaE?.p95, 4)} |`);
    linhas.push(`| ΔE00 máximo | ${fmt(r.comparacao.deltaE?.max, 4)} |`);
    linhas.push(`| Bhattacharyya | ${fmt(r.comparacao.histograma?.bhattacharyya, 6)} |`);
    const stops = r.comparacao.histograma?.diferencaStops ?? {};
    linhas.push(`| Percentis em stops (nossa − Cycles) | P1 ${fmt(stops.p1, 3)} · P50 ${fmt(stops.p50, 3)} · P99 ${fmt(stops.p99, 3)} |`);
    linhas.push('');
    linhas.push('A = imagem do Cycles já com o fator de exposição; B = imagem do Hestia. `diferencaStops` é B − A.');
    linhas.push('');
    linhas.push(
      `Imagens: Cycles \`${r.comparacao.imagemCycles ?? '—'}\` · com fator \`${r.comparacao.imagemAjustada ?? '—'}\` · Hestia \`${r.comparacao.imagemNossa ?? '—'}\``,
    );
  }
  linhas.push('');
  linhas.push('## Curva qualidade × tempo (Cycles)');
  linhas.push('');
  if (!r.curva || !Array.isArray(r.curva.pontos) || r.curva.pontos.length === 0) {
    linhas.push('Não medida (sem execução do Cycles).');
  } else {
    linhas.push(`Referência: ${r.curva.referenciaAmostras} amostras (${ms(r.curva.referenciaTempoMs)}). Tempo de uma execução por ponto, sem descartar aquecimento.`);
    linhas.push('');
    linhas.push('| Amostras | Tempo (processo) | ΔE00 médio | ΔE00 P95 | ΔE00 máximo | SSIM |');
    linhas.push('|---|---|---|---|---|---|');
    for (const ponto of r.curva.pontos) {
      linhas.push(
        `| ${ponto.amostras} | ${ms(ponto.tempoMs)} | ${fmt(ponto.deltaE?.media, 4)} | ${fmt(ponto.deltaE?.p95, 4)} | ${fmt(ponto.deltaE?.max, 4)} | ${fmt(ponto.ssim, 6)} |`,
      );
    }
  }
  linhas.push('');
  linhas.push('## Limitações desta comparação');
  linhas.push('');
  for (const item of r.limitacoes ?? []) linhas.push(`- ${item}`);
  if (!r.limitacoes || r.limitacoes.length === 0) linhas.push('Nenhuma registrada.');
  linhas.push('');
  linhas.push('## Avisos');
  linhas.push('');
  for (const item of r.avisos ?? []) linhas.push(`- ${item}`);
  if (!r.avisos || r.avisos.length === 0) linhas.push('Nenhum.');
  linhas.push('');
  return linhas.join('\n');
}

/** Grava `relatorio.json` e `relatorio.md` em `pasta`; devolve os caminhos. */
export function escreverRelatorio(relatorio, pasta) {
  if (!relatorio || relatorio.t !== TIPO) throw new ErroDeUso(`escreverRelatorio: registro fora do formato ${TIPO}`);
  garantirPasta(pasta);
  const jsonPath = path.join(pasta, 'relatorio.json');
  const mdPath = path.join(pasta, 'relatorio.md');
  writeFileSync(jsonPath, `${JSON.stringify(relatorio, null, 2)}\n`, 'utf8');
  writeFileSync(mdPath, relatorioMarkdown(relatorio), 'utf8');
  return { jsonPath, mdPath };
}

/** Lê e valida um `relatorio.json`; erros viram `ErroDeUso` com o motivo. */
export function lerRelatorio(caminho) {
  let texto;
  try {
    texto = readFileSync(caminho, 'utf8');
  } catch (err) {
    throw new ErroDeUso(`não consegui ler o relatório "${caminho}": ${err.message}`);
  }
  let relatorio;
  try {
    relatorio = JSON.parse(texto);
  } catch (err) {
    throw new ErroDeUso(`relatório "${caminho}" não é JSON válido: ${err.message}`);
  }
  if (relatorio?.t !== TIPO) throw new ErroDeUso(`relatório "${caminho}": t="${relatorio?.t}" (esperava ${TIPO})`);
  if (relatorio.version !== 1) throw new ErroDeUso(`relatório "${caminho}": version=${relatorio.version} (esperava 1)`);
  if (typeof relatorio.estado !== 'string') throw new ErroDeUso(`relatório "${caminho}": estado ausente`);
  if (!relatorio.cena || !relatorio.shot) throw new ErroDeUso(`relatório "${caminho}": cena/shot ausentes`);
  if (!relatorio.resolucao || !Number.isInteger(relatorio.resolucao.width)) {
    throw new ErroDeUso(`relatório "${caminho}": resolução ausente`);
  }
  if (!relatorio.sol || !Number.isFinite(relatorio.sol.elevacaoGraus)) {
    throw new ErroDeUso(`relatório "${caminho}": sol ausente`);
  }
  if (!relatorio.motores || typeof relatorio.motores !== 'object') {
    throw new ErroDeUso(`relatório "${caminho}": motores ausentes`);
  }
  if (!Array.isArray(relatorio.limitacoes) || !Array.isArray(relatorio.avisos)) {
    throw new ErroDeUso(`relatório "${caminho}": limitacoes/avisos precisam ser listas`);
  }
  return relatorio;
}
