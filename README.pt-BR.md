<div align="center">

<img src="apps/web/public/favicon.svg" width="88" height="88" alt="Logo do OpenKeep">

# OpenKeep

**A experiência do Google Keep — auto-hospedada e de código aberto.**

Notas, listas, marcadores, lembretes, desenhos e compartilhamento em tempo real, no seu próprio servidor e no seu próprio PostgreSQL.

[![CI](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml/badge.svg)](https://github.com/DanielFreitasDev/openkeep/actions/workflows/ci.yml)
[![Última versão](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver&label=vers%C3%A3o)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Imagem Docker](https://img.shields.io/badge/ghcr.io-openkeep-2496ED?logo=docker&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/pkgs/container/openkeep)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](LICENSE)
[![PRs são bem-vindos](https://img.shields.io/badge/PRs-bem--vindos-brightgreen)](CONTRIBUTING.md)

[English](README.md) · **Português (Brasil)**

[Começo rápido](#-começo-rápido) · [Funcionalidades](#-funcionalidades) · [Assistentes de IA](#-assistentes-de-ia-mcp) · [Documentação](#-documentação) · [Como contribuir](#-como-contribuir)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img alt="O quadro do OpenKeep: notas fixadas e outras notas em grade, com cores, marcadores, listas e imagens" src="docs/images/board-light.png">
</picture>

> [!NOTE]
> O OpenKeep é um projeto independente de código aberto. Ele **não é afiliado, endossado nem patrocinado pelo Google**. "Google Keep" é marca registrada da Google LLC. Toda a arte da interface neste repositório é original.

> [!TIP]
> Este arquivo é uma tradução. A versão de referência é o [README em inglês](README.md), e toda a documentação do projeto está em inglês. A interface do app vem em inglês, em português do Brasil e em espanhol.

## ✨ Por que o OpenKeep

O Google Keep é querido pela rapidez e pela simplicidade, mas não tem um gêmeo auto-hospedado à altura. O OpenKeep reproduz o **app web** do Keep da forma mais fiel possível (a grade em mosaico, as seções de fixadas e outras, listas com recuo, as 12 cores de nota com paletas próprias no tema escuro, marcadores, arquivo, lixeira de 7 dias, atalhos de teclado, avisos com "Desfazer"), com código original e arquitetura moderna.

Quando o Google remove um recurso, o OpenKeep mantém o comportamento clássico: lembretes nativos com recorrência e notificações push continuam aqui. E onde o Keep para, o OpenKeep vai um pouco além, com compartilhamento só para leitura, links públicos, Markdown, anexos de qualquer arquivo, webhooks e suporte de primeira classe a assistentes de IA.

## 🎬 Veja funcionando

<table>
  <tr>
    <td width="50%"><img src="docs/images/demo-compose.gif" alt="Criando uma lista pelo campo de nova nota e marcando um item no cartão"></td>
    <td width="50%"><img src="docs/images/demo-search.gif" alt="Abrindo a busca com os filtros, buscando uma palavra e depois filtrando por listas"></td>
  </tr>
  <tr>
    <td align="center"><b>Anote em segundos</b><br>Notas e listas são salvas enquanto você digita.</td>
    <td align="center"><b>Encontre tudo</b><br>Busca instantânea em todo o texto, com filtros e operadores.</td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/demo-organize.gif" width="80%" alt="Mudando a cor de uma nota, fixando-a e ativando o tema escuro">
  <br>
  <b>Organize do seu jeito</b>: cores, notas fixadas, marcadores e um tema escuro que acompanha o sistema.
</p>

### 📱 Feito também para o celular

Instale como app (PWA). Em janelas estreitas, ele mantém o layout web do próprio Keep; ative os extras do OpenKeep para ter um layout de celular próprio: busca em formato de pílula, botão flutuante, editor em tela cheia e painéis que sobem da parte de baixo.

<p align="center">
  <img src="docs/images/phones.png" width="900" alt="O OpenKeep no celular: o quadro, uma lista aberta no editor e o tema escuro">
</p>

## 🚀 Funcionalidades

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
    AI["Assistentes de IA<br/>clientes MCP"]
  end
  subgraph Server["Servidor Fastify 5, uma única origem"]
    API["API REST + WebSocket"]
    MCP["Endpoint MCP<br/>/api/mcp"]
    Jobs["Jobs do pg-boss<br/>lembretes, importações, lixeira"]
  end
  SPA -->|HTTPS e WebSocket| API
  AI -->|Streamable HTTP, OAuth 2.1| MCP
  MCP -->|mesma camada REST| API
  API --> DB[("PostgreSQL 18<br/>busca em texto")]
  Jobs --> DB
  API --> Files[("Armazenamento de anexos")]
```

Um monorepo pnpm + Turborepo em TypeScript estrito:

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

Na fila: transcrição opcional de áudio, OCR ("Grab image text"), classificação automática, um assistente de listas opcional com IA, mosaico nativo em CSS quando os navegadores suportarem, e edição offline completa (local-first). O backlog vivo está em [`docs/ROADMAP.md`](docs/ROADMAP.md).

## 🤝 Como contribuir

Contribuições são bem-vindas! Comece pelo [`CONTRIBUTING.md`](CONTRIBUTING.md) e siga o [Código de Conduta](CODE_OF_CONDUCT.md). Achou uma falha de segurança? Reporte em privado, como explica o [`SECURITY.md`](SECURITY.md). Issues, pull requests e mensagens de commit são em inglês.

Agentes de IA que programam têm a própria porta de entrada: o [`AGENTS.md`](AGENTS.md) reúne as regras do projeto, e o [`LEARNING.md`](LEARNING.md) junta as armadilhas encontradas em trabalhos anteriores.

## 📄 Licença

[MIT](LICENSE) © 2026 contribuidores do OpenKeep.
