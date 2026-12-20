import { exportarSimboloJSON, exportarSimboloSVG, importarSimboloJSON, importarSimboloSVG, type DesenhoSimbolo } from '@hestia/model';
import { useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../editor/i18n.ts';
import { Aviso, Botao } from '../../kit/index.ts';
import { chaveErroImportacao, nomeArquivoSimbolo } from './editorSimboloApoio.ts';

/*
 * Importar/exportar UM símbolo: JSON próprio (`hestia.simbolo`) e SVG simples de formas básicas. O arquivo é lido pelo
 * modelo com limite de tamanho e validação rígida (sem script); a mensagem de erro aparece traduzida.
 */

export interface EditorSimboloArquivoProps {
  desenho: DesenhoSimbolo;
  desabilitado?: boolean;
  aoAplicar: (novo: DesenhoSimbolo) => void;
}

function baixarArquivo(texto: string, tipo: string, nome: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([texto], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  link.click();
  URL.revokeObjectURL(url);
}

export function EditorSimboloArquivo({ desenho, desabilitado, aoAplicar }: EditorSimboloArquivoProps): ReactElement {
  const { t } = useT();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const jsonRef = useRef<HTMLInputElement | null>(null);
  const svgRef = useRef<HTMLInputElement | null>(null);

  const importar = async (file: File | undefined, formato: 'json' | 'svg'): Promise<void> => {
    if (!file) return;
    let texto: string;
    try {
      texto = await file.text();
    } catch {
      setAviso({ ok: false, texto: t('es_erro_importar', { erro: t('es_erro_conteudo') }) });
      return;
    }
    const lido = formato === 'json' ? importarSimboloJSON(texto) : importarSimboloSVG(texto, desenho.nome);
    if (!lido.ok) {
      setAviso({ ok: false, texto: t('es_erro_importar', { erro: t(chaveErroImportacao(lido.erro)) }) });
      return;
    }
    const importado: DesenhoSimbolo = { ...lido.simbolo, id: desenho.id };
    aoAplicar(importado);
    setAviso({ ok: true, texto: t('es_importado', { nome: importado.nome }) });
  };

  return (
    <div className="ed-arquivo">
      <div className="ed-botoes">
        <Botao variante="small" disabled={desabilitado} onClick={() => baixarArquivo(exportarSimboloJSON(desenho), 'application/json', nomeArquivoSimbolo(desenho.nome, 'simbolo.json'))}>
          {t('es_exportar_json')}
        </Botao>
        <Botao variante="small" disabled={desabilitado} onClick={() => jsonRef.current?.click()}>{t('es_importar_json')}</Botao>
        <Botao variante="small" disabled={desabilitado} onClick={() => baixarArquivo(exportarSimboloSVG(desenho), 'image/svg+xml', nomeArquivoSimbolo(desenho.nome, 'simbolo.svg'))}>
          {t('es_exportar_svg')}
        </Botao>
        <Botao variante="small" disabled={desabilitado} onClick={() => svgRef.current?.click()}>{t('es_importar_svg')}</Botao>
      </div>
      <input ref={jsonRef} type="file" accept=".json,application/json" hidden onChange={(e) => { void importar(e.target.files?.[0], 'json'); e.target.value = ''; }} />
      <input ref={svgRef} type="file" accept=".svg,image/svg+xml" hidden onChange={(e) => { void importar(e.target.files?.[0], 'svg'); e.target.value = ''; }} />
      {aviso && <Aviso nivel={aviso.ok ? 'info' : 'erro'}>{aviso.texto}</Aviso>}
    </div>
  );
}
