<div align="center">

<img src="docs/img/hestia-icon.svg" alt="Hestia" width="96" height="96">

# Hestia

**Open source BIM for residential architecture.**
Model once and generate floor plans, sections, elevations, schedules, sheets and renders. In the browser or on desktop.

[![Version](https://img.shields.io/github/v/release/engdennylsonsantos-cloud/Hestia?color=b5523a)](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest)
[![AGPL-3.0 License](https://img.shields.io/github/license/engdennylsonsantos-cloud/Hestia?color=555)](LICENSE)
[![Stars](https://img.shields.io/github/stars/engdennylsonsantos-cloud/Hestia?style=flat&color=555)](https://github.com/engdennylsonsantos-cloud/Hestia/stargazers)
[![Sponsor on GitHub](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-ea4aaa?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/engdennylsonsantos-cloud)
[![Buy me a coffee](https://img.shields.io/badge/support-Buy%20Me%20a%20Coffee-ffdd00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/dennylsonsantos)

[**Open in the browser**](https://www.hestiabim.com/app) ·
[**Download for desktop**](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) ·
[**Website**](https://www.hestiabim.com) ·
[**♥ Sponsor**](https://github.com/sponsors/engdennylsonsantos-cloud)

English · [Português](README.pt-BR.md)

<br>

<table>
  <tr>
    <td><a href="https://www.hestiabim.com/#ifc-validado"><img src="docs/imagens/0.3.0/ifc.png" alt="IFC" width="150"></a></td>
    <td align="left"><b>IFC4 export validated with no errors</b><br>5 of 5 files passed the buildingSMART validation service: 0 errors, 0 warnings<br><a href="https://www.hestiabim.com/#ifc-validado">See the reports</a></td>
  </tr>
</table>

<br>

<img src="docs/imagens/0.2.9/render-dia.jpg" alt="Daytime architectural render in Hestia 0.2.9" width="820">

</div>

## What it is

Hestia is open source BIM software built from scratch for residential design. A single unified model drives the floor plan, 3D view, sections, elevations, schedules, sheets and photorealistic renders, so every change updates across all views automatically. Real-time visualization runs on the GPU (WebGPU, with automatic fallback to WebGL2) while the geometry kernel runs in Rust/WASM, decoupled from the interface.

The interface is available in **7 languages**: Portuguese, English, Spanish, German, French, Italian and Polish.

## What's new in 0.3.0

- **Structural detailing:** reinforcement modeled as real bars in columns, beams, slabs, footings, pile caps, stairs and ramps, with drawings, bar schedules and sheets. The program does not size the structure.
- **Clearer 3D editing:** a selection outline that follows the element, move and copy by anchor points, a section box, and zoom that goes through walls.
- **Plants and terrain:** trees, palms, shrubs, climbers and 3D grass, drawn in 3D, plan, section, elevation and render.
- **Render:** a preview closer to the final image, faster opening, steadier light while you edit, and skies from 360° images.
- **Electrical and fire safety:** panels assembled part by part, realistic devices, connection points in 3D, safety signs and the emergency plan.
- **Pens by layer function:** one grid sets the line width of each layer function, with the same width at every scale on screen, in PDF and in DXF.
- **Assistant and plugins:** furniture modeled from photos and dimensions (first version, needs your review) and a reviewed plugin catalog inside the program.
- **License:** from this version on, Hestia is released under the GNU AGPL v3. It remains free.

Full list in the [release notes](docs/releases/v0.3.0.md).

## Gallery (0.2.9)

<table>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/render-dia.jpg" alt="Daytime render with layered sky"><br><sub><b>Daytime render:</b> layered volumetric sky, glass reflections and exterior materials.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/render-noite.jpg" alt="Nighttime render with real moon"><br><sub><b>Night render:</b> astronomical moon, 2700 K warm lighting and pool water caustics.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/01-perspectiva-rua.jpg" alt="Street facade 3D perspective"><br><sub><b>Architecture in 3D:</b> two-story residence with a curtain wall, glass railings and a raised clerestory roof.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/02-perspectiva-fundos.jpg" alt="Rear facade 3D perspective"><br><sub><b>Backyard elevation:</b> sliding glazing, upper balcony and terrain integration.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/08-estar-pe-direito-duplo.jpg" alt="Double-height living room interior"><br><sub><b>Interiors:</b> double-height living area with stair opening and continuous wall geometry.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/09-sacada-varanda-gourmet.jpg" alt="Balcony and gourmet terrace"><br><sub><b>Gourmet terrace &amp; balcony:</b> glass railings, recessed ceiling lights and a barbecue chimney rising through the roof.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/imagens/0.2.9/18-piscina-prainha-spa.jpg" alt="Pool with beach entry and attached spa"><br><sub><b>Complete pool:</b> beach entry, attached overflowing spa, pool surface and terrain platform.</sub></td>
    <td width="50%"><img src="docs/imagens/0.2.9/doc-02-prancha-plantas.jpg" alt="Documentation sheet with floor plans"><br><sub><b>Sheets &amp; documentation:</b> A0–A4 customizable sheet with stamp editor, floor plans and tags.</sub></td>
  </tr>
</table>

## Core capabilities

- **Residential & site modeling:** multi-layer walls (including curved walls attached to roofs), floors, slabs, ceilings, roofs, columns, beams, footings, stairs, ramps, railings, pools, terrain platforms with slopes and lot boundary lines.
- **Type and instance parametrization:** editing a family type updates every instance cleanly across all views and schedules.
- **Automated documentation:** floor, roof and area plans, segmented sections, elevations, automatic and temporary dimensions, room labels, schedules and customizable sheets.
- **Structural and building systems detailing:** reinforcement drawings and bar schedules, electrical panels and routing, plumbing, HVAC and fire safety.
- **Open exchange:** exports IFC4, DXF, vector PDF and CSV so projects remain portable. The five IFC4 files of the 0.3.0 sample house passed the buildingSMART validation service with no errors or warnings. This applies to those files and is not a software certification. IFC and buildingSMART are trademarks of buildingSMART International.
- **Tabbed ribbon workspace:** project browser, property inspector, contextual draw/edit tools, and configurable keyboard shortcuts.

## Getting started & requirements

**In the browser (no install):** open [hestiabim.com/app](https://www.hestiabim.com/app) in a modern Chromium-based or Firefox desktop browser with hardware GPU acceleration (WebGPU or WebGL2).

**Desktop application (Windows, Linux, experimental macOS):**
- **Windows:** download and run the NSIS installer (`.exe`) from the [latest release](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) (64-bit Windows with WebView2 and GPU drivers).
- **Linux:** download `.AppImage`, `.deb` or `.rpm` from the [latest release](https://github.com/engdennylsonsantos-cloud/Hestia/releases/latest) (GTK3 / WebKitGTK). See [docs/desktop.md](docs/desktop.md) for system package details.
- **macOS (experimental):** `.dmg` packages target macOS 12.0+, are not yet tested on physical hardware and are not signed; see [docs/desktop.md](docs/desktop.md) and report issues at [Issues](https://github.com/engdennylsonsantos-cloud/Hestia/issues/new?template=macos.yml).

## Support the project

Hestia is free and open source. **Sponsorships** directly support bug fixes, rendering and exchange improvements, documentation and community support.

[![Sponsor on GitHub Sponsors](https://img.shields.io/badge/%E2%99%A5%20Sponsor%20on%20GitHub%20Sponsors-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/engdennylsonsantos-cloud)
[![Buy me a coffee](https://img.shields.io/badge/%E2%98%95%20Buy%20me%20a%20coffee-Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/dennylsonsantos)

<img width="220" alt="QR code to buy me a coffee" src="https://github.com/user-attachments/assets/001bee9f-dbd4-472b-8849-ad95a181f22f" />

## Get involved

You do not need to write code to help improve Hestia:

- **Test on real projects** and share feedback or bug reports in [Issues](https://github.com/engdennylsonsantos-cloud/Hestia/issues/new/choose).
- **Suggest workflows** and missing residential modeling tools.
- **Share Hestia** with colleagues and star the repository.
- **Contribute code:** read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

---

## Plugins

Hestia supports **`.hestiapkg` plugins** to add custom commands, checks, schedules, importers/exporters, families, materials and tools. Plugins run in three modes: declarative (JSON), isolated script (Web Worker without network access), or external process (such as the native offline renderer). Every permission is explicitly granted by the user under **Plugins › Manage plugins** (`Alt+Shift+P`).

- Starter generator: `npm run suplementos:novo -- com.example.myplugin`
- Package builder: `npm run suplementos:empacotar`
- Author guide & API reference: [docs/plugins/09-guia-do-autor.md](docs/plugins/09-guia-do-autor.md) · [docs/plugins/10-referencia-da-api.md](docs/plugins/10-referencia-da-api.md) · `plugins-exemplo/`

## Technical documentation

Technical documentation files inside `docs/` are written primarily in Portuguese:

| File | Contents |
|---|---|
| [docs/plugins/](docs/plugins/README.md) | Plugin specification, author guide and API reference |
| [docs/01-ARQUITETURA.md](docs/01-ARQUITETURA.md) | Layers, GPU/CPU split, Rust/WASM kernel, data model, commands and code rules |
| [docs/02-MODELO-BIM.md](docs/02-MODELO-BIM.md) | Element semantics: types, layers, walls, floors, slabs, roofs, openings, stairs |
| [docs/03-INTERFACE.md](docs/03-INTERFACE.md) | Workspace layout, project tree, property panel, 2D/3D views and tools |
| [docs/04-ROTEIRO.md](docs/04-ROTEIRO.md) | Milestones, completion criteria and scope boundaries |
| [docs/paridade/](docs/paridade/paredes.md) | Element parity checklists and quality gates |
| [docs/06-PROPRIEDADES-E-DIALOGOS.md](docs/06-PROPRIEDADES-E-DIALOGOS.md) | Configuration scopes, options bar, property palette, type dialog and materials |
| [docs/07-STATUS-V1.md](docs/07-STATUS-V1.md) | Current implementation status and test script |
| [docs/desktop.md](docs/desktop.md) | Desktop packaging formats and platform notes |

### Architectural principles

1. The model stores only user intent; resolved geometry is derived and cached.
2. Every mutation is a reversible command with undo and redo.
3. 2D and 3D views project the exact same underlying model.
4. Type and instance: editing a type updates all of its instances.
5. Layers, joins and schedules share a single data structure.
6. Headless kernel: runs in Node and automated tests with no browser required.

## Run from source

Requires Node.js, npm and a Rust/WASM toolchain to rebuild the geometry kernel:

```bash
npm install
npm run dev
npm run check
```

## License and contributions

GNU AGPL v3 or later — see [LICENSE](LICENSE). Hestia is free for any use, including professional work, and the projects you create are yours. The plugin SDK and examples are MIT, so you choose the license of your own plugins. Contribution guidelines, licensing notes and third-party attributions are in [CONTRIBUTING.md](CONTRIBUTING.md), [LICENSING.md](LICENSING.md) and [NOTICE](NOTICE).

Pull requests target `main`; run `npm run check` before submitting. Security disclosures must follow the private channel in [SECURITY.md](SECURITY.md), and community participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
