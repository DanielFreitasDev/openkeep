<div align="center">

<img src="apps/web/public/keep@2x.png" width="80" height="80" alt="Logo do OpenKeep">

# OpenKeep

**Suas notas no navegador e no Android, no servidor que você escolheu.**

Entre com a mesma conta do OpenKeep nos dois dispositivos. Faça a lista de compras na Web e abra a lista no app Android nativo. A instância que você hospeda guarda as notas, os anexos e as contas. Os dois clientes guardam uma cópia local para editar sem internet e sincronizam ao reconectar. [Recuperação no Android](apps/android/docs/OFFLINE.md) · [Uso offline na Web](docs/FEATURES.md#offline-divergence--keep-web-has-no-offline-mode)

[**Baixar APK para Android**](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk) · [Instalação](#android) · [Histórico de versões](https://github.com/DanielFreitasDev/openkeep/releases)

[![CI](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml/badge.svg)](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml)
[![Última versão](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver&label=vers%C3%A3o)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Imagem Docker](https://img.shields.io/badge/ghcr.io-openkeep-2496ED?logo=docker&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/pkgs/container/openkeep)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)
[![PRs são bem-vindos](https://img.shields.io/badge/PRs-bem--vindos-brightgreen)](CONTRIBUTING.md)

[English](README.md) · **Português (Brasil)**

[Começo rápido](#-começo-rápido) · [Funcionalidades](#-funcionalidades) · [Assistentes de IA](#-assistentes-de-ia-mcp) · [Documentação](#-documentação) · [Como contribuir](#-como-contribuir)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/openkeep-dark.webp">
  <img src="docs/images/openkeep.webp" alt="A lista Saturday market fixada ao lado de Blue hour na Web e no Android">
</picture>

> [!NOTE]
> O OpenKeep é um projeto de código aberto independente, sem afiliação, patrocínio ou endosso do Google. Google Keep é marca registrada da Google LLC.

## Android

O link de download estável ficará disponível com a primeira versão conjunta para Web e Android.

**Já tem uma conta?** Use o endereço HTTPS que abre o OpenKeep no navegador, por exemplo `https://keep.example.com`. **Vai hospedar seu próprio servidor?** Siga o [começo rápido](#-começo-rápido), configure o HTTPS e crie sua conta na Web antes de conectar o celular.

1. Em um aparelho com **Android 8.0 ou superior**, baixe o APK e o [arquivo SHA-256](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk.sha256) da mesma [versão estável](https://github.com/DanielFreitasDev/openkeep/releases/latest). Confirme a integridade antes de instalar.
2. Abra o APK. Se o Android pedir, permita a instalação por esse navegador ou gerenciador de arquivos. Após instalar, retire a permissão.
3. Informe a URL da instância, sem `/api`. Entre com e-mail e senha do OpenKeep. Mantenha a conexão até ver as notas. Para confirmar a sincronização, crie uma nota de teste no navegador e confira no celular.
4. Para atualizar, instale o APK mais recente sobre o anterior. Mantenha o aplicativo instalado e confira na Web se as edições pendentes chegaram ao servidor. Se o Android rejeitar a assinatura, pare e verifique a origem do arquivo.

<details>
<summary>Como verificar o APK no computador</summary>

Na pasta dos dois arquivos, rode os comandos abaixo com GNU Coreutils e o Android SDK Build Tools. Confira o resultado do SHA-256 e compare a impressão digital SHA-256 do certificado com a [referência de distribuição](apps/android/scripts/release-cert.sha256) ou com a de uma versão de confiança.

```sh
sha256sum --check OpenKeep-Android.apk.sha256
apksigner verify --verbose --print-certs OpenKeep-Android.apk
```

</details>

[Compilação e limites do Android](apps/android/README.md) · [Matriz de paridade do Android](apps/android/docs/parity/MATRIX.md)

## Do navegador ao celular

A lista **Saturday market** aparece nos dois dispositivos. Ao marcar **Lemons** na Web, o celular recebe a alteração. O GIF alterna entre o antes e o depois.

![A lista de compras antes e depois de marcar Lemons no navegador e sincronizar com o celular](docs/images/sync.gif)

<p align="center">
  <img src="docs/images/android-grid.webp" width="23%" alt="Notas em grade no Android">
  <img src="docs/images/android-editor.webp" width="23%" alt="Nota Blue hour no editor Android">
  <img src="docs/images/android-list.webp" width="23%" alt="Lista Saturday market no Android">
  <img src="docs/images/android-dark.webp" width="23%" alt="Quadro escuro no Android">
</p>

### Na Web

![Quadro de notas, editor de texto, lista de compras e tema escuro no navegador](docs/images/tour.gif)

[Grade](docs/images/web-grid.webp) · [Editor](docs/images/web-editor.webp) · [Lista](docs/images/web-list.webp) · [Tema escuro](docs/images/web-dark.webp) · [Como gerar as imagens](docs/images/README.md)

## 🚀 Funcionalidades

O catálogo abaixo cobre o app Web e o servidor. A [matriz do Android](apps/android/docs/parity/MATRIX.md) detalha a cobertura no celular.

<table>
<tr>
<td valign="top" width="50%">

**📝 Notas e listas**
- Texto formatado (títulos, negrito, itálico, sublinhado), tabelas simples e Markdown enquanto você digita
- Listas com recuo, reordenação por arrastar e a seção recolhível de itens concluídos
- Salvamento automático, histórico de versões com download em `.md`, desfazer e refazer no editor

**🗂 Organização**
- Fixar, arquivar e lixeira de 7 dias; ordem manual por arrastar, em grade ou em lista
- 12 cores e 9 ilustrações de fundo originais, nos temas claro e escuro
- Marcadores com submarcadores, cores e emoji, além de marcação rápida com `#`
- Modelos de nota e notas protegidas por PIN

**⏰ Lembretes**
- Atalhos de manhã, tarde e noite, qualquer data e hora, e recorrência
- Notificações push e um feed iCalendar

</td>
<td valign="top" width="50%">

**🤝 Compartilhamento**
- Colaboradores que **podem editar** ou **podem ver**, sincronizados em cerca de um segundo
- Sua própria fixação, cor, marcadores e lembretes em cada nota compartilhada
- Links públicos só para leitura, que podem expirar

**🖼 Mídia**
- Imagens, gravação de áudio no navegador e qualquer arquivo (PDF, documentos, compactados)
- Desenhos com canetas, zoom e seleção por laço, inclusive sobre uma foto
- Prévias de links

**🔍 Busca e agilidade**
- Busca em todo o texto, sem diferenciar acentos (inglês e português), com filtros e operadores como `label:`, `color:` e `has:`
- Interface em inglês, português do Brasil e espanhol, escolhida pelo idioma do navegador; para incluir outro idioma basta uma pasta de arquivos JSON (veja [CONTRIBUTING](CONTRIBUTING.md#translations), em inglês)
- Seleção múltipla com ações em lote e o mapa completo de atalhos do Keep (tecle `?`)

**🔌 Integrações**
- Um servidor MCP para assistentes de IA e webhooks de saída assinados
- Uma extensão de navegador que salva como nota a página ou o trecho que você está lendo
- Criar uma nota por e-mail por meio de um endereço secreto, quando o operador liga o receptor
- Importação do Google Takeout e de Markdown; exportação em JSON

</td>
</tr>
</table>

O catálogo completo está em [`docs/FEATURES.md`](docs/FEATURES.md), e o [`docs/PARITY.md`](docs/PARITY.md) compara o OpenKeep com o Google Keep, item a item (ambos em inglês).

## 🏁 Começo rápido

### Auto-hospedar com Docker

Cada versão publica uma imagem para várias arquiteturas (`linux/amd64`, `linux/arm64`) e um `compose.yml` pronto para uso:

```sh
mkdir openkeep && cd openkeep
curl -LO https://github.com/DanielFreitasDev/openkeep/releases/latest/download/compose.yml
cat > .env <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -hex 32)
APP_URL=https://keep.example.com
ENV
docker compose --env-file .env up -d
```

O app escuta em `127.0.0.1:3000`; coloque na frente o seu proxy reverso com TLS (Caddy, Traefik, nginx). Para atualizar, baixe o `compose.yml` mais novo e rode `docker compose up -d` de novo: as migrations rodam na inicialização. O [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) cobre recursos opcionais, backups e segurança, e o [`deploy/README.md`](deploy/README.md) mostra uma instalação nativa, sem Docker.

### Rodar localmente

Pré-requisitos: [mise](https://mise.jdx.dev) (Node 24 e pnpm 11) e Docker.

```sh
git clone https://github.com/DanielFreitasDev/openkeep.git && cd openkeep
mise install && pnpm install
cp .env.example .env   # depois defina BETTER_AUTH_SECRET: openssl rand -base64 33
pnpm dev               # Postgres, a API na porta 3000 e o app web na 5173
```

Abra http://localhost:5173 ou, antes, rode `pnpm db:seed` para ter uma conta de demonstração (`demo@openkeep.local` / `demo-password`).

## 🤖 Assistentes de IA (MCP)

O OpenKeep traz um servidor [Model Context Protocol](https://modelcontextprotocol.io) completo em `/api/mcp`, para que assistentes de IA façam tudo o que a interface faz. Apps hospedados, como claude.ai e ChatGPT, se conectam com OAuth 2.1: aponte o conector para a sua instância e faça login. Clientes locais usam um token de acesso pessoal:

```sh
claude mcp add --transport http openkeep https://keep.example.com/api/mcp \
  --header "Authorization: Bearer okp_…"
```

O que o assistente muda aparece ao vivo nas suas abas abertas. A configuração de cada cliente está em [`docs/MCP.md`](docs/MCP.md).

## 🧷 Extensão de navegador

Salve a página que você está lendo, ou o texto que selecionou, na sua própria instância pelo botão da barra de ferramentas, pelo menu de clique direito ou por um atalho de teclado — o equivalente da extensão do Google Keep para o Chrome. Ela fala com a sua instância usando um token de acesso pessoal, pede ao navegador acesso a esse único endereço e não envia telemetria. Gere com `pnpm --filter @openkeep/extension build` e carregue `apps/extension/dist/chromium` como extensão descompactada; a configuração, as permissões e a solução de problemas estão em [`docs/EXTENSION.md`](docs/EXTENSION.md) (em inglês).

## 🏗 Arquitetura

```mermaid
flowchart LR
  subgraph Clientes
    SPA["App web<br/>PWA em React 19"]
    Android["Android<br/>Kotlin"]
    AI["Assistentes de IA<br/>clientes MCP"]
  end
  subgraph Server["Servidor Fastify 5, uma única origem"]
    API["API REST + WebSocket"]
    MCP["Endpoint MCP<br/>/api/mcp"]
    Jobs["Jobs do pg-boss<br/>lembretes, importações, lixeira"]
  end
  SPA -->|HTTPS e WebSocket| API
  Android -->|HTTPS| API
  AI -->|Streamable HTTP, OAuth 2.1| MCP
  MCP -->|mesma camada REST| API
  API --> DB[("PostgreSQL 18<br/>busca em texto")]
  Jobs --> DB
  API --> Files[("Armazenamento de anexos")]
```

O projeto Gradle do Android compartilha este repositório com os pacotes TypeScript gerenciados pelo pnpm e pelo Turborepo.

- [`apps/android`](apps/android/README.md) — Kotlin, Jetpack Compose, Gradle
- `apps/web` — React 19, Vite, TanStack Router e Query, Zustand, Tailwind 4, TipTap
- `apps/server` — Fastify 5, Drizzle ORM, Better Auth, pg-boss
- `packages/mcp` e `packages/shared`, além da suíte `e2e` em Playwright

O [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) explica como ele é construído, e o [`docs/DECISIONS.md`](docs/DECISIONS.md) explica o porquê.

## 📚 Documentação

A documentação do projeto está em inglês.

| Documento | Conteúdo |
| --- | --- |
| [Features](docs/FEATURES.md) | O catálogo completo de funcionalidades |
| [Keep parity](docs/PARITY.md) | Comparação item a item com o Google Keep |
| [Deployment](docs/DEPLOYMENT.md) | Docker Compose, proxy reverso, backups, segurança |
| [Native deployment](deploy/README.md) | systemd atrás de um Cloudflare Tunnel numa VPS |
| [MCP](docs/MCP.md) | Como conectar assistentes de IA |
| [Browser extension](docs/EXTENSION.md) | Como gerar, instalar e usar a extensão que salva páginas e trechos |
| [Architecture](docs/ARCHITECTURE.md) e [Decisions](docs/DECISIONS.md) | Como é construído, e por quê |
| [Roadmap](docs/ROADMAP.md) | O que vem a seguir |
| [Referência da API](docs/openapi.json) | A especificação OpenAPI (Swagger UI em `/api/docs` no desenvolvimento) |
| [Guias de engenharia](docs/guides/README.md) | As práticas que contribuidores e agentes de IA seguem |

## 🗺 Próximos passos

Acompanhe o [roteiro da Web](docs/ROADMAP.md) e o [progresso do Android](apps/android/docs/PROGRESS.md).

## 🤝 Como contribuir

Contribuições são bem-vindas! Comece pelo [`CONTRIBUTING.md`](CONTRIBUTING.md) e siga o [Código de Conduta](CODE_OF_CONDUCT.md). Achou uma falha de segurança? Reporte em privado, como explica o [`SECURITY.md`](SECURITY.md). Issues, pull requests e mensagens de commit são em inglês.

Agentes de IA que programam têm a própria porta de entrada: o [`AGENTS.md`](AGENTS.md) reúne as regras do projeto, e o [`LEARNING.md`](LEARNING.md) junta as armadilhas encontradas em trabalhos anteriores.

## 📄 Licença

[MIT](LICENSE) © 2026 contribuidores do OpenKeep.
