# Trabalhar com a janela fechada

## No notebook

Abra **Configurações → Geral → Comportamento**. Os ajustes de segundo plano são locais e têm efeito imediato.

- **Continuar ao fechar a janela** vem ligado. O botão de fechar oculta o Electron. O ícone do Ayllu no menu do sistema permite reabrir a janela ou encerrar o aplicativo. Enquanto ele estiver oculto, agentes, terminais, convites e publicações em salas continuam ativos. Pause a publicação ou encerre a sala antes de fechar a janela se precisar interromper o compartilhamento.
- **Iniciar ao entrar no computador** é opcional. A opção aparece na versão empacotada para macOS e Windows com o perfil padrão. O sistema pode pedir autorização. No macOS, confira os itens de início do usuário. Com o segundo plano ligado, a abertura automática tenta manter a janela oculta.
- **Evitar repouso na tomada** é opcional. Permite apagar a tela e solicita ao sistema que evite o repouso por inatividade. Ao passar para a bateria o Ayllu libera o bloqueio. Fechar a tampa, suspender manualmente, desligar ou sair da sessão ainda pode interromper o trabalho.

Para parar o aplicativo inteiro, use **Sair do Ayllu e parar tarefas** no menu do sistema ou **⌘Q** no Mac. Para impedir a retomada posterior de uma ficha, cancele o agendamento. Desative rotinas que não devem voltar a executar.

## Deixar trabalho para depois

1. Para uma tarefa única, abra **Entregas**, descreva o pedido e os critérios, selecione o responsável e escolha **Agendar**. Confira o projeto, a conta e o horário antes de salvar. O servidor procura fichas vencidas a cada cinco segundos e ao iniciar, com até três fichas agendadas simultâneas.
2. Para uma rotina, abra **Configurações → Execução de tarefas → Nova automação**. Escolha o projeto, o agente, a frequência e o horário. Confira o fuso exibido. Exemplo de pedido para as 9h em dias úteis — “Rode os testes unitários do projeto e resuma as falhas. Não altere os arquivos.”
3. Em **Configurações → Agentes → Limites**, defina o máximo diário de chamadas e de tokens para todos os projetos desse perfil. Zero deixa a dimensão sem limite. O contador é local e persiste no SQLite. A renovação segue a meia-noite da máquina executora.
4. Confirme que o provedor já está autenticado e que o agente está vinculado à conta desejada. Se uma decisão exigir uma pessoa, a execução pode aguardar ou expirar. Fechar a janela não concede aprovações.

Cada chamada despachada pelo orquestrador é reservada antes de iniciar, inclusive quando falha. Uma única chamada pode envolver várias interações internas da CLI. O total de tokens depende do que o adaptador informa ou estima. Operações em curso podem ultrapassar o limite e tentativas interrompidas podem não informar tokens. Os controles não cobrem comandos diretos no terminal ou uso externo da conta. Para conter gastos financeiros, configure também os limites do provedor.

## Retomada e segurança

- Rotinas verificam o relógio aproximadamente a cada 25 segundos. Após uma suspensão, vale apenas a ocorrência mais recente dos últimos dez minutos. Há até três rotinas em paralelo, uma por projeto, em um limite independente das fichas. A rotina é pausada se estava em andamento quando o serviço caiu ou se o destino registrado mudou. Confira o agente e a conta antes de reativá-la.
- A fila de pedidos da versão web conserva os itens pendentes por projeto e retoma até três filas ao iniciar. A retirada é gravada antes de chamar a IA. Um item já retirado pode exigir revisão manual após falha. O botão **Parar** descarta os pendentes daquele projeto. Comandos digitados no terminal não são reproduzidos após reinício.
- O cofre cifra os pedidos pendentes e as rotinas. O histórico de atividade segue o armazenamento próprio. Na primeira abertura, o formato antigo de `automacoes.json` é migrado. Faça uma cópia privada da pasta de dados com o aplicativo encerrado antes de atualizar ou voltar de versão. Preserve a chave do cofre.
- Cada diretório de dados admite somente um servidor local por vez. Use o mesmo perfil no mesmo computador e evite pastas sincronizadas como base de dados. Verifique as permissões de execução, escrita, MCP e Git antes de agendar tarefas. O Ayllu não isola comandos arbitrários do usuário do sistema.

