<div align="center">

<img src="../web/public/keep@2x.png" width="80" height="80" alt="Logo do OpenKeep">

# OpenKeep para Android

**Um app nativo de notas para o seu próprio servidor OpenKeep, feito para ter a aparência, o movimento e o jeito do Google Keep.**

[![Baixar APK](https://img.shields.io/badge/Baixar-APK-3DDC84?logo=android&logoColor=white)](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk)
[![Última versão](https://img.shields.io/github/v/release/DanielFreitasDev/openkeep?sort=semver&label=vers%C3%A3o)](https://github.com/DanielFreitasDev/openkeep/releases/latest)
[![Android 8.0+](https://img.shields.io/badge/Android-8.0%2B-3DDC84?logo=android&logoColor=white)](#instalação)
[![Kotlin](https://img.shields.io/badge/Kotlin-2.2-7F52FF?logo=kotlin&logoColor=white)](https://kotlinlang.org)
[![Jetpack Compose](https://img.shields.io/badge/Jetpack%20Compose-Material%203-4285F4?logo=jetpackcompose&logoColor=white)](https://developer.android.com/compose)
[![Licença: MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)](../../LICENSE)

[English](README.md) · **Português (Brasil)**

[Instalação](#instalação) · [Recursos](#recursos) · [Compilar o código](#compilar-o-código) · [Documentação](#documentação) · [Página do OpenKeep](../../README.pt-BR.md)

</div>

<p align="center">
  <img src="../../docs/images/android-grid.webp" width="24%" alt="Quadro de notas com notas coloridas fixadas">
  <img src="../../docs/images/android-create.webp" width="24%" alt="Menu de criação aberto com Imagem, Desenho, Áudio, Lista e Texto">
  <img src="../../docs/images/android-list.webp" width="24%" alt="Lista de compras Saturday market aberta no editor">
  <img src="../../docs/images/android-dark.webp" width="24%" alt="Quadro de notas no tema escuro">
</p>

O OpenKeep para Android é o cliente móvel do [OpenKeep](../../README.pt-BR.md), o app de notas que você hospeda. Ele entra na mesma conta do app web, guarda uma cópia completa das notas no celular e sincroniza cada alteração nos dois sentidos. A interface segue o Google Keep 5.26 para Android tela por tela: layout, cores, ícones, tipografia e movimento são medidos contra o original, quadro a quadro.

> [!NOTE]
> O OpenKeep é um projeto independente de código aberto. O Google não patrocina, endossa nem opera o projeto. Google Keep é uma marca registrada da Google LLC.

## Recursos

| | |
|---|---|
| **Notas como no Keep** | Notas de texto com formatação, listas com itens que você arrasta para reordenar, imagens, desenhos e gravações de áudio. Fixar, cor, ilustração de fundo, marcadores, arquivo e lixeira. |
| **Busca que entende suas notas** | Filtre por tipo, marcador, cor e pelas pessoas com quem você compartilha. A seção *Coisas* agrupa notas sobre livros, comida, filmes, lugares e mais, como o Keep faz. |
| **Lembretes** | Horários rápidos como *Mais tarde hoje* e *Amanhã de manhã*, seletor de data e hora e lembretes que se repetem, entregues mesmo com o app fechado. |
| **Funciona offline** | Todas as notas ficam no celular. Edite sem conexão: as alterações entram numa fila ordenada e sincronizam quando a rede volta, com atualizações ao vivo enquanto o app está aberto. |
| **Compartilhamento** | Adicione colaboradores por e-mail quando o servidor permite, com uma opção do OpenKeep para acesso somente leitura. |
| **Seu servidor, suas contas** | Entre com e-mail e senha, com um provedor de identidade ou com uma chave de acesso no navegador, com verificação em duas etapas. Use várias contas e servidores no mesmo aparelho. |
| **Na tela inicial** | Um widget redimensionável mostra uma coleção ou uma única nota. Os atalhos do ícone criam uma nota de texto, uma lista, uma gravação ou uma foto. |
| **Claro e escuro** | Segue o tema e as cores do papel de parede do sistema, ou escolha o tema no próprio app. |

<p align="center">
  <img src="../../docs/images/android-editor.webp" width="24%" alt="Nota Blue hour aberta no editor">
  <img src="../../docs/images/android-search.webp" width="24%" alt="Busca com tipos, marcadores, coisas e cores">
  <img src="../../docs/images/android-drawer.webp" width="24%" alt="Menu lateral com marcadores, arquivo e lixeira">
</p>

### Fiel ao Keep, com medição

Cada tela é comparada com o Keep no mesmo emulador, com as mesmas notas, pixel a pixel. O movimento é gravado a um décimo da velocidade e igualado curva a curva. Onde o OpenKeep precisa ser diferente, a diferença é intencional e documentada:

- **Login** pede o endereço do seu servidor, porque o OpenKeep roda na sua própria instância.
- **Marca**: nome, logo e ilustrações de fundo são do OpenKeep.
- **Fonte**: Google Sans Text e Google Sans, entregues pelo provedor de fontes do Google Play do mesmo jeito que o Keep as recebe. Sem o Google Play, o app usa a Google Sans de código aberto. A Product Sans, que o Keep usa só nos títulos de seção, não é disponibilizada para outros apps.
- **Serviços do Google** como o Gemini dão lugar ao que o seu servidor oferece, como resumos por IA do provedor configurado pelo dono da instância. Esses extras aparecem depois das opções do próprio Keep.

O [relatório de paridade](docs/parity/V3-REPORT.md) lista cada tela com a diferença medida, e a [matriz de paridade](docs/parity/MATRIX.md) acompanha cada recurso. Os dois documentos estão em inglês.

## Instalação

Você precisa de um servidor OpenKeep acessível por HTTPS. Para rodar o seu, siga o [início rápido](../../README.pt-BR.md) e crie uma conta na web primeiro.

1. No **Android 8.0 ou mais recente**, baixe o [`OpenKeep-Android.apk`](https://github.com/DanielFreitasDev/openkeep/releases/latest/download/OpenKeep-Android.apk) da [versão mais recente](https://github.com/DanielFreitasDev/openkeep/releases/latest).
2. Abra o arquivo. Se o Android pedir, permita instalações pelo navegador ou gerenciador de arquivos e depois desligue essa permissão.
3. Digite o endereço que você usa para abrir o OpenKeep no navegador, como `keep.exemplo.com`, e faça login.

Para atualizar, instale o APK novo por cima do atual. Suas notas e sua sessão continuam no lugar. Se o Android recusar a assinatura, pare e confira a origem do arquivo.

<details>
<summary><b>Conferir o download em um computador</b></summary>

Cada versão publica um arquivo SHA-256 ao lado do APK. Confira o hash e o certificado de assinatura, com o GNU Coreutils e o Android SDK Build Tools:

```sh
sha256sum --check OpenKeep-Android.apk.sha256
apksigner verify --verbose --print-certs OpenKeep-Android.apk
```

A impressão digital SHA-256 do certificado precisa ser igual à de [`release-cert.sha256`](scripts/release-cert.sha256).

</details>

### Privacidade e segurança

- O app fala só com o servidor que você informa. HTTP sem criptografia fica restrito ao próprio aparelho, para desenvolvimento local.
- Senhas nunca são guardadas. O token de sessão é cifrado com AES-GCM, com uma chave guardada no Android Keystore.
- Notas e anexos ficam no armazenamento privado do app, separados por servidor e conta.

## Compilar o código

Requisitos: **JDK 21**, **Android SDK Platform 37.1** e **Build Tools 37.0.0**. O Gradle wrapper fixa o Gradle 9.9.4 pelo SHA-256. O build usa o Android Gradle Plugin 9.5 com o Kotlin embutido, o Jetpack Compose do BOM 2026.12 e o Material 3 1.5. O alvo é o Android 16 (API 36), e o app roda a partir do Android 8.0 (API 26).

```sh
cd apps/android
./gradlew lintDebug testDebugUnitTest assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

O build de depuração instala como `dev.openkeep.android.debug` e convive com o build de produção (`dev.openkeep.android`) e com o próprio Keep. Para testar com um servidor local, encaminhe a porta e faça login em `http://127.0.0.1:18760`:

```sh
adb reverse tcp:18760 tcp:18760
```

Builds assinados, o AAB e os passos de recuperação estão em [operações de release](docs/RELEASE.md). O [guia de testes](docs/TESTING.md) explica os testes unitários, a bateria instrumentada contra um servidor descartável e o laboratório de comparação visual. Os dois documentos estão em inglês.

## Documentação

A documentação técnica está em inglês.

| Assunto | Leia |
|---|---|
| Como o app é construído | [Arquitetura](docs/ARCHITECTURE.md) · [Contrato da API](docs/API.md) |
| Armazenamento offline e recuperação | [Guia offline](docs/OFFLINE.md) |
| Fidelidade ao Keep | [Relatório de paridade](docs/parity/V3-REPORT.md) · [Matriz](docs/parity/MATRIX.md) · [Ícones](docs/parity/ICONS.md) · [Fontes](docs/parity/FONTS.md) |
| Testes e versões | [Testes](docs/TESTING.md) · [Operações de release](docs/RELEASE.md) |
| Próximos passos | [Roadmap](docs/ROADMAP.md) · [Registro de progresso](docs/PROGRESS.md) |

## Como contribuir

Issues e pull requests são bem-vindos. Leia antes o [guia de contribuição](../../CONTRIBUTING.md). Uma mudança na interface deve vir com uma comparação lado a lado com o Keep no mesmo emulador, como descreve o [guia de paridade](docs/PARITY.md).

## Licença

[MIT](../../LICENSE), como o resto do OpenKeep.
