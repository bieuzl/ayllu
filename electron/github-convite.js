import { spawn } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import { publicacaoCodigo } from '../collaboration/codigo.js';
import { clonarGithub, ErroCloneGithub } from '../build-ts/src/services/github-clone.js';
import { criarLeituraGitLocal } from '../build-ts/src/services/git-read.js';
import { origemEquipe } from '../build-ts/src/services/team-code.js';

const acesso = { salaId: z.uuid(), repositorio: publicacaoCodigo.shape.repositorio };
const pedido = z.discriminatedUnion('acao', [
  z.strictObject({ acao:z.literal('origem'), projetoId:z.string().min(1).max(160) }),
  ...['estado','conectar','cancelar'].map(acao => z.strictObject({ acao:z.literal(acao), ...acesso })),
  z.strictObject({ acao:z.literal('clonar'), ...acesso,
    metodo:z.enum(['publico','cli','salvo','token']), token:z.string().max(400).optional() })
]);
const canal = 'ayllu:github-convite';
const cancelado = { ok:false, cancelado:true };
const falha = erro => ({ ok:false, erro });

// A CLI guarda a sessão no computador do convidado. Só o código de uso único
// chega à janela, nunca o restante da saída da CLI.
export function conectar(gh, signal, codigo) {
  return new Promise(resolve => {
    const env = { GH_NO_UPDATE_NOTIFIER:'1' };
    for (const chave of ['PATH','HOME','USERPROFILE','SystemRoot','WINDIR','TMPDIR','TMP','TEMP','APPDATA',
      'LOCALAPPDATA','XDG_CONFIG_HOME','GH_CONFIG_DIR','LANG','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE']) {
      if (process.env[chave]) env[chave] = process.env[chave];
    }
    const processo = spawn(gh, ['auth','login','--hostname','github.com','--web','--skip-ssh-key'], {
      signal, timeout:180000, windowsHide:true, stdio:['ignore','pipe','pipe'],
      env
    });
    let texto = '', enviado = false;
    function receber(bytes) {
      if (enviado || signal.aborted) return;
      texto = (texto + bytes).slice(-4096);
      const valor = stripVTControlCharacters(texto).match(/\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/)?.[0];
      if (valor) {
        enviado = true;
        codigo(valor);
      }
    }
    processo.stderr.on('data', receber);
    processo.stdout.on('data', receber);
    processo.on('error', () => resolve(false));
    processo.once('close', saida => resolve(saida === 0));
  });
}

export function registrarGithubConvite({ ipcMain, validar, oferta, servico, escolher }) {
  let operacao;
  ipcMain.removeHandler(canal);
  ipcMain.handle(canal, async (evento, entrada) => {
    try {
      validar(evento);
      if (!evento.senderFrame || evento.senderFrame !== evento.sender.mainFrame) return falha('Janela inválida.');
      const dados = pedido.parse(entrada);
      const { acao, salaId, repositorio } = dados;
      if (acao === 'origem') {
        const cwd = servico.pasta(dados.projetoId);
        if (cwd) {
          const repo = await origemEquipe(cwd, criarLeituraGitLocal(cwd, AbortSignal.timeout(4500))).catch(() => null);
          if (repo) return { ok:true, repositorio:repo };
        }
        return falha('Projeto sem origem válida no GitHub.');
      }
      const permissao = oferta(salaId, repositorio);
      if (!permissao || permissao.aborted) return falha('O repositório não está disponível nesta sala.');
      if (acao === 'estado') return {
        ok:true, cli:!!servico.localizar('gh'), autenticado:!!servico.status()?.cliAutenticada,
        salvo:!!servico.github()?.token
      };
      if (acao === 'cancelar') {
        if (operacao?.permissao === permissao) operacao.controle.abort();
        return cancelado;
      }
      if (operacao) return falha('Aguarde a operação em andamento.');
      const controle = new AbortController();
      const signal = AbortSignal.any([controle.signal, permissao]);
      operacao = { controle, permissao };
      try {
        if (acao === 'conectar') {
          const gh = servico.localizar('gh');
          if (!gh) return falha('Instale o GitHub CLI ou use um token.');
          const conectado = await conectar(gh, signal, valor => {
            if (!evento.sender.isDestroyed() && evento.senderFrame && evento.senderFrame === evento.sender.mainFrame) {
              evento.sender.send('ayllu:github-codigo', valor);
            }
          });
          if (signal.aborted) return cancelado;
          if (!conectado) return falha('Não foi possível conectar. Confira a autorização no GitHub e tente novamente.');
          await servico.atualizar();
          return signal.aborted ? cancelado : { ok:true };
        }
        const { metodo, token } = dados;
        const config = metodo === 'publico' ? undefined : metodo === 'cli' ? { metodo:'cli', token:'' } :
          { metodo:'token', token:metodo === 'salvo' ? servico.github()?.token : token };
        if (config?.metodo === 'token' && !config.token) return falha('Informe um token do GitHub.');
        const destino = await escolher(repositorio);
        if (signal.aborted || destino.canceled || !destino.filePaths[0]) return cancelado;
        const pasta = await clonarGithub({ repositorio, destino:destino.filePaths[0], config, signal,
          bloqueadas:servico.bloqueadas, localizar:servico.localizar });
        if (signal.aborted) return cancelado;
        try {
          return { ok:true, projetoId:servico.adicionar(pasta, repositorio.split('/')[1]) };
        } catch {
          return falha('Cópia baixada. Use “Adicionar pasta” para abrir o projeto no Ayllu.');
        }
      } catch (erro) {
        if (signal.aborted) return cancelado;
        if (erro instanceof ErroCloneGithub) return falha(erro.message);
        throw erro;
      } finally {
        operacao = null;
      }
    } catch {
      return falha('Não foi possível concluir a operação no GitHub.');
    }
  });
}
