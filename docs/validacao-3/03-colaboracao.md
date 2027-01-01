# RC3 · Convites, GitHub e retomada

**30/12/2026 · Aprovado no cenário local e entre Mac e Windows em redes distintas.**

- Dois perfis do Electron no mesmo Mac aceitaram o convite de Internet com rede local permitida, usando descoberta pública HyperDHT. Confirmei a clonagem do repositório público e a origem Git. O link não continha o identificador do repositório.
- Um convite local para o repositório privado autorizado recusou o acesso anônimo. A sessão autenticada do GitHub CLI clonou a cópia temporária. A verificação não encontrou credenciais no arquivo de configuração do clone. A cópia foi removida sem executar o projeto, publicar mudanças ou abrir um terminal. Os testes automatizaram a escolha da pasta.
- A sala direta com o cofre real do macOS sobreviveu ao encerramento e reinício do anfitrião e do visitante. A troca de observador para colaborador habilitou a publicação. A volta ao papel de observador a desabilitou. A remoção encerrou o acesso.
- A interface explica quando escolher Rede local ou autorizar a conexão pelo mesmo Wi-Fi. A opção de compartilhar endereço local continua desmarcada por padrão. A troca das opções foi conferida no Electron.
- Os dois testes finais de interface passaram. Outros 47 casos de regressão passaram, incluindo cenários controlados de reserva, inspeção, revogação e delegação.

A conexão anterior sem LAN entre dois perfis neste mesmo Mac falhou. O teste com LAN não comprova travessia de roteadores diferentes. Faltam uma conta GitHub independente e o login interativo por dispositivo. Um convite do Ayllu continua sem conceder acesso independente no GitHub.

## Validação pela Internet sem rede local

A primeira execução não manteve o processo do anfitrião entre as etapas do GitHub Actions. Na [execução aprovada](https://github.com/bieuzl/ayllu/actions/runs/52858539855), a conexão entre o Windows do GitHub e o Mac local usou o código real da sala com HyperDHT público, sem atalho pela rede local e sem publicar o convite em texto aberto. O teste remoto usou uma sala vazia e não transferiu arquivos de projeto.

| Horário de Brasília | Observação |
|---|---|
| 20h05min02s | Windows abriu a sala como anfitrião. |
| 20h05min12s | O Mac entrou como colaborador, consultou o Git local e publicou a atividade. O Windows confirmou o recebimento. |
| 20h05min13s | Após a troca para observador, uma publicação do Mac recebeu 403. |
| 20h05min20s | O Windows revogou o acesso. |
| 20h05min22s | A leitura do Mac recebeu 403. |

O teste verificou dois computadores em redes diferentes com clientes automatizados. O Windows era um executor na nuvem. Não houve dois operadores humanos, dois roteadores domésticos nem clonagem privada entre contas diferentes nessa conexão. Os testes de clonagem no Electron foram realizados separadamente. O workflow temporário foi removido da ponta da branch após a aprovação.

## Do convite ao terminal

Em 30/12, a validação adicional abriu o projeto pelo botão do convite após a cópia pública. O teste clicou em **Iniciar terminal** no Electron e executou `git rev-parse --short=10 HEAD` no shell do projeto. A revisão `7fd1a60b01` apareceu no terminal e coincidiu com a leitura Git independente. O encerramento pelo botão do Ayllu devolveu o controle de abertura. Esta etapa adicional é exclusiva do exemplo público. O caso privado encerra antes de abrir o projeto.

O comando a seguir usa a Internet e dois perfis de teste no Mac. A escolha da pasta é automatizada. A variável opcional `AYLLU_GITHUB_APP` aponta para o executável de um pacote local.

```sh
AYLLU_TEST_DESKTOP=1 AYLLU_GITHUB_PUBLICO=1 AYLLU_GITHUB_INTERNET=1 AYLLU_GITHUB_TERMINAL=1 node --test tests/github-invite.playwright.mjs
```

O teste passou tanto pelo Electron do diretório de desenvolvimento quanto pelo aplicativo macOS extraído do ZIP da revisão d34cf6d. O teste de duas redes e o teste do clone pelo terminal foram execuções distintas.
