<div align="center">

<img src="docs/img/hestia-icon.svg" alt="Hestia" width="96" height="96">

# Hestia

**BIM open source para arquitetura residencial.**
Modele uma vez e gere plantas, cortes, elevações, quantitativos, pranchas e renders. No navegador ou no desktop.

[![Versão](https://img.shields.io/github/v/release/engdennylsonsantos-cloud/Hestia?label=vers%C3%A3o&color=b5523a)](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest)
[![Licença AGPL-3.0](https://img.shields.io/github/license/engdennylsonsantos-cloud/Hestia?color=555)](LICENSE)
[![Estrelas](https://img.shields.io/github/stars/engdennylsonsantos-cloud/Hestia?style=flat&color=555)](https://github.com/engdennylsonsantos-cloud/Hestia/stargazers)
[![Apoie no GitHub Sponsors](https://img.shields.io/badge/apoie-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/engdennylsonsantos-cloud)
[![Apoie com um café](https://img.shields.io/badge/apoie-Buy%20Me%20a%20Coffee-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/dennylsonsantos)

[**Abrir no navegador**](https://www.hestiabim.com/app) ·
[**Baixar para desktop**](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) ·
[**Site**](https://www.hestiabim.com) ·
[**♥ Apoiar o projeto**](https://github.com/sponsors/engdennylsonsantos-cloud)

[English](README.md) · Português

<br>

<table>
  <tr>
    <td><a href="https://www.hestiabim.com/#ifc-validado"><img src="docs/imagens/0.3.0/ifc.png" alt="IFC" width="150"></a></td>
    <td align="left"><b>Exportação IFC4 validada sem erros</b><br>5 de 5 arquivos aprovados no serviço de validação do buildingSMART: 0 erros, 0 avisos<br><a href="https://www.hestiabim.com/#ifc-validado">Ver os relatórios</a></td>
  </tr>
</table>

<br>

<img src="docs/imagens/0.2.9/render-dia.jpg" alt="Render arquitetônico diurno no Hestia 0.2.9" width="820">

</div>

## O que é

O Hestia é um programa de BIM open source feito do zero para o projeto de residências. Um único modelo alimenta a planta, o 3D, os cortes, as elevações, as tabelas, as pranchas e os renders fotorrealistas, então tudo o que você altera em uma vista aparece automaticamente nas demais. A visualização em tempo real usa a GPU (WebGPU, com queda automática para WebGL2) e o núcleo geométrico é separado da interface, escrito em Rust/WASM.

A interface está disponível em **7 idiomas**: português, inglês, espanhol, alemão, francês, italiano e polonês.

## Novidades da 0.3.0

- **Detalhamento estrutural:** armadura modelada com barras reais em pilares, vigas, lajes, sapatas, blocos, escadas e rampas, com desenhos, tabelas de ferros e pranchas. O programa não dimensiona a estrutura.
- **Edição 3D mais clara:** contorno de seleção que segue o elemento, mover e copiar por pontos de ancoragem, caixa de corte e zoom que atravessa paredes.
- **Plantas e terreno:** árvores, palmeiras, arbustos, trepadeiras e gramado 3D, desenhados no 3D, em planta, corte, fachada e render.
- **Render:** prévia mais próxima da imagem final, abertura mais rápida, luz mais estável ao editar e céus a partir de imagens 360°.
- **Elétrica e preventivo:** quadros montados peça a peça, dispositivos realistas, saídas visíveis no 3D, placas de segurança e plano de emergência.
- **Penas por função de camada:** uma grade define a espessura de cada função, igual em qualquer escala na tela, no PDF e no DXF.
- **Assistente e plugins:** móveis modelados a partir de fotos e medidas (primeira versão, precisa da sua revisão) e um catálogo de plugins revisados dentro do programa.
- **Licença:** a partir desta versão, o Hestia é distribuído sob a GNU AGPL v3. Continua gratuito.

Lista completa nas [notas de versão](docs/releases/v0.3.0.md).

## Galeria (0.2.9)

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/render-dia.jpg" alt="Render diurno com céu em camadas"><br><sub><b>Render diurno:</b> céu volumétrico em camadas, reflexos nos vidros e materiais externos.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/render-noite.jpg" alt="Render noturno com lua real"><br><sub><b>Render noturno:</b> lua astronômica, iluminação quente de 2700 K e cáusticas na piscina.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/01-perspectiva-rua.jpg" alt="Perspectiva 3D da fachada frontal"><br><sub><b>Arquitetura em 3D:</b> residência assobradada com parede cortina, guarda-corpos de vidro e cobertura com lanternim.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/02-perspectiva-fundos.jpg" alt="Perspectiva 3D dos fundos"><br><sub><b>Fachada posterior:</b> esquadrias deslizantes, sacada superior e integração com o terreno.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/08-estar-pe-direito-duplo.jpg" alt="Sala de estar com pé-direito duplo"><br><sub><b>Interiores:</b> sala de estar com pé-direito duplo, abertura da escada e paredes contínuas.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/09-sacada-varanda-gourmet.jpg" alt="Sacada e varanda gourmet"><br><sub><b>Varanda gourmet e sacada:</b> guarda-corpos de vidro, spots embutidos no forro e chaminé da churrasqueira atravessando a cobertura.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/18-piscina-prainha-spa.jpg" alt="Piscina com prainha e spa encostado"><br><sub><b>Piscina completa:</b> prainha, spa encostado com transbordo, superfície de água e plataforma no terreno.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/doc-02-prancha-plantas.jpg" alt="Prancha de documentação com plantas"><br><sub><b>Pranchas e documentação:</b> prancha personalizável A0–A4 com editor de carimbo, plantas e etiquetas.</sub></td>
  </tr>
</table>

## Recursos principais

- **Modelagem residencial e terreno:** paredes por camadas (inclusive curvas anexadas ao telhado), pisos, lajes, forros, telhados, pilares, vigas, sapatas, escadas, rampas, guarda-corpos, piscinas, plataformas com taludes e linha do lote.
- **Tipo e instância:** alterar o tipo da família atualiza todas as instâncias nas vistas e quantitativos.
- **Documentação automática:** plantas de piso, cobertura e área, cortes segmentados, elevações, cotas automáticas e temporárias, identificadores de ambiente, tabelas e pranchas personalizáveis.
- **Detalhamento estrutural e de instalações:** desenhos de armadura e tabelas de ferros, quadros e rotas elétricas, hidráulica, climatização e preventivo.
- **Formatos abertos:** exporta IFC4, DXF, PDF vetorial e CSV para manter os dados do projeto livres. Os cinco arquivos IFC4 da casa de exemplo da 0.3.0 passaram no serviço de validação do buildingSMART sem erros nem avisos. O resultado vale para esses arquivos e não é uma certificação do programa. IFC e buildingSMART são marcas da buildingSMART International.
- **Interface por abas de ferramentas:** navegador de projeto, paleta de propriedades, ferramentas contextuais de desenho/edição e atalhos configuráveis.

## Como começar e requisitos

**No navegador (sem instalar):** abra [hestiabim.com/app](https://www.hestiabim.com/app) em um navegador desktop moderno baseado em Chromium ou Firefox com aceleração gráfica por hardware (WebGPU ou WebGL2).

**Aplicativo desktop (Windows, Linux e macOS experimental):**
- **Windows:** baixe e execute o instalador NSIS (`.exe`) da [última versão](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) (Windows 64 bits com WebView2 e drivers de GPU atualizados).
- **Linux:** baixe `.AppImage`, `.deb` ou `.rpm` na [última versão](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) (GTK3 / WebKitGTK). Veja detalhes dos pacotes em [docs/desktop.md](docs/desktop.md).
- **macOS (experimental):** pacotes `.dmg` têm destino a partir do macOS 12.0, ainda não foram testados em hardware real e não são assinados; consulte [docs/desktop.md](docs/desktop.md) e relate problemas em [Issues](https://github.com/engdennylsonsantos-cloud/Hestia/issues/new?template=macos.yml).

## Apoie o projeto

O Hestia é open source e gratuito, e continua assim. As **doações** ajudam a manter correções de problemas, evoluções do render e de intercâmbio, documentação e suporte à comunidade.

[![Apoiar no GitHub Sponsors](https://img.shields.io/badge/%E2%99%A5%20Apoiar%20no%20GitHub%20Sponsors-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/engdennylsonsantos-cloud)
[![Pague um café](https://img.shields.io/badge/%E2%98%95%20Pague%20um%20caf%C3%A9-Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/dennylsonsantos)

<img width="220" alt="QR code para apoiar com um café" src="https://github.com/user-attachments/assets/001bee9f-dbd4-472b-8849-ad95a181f22f" />

## Participe do projeto

Você não precisa programar para contribuir com o Hestia:

- **Teste em projetos reais** e registre problemas ou melhorias em [Issues](https://github.com/engdennylsonsantos-cloud/Hestia/issues/new/choose).
- **Sugira fluxos de trabalho** e ferramentas que simplifiquem o projeto residencial.
- **Compartilhe o Hestia** com colegas e dê uma estrela no repositório.
- **Contribua com código:** consulte [CONTRIBUTING.md](CONTRIBUTING.md) antes de enviar um pull request.

---

## Suplementos

O Hestia aceita **suplementos `.hestiapkg`** que adicionam comandos, verificações, quantitativos, importadores, exportadores, famílias, materiais e ferramentas. Há três modos: declarativo (JSON), script isolado (Web Worker sem acesso à rede) e processo externo (como o renderizador nativo offline). Cada permissão é concedida explicitamente pelo usuário em **Suplementos › Gerenciar suplementos** (`Alt+Shift+P`).

- Gerador de modelo inicial: `npm run suplementos:novo -- com.minhaempresa.nome`
- Empacotador: `npm run suplementos:empacotar`
- Guia e referência da API: [docs/plugins/09-guia-do-autor.md](docs/plugins/09-guia-do-autor.md) · [docs/plugins/10-referencia-da-api.md](docs/plugins/10-referencia-da-api.md) · `plugins-exemplo/`

## Documentação técnica

| Arquivo | Conteúdo |
|---|---|
| [docs/plugins/](docs/plugins/README.md) | Suplementos: especificação, guia do autor e referência da API |
| [docs/01-ARQUITETURA.md](docs/01-ARQUITETURA.md) | Camadas, GPU/CPU, núcleo em Rust/WASM, modelo de dados, comandos e regras de código |
| [docs/02-MODELO-BIM.md](docs/02-MODELO-BIM.md) | Semântica dos elementos: tipos, camadas, parede, piso, laje, telhado, aberturas e escada |
| [docs/03-INTERFACE.md](docs/03-INTERFACE.md) | Layout, árvore de projeto, painel de propriedades, 2D/3D, vistas e ferramentas |
| [docs/04-ROTEIRO.md](docs/04-ROTEIRO.md) | Fases de construção, critério de pronto e limites de escopo |
| [docs/paridade/](docs/paridade/paredes.md) | Checklists de paridade por elemento e critérios de qualidade |
| [docs/06-PROPRIEDADES-E-DIALOGOS.md](docs/06-PROPRIEDADES-E-DIALOGOS.md) | Escopos de configuração, barra de opções, paleta, diálogo do tipo, camadas e materiais |
| [docs/07-STATUS-V1.md](docs/07-STATUS-V1.md) | Estado atual de implementação e roteiro de teste |
| [docs/desktop.md](docs/desktop.md) | Formatos de empacotamento desktop e notas de plataforma |

### Princípios

1. O modelo guarda só a intenção do usuário; a geometria resolvida é derivada e cacheada.
2. Toda alteração é um comando reversível, com desfazer e refazer.
3. 2D e 3D são vistas projetadas do mesmo modelo.
4. Tipo e instância: alterar o tipo atualiza todas as instâncias.
5. Camadas, junções e quantitativos nascem da mesma estrutura de dados.
6. Núcleo sem interface: roda em Node e em testes automatizados sem navegador.

## Rodar a partir do código

Requer Node.js, npm e toolchain Rust/WASM para compilar o núcleo geométrico:

```bash
npm install
npm run dev
npm run check
```

## Licença e contribuições

GNU AGPL v3 ou posterior — veja [LICENSE](LICENSE). O Hestia é gratuito para qualquer uso, inclusive profissional, e os projetos que você cria são seus. O SDK e os exemplos de suplementos são MIT: você escolhe a licença do seu suplemento. As regras de contribuição, licenciamento e avisos de terceiros estão em [CONTRIBUTING.md](CONTRIBUTING.md), [LICENSING.md](LICENSING.md) e [NOTICE](NOTICE).

A `main` recebe mudanças por pull request; execute `npm run check` antes de abrir o PR. Relatos de segurança devem seguir o canal privado descrito em [SECURITY.md](SECURITY.md), e a convivência segue o [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
