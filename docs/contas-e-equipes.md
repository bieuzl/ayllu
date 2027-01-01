# Contas, perfis `@handle` e espaços de equipe

Documentação do modelo de contas do **Ayllu 3.0.0** para desktop.

## 1. Entrada inicial, provedores e cache offline cifrado

Na primeira abertura do aplicativo desktop, o Ayllu exibe a tela inicial ao amanhecer — uma paisagem original em pixel art com iluminação sutil (que respeita `prefers-reduced-motion`) e ações diretas — para autenticar com **GitHub** ou **Google** por meio do fluxo OAuth PKCE. Em qualquer momento posterior, clique no avatar/marca **Ayllu** na barra superior ou abra **Mais opções → Conta e espaços**.

A hierarquia visual se inspira nas telas de entrada do [Linear](https://linear.app/login), do [GitHub](https://github.com/login) e do [Notion](https://www.notion.com/login). Em janelas estreitas a imagem passa para cima das ações.

### Primeiro login online e continuidade offline

1. **Primeiro login (online).** A primeira autenticação no serviço de contas exige conexão à internet para concluir o OAuth PKCE com **GitHub** ou **Google** (retornando em `http://127.0.0.1:*/ayllu/*`). O aplicativo consulta os provedores habilitados pelo Supabase ao abrir a tela; caso o login por e-mail também esteja habilitado na instância, continua suportado por link de uso único ou código numérico.
2. **Cache local cifrado após o 1.º login.** Concluída a autenticação, o processo principal guarda o token de renovação e um cache local do perfil e dos espaços cifrado pelo cofre do sistema (`safeStorage` do Electron).
3. **Trabalho offline garantido.** Em aberturas subsequentes sem internet (ou se o serviço estiver temporariamente indisponível), o Ayllu restaura o perfil em modo **offline** a partir do cache cifrado. **Projetos locais** e **salas diretas na rede local** continuam funcionando normalmente; recursos em nuvem (sincronização de espaços, envio/aceite de convites por `@handle` e busca de novas notificações remotas) voltam a operar assim que a conexão for restabelecida e a sessão reconectar.

## 2. Configurações → Perfil e `@handle`

Após o primeiro login — e a qualquer momento em **Configurações → Perfil** — cada conta define seu identificador único **`@handle`**, o nome de exibição e pode acompanhar o status do provedor conectado (**GitHub** ou **Google**) e o estado da sessão (online ou cache offline).

- **Formato do `@handle`.** De `3` a `24` caracteres minúsculos (`a-z`, `0-9`, `.`, `_`, `-`), começando e terminando com letra ou número (`^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$`).
- **Unicidade.** O banco garante unicidade sem distinção de maiúsculas/minúsculas (`perfil_handle_unico` em `lower(handle)`).
- **Uso.** O `@handle` identifica você para convites diretos em espaços de equipe e no cabeçalho de perfil, sem expor seu e-mail para outros participantes.

### Fallback local com GitHub CLI (builds sem serviço em nuvem)

Em builds locais de desenvolvimento sem `AYLLU_SUPABASE_URL` / `AYLLU_SUPABASE_PUBLISHABLE_KEY` (nem `electron/nuvem-publica.json`), o aplicativo continua aceitando o [GitHub CLI](https://cli.github.com/manual/gh_auth_login) instalado para montar grupos locais pessoais neste computador. O identificador numérico do GitHub é verificado na próxima abertura; **Sair da conta** remove a associação no Ayllu sem desconectar o CLI.

## 3. Organização e espaços de equipe

Com a conta autenticada, **Criar ou entrar** permite nomear um espaço de equipe ou resgatar um convite. Os projetos cadastrados no espaço identificam o trabalho compartilhado por referência local (ID e nome). Não há envio automático de pastas nem de código-fonte.

Em modo local (sem serviço em nuvem), os grupos pessoais registram referências por ID separadas por perfil do GitHub no computador; remover um projeto ou excluir o grupo preserva as pastas originais no disco.

## 4. Convites por `@handle`, links `ayllu://espaco/...` e Central de notificações

Proprietários e administradores podem convidar membros de duas maneiras:

### Convite direto por `@handle` (recomendado)

1. No espaço de equipe, escolha o papel (**Observador**, **Colaborador** ou **Administrador**) e informe o **`@handle`** do destinatário.
2. O servidor valida o `@handle` cadastrado, cria o convite direcionado (`destino_usuario`) e entrega uma notificação persistente na **Central de notificações** do destinatário.
3. O destinatário recebe um toast efêmero de chegada e vê o item salvo no ícone de sino da barra superior (com contador de não lidas), podendo clicar diretamente em **Aceitar** ou **Recusar**.

### Convite por link de uso único (`ayllu://espaco/...`)

1. No espaço de equipe, defina o papel e, opcionalmente, restrinja pelo e-mail confirmado do destinatário.
2. Gere e copie o link `ayllu://espaco/…` uma única vez e envie-o por um canal privado.
3. O destinatário cola o link completo em **Criar ou entrar → Código do convite** (esta versão não registra o protocolo `ayllu://` no sistema operacional).
4. O servidor armazena apenas o resumo criptográfico do código, admite um único resgate e verifica a validade de sete dias. Convites pendentes podem ser revogados a qualquer momento.

### Central de notificações persistente

O sino na barra superior concentra duas categorias de avisos:

- **Convites de equipe por `@handle`** (`convite_espaco`): permanecem salvos com estado (`pendente`, `aceita`, `recusada`, `arquivada`) e botões diretos de **Aceitar** / **Recusar**.
- **Atualizações do GitHub Releases**: avisam quando uma nova versão estável do Ayllu é publicada, em paralelo a **Configurações → Atualizações**.

As notificações suportam marcação de leitura individual ou em lote e exibem um contador de itens não lidos na barra superior.

| Papel | Ações no espaço |
| --- | --- |
| Proprietário | Gerencia administradores, membros, projetos, convites e exclusão do espaço |
| Administrador | Gerencia projetos, colaboradores, observadores e seus convites |
| Colaborador | Vê os projetos permitidos e pode publicar atividade |
| Observador | Acompanha projetos e presenças permitidos |

Proprietário e administradores podem definir exceções por projeto para colaboradores e observadores. **Sem acesso** oculta o projeto. **Padrão da equipe** volta a herdar o papel. Um projeto restrito continua restrito ao alternar entre colaborador e observador. Promover a administrador concede gestão de todos os projetos.

## 5. Salas diretas e repositórios

**Abrir salas** usa o fluxo de colaboração já existente. O convite de sala tem sessão, permissões e duração próprias. A associação ao espaço não abre uma sala, não libera terminais e não concede acesso ao GitHub. Um repositório privado ainda exige autorização individual do GitHub. Revogue também a participação na sala se precisar interromper uma colaboração direta.

## 6. Sincronização e privacidade

O serviço sincroniza a composição da equipe, os nomes dos projetos, as permissões e a atividade autorizada. No projeto de equipe, selecione o projeto local correspondente e clique em **Compartilhar atividade**. Cada janela publica em um projeto de cada vez. O indicador ao lado da marca permanece ativo quando o painel é fechado. Para interromper, use **Conta e espaços → Parar de compartilhar atividade**.

A presença inclui a identidade da conta e, para até 100 agentes, função e estado. Ficam de fora código, caminhos, prompts, saída do terminal e credenciais das IAs. O painel visível consulta o serviço a cada 15 segundos e a publicação tenta atualizar a cada 20 segundos. A presença some das consultas após 60 segundos sem atualização. Essa expiração é de visibilidade. O último registro pode permanecer no banco até a próxima atualização ou remoção. Encerrar a sessão tenta remover a presença. Fechar só a janela pode manter o app ativo em segundo plano.

## 7. Histórico e segurança

O histórico administrativo exibe até 50 eventos recentes de um máximo de 100 por espaço. Registra autor, ação, data e, conforme o evento, integrante, projeto e nível de acesso. Os códigos, e-mails de convite e a atividade de cada agente ficam fora desse histórico. O encerramento do espaço remove os registros associados.

As migrações revogam acesso direto de `public`, `anon` e `authenticated` às tabelas em `ayllu_privado` (habilitando RLS em todas elas) e concentram a autorização em `public.ayllu_espacos`, que valida `auth.uid()` no servidor. A interface recebe dados de perfil, sem acesso ao token de renovação. O processo principal guarda o token e o cache offline cifrados pelo cofre do sistema (`safeStorage`). Em caso de ausência de rede após o primeiro login, o app restaura o perfil offline sem bloquear projetos locais nem salas diretas em rede local.

## 8. Configuração do Supabase e migrações (3.0.0)

Para operar uma instância própria ou empacotar uma distribuição com contas e equipes em nuvem, configure um projeto Supabase seguindo os passos abaixo. Os participantes convidados não configuram servidor.

1. Aplique as duas migrações em ordem no projeto Supabase, mantendo `ayllu_privado` fora dos esquemas expostos pela API:
   - [`supabase/migrations/202612310001_espacos.sql`](../supabase/migrations/202612310001_espacos.sql) — estrutura base de espaços, membros, projetos, convites por código, exceções de acesso, presença e histórico administrativo.
   - [`supabase/migrations/202612310002_perfis_handles_notificacoes.sql`](../supabase/migrations/202612310002_perfis_handles_notificacoes.sql) — tabelas `ayllu_privado.perfil` (com índice único `perfil_handle_unico` em `lower(handle)`), coluna `destino_usuario` em `ayllu_privado.convite`, tabela `ayllu_privado.notificacao` (com RLS e revogação de acesso direto) e ações `perfilConsultar`, `perfilSalvar`, `convidarHandle`, `notificacoes`, `marcarNotificacao` e `responderConvite` na função `public.ayllu_espacos`.
   Confira as [orientações para funções de banco](https://supabase.com/docs/guides/database/functions).
2. Habilite [GitHub](https://supabase.com/docs/guides/auth/social-sign-in/auth-github) e [Google](https://supabase.com/docs/guides/auth/social-sign-in/auth-google) no Auth. Configure nos provedores a URL de callback exibida pelo projeto Supabase. As chaves privadas ficam apenas no serviço.
3. O [login por e-mail](https://supabase.com/docs/guides/auth/auth-email-passwordless) é opcional. Se habilitado para códigos numéricos, inclua `{{ .Token }}` em **Confirm sign up** e **Magic link or OTP** e configure SMTP próprio, pois o [remetente padrão](https://supabase.com/docs/guides/auth/auth-smtp) restringe o envio aos membros da organização do Supabase.
4. Em [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), permita `http://127.0.0.1:*/ayllu/*` para o retorno local do [fluxo PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow). Cada tentativa usa uma porta e uma rota temporárias.
5. Defina `AYLLU_SUPABASE_URL` com a origem HTTPS do projeto, sem barra final, e `AYLLU_SUPABASE_PUBLISHABLE_KEY` com a chave pública `sb_publishable_…`. Para distribuição, o empacotamento também aceita `electron/nuvem-publica.json` com os campos `url` e `chave`. Nunca inclua senhas, tokens pessoais ou chaves administrativas nesse arquivo.
6. Execute `npm run supabase:verificar`. Com as duas variáveis públicas definidas, use `npm run supabase:verificar -- --salvar` para gravar `electron/nuvem-publica.json` após a verificação (arquivo ignorado pelo Git, gerado antes de empacotar). O diagnóstico verifica os provedores OAuth ativos e a recusa de consultas anônimas à função `public.ayllu_espacos`.
7. Reinicie o app. A tela de entrada exibe apenas os provedores que o serviço anuncia como ativos.

### Checklist de verificação de ponta a ponta

- Confirmar entrada e renovação em serviço real por **GitHub** e **Google**, salvamento de `@handle` em **Configurações → Perfil** e restauração do cache cifrado ao abrir offline.
- Usar duas contas em computadores e redes diferentes: enviar convite por **`@handle`**, verificar chegada na **Central de notificações**, testar **Aceitar**, **Recusar**, revogação, remoção e perda de acesso.
- Conferir a visibilidade da atividade entre os dispositivos e o encerramento da publicação. Confirmar separadamente a autorização de sala direta e de repositório GitHub.
- Validar o pacote instalado no macOS e Windows, o cofre `safeStorage` em cada plataforma e a recuperação offline com o serviço inacessível.

## Notas de operação no Supabase Free

- O cliente utiliza apenas a chave publicável (`sb_publishable_…`); credenciais de administração e segredos OAuth ficam fora do aplicativo.
- O diagnóstico HTTPS confirma que o banco recusa chamadas anônimas à função `public.ayllu_espacos`.
- O [teste transacional](../supabase/tests/espacos.sql) exercita criação de espaço, convites, restrição de observador, promoção por projeto, publicação de atividade e remoção em uma transação encerrada com `rollback` (também executado localmente via PGlite na suíte `npm test`).
- Para conferir o login do Electron contra a instância real configurada, execute `AYLLU_TEST_SUPABASE=1 node --test --test-name-pattern="métodos ativos" tests/conta.playwright.mjs` após `npm run build:ts`.
- Projetos no plano Free podem ser [pausados por inatividade](https://supabase.com/docs/guides/platform/free-project-pausing).

## Registro da validação local

As suítes automatizadas do Ayllu 3.0.0 cobrem o núcleo e o esquema completo de contas, perfis `@handle`, convites e notificações em PostgreSQL local (PGlite), além das suítes de interface Playwright no Chrome (`npm run test:ui`) e no app desktop (`npm run test:electron`).

- **Núcleo (`npm test`)**: 439+ testes automatizados incluindo regressão de contas, perfis `@handle`, convites direcionados, Central de notificações, cache offline cifrado, papéis, expiração, privacidade e cancelamento OAuth.
- **Interface (`npm run test:ui` e `npm run test:electron`)**: testes ponta a ponta no Chrome e no Electron cobrindo primeira abertura, fluxo de perfil/espaços, colaboração, terminais, anexo de imagens, Plano do Diretor, MCP, execução em segundo plano e Atlas.
- **Tipagem e segurança**: `npm run typecheck` e `npm audit --omit=dev --audit-level=high` (0 vulnerabilidades de alta severidade nas dependências de produção).
