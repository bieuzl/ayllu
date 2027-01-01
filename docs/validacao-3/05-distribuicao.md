# RC5 · Distribuição do Ayllu 3.0.0

**Candidata de validação.** O aplicativo instalado no Mac foi preservado. A versão pública consultada é a [2.4.0](https://github.com/bieuzl/ayllu/releases/tag/v2.4.0).

## Identificação

- O [código empacotado](https://github.com/bieuzl/ayllu/commit/d34cf6da57a3592df40806ff6a27fad3654ad554) está na branch de validação autorizada. A revisão da main na conferência era 15a9b79.
- O [empacotamento nativo](https://github.com/bieuzl/ayllu/actions/runs/52869017666) recebeu o campo de tag vazio. O fluxo verifica se a versão do pacote coincide com as duas declarações do lockfile.
- O fluxo gera dois formatos para macOS Apple Silicon e dois para Windows x64. A suíte Linux valida o código. Esta rodada não gera instalador Linux.

## Critério de distribuição

A validação de integridade compara cada arquivo baixado com o manifesto de SHA-256 do mesmo fluxo. Esse controle detecta divergência entre cópias. A identificação pública do editor exige assinatura própria. No Mac não há identidade Developer ID Application disponível para esta operação. Não foi realizada notarização. Os executáveis Windows foram gerados sem certificado de distribuição. Não desative proteções do sistema para instalar uma candidata de teste.

A autorização para a branch de testes não incluiu publicar uma versão estável. Nenhuma tag de lançamento, substituição do aplicativo instalado ou alteração da main faz parte deste ensaio.

## macOS arm64

- A verificação da imagem de disco com hdiutil passou. Os dois aplicativos extraídos do ZIP e montados a partir do DMG passaram em `codesign --verify --deep --strict`. O binário declara assinatura ad hoc e nenhum identificador de equipe.
- Os dois app.asar coincidiram byte por byte. A versão interna era 3.0.0. Das 2.180 entradas do arquivo, conferi 176 arquivos de código e interface contra o diretório de trabalho. Todos coincidiram. A procura por nomes de bancos, chaves do cofre, .env, .git e estatísticas do Prune não encontrou esses itens. Isso não equivale a uma revisão de todos os arquivos por conteúdo.
- O teste de concorrência passou no ZIP em 33,3 s e no DMG em 22,1 s. Cada formato abriu três perfis vazios nas portas 4760, 4761 e 4762. Todos responderam a HTTP, encerraram com sucesso e passaram na verificação dos bancos.
- O aplicativo do ZIP aceitou um convite real em dois perfis, clonou o exemplo público pelo GitHub, mostrou a revisão 7fd1a60b01 no shell e o encerrou pela interface em 20,2 s no total. A verificação adicional do terminal é uma extensão local do teste após a compilação. Não alterou o executável.
- A primeira abertura e o retorno no mesmo perfil passaram em 5,2 s no total, incluindo interrupção da animação e redução de movimento. Apenas esse teste de animação usou a opção de chaveiro de teste do Chromium. As verificações do cofre real estão descritas em [recuperação](01-recuperacao.md).

## Windows x64

O [registro do executor Windows](https://github.com/bieuzl/ayllu/actions/runs/52869017666/job/163669533517) confirmou a abertura do executável descompactado, a instalação silenciosa via NSIS em diretório temporário e a execução do portátil. O teste usou um diretório de dados novo para cada variante. Cada processo teve de criar o banco ayllu.db e encerrar com código zero em até 90 segundos. Isso verifica instalação e partida. A navegação visual completa foi automatizada no Mac. A comunicação com o console nativo do Windows foi verificada na [matriz de regressão](04-plataformas.md).

O [registro de publicação](https://github.com/bieuzl/ayllu/actions/runs/52869017666/job/163672756677) confirma a geração e o envio do manifesto de integridade como artefato. A etapa Publish GitHub Release foi ignorada.

## Verificação local dos quatro arquivos

A conferência por `shasum -a 256 -c SHA256SUMS.txt` retornou OK para os quatro arquivos da pasta d34cf6d. Ambos os arquivos PE do Windows tiveram tamanho zero na tabela de certificados. Não há assinatura Authenticode embutida nesses dois instaladores.

```text
1f1cc0e66d119d65b919d100049f655042d30437b5c2a306fba52545eb3175d9  Ayllu-3.0.0-mac-arm64.dmg
eca1f49152fd09421ade108231f6a6644a294d3049444deb26c4f31239bda26d  Ayllu-3.0.0-mac-arm64.zip
aac24a9b85ca77f69c1bf5392d506b5954f51daa4c7bc4d43fbb73ca1b6208dd  Ayllu-3.0.0-win-x64-portable.exe
692720607872f9854c0c3879dd23cbce13ee29aabed41579524b72cddf529e64  Ayllu-Setup-3.0.0-win-x64.exe
```
