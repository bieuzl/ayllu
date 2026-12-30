import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { abrirBancoAyllu } from '../build-ts/src/db/database.js';
import { criarConfigLimpa } from '../build-ts/src/config/settings.js';
import { gerarEquipePorPorte } from '../build-ts/src/config/project-presets.js';

const require = createRequire(import.meta.url);
const { _electron, expect } = require(process.env.AYLLU_PLAYWRIGHT_MODULE || '@playwright/test');

test('Terminais delegam e trocam mensagens de projeto fora de fichas de entrega', {
  skip: process.platform === 'win32' || !process.env.AYLLU_TEST_DESKTOP, timeout: 60000
}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ayllu-desktop-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const pasta = path.join(dir, 'Projetos', 'loja-web');
  fs.mkdirSync(pasta, { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Teste', '-c', 'user.email=teste@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: pasta, stdio: 'pipe' });
  git('init', '-b', 'main');
  fs.writeFileSync(path.join(pasta, 'README.md'), '# Loja');
  git('add', 'README.md');
  git('commit', '-m', 'Organiza o catálogo de produtos');
  fs.writeFileSync(path.join(pasta, 'README.md'), '# Loja de produtos');

  // CLI 1: codex (suporta modo interativo PTY do Diretor + delegação real via ayllu-equipe)
  fs.writeFileSync(path.join(dir, 'codex'), `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "resume" ]; then echo "resume" > modo; fi
  if [ "$arg" = "exec" ]; then
    prompt=$(cat)
    case "$prompt" in
      *'Como tratar foco no catálogo?'*) echo '{"type":"item.completed","item":{"type":"agent_message","text":"Devolva o foco ao botão que abriu o filtro."}}' ;;
      *'Como anunciar itens filtrados?'*) echo '{"type":"item.completed","item":{"type":"agent_message","text":"Anuncie a contagem com aria-live polite."}}' ;;
      *) echo "Executado via Codex" ;;
    esac
    exit 0
  fi
done
[ -t 0 ] || exit 1
echo "Pronto: $AYLLU_AGENT_NAME [$AYLLU_AGENT_ROOM]"
while IFS= read -r valor; do
  case "$valor" in
    *quem*)
      echo "Sou $AYLLU_AGENT_NAME da sala $AYLLU_AGENT_ROOM no projeto $AYLLU_PROJECT_NAME"
      echo "$AYLLU_AGENT_NAME" > "quem-$AYLLU_AGENT_ID"
      ;;
    *delegar-ui*)
      ayllu-equipe delegar "Eng. Frontend" "Criar header responsivo" > resultado-delegacao.txt 2>&1
      cat resultado-delegacao.txt
      ;;
    *consultar-ui*)
      ayllu-equipe consultar "Tech Designer UI" "Como tratar foco no catálogo?"
      ;;
  esac
done
`, { mode: 0o755 });

  // CLI 2: claude (usada para testar troca rápida de CLI no agente + execução delegada em background)
  fs.writeFileSync(path.join(dir, 'claude'), `#!/bin/sh
for arg in "$@"; do
  if [ "$arg" = "-p" ]; then
    sleep 0.6
    case "$*" in
      *'A consulta já terminou.'*)
        case "$*" in
          *'Anuncie a contagem com aria-live polite.'*) echo "Header responsivo entregue pelo Claude Code!" ;;
          *) exit 2 ;;
        esac
        exit 0
        ;;
    esac
    i=0
    while [ ! -f acompanhar-liberado ]; do
      i=$((i + 1))
      [ "$i" -lt 250 ] || exit 3
      sleep 0.1
    done
    ayllu-equipe mensagem "Diretor Executivo" "Header pronto. Falta validar o teclado." || exit 1
    printf '%s\\n' '\`\`\`ayllu-comunicacao' '{"acao":"consultar","alvo":"Tech Designer UI","texto":"Como anunciar itens filtrados?"}' '\`\`\`'
    exit 0
  fi
done
[ -t 0 ] || exit 1
echo "Claude interativo pronto para $AYLLU_AGENT_NAME"
while IFS= read -r _; do :; done
`, { mode: 0o755 });

  const dataDir = path.join(dir, 'dados');
  const cfg = criarConfigLimpa();
  cfg.ambiente = { ...cfg.ambiente, extraPathCli: dir };
  cfg.contas = [
    { id: 'A', adapter: 'cli', nome: 'Codex', cliId: 'codex', comando: 'codex', args: [] },
    { id: 'B', adapter: 'cli', nome: 'Claude Code', cliId: 'claude', comando: 'claude', args: ['-p'] }
  ];
  cfg.projetos = [{ id: 'loja', nome: 'loja-web', lote: 0, pasta, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'loja', 'A', 'A') }];
  const segundo = path.join(dir, 'Projetos', 'app-mobile');
  fs.mkdirSync(segundo);
  cfg.projetos.push({ id: 'app', nome: 'app-mobile', lote: 1, pasta: segundo, porte: 'agencia', agentes: gerarEquipePorPorte('agencia', 'app', 'A', 'A') });

  const db = abrirBancoAyllu({ dataDir });
  db.salvarConfigCompleta(cfg);
  db.salvarOnboarding('pulado');
  db.fechar();

  const app = await _electron.launch({
    executablePath: process.env.AYLLU_TEST_BIN || require('electron'),
    args: ['--user-data-dir=' + path.join(dir, 'profile'),
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      ...(process.env.AYLLU_TEST_BIN ? [] : ['.'])],
    env: { ...process.env, AYLLU_DATA_DIR: dataDir }, timeout: 20000
  });
  const erros = [];
  try {
    const page = await app.firstWindow();
    const loc = s => page.locator(s);
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => erros.push(e.stack || e.message));
    const renderizador = await page.context().newCDPSession(page);
    const emularTamanho = (width, height) => renderizador.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 0, mobile: false
    });
    const voltarAoTamanhoNativo = () => renderizador.send('Emulation.clearDeviceMetricsOverride');
    const snap = async name => {
      if (process.env.AYLLU_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.AYLLU_SCREENSHOTS, name + '.png') });
    };

    await expect(loc('#cli-start')).toBeVisible({ timeout: 10000 });
    await expect(loc('#abertura')).toBeHidden();
    await expect(loc('#chat-conversa')).toBeHidden();
    await expect(loc('#fila-projeto')).toHaveCount(0);
    await expect(loc('#cli-tab, #chat-modo-chat')).toHaveCount(0);
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Alt+m' : 'Control+Alt+m');
    await expect(loc('#cli-panel')).toBeVisible();
    await expect(loc('#chat-conversa')).toBeHidden();
    await expect(loc('.mini-planta button')).toHaveCount(6);
    await expect(loc('.mini-dica')).toHaveText('9 agentes');
    await loc('#mini-toggle').click();
    await expect(loc('#mini-conteudo')).toBeHidden();
    await loc('#mini-toggle').click();
    await expect(loc('.mini-planta canvas')).toBeVisible();
    await loc('.mini-planta button').nth(1).focus();
    await expect(loc('.mini-dica')).toContainText('Diretor');
    await page.keyboard.press('Tab');
    await expect(loc('.mini-dica')).toContainText('Produto');

    // 1. Antes de abrir terminal: NÃO mostra a setinha no topo; mostra lista de baixo + opção "Terminal" puro!
    const cardDesigner = loc('[data-card-agente]').filter({ hasText: 'Tech Designer UI' });
    const cardFront = loc('[data-card-agente]').filter({ hasText: 'Eng. Frontend' });
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await expect(loc('[data-cli-opcao="shell"]')).toContainText('Terminal');
    await expect(loc('#mini-conteudo button')).toHaveCount(6);
    await loc('#sel-projeto-hud').click();
    await loc('#projeto-gerenciar').click();
    await loc('[data-editar-prj="loja"]').click();
    await loc('#prj-det-estilo').selectOption({ label: 'Observatório' });
    await loc('[data-editar-prj="app"]').click();
    await expect(loc('#prj-det-estilo')).toHaveValue('1');
    await loc('[data-editar-prj="loja"]').click();
    await expect(loc('#prj-det-estilo')).toHaveValue('2');
    await loc('[data-ir="loja"]').click();
    await loc('.mini-planta button').first().click();
    await loc('[data-mini-modo="cidade"]').click();
    await expect(loc('#c-mini')).toBeVisible();
    expect(await loc('#c-mini').evaluate(c => c.width > 1 && c.height > 1)).toBe(true);
    await loc('[data-mini-modo="salas"]').click();
    await expect(loc('.mini-planta')).toBeVisible();
    // A marca e o nome iniciam o CLI do agente sem disparar "Retomar".
    const codex = loc('[data-cli-opcao="codex"]');
    await loc('[data-card-agente="loja_pe"]').click();
    // .ai-mark é decorativa e deixa o clique passar para o rótulo.
    await codex.locator('label').click({ position: { x: 9, y: 18 } });
    await expect(loc('#cli-running')).toContainText('OpenAI Codex');
    await expect(loc('#cli-screen .xterm-rows')).toContainText('Estrategista de Prompt');
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(1);
    expect(fs.existsSync(path.join(pasta, 'modo'))).toBe(false);
    await loc('#cli-close').click();
    await loc('#confirm-ok').click();
    await expect(loc('#cli-start')).toBeEnabled();
    await cardDesigner.click();
    await expect(loc('#cli-sessions')).toBeHidden();
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await cardFront.click();
    await expect(loc('#cli-agent-nome')).toHaveText('Eng. Frontend');
    await expect(loc('#cli-sessions')).toBeHidden();
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await expect(loc('#cli-compartilhada')).toContainText('pasta principal');
    await snap('terminal-isolar');
    await loc('#cli-isolar').click();
    await expect(loc('#ficha-agente')).toHaveValue('loja_ui2');
    await expect(loc('#ficha-pedido')).toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(loc('#modal-fichas-entrega')).toBeHidden();
    await expect(loc('#cli-sessions')).toBeHidden();

    // Escolhe Claude Code na lista de baixo (ou inicia e troca pela setinha lá em cima depois de aberto)
    await loc('[data-cli-opcao="claude"] button.cli-new').click();
    await expect(loc('#cli-screen .xterm')).toBeVisible();
    await expect(loc('#cli-cwd')).toContainText('Pasta compartilhada');
    await expect(loc('#cli-agent-cli')).toBeVisible();
    await expect(loc('#cli-agent-cli')).toHaveValue('claude');
    await expect(cardFront).toHaveAttribute('title', /Claude Code/);

    const entregas = loc('#btn-fichas-entrega');
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    for (const width of [1024, 1710]) {
      await emularTamanho(width, viewport.height);
      const rotulo = entregas.locator('.fichas-btn-rotulo');
      if (width === 1024) {
        await expect(rotulo).toBeHidden();
      } else {
        await expect(rotulo).toBeVisible();
        const botao = await entregas.boundingBox();
        const texto = await rotulo.boundingBox();
        expect(texto.x + texto.width).toBeLessThanOrEqual(botao.x + botao.width);
      }
      const ids = ['#btn-comunicacao', '#btn-fichas-entrega', '#cli-agent-cli', '#cli-agent-info', '#btn-cmd-expandir', '#btn-toggle-chat'];
      let fim = 0;
      for (const id of ids) {
        const controle = loc(id);
        await expect(controle).toBeVisible();
        const caixa = await controle.boundingBox();
        expect(caixa.x).toBeGreaterThanOrEqual(fim);
        fim = caixa.x + caixa.width;
        await controle.click({ trial: true });
      }
      await entregas.click();
      await expect(loc('#modal-fichas-entrega')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(loc('#modal-fichas-entrega')).toBeHidden();
      await expect(loc('#cli-screen .xterm')).toBeVisible();
    }
    await voltarAoTamanhoNativo();

    // Troca pela setinha no topo para o "Terminal" puro (shell do sistema) e fecha para testar delegação
    await loc('#cli-agent-cli').selectOption('shell');
    await expect(loc('#cli-running')).toContainText('Terminal');
    await loc('#cli-close').click();
    await loc('#confirm-ok').click();
    await expect(loc('#cli-agent-cli')).toBeHidden();

    // 2. Volta ao Diretor Executivo e inicia somente o terminal do Diretor
    await loc('[data-card-agente="loja_lider"]').click();
    await expect(loc('#cli-agent-nome')).toHaveText('Diretor Executivo');
    await codex.getByText('OpenAI Codex', { exact: true }).click();
    await expect(loc('#cli-screen .xterm')).toBeVisible();
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(1);

    const boxPanel = await loc('#painel-cmd').boundingBox();
    const boxClose = await loc('#cli-close').boundingBox();
    expect(boxClose.x + boxClose.width).toBeLessThanOrEqual(boxPanel.x + boxPanel.width - 4);
    expect(boxClose.width).toBeGreaterThan(55);

    // O Frontend já tem um terminal interativo. A delegação não pode misturar as saídas.
    const abaDiretor = loc('[data-sessao-agente="loja_lider"]');
    const saidaVisivel = loc('#cli-screen > div:visible .xterm-rows');
    await cardFront.click();
    await loc('[data-cli-opcao="claude"] button.cli-new').click();
    await expect(saidaVisivel).toContainText('Claude interativo pronto para Eng. Frontend');
    await abaDiretor.click();
    await expect(saidaVisivel).toContainText('Pronto: Diretor Executivo');
    await loc('#cli-screen').getByRole('textbox', { name: 'Terminal input' }).focus();
    // 3. Diretor delega uma tarefa APENAS para o Eng. Frontend via ayllu-equipe
    await page.keyboard.type('delegar-ui');
    await page.keyboard.press('Enter');

    // A tela permanece no Diretor Executivo (não rouba o foco!), enquanto SÓ o Eng. Frontend ganha aba em background
    await expect(cardFront).toHaveAttribute('data-terminal', 'trabalhando', { timeout: 10000 });
    await expect(cardFront.locator('.ag-linha2')).toContainText('Criar header responsivo');
    await expect(cardFront.locator('.ag-tempo')).toHaveText(/^\d+:\d{2}$/);
    await expect(loc('#cli-agent-nome')).toHaveText('Diretor Executivo');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await cardFront.click();
    await expect(loc('#cli-agent-sub')).toHaveText('Em execução · Criar header responsivo');
    await expect(saidaVisivel).toContainText('Criar header responsivo');
    await expect(saidaVisivel).not.toContainText('Claude interativo');
    await expect(loc('#cli-close')).toBeHidden();
    await expect(loc('#cli-agent-cli')).toBeHidden();
    await snap('frontend-trabalhando');
    // A aba troca o terminal sem deslocar a câmera. Clique no boneco centralizado pela lateral.
    await abaDiretor.click();
    const alvo = await page.evaluate(() => {
      const box = id => document.getElementById(id).getBoundingClientRect();
      const x = (box('painel-esq').right + box('painel-cmd').left) / 2;
      const y = (box('minimapa-card').bottom + 12 + Math.min(box('painel-ativ').top - 12, box('palco').bottom - 64)) / 2;
      return { x, y: y - 12 };
    });
    await page.mouse.click(alvo.x, alvo.y);
    await expect(loc('#cli-agent-nome')).toHaveText('Eng. Frontend');
    await expect(loc('#cli-agent-sub')).toContainText('Criar header responsivo');
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(3);
    await loc('#cli-sessions [data-tipo="terminal"]').filter({ hasText: 'Eng. Frontend' }).click();
    await expect(saidaVisivel).toContainText('Claude interativo pronto para Eng. Frontend');
    await expect(saidaVisivel).not.toContainText('Criar header responsivo');
    await loc('#cli-close').click();
    await loc('#confirm-ok').click();
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(2);
    await expect(saidaVisivel).toContainText('Criar header responsivo');
    await abaDiretor.click();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    fs.writeFileSync(path.join(pasta, 'acompanhar-liberado'), 'ok');
    await expect.poll(() => {
      const arq = path.join(pasta, 'resultado-delegacao.txt');
      return fs.existsSync(arq) ? fs.readFileSync(arq, 'utf8') : '';
    }, { timeout: 10000 }).toMatch(/Header responsivo entregue pelo Claude Code/);

    // Somente Diretor Executivo + Eng. Frontend têm terminais abertos (Designer e demais continuam com 0 terminais!)
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(2);
    await expect(cardDesigner).not.toHaveAttribute('data-terminal', 'aberto');
    await expect(cardFront).toHaveAttribute('data-terminal', 'aberto');
    await expect(cardFront.locator('.ag-linha2')).toContainText('Concluída · Criar header responsivo');
    await snap('delegacao-background');

    await loc('#cli-screen').getByRole('textbox', { name: 'Terminal input' }).focus();
    await page.keyboard.type('consultar-ui');
    await page.keyboard.press('Enter');
    await expect(loc('#cli-screen')).toContainText('Devolva o foco ao botão que abriu o filtro.');
    await loc('#btn-comunicacao').click();
    const conversas = loc('#comunicacao-lista');
    const dialogo = loc('#modal-comunicacao');
    const leitura = loc('#comunicacao-leitura');
    const consultaDiretor = conversas.getByRole('button', { name: /Como tratar foco no catálogo/ });
    const consultaFrontend = conversas.getByRole('button', { name: /Como anunciar itens filtrados/ });
    const recadoFrontend = conversas.getByRole('button', { name: /Header pronto/ });
    await consultaDiretor.click();
    await expect(leitura.locator('#comunicacao-assunto')).toHaveText('Como tratar foco no catálogo?');
    await expect(leitura.locator('#comunicacao-rota')).toHaveText('Diretor Executivo → Tech Designer UI');
    await expect(leitura.locator('.equipe-situacao')).toHaveText('Respondida');
    await expect(leitura.locator('.equipe-nota p')).toHaveText('Devolva o foco ao botão que abriu o filtro.');
    await consultaFrontend.click();
    await expect(leitura).toContainText('Anuncie a contagem com aria-live polite.');
    await expect(loc('#comunicacao-total')).toHaveText('3 conversas');

    await leitura.getByRole('button', { name: 'Fixar conversa', exact: true }).click();
    await expect(conversas.getByRole('button').first()).toContainText('Como anunciar itens filtrados');
    await loc('#comunicacao-fechar').click();
    await loc('#btn-comunicacao').click();
    await expect(conversas.getByRole('button').first()).toContainText('Como anunciar itens filtrados');
    await leitura.getByRole('button', { name: 'Desafixar conversa' }).click();
    await expect(conversas.getByRole('button').first()).toContainText('Como tratar foco no catálogo');
    await loc('#comunicacao-pendentes').click();
    await expect(conversas).toContainText('Nenhuma consulta pendente');
    await loc('#comunicacao-pendentes').click();
    await conversas.getByRole('button').first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(conversas.getByRole('button').nth(1)).toHaveAttribute('aria-current', 'true');
    await consultaDiretor.click();
    await leitura.getByRole('button', { name: 'Rever encontro no mapa' }).click();
    await expect(dialogo).toBeHidden();
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(2);
    await loc('#btn-comunicacao').click();
    await leitura.getByRole('button', { name: 'Localizar Tech Designer UI no mapa' }).click();
    await expect(dialogo).toBeHidden();
    await expect(loc('#cli-sessions .cli-session-pill')).toHaveCount(2);
    await expect(loc('#cli-agent-nome')).toHaveText('Diretor Executivo');
    await loc('#btn-comunicacao').click();
    await expect(leitura.locator('#comunicacao-assunto')).toHaveText('Como tratar foco no catálogo?');
    await consultaFrontend.click();
    const filtro = loc('#comunicacao-agente');
    const opcoes = loc('#comunicacao-opcoes');
    const verificarMenu = async () => {
      await filtro.click();
      await expect(opcoes).toBeVisible();
      const [menu, ancora, painel] = await Promise.all([opcoes.boundingBox(), filtro.boundingBox(), dialogo.boundingBox()]);
      expect(Math.abs(menu.x - ancora.x)).toBeLessThan(2);
      expect(menu.y).toBeGreaterThanOrEqual(ancora.y + ancora.height);
      expect(menu.width).toBeLessThanOrEqual(218);
      expect(menu.x + menu.width).toBeLessThanOrEqual(painel.x + painel.width);
    };
    await verificarMenu();
    await opcoes.getByRole('button', { name: 'Tech Designer UI' }).click();
    await expect(recadoFrontend).toBeHidden();
    await expect(loc('#comunicacao-total')).toHaveText('2 conversas');
    await verificarMenu();
    await opcoes.getByRole('button', { name: 'Todos os agentes' }).click();
    await loc('#comunicacao-busca').fill('contagem');
    await expect(loc('#comunicacao-total')).toHaveText('1 conversa');
    await expect(consultaFrontend).toBeVisible();
    await loc('#comunicacao-busca').fill('');

    await emularTamanho(390, 640);
    await loc('#comunicacao-voltar').click();
    await expect(leitura).toBeHidden();
    await consultaDiretor.click();
    await expect(leitura).toBeVisible();
    await expect(leitura.locator('#comunicacao-assunto')).toBeFocused();
    expect(await leitura.evaluate(painel => painel.scrollWidth <= painel.clientWidth)).toBe(true);
    await voltarAoTamanhoNativo();
    await renderizador.detach();

    const telaCheia = async ativar => {
      await app.evaluate(async ({ BrowserWindow }, telaInteira) => {
        const janela = BrowserWindow.getAllWindows()[0];
        if (janela.isFullScreen() === telaInteira) return;
        const transicao = new Promise(resolve => janela.once(telaInteira ? 'enter-full-screen' : 'leave-full-screen', resolve));
        janela.setFullScreen(telaInteira);
        await transicao;
      }, ativar);
      await expect.poll(async () => {
        const nativo = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentSize());
        const tela = await page.evaluate(() => [innerWidth, innerHeight]);
        return tela.every((valor, i) => Math.abs(valor - nativo[i]) <= 2);
      }).toBe(true);
    };
    await telaCheia(true);
    await verificarMenu();
    await snap('ayllu-comunicacao-filtro-tela-cheia');
    await page.keyboard.press('Escape');
    await expect(opcoes).toBeHidden();
    await expect(filtro).toBeFocused();
    await expect(dialogo).toBeVisible();
    await telaCheia(false);
    await snap('ayllu-comunicacao-do-projeto');
    await page.keyboard.press('Escape');
    await expect(loc('#modal-comunicacao')).toBeHidden();

    // 4. Quando o usuário clica no Eng. Frontend, vê o terminal dele com o trabalho realizado pelo Claude Code
    await cardFront.click();
    await expect(loc('#cli-agent-nome')).toHaveText('Eng. Frontend');
    await expect(loc('#cli-running')).toContainText('Claude Code');
    await expect(loc('#cli-agent-sub')).toHaveText('Concluída · Criar header responsivo');
    await expect(loc('#cli-close')).toHaveText('Fechar');
    await expect(loc('#cli-screen')).toContainText('Header responsivo entregue pelo Claude Code');
    await snap('frontend-delegado');
    await loc('#cli-screen').getByRole('textbox', { name: 'Terminal input' }).focus();
    await page.keyboard.press('Enter');
    await expect(saidaVisivel).toContainText('Claude interativo pronto para Eng. Frontend');
    await expect(loc('#cli-close')).toHaveText('Encerrar');

    await loc('#prune-toggle').check();
    await loc('#btn-topbar-prune').click();
    await expect(loc('#prune-resumo-estado')).toContainText('Todos os projetos');
    await loc('#pop-prune-config').click();
    await expect(loc('#prune-hooks')).toContainText('2 projetos');
    await expect(loc('#prune-engine')).toContainText('Ativo');
    await expect(loc('#prune-hooks')).toContainText('0 instalados');
    await snap('ayllu-prune');
    await loc('#prune-agente').selectOption('claude');
    await loc('#prune-aplicar').click();
    await expect(loc('#prune-hooks')).toContainText('2 instalados');
    for (const pastaTeste of [pasta, segundo]) expect(fs.existsSync(path.join(pastaTeste, '.claude', 'settings.json'))).toBe(true);
    await loc('#prune-remover').click();
    await expect(loc('#prune-hooks')).toContainText('0 instalados');
    await loc('#btn-voltar-app').click();
    // Meça o zoom depois do enquadramento, sem uma transição de câmera em curso.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loc('#btn-visao-cidade').click();
    await expect(loc('#btn-visao-cidade')).toHaveClass(/ativa/);
    await expect(loc('#mapa-projetos button small:visible')).toHaveCount(2);
    const zoomInicial = await loc('#mapa-zoom').innerText();
    for (const modo of ['manha', 'tarde', 'noite', 'auto']) {
      await loc('#mapa-luz').click();
      await expect(loc('#mapa-luz')).toHaveAttribute('data-modo', modo);
      await expect(loc('#mapa-zoom')).toHaveText(zoomInicial);
    }
    if (process.env.AYLLU_SCREENSHOTS) {
      await page.waitForTimeout(850);
      await snap('ayllu-cidade');
    }

    expect(erros).toEqual([]);
  } catch (erro) {
    if (erros.length) t.diagnostic(erros.join('\n'));
    throw erro;
  } finally {
    await app.close();
  }
});
