import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { bancoEspacos } from './banco-espacos.mjs';

// Exercita login GitHub/Google, definição e edição de @handle, convite por @handle + Central
// de notificações, convite por link e presença consentida contra o SQL real (PGlite).
test('Equipe em dois perfis · @handle, notificações, convite por link e presença consentida', { timeout: 60000 }, async t => {
  const { ids, rpc } = await bancoEspacos(t);
  const browser = await chromium.launch({ channel: process.env.AYLLU_PLAYWRIGHT_CHANNEL || undefined });
  t.after(() => browser.close());
  const erros = [];

  async function janela(i, nomeInicial) {
    const page = await browser.newPage({ viewport: { width: 1300, height: 800 } });
    page.setDefaultTimeout(7000);
    page.on('pageerror', e => erros.push(e.message));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      if (u.origin !== 'http://localhost' || !/^\/[\w.-]*$/.test(u.pathname)) return route.abort();
      if (['/app.js', '/launch.js'].includes(u.pathname)) {
        return route.fulfill({ contentType: 'application/javascript', body: '' });
      }
      return route.fulfill({ path: 'public' + (u.pathname === '/' ? '/index.html' : u.pathname) });
    });
    await page.exposeFunction('operacaoRpc', async (acao, dados) => {
      try {
        return { ok: true, dados: await rpc(ids[i], acao, dados) };
      } catch (e) {
        return { ok: false, erro: e?.message || 'Não foi possível concluir a operação.' };
      }
    });
    await page.goto('http://localhost/');
    await page.evaluate(async ({ uid, nome }) => {
      let perfilAtual = null;
      window.aylluBridge = {
        conta: async ({ acao, ...resto }) => {
          if (acao === 'estado') {
            return { ok: true, dados: { perfil: perfilAtual, nuvem: true, githubLocal: false, offline: false } };
          }
          if (acao === 'metodos') {
            return { ok: true, dados: ['github', 'google'] };
          }
          if (acao === 'github' || acao === 'google') {
            perfilAtual = { id: uid, nome, handle: null, provedor: acao, origem: 'nuvem', offline: false };
            return { ok: true, dados: { perfil: perfilAtual, nuvem: true, githubLocal: false, offline: false } };
          }
          if (acao === 'cancelar') return { ok: true };
          if (acao === 'sair') {
            perfilAtual = null;
            return { ok: true, dados: { perfil: null, nuvem: true, githubLocal: false, offline: false } };
          }
          const res = await window.operacaoRpc(acao, resto);
          if (res.ok && acao === 'perfilSalvar' && res.dados?.perfil && perfilAtual) {
            perfilAtual = {
              ...perfilAtual,
              handle: res.dados.perfil.handle ?? perfilAtual.handle,
              nome: res.dados.perfil.nome ?? perfilAtual.nome
            };
          }
          return res;
        }
      };
      const $ = k => document.getElementById(k);
      const { criarPerfil } = await import('/conta.js');
      const { criarPerfilConfig } = await import('/profile-settings.js');
      const { criarNotificacoes } = await import('/notifications.js');
      const perfilPessoal = criarPerfil({
        $,
        projetos: () => [{ nome: 'Loja', id: 'loja', agentes: [{ id: 'dev' }] }],
        agente: () => ({ nome: 'Frontend', estado: 'trabalhando', projetoId: 'loja' })
      });
      const perfilConfig = criarPerfilConfig({
        $,
        perfilPessoal,
        abrirEspacos: () => perfilPessoal.abrirEspacos()
      });
      const notificacoes = criarNotificacoes({
        $,
        perfilPessoal,
        abrirEspacos: espacoId => perfilPessoal.abrirEspacos(espacoId)
      });
      window.__teste = {
        perfilPessoal,
        notificacoes,
        abrirPerfilConfig: async () => {
          $('aba-config').classList.add('aberta');
          document.querySelectorAll('.cfg-pane').forEach(p => p.classList.remove('ativa'));
          $('pane-perfil').classList.add('ativa');
          await perfilConfig.abrir();
        },
        fecharConfig: () => {
          $('aba-config').classList.remove('aberta');
        }
      };
    }, { uid: ids[i], nome: nomeInicial });
    return page;
  }

  const dono = await janela(0, 'Ana Silva');
  const leitor = await janela(1, 'Bruno Costa');

  // 1. Login GitHub (dono) e Google (leitor) + definição obrigatória de @handle
  await expect(dono.locator('#conta-entrada')).toBeVisible();
  await expect(dono.locator('#conta-github')).toBeVisible();
  await expect(dono.locator('#conta-google')).toBeVisible();
  await expect(dono.locator('#conta-local')).toHaveCount(0);
  await expect(dono.locator('#conta-email')).toHaveCount(0);
  await dono.locator('#conta-github').click();
  await expect(dono.locator('#conta-handle-form')).toBeVisible();
  await dono.locator('#conta-handle-campo').fill('ana.silva');
  await dono.locator('#conta-nome-campo').fill('Ana Silva');
  await dono.locator('#conta-handle-salvar').click();
  await expect(dono.locator('#conta-entrada')).toBeHidden();

  await expect(leitor.locator('#conta-entrada')).toBeVisible();
  await leitor.locator('#conta-google').click();
  await expect(leitor.locator('#conta-handle-form')).toBeVisible();
  await leitor.locator('#conta-handle-campo').fill('bruno.costa');
  await leitor.locator('#conta-nome-campo').fill('Bruno Costa');
  await leitor.locator('#conta-handle-salvar').click();
  await expect(leitor.locator('#conta-entrada')).toBeHidden();

  // 2. Configurações → Perfil (#pane-perfil) exibe @handle e permite edição
  await leitor.evaluate(() => window.__teste.abrirPerfilConfig());
  await expect(leitor.locator('#pane-perfil')).toBeVisible();
  await expect(leitor.locator('#perfil-hero-handle')).toHaveText('@bruno.costa');
  await expect(leitor.locator('#perfil-hero-nome')).toHaveText('Bruno Costa');
  await leitor.locator('#perfil-handle-input').fill('bruno.dev');
  await leitor.locator('#perfil-nome-input').fill('Bruno Dev');
  await expect(leitor.locator('#perfil-salvar-btn')).toBeEnabled();
  await leitor.locator('#perfil-salvar-btn').click();
  await expect(leitor.locator('#perfil-form-status')).toHaveText('Alterações salvas.');
  await expect(leitor.locator('#perfil-hero-handle')).toHaveText('@bruno.dev');
  await expect(leitor.locator('#perfil-hero-nome')).toHaveText('Bruno Dev');
  await leitor.evaluate(() => window.__teste.fecharConfig());

  await leitor.locator('#conta-abrir').click();
  await expect(leitor.locator('#menu-ayllu')).toBeVisible();
  await expect(leitor.locator('#conta-id')).toHaveText('@bruno.dev');
  await expect(leitor.locator('#conta-espacos')).toBeHidden();
  await leitor.keyboard.press('Escape');
  await expect(leitor.locator('#menu-ayllu')).toBeHidden();

  // 3. Dono cria equipe, adiciona projeto e convida leitor por @handle
  const clicar = (p, name) => p.locator('#conta-espacos').getByRole('button', { name, exact: true }).click();
  await dono.locator('#equipe-ativa').click();
  await dono.locator('#conta-menu').click();
  await expect(dono.locator('#conta-espacos')).toBeVisible();
  await dono.locator('#conta-espacos').getByLabel('Nome da equipe').fill('Oficina');
  await clicar(dono, 'Criar');
  await dono.locator('#conta-espacos').getByLabel('Nome do projeto').fill('Catálogo');
  await clicar(dono, 'Adicionar projeto');
  await expect(dono.locator('#conta-espacos').getByText('Permissões de Catálogo', { exact: true })).toBeVisible();

  await dono.locator('#conta-espacos').getByLabel('Identificador (@) do convidado').fill('@bruno.dev');
  await clicar(dono, 'Enviar convite');
  await expect(dono.locator('#espacos-status')).toContainText('Convite enviado para @bruno.dev.');
  await expect(dono.locator('#espacos-conteudo')).toContainText('@bruno.dev');

  // 4. Leitor recebe notificação persistente em #btn-notificacoes / #notif-painel e aceita
  await leitor.evaluate(() => window.__teste.notificacoes.atualizar());
  await expect(leitor.locator('#notif-badge')).toBeVisible();
  await expect(leitor.locator('#notif-badge')).toHaveText('1');
  await expect(leitor.locator('#btn-notificacoes')).toHaveClass(/\btem-nao-lidas\b/);

  // Fecha o toast efêmero para comprovar que a notificação persiste na Central
  const fecharToast = leitor.locator('#notif-toasts .notif-toast-fechar').first();
  if (await fecharToast.isVisible()) {
    await fecharToast.click();
    await expect(leitor.locator('#notif-toasts .notif-toast')).toHaveCount(0);
  }

  await leitor.locator('#btn-notificacoes').click();
  await expect(leitor.locator('#notif-painel')).toBeVisible();
  await expect(leitor.locator('#notif-lista')).toContainText('Oficina');
  await leitor.locator('#notif-painel').getByRole('button', { name: 'Aceitar', exact: true }).click();
  await expect(leitor.locator('#notif-status')).toContainText('Convite aceito!');
  await expect(leitor.locator('#notif-badge')).toBeHidden();
  await expect(leitor.locator('#notif-lista')).toContainText('Aceito');
  await leitor.locator('#notif-painel').evaluate(el => { if (el.matches(':popover-open')) el.hidePopover(); });

  // 5. Presença consentida e interrupção
  await leitor.locator('#equipe-ativa').click();
  await leitor.locator('#conta-menu').click();
  await expect(leitor.locator('#conta-espacos')).toBeVisible();
  await clicar(leitor, 'Oficina');
  await expect(leitor.locator('#espacos-conteudo h3')).toHaveText('Oficina');
  await expect(leitor.locator('#conta-espacos').getByText('Sem atividade compartilhada agora.')).toBeVisible();
  await expect(leitor.locator('#conta-espacos').getByText('Compartilhar atividade', { exact: true })).toHaveCount(0);

  await clicar(dono, 'Compartilhar atividade');
  await expect(dono.locator('#conta-espacos').getByText('frontend · executando')).toBeVisible();
  await dono.locator('#espacos-fechar').click();
  await expect(dono.locator('#conta-abrir')).toHaveClass(/compartilhando/);

  await clicar(leitor, 'Oficina');
  await expect(leitor.locator('#conta-espacos').getByText('frontend · executando')).toBeVisible();

  await dono.locator('#equipe-ativa').click();
  await dono.locator('#conta-menu').click();
  await clicar(dono, 'Parar de compartilhar atividade');
  await expect(dono.locator('#conta-abrir')).not.toHaveClass(/compartilhando/);

  await clicar(leitor, 'Oficina');
  await expect(leitor.locator('#conta-espacos').getByText('Sem atividade compartilhada agora.')).toBeVisible();

  // 6. Convite por link/código continua funcional lado a lado
  await clicar(dono, 'Meu espaço');
  await dono.locator('#conta-espacos').getByLabel('Nome da equipe').fill('Atelier');
  await clicar(dono, 'Criar');
  await clicar(dono, 'Gerar link de convite');
  const codigo = await dono.locator('#conta-espacos').getByLabel('Convite gerado').inputValue();
  expect(codigo).toMatch(/^ayllu:\/\/espaco\/[a-f0-9]{64}$/);

  await clicar(leitor, 'Meu espaço');
  await leitor.locator('#conta-espacos').getByLabel('Código do convite').fill(codigo);
  await clicar(leitor, 'Entrar');
  await expect(leitor.locator('#espacos-conteudo h3')).toHaveText('Atelier');

  expect(erros).toEqual([]);
});
