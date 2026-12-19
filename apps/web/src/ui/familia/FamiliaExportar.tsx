import { useMemo, useState, type ReactElement } from 'react';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { entregarArquivo } from '../../editor/entregarArquivo.ts';
import { Alternar, Aviso, CampoNumero, CampoTexto, Dica, LinhaCampo, Lista, Secao } from '../kit/index.ts';
import { Janela } from './FamiliaJanela.tsx';
import { useFamilia, useResolucao } from './familiaStore.ts';
import { exportarMovel, type FormatoMovelExport, type UnidadeMovelExport } from './exportarMovel.ts';
import './familiaExportar.css';

/*
 * Diálogo "Exportar móvel…": formato (GLB, OBJ + MTL, IFC), nome, escala/unidade e a opção de incluir os estofados
 * congelados. Usa a mesma malha resolvida do 3D (cacheada em `exportarMovelMalha`) e entrega os arquivos localmente,
 * sem rede. Todos os controles vêm do kit de janelas.
 */
export function FamiliaExportar(): ReactElement {
  const { t, lang } = useT();
  const familia = useFamilia((s) => s.historico.atual);
  const catalogo = useFamilia((s) => s.catalogo);
  const res = useResolucao();
  const projeto = useProject();
  const [formato, setFormato] = useState<FormatoMovelExport>('glb');
  const [nome, setNome] = useState(familia.nome || 'Movel');
  const [escala, setEscala] = useState(1);
  const [unidade, setUnidade] = useState<UnidadeMovelExport>('m');
  const [incluirEstofados, setIncluirEstofados] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const resumo = useMemo(() => {
    let partes = res.pecas.filter((p) => !p.vazio).length;
    if (familia.corposSubstituemPecas3d === true && (res.corpos ?? []).some((c) => !c.vazio)) partes = 0;
    partes += (res.corpos ?? []).length;
    const mats = new Set<string>();
    for (const p of res.pecas) {
      if (p.material) mats.add(p.material);
      for (const f of Object.values(p.faces ?? {})) if (f.material) mats.add(f.material);
    }
    for (const c of res.corpos ?? []) if (c.material) mats.add(c.material);
    return { partes, materiais: mats.size };
  }, [familia.corposSubstituemPecas3d, res.pecas, res.corpos]);

  const formatos: readonly { valor: FormatoMovelExport; rotulo: string }[] = [
    { valor: 'glb', rotulo: t('fam_exp_formato_glb') },
    { valor: 'obj', rotulo: t('fam_exp_formato_obj') },
    { valor: 'ifc', rotulo: t('fam_exp_formato_ifc') },
  ];
  const unidades: readonly { valor: UnidadeMovelExport; rotulo: string }[] = [
    { valor: 'm', rotulo: t('fam_exp_unidade_m') },
    { valor: 'mm', rotulo: t('fam_exp_unidade_mm') },
  ];

  const exportar = async (): Promise<void> => {
    if (!Number.isFinite(escala) || escala <= 0) {
      setErro(t('fam_exp_erro_escala'));
      return;
    }
    setErro(null);
    setEnviando(true);
    try {
      const resultado = exportarMovel(familia, res, {
        formato,
        nome,
        escala,
        unidade,
        incluirEstofados,
        materiaisProjeto: Object.values(projeto.materials),
        catalogo,
        lang,
      });
      for (const arquivo of resultado.arquivos) {
        const entrega = await entregarArquivo({ nome: arquivo.nome, conteudo: arquivo.conteudo });
        if (entrega === 'falhou') {
          setErro(t('fam_exp_erro_entrega'));
          return;
        }
      }
      useFamilia.getState().set({ dialogo: null });
    } catch (falha) {
      const motivo = falha instanceof Error ? falha.message : String(falha);
      setErro(t('fam_exp_erro_exportar', { motivo }));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Janela
      id="fam-exportar"
      titulo={t('fam_exp_titulo')}
      aoOk={() => { void exportar(); }}
      rotuloOk={t('fam_exp_exportar')}
      okDesabilitado={enviando}
    >
      <div className="fam-exp-form">
        {erro !== null && <Aviso nivel="erro">{erro}</Aviso>}
        <Secao titulo={t('fam_exp_formato')}>
          <LinhaCampo rotulo={t('fam_exp_formato')}>
            {(lid) => (
              <Lista
                id={lid}
                value={formato}
                opcoes={formatos}
                ariaLabel={t('fam_exp_formato')}
                onChange={(v) => setFormato(v === 'obj' || v === 'ifc' ? v : 'glb')}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('fam_exp_nome')}>
            {(lid) => <CampoTexto id={lid} value={nome} onCommit={(v) => setNome(v.trim() === '' ? nome : v)} />}
          </LinhaCampo>
        </Secao>
        <Secao titulo={t('fam_exp_escala')}>
          <LinhaCampo rotulo={t('fam_exp_escala')} dica={t('fam_exp_escala_dica')}>
            {(lid, desc) => (
              <CampoNumero
                id={lid}
                describedBy={desc}
                decimals={3}
                min={0.001}
                value={escala}
                onCommit={(v) => setEscala(v)}
              />
            )}
          </LinhaCampo>
          <LinhaCampo rotulo={t('fam_exp_unidade')}>
            {(lid) => (
              <Lista
                id={lid}
                value={unidade}
                opcoes={unidades}
                ariaLabel={t('fam_exp_unidade')}
                onChange={(v) => setUnidade(v === 'mm' ? 'mm' : 'm')}
              />
            )}
          </LinhaCampo>
          <Alternar checked={incluirEstofados} onChange={setIncluirEstofados}>
            {t('fam_exp_incluir_estofados')}
          </Alternar>
          <Dica>{t('fam_exp_incluir_estofados_dica')}</Dica>
        </Secao>
        <Dica>{t('fam_exp_dica_saida')}</Dica>
        <div className="fam-exp-resumo">{t('fam_exp_resumo', { n: resumo.partes, m: resumo.materiais })}</div>
      </div>
    </Janela>
  );
}