## Opcional para quem já possui uma VPS Linux

O servidor pode operar sem Electron. O acesso abaixo usa o navegador local e o encaminhamento de um socket Unix por SSH. O modo de serviço não expõe o painel em uma porta TCP do servidor. Ele utiliza outro perfil e outra cópia dos projetos. Não há sincronização automática entre a VPS e o notebook.

Use uma conta Linux dedicada sem privilégios administrativos, um sistema com systemd de usuário e SSH com suporte a encaminhamento para sockets Unix. Instale Node.js 24 LTS ou outra versão compatível, Git e as CLIs necessárias. Confira os caminhos de executáveis da unidade. Mantenha apenas repositórios confiáveis, use credenciais de escopo mínimo e evite encaminhar o agente SSH.

Na VPS, com o código desta versão em `~/ayllu`, execute como o usuário do serviço.

```sh
cd ~/ayllu
umask 077
npm ci
npm run build:ts
mkdir -p ~/.config/systemd/user ~/.local/share/ayllu-servidor
chmod 700 ~/.local/share/ayllu-servidor
install -m 600 deploy/ayllu.service ~/.config/systemd/user/ayllu.service
systemctl --user daemon-reload
systemctl --user enable --now ayllu.service
systemctl --user status ayllu.service
id -u
```

Para que o serviço continue ativo após o logout, o administrador da VPS pode habilitar a permanência da sessão com `loginctl enable-linger USUARIO`. Para definir um fuso específico, configure `Environment=TZ=America/Sao_Paulo` na seção Service da unidade e reinicie o serviço. Na primeira inicialização, a chave local fica em `~/.local/share/ayllu-servidor/vault.key`. Restrinja acesso e proteja as cópias de segurança.

No notebook, substitua USUARIO, SERVIDOR e o UID 1001 pelo valor de `id -u` da conta remota. Verifique a identidade SSH do servidor.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:14760:/run/user/1001/ayllu/ayllu.sock USUARIO@SERVIDOR
```

Abra [o painel local do túnel](http://127.0.0.1:14760) no mesmo computador. A porta 14760 faz parte da validação de origem. Qualquer processo com acesso ao túnel local consegue abrir a interface e obter a sessão. Use um computador pessoal confiável e encerre o túnel após o uso. A VPS segue executando as tarefas enquanto o serviço estiver ativo. Para desligar o serviço e cancelar seu início automático, use `systemctl --user disable --now ayllu.service`. Nenhuma VPS é contratada ou criada pelo Ayllu.

## Referências de implementação

O trabalho em segundo plano segue o modelo de janela e serviço do [T3 Code](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md). O tratamento de ocorrências perdidas toma como referência os [workflows agendados](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md). A integração com o sistema usa [Tray](https://www.electronjs.org/docs/latest/api/tray), [Login Items](https://www.electronjs.org/docs/latest/api/app) e [powerSaveBlocker](https://www.electronjs.org/docs/latest/api/power-save-blocker) do Electron. A unidade opcional usa [systemd.service](https://man7.org/linux/man-pages/man5/systemd.service.5.html) e o encaminhamento local do [OpenSSH](https://man.openbsd.org/ssh.1).

## Validação opcional do monitor por SSH

O [guia da versão 3.0](versao-unica.md) descreve a ativação. Para exercitar o túnel com um perfil vazio e chaves temporárias em macOS ou Linux, use a porta local 14761 livre, um usuário comum e o OpenSSH instalado. O teste independente inicia o backend em modo serviço e restringe o servidor de teste a um único socket de leitura. O módulo ssh2 é usado somente no teste.

```sh
npm run build:ts
deps=$(mktemp -d)
npm install --prefix "$deps" --no-audit --no-fund --ignore-scripts --omit=optional ssh2@1.17.0
AYLLU_SSH2_TEST="$deps/node_modules/ssh2" node --test tests/monitor-ssh.mjs
```

A validação usa o cliente OpenSSH real por loopback e verifica que o monitor não aceita POST nem oferece a API de controle. A configuração de uma VPS continua dependendo de o servidor SSH permitir o encaminhamento para o socket. O acesso de qualquer processo local ao túnel é possível enquanto ele estiver aberto. Referências para o [cliente SSH](https://man.openbsd.org/ssh.1) e para o [servidor de teste](https://github.com/mscdex/ssh2).
