/**
 * Bancada do banco de prova da prévia (ficha W38): exporta um projeto real para a pasta que o
 * `banco_previa` (Rust) consome. Só roda com as duas variáveis:
 *
 *   HESTIA_EXPORTAR_PROJETO=<caminho do projeto.hestia.json>
 *   HESTIA_EXPORTAR_SAIDA=<pasta de saída>
 *
 * Sem elas o teste é ignorado (`it.skip`), então o portão de CPU continua limpo. Quem roda com
 * GPU é o coordenador; aqui só se grava a cena/settings/câmera/resumo pelo caminho da view.
 */

import { readFileSync, statSync } from 'node:fs';
import { it } from 'vitest';
import { exportarProjetoDoTexto, gravarExportacao } from './exportarCenaProjeto.ts';

const PROJETO = process.env.HESTIA_EXPORTAR_PROJETO?.trim();
const SAIDA = process.env.HESTIA_EXPORTAR_SAIDA?.trim();

it.skipIf(!PROJETO || !SAIDA)(
  'exporta o projeto real para a pasta do banco de prova',
  async () => {
    const texto = readFileSync(PROJETO!, 'utf8');
    const exportada = exportarProjetoDoTexto(texto);
    const arquivos = await gravarExportacao(SAIDA!, exportada);
    for (const arquivo of arquivos) {
      if (statSync(arquivo).size <= 0) throw new Error(`arquivo vazio: ${arquivo}`);
    }
    const { entidades, materiais, luzes, triangulos, bytes } = exportada.resumo;
    console.log(
      `banco de prova: ${entidades} entidades, ${materiais} materiais, ${luzes} luzes, ` +
        `${triangulos} triângulos, ${bytes} bytes → ${SAIDA}\n` +
        `próximo passo: banco_previa "${SAIDA}"`,
    );
  },
  120_000,
);
