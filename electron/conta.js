import { espacosLocais, referenciaLocal } from './espacos-locais.js';
import { z } from 'zod';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { criarMemoriaSala } from './memoria-sala.js';
import { conectar } from './github-convite.js';
import { CSP_RETORNO, renderizarPaginaRetorno } from './retorno-html.js';

const executar = promisify(execFile);
const semArgs = ['estado','sair','cancelar','githubLocal','github','google','listar','metodos','reconectar','perfilConsultar','notificacoes'].map(acao=>z.strictObject({acao:z.literal(acao)}));
const nome = z.string().trim().min(1).max(64).regex(/^[\p{L}\p{M}\p{N} _.'-]+$/u);
const handle = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/);
const avatarUrl = z.union([
  z.string().max(500).regex(/^https:\/\//),
  z.string().max(98304).regex(/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/)
]).nullable();
const cargo = z.string().trim().max(48).regex(/^[^\p{Cc}]*$/u).nullable();
const bio = z.string().trim().max(160).regex(/^[^\p{Cc}]*$/u).nullable();
const email = z.email().max(254);
const id = z.uuid();
const papel = z.enum(['admin','colaborador','observador']);
const atividade = z.strictObject({
  funcao:z.enum(['diretor','prompt','release','qa','design','frontend','backend','integracao','agente']),
  estado:z.enum(['aguardando','executando','pausado','concluido','erro','disponivel'])
});
// A foto fica fora dos dados sincronizados e do cache de sessão.
const miniatura = z.base64().min(128).max(96 * 1024).startsWith('/9j/');
const donoFoto = z.union([id, z.string().regex(/^github:\d{1,20}$/)]);
const pedido = z.discriminatedUnion('acao',[
  ...semArgs,
  z.strictObject({acao:z.literal('fotoConsultar'),conta:donoFoto}),
  z.strictObject({acao:z.literal('fotoSalvar'),conta:donoFoto,foto:miniatura.nullable()}),
  ...['vincular','desvincular'].map(acao=>z.strictObject({acao:z.literal(acao),espaco:id,local:referenciaLocal})),
  z.strictObject({acao:z.literal('email'),email}),
  z.strictObject({acao:z.literal('verificar'),email,token:z.string().regex(/^\d{6,10}$/)}),
  z.strictObject({acao:z.literal('criar'),nome}),
  z.strictObject({acao:z.literal('entrar'),codigo:z.string().regex(/^[a-f0-9]{64}$/)}),
  z.strictObject({acao:z.literal('consultar'),espaco:id}),
  z.strictObject({acao:z.literal('projeto'),espaco:id,nome}),
  z.strictObject({acao:z.literal('convidar'),espaco:id,papel,email:email.optional()}),
  z.strictObject({acao:z.literal('convidarHandle'),espaco:id,papel,handle}),
  z.strictObject({acao:z.literal('revogar'),espaco:id,convite:id}),
  z.strictObject({acao:z.literal('papel'),espaco:id,membro:id,papel}),
  z.strictObject({acao:z.literal('remover'),espaco:id,membro:id}),
  z.strictObject({acao:z.literal('excluir'),espaco:id}),
  z.strictObject({acao:z.literal('acesso'),espaco:id,projeto:id,membro:id,acesso:z.enum(['herdar','nenhum','observador','colaborador'])}),
  z.strictObject({acao:z.literal('presenca'),espaco:id,projeto:id,agentes:z.array(atividade).max(100)}),
  z.strictObject({acao:z.literal('pausar'),espaco:id,projeto:id}),
  z.strictObject({acao:z.literal('perfilSalvar'),handle,nome:nome.optional(),avatarUrl:avatarUrl.optional(),cargo:cargo.optional(),bio:bio.optional()}),
  z.strictObject({acao:z.literal('buscarPerfis'),termo:z.string().trim().min(1).max(40)}),
  z.strictObject({acao:z.literal('marcarNotificacao'),id:id.optional(),todas:z.boolean().optional()}),
  z.strictObject({acao:z.literal('responderConvite'),notificacao:id,decisao:z.enum(['aceitar','recusar'])})
]);
class Aviso extends Error {}
const exigir = (condicao,texto)=>{if(!condicao) throw new Aviso(texto);};
const mensagemRede = 'Não foi possível conectar. Confira a internet e tente novamente.';
const configNuvem = z.strictObject({
  url:z.string().regex(/^https:\/\/[a-z0-9-]+\.supabase\.co$/),
  chave:z.string().regex(/^sb_publishable_[a-zA-Z0-9_-]{12,}$/)
});
export function configuracao(env=process.env) {
  if(env.AYLLU_TEST_DESKTOP==='1' && env.AYLLU_TEST_CONTA_LOCAL==='1')return null;
  const r=configNuvem.safeParse({url:env.AYLLU_SUPABASE_URL,chave:env.AYLLU_SUPABASE_PUBLISHABLE_KEY});
  if(r.success)return r.data;
  if(env.AYLLU_SUPABASE_URL!==undefined||env.AYLLU_SUPABASE_PUBLISHABLE_KEY!==undefined)return null;
  const arquivo=new URL('./nuvem-publica.json',import.meta.url);
  if(!fs.existsSync(arquivo))return null;
  try {return configNuvem.parse(JSON.parse(fs.readFileSync(arquivo,'utf8')));}
  catch {return null;}
}

export async function metodosEntrada(config, requisitar=fetch) {
  if(!config)return process.env.AYLLU_TEST_CONTA_LOCAL==='1'?['github','google']:['github'];
  const resposta=await requisitar(config.url+'/auth/v1/settings',{
    headers:{apikey:config.chave},redirect:'error',signal:AbortSignal.timeout(6000)
  });
  exigir(resposta.ok,'O serviço de contas está indisponível. Tente novamente.');
  const {external}=await resposta.json();
  const ativos=['github','google'].filter(k=>external?.[k]===true);
  exigir(ativos.length,'Ainda não há um método de entrada ativo para esta equipe.');
  return ativos;
}

export async function perfilGithub(bin,signal) {
  const env={GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1'};
  for (const k of ['PATH','HOME','USERPROFILE','SystemRoot','WINDIR','TMPDIR','TEMP','APPDATA','LOCALAPPDATA','XDG_CONFIG_HOME','GH_CONFIG_DIR','HTTPS_PROXY','NO_PROXY','SSL_CERT_FILE']) {
    if(process.env[k]) env[k]=process.env[k];
  }
  const {stdout}=await executar(bin,['api','--hostname','github.com','user','--jq','{id: .id, login: .login}'],
    {env,signal,timeout:12000,maxBuffer:4096,windowsHide:true});
  const u=z.object({id:z.number().int().positive(),login:z.string().regex(/^[a-zA-Z0-9-]{1,39}$/)}).parse(JSON.parse(stdout));
  return {id:'github:'+u.id,nome:u.login,origem:'github'};
}

// URL de retorno efêmera. Somente o processo principal possui o verificador PKCE.
async function entrarComRetorno(client,pedido,abrir,signal,notificar,focar) {
  const rota='/ayllu/'+randomUUID();
  const server=createServer();
  try {
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const host='127.0.0.1:'+server.address().port;
    const redirectTo='http://'+host+rota;
    let url;
    if(pedido.acao==='email'){
      const {error}=await client.auth.signInWithOtp({email:pedido.email,options:{emailRedirectTo:redirectTo}});
      if(error?.status===429)throw new Aviso('Limite de envios atingido. Aguarde e tente de novo.');
      if(error?.code==='email_address_not_authorized')throw new Aviso('O serviço de e-mail está restrito à organização do Supabase. Configure SMTP para aceitar outros endereços.');
      exigir(!error,'Não foi possível enviar o e-mail de acesso. Confira o endereço e tente novamente.');
    }else{
      const {data,error}=await client.auth.signInWithOAuth({
        provider:pedido.acao,
        options:{redirectTo,skipBrowserRedirect:true,...(pedido.acao==='github'?{scopes:'read:user user:email'}:{})}
      });
      exigir(!error && data.url,'Login indisponível para este provedor.');
      url=new URL(data.url);
      exigir(url.protocol==='https:' && url.hostname.endsWith('.supabase.co') && url.pathname==='/auth/v1/authorize','Endereço de login inválido.');
    }
    signal.throwIfAborted();
    const code=await new Promise((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
      server.on('request',(req,res)=>{
        if(!req.url?.startsWith('/') || !URL.canParse(req.url,redirectTo)) {res.writeHead(400).end();return;}
        const u=new URL(req.url,redirectTo);
        if(req.method!=='GET'||req.headers.host!==host||u.origin!=='http://'+host||u.pathname!==rota){
          res.writeHead(404).end(); return;
        }
        const valor=u.searchParams.get('code');
        const ok=Boolean(valor && valor.length<=1024);
        const corpo=Buffer.from(renderizarPaginaRetorno({provedor:pedido.acao,ok}),'utf8');
        res.writeHead(200,{
          'Content-Type':'text/html; charset=utf-8',
          'Content-Length':String(corpo.length),
          'Connection':'close',
          'Cache-Control':'no-store',
          'Referrer-Policy':'no-referrer',
          'Content-Security-Policy':CSP_RETORNO
        });
        res.end(corpo,()=>{
          try { focar?.(); } catch {}
          if(ok) resolve(valor);
          else reject(new Aviso('Login cancelado ou recusado.'));
        });
      });
      if(url) abrir(url.href).catch(reject);
      else notificar('email-enviado');
    });
    return client.auth.exchangeCodeForSession(code);
  } finally { server.close(); server.closeAllConnections(); }
}

export function criarConta({dir,cofre,localizar,abrir,focar,config=configuracao()}) {
  const arquivo=path.join(dir,'conta-usuario.json');
  const {disponivel:cofreSeguro}=criarMemoriaSala(dir,cofre);
  let perfil=null, cliente, controle, restaurado=false, geracao=0, cachedEspacos=[], falhaRapidaRefresh=false;
  const estado=()=>({
    perfil,
    nuvem:!!config || (process.env.AYLLU_TEST_DESKTOP==='1' && process.env.AYLLU_TEST_CONTA_LOCAL==='1'),
    githubLocal:false,
    offline:!!perfil?.offline
  });
  function fotoLocal(p) {
    exigir(perfil && p.conta===perfil.id,'A conta mudou. Abra o perfil novamente.');
    const arquivoFoto=path.join(dir,'foto-'+perfil.id.replace(':','-')+'.bin');
    try {
      if(p.acao==='fotoConsultar'){
        const info=fs.lstatSync(arquivoFoto,{throwIfNoEntry:false});
        if(!info) return {foto:null};
        exigir(info.isFile() && info.size<=256*1024 && cofreSeguro(),'Não foi possível ler a foto local.');
        const dados=JSON.parse(cofre.decryptString(fs.readFileSync(arquivoFoto)));
        exigir(dados.conta===perfil.id,'Esta foto pertence a outra conta.');
        return {foto:miniatura.parse(dados.foto)};
      }
      if(p.foto===null) {
        fs.rmSync(arquivoFoto,{force:true});
      } else {
        exigir(cofreSeguro(),'Desbloqueie o cofre do sistema para salvar sua foto.');
        const bytes=cofre.encryptString(JSON.stringify({conta:perfil.id,foto:p.foto}));
        const temp=arquivoFoto+'.'+randomUUID();
        try {
          fs.writeFileSync(temp,bytes,{flag:'wx',mode:0o600,flush:true});
          fs.renameSync(temp,arquivoFoto);
        } finally {fs.rmSync(temp,{force:true});}
      }
      return {};
    } catch(e) {
      if(e instanceof Aviso) throw e;
      throw new Aviso('Não foi possível acessar a foto neste computador.');
    }
  }
  function erroAutenticacaoPermanente(err) {
    if(!err) return false;
    if([400,401,403].includes(err.status)) return true;
    const texto=`${err.code||''} ${err.message||''}`;
    return /invalid_grant|refresh_token|already used/i.test(texto);
  }
  function invalidar() {
    geracao++;
    try { cliente?.auth?.stopAutoRefresh?.(); } catch {}
    cliente=null;perfil=null;cachedEspacos=[];restaurado=true;
    fs.rmSync(arquivo,{force:true});
  }
  function lerArquivo() {
    if(!fs.existsSync(arquivo)) return null;
    try { return JSON.parse(fs.readFileSync(arquivo,'utf8')); }
    catch { return null; }
  }
  function decifrarCache(anterior) {
    if(!anterior?.cache || !cofreSeguro()) return null;
    try {
      const bruto=cofre.decryptString(Buffer.from(anterior.cache,'base64'));
      if(!bruto) return null;
      const parsed=JSON.parse(bruto);
      if(!parsed || typeof parsed!=='object' || !parsed.perfil?.id) return null;
      return {
        perfil:parsed.perfil,
        espacos:Array.isArray(parsed.espacos) ? parsed.espacos : []
      };
    } catch { return null; }
  }
  function salvar(valor) {
    const tmp=arquivo+'.'+randomUUID();
    try {
      fs.writeFileSync(tmp,JSON.stringify(valor),{flag:'wx',mode:0o600,flush:true});
      fs.renameSync(tmp,arquivo);
    } finally { fs.rmSync(tmp,{force:true}); }
  }
  function persistir(token,cacheDados) {
    exigir(cofreSeguro(),'Desbloqueie o cofre do sistema para entrar.');
    const registro={origem:config.url,dados:cofre.encryptString(token).toString('base64')};
    if(cacheDados?.perfil){
      const {offline:_ignorar,...perfilBase}=cacheDados.perfil;
      registro.cache=cofre.encryptString(JSON.stringify({
        perfil:perfilBase,
        espacos:Array.isArray(cacheDados.espacos) ? cacheDados.espacos : []
      })).toString('base64');
    }
    salvar(registro);
  }
  function atualizarCache() {
    if(!config || !perfil || perfil.origem!=='nuvem' || !cofreSeguro()) return;
    const anterior=lerArquivo();
    if(!anterior || anterior.origem!==config.url || !anterior.dados) return;
    const {offline:_ignorar,...perfilBase}=perfil;
    try {
      salvar({
        ...anterior,
        cache:cofre.encryptString(JSON.stringify({
          perfil:perfilBase,
          espacos:cachedEspacos
        })).toString('base64')
      });
    } catch {}
  }
  function avatarValido(valor) {
    if(typeof valor!=='string') return null;
    return avatarUrl.safeParse(valor).success ? valor : null;
  }
  function montarPerfil(user,dadosPerfil,sugerido) {
    const nRaw=dadosPerfil?.nome || user.user_metadata?.user_name || user.user_metadata?.full_name || user.email?.split('@')[0];
    const nomeValido=nome.safeParse(nRaw).success ? nRaw.trim() : 'Integrante';
    const provRaw=dadosPerfil?.provedor || user.app_metadata?.provider || 'github';
    const provedor=['github','google','email'].includes(provRaw) ? provRaw : 'github';
    const avatarFinal=dadosPerfil && Object.hasOwn(dadosPerfil,'avatarUrl')
      ? avatarValido(dadosPerfil.avatarUrl)
      : avatarValido(user.user_metadata?.avatar_url || user.user_metadata?.picture || null);
    const resultado={
      id:user.id,
      nome:nomeValido,
      handle:typeof dadosPerfil?.handle==='string' ? dadosPerfil.handle : null,
      provedor,
      avatarUrl:avatarFinal,
      cargo:typeof dadosPerfil?.cargo==='string' ? dadosPerfil.cargo : null,
      bio:typeof dadosPerfil?.bio==='string' ? dadosPerfil.bio : null,
      criadoEm:dadosPerfil?.criadoEm || user.created_at || null,
      ...(typeof dadosPerfil?.atualizado==='string' ? {atualizado:dadosPerfil.atualizado} : {}),
      origem:'nuvem',
      offline:false
    };
    if(typeof sugerido==='string' && sugerido) resultado.sugerido=sugerido;
    return resultado;
  }
  function mesclarPerfil(atual,remoto) {
    return {
      ...atual,
      handle:remoto.handle ?? atual.handle,
      nome:remoto.nome ?? atual.nome,
      provedor:remoto.provedor ?? atual.provedor,
      avatarUrl:Object.hasOwn(remoto,'avatarUrl') ? avatarValido(remoto.avatarUrl) : atual.avatarUrl,
      cargo:Object.hasOwn(remoto,'cargo') ? (typeof remoto.cargo==='string' ? remoto.cargo : null) : (atual.cargo ?? null),
      bio:Object.hasOwn(remoto,'bio') ? (typeof remoto.bio==='string' ? remoto.bio : null) : (atual.bio ?? null),
      criadoEm:Object.hasOwn(remoto,'criadoEm') ? (remoto.criadoEm ?? atual.criadoEm ?? null) : (atual.criadoEm ?? null),
      atualizado:Object.hasOwn(remoto,'atualizado') ? (remoto.atualizado ?? atual.atualizado ?? null) : (atual.atualizado ?? null)
    };
  }
  async function nuvem() {
    exigir(config,'A conta na nuvem não está configurada nesta versão.');
    exigir(cofreSeguro(),'Desbloqueie o cofre do sistema para entrar.');
    if(cliente) return cliente;
    const {createClient}=await import('@supabase/supabase-js');
    const client=createClient(config.url,config.chave,{
      auth:{flowType:'pkce',persistSession:false,detectSessionInUrl:false,autoRefreshToken:true},
      global:{
        fetch:async (url,opts={})=>{
          const reqSignal=AbortSignal.any([
            AbortSignal.timeout(falhaRapidaRefresh ? 6000 : 15000),
            ...(opts.signal?[opts.signal]:[])
          ]);
          try {
            const res=await fetch(url,{...opts,signal:reqSignal});
            if(falhaRapidaRefresh && res.status>=500 && String(url).includes('/auth/v1/token')){
              return new Response(JSON.stringify({message:'offline'}),{
                status:599,
                headers:{'Content-Type':'application/json'}
              });
            }
            return res;
          } catch(e) {
            if(falhaRapidaRefresh && String(url).includes('/auth/v1/token')){
              return new Response(JSON.stringify({message:'offline'}),{
                status:599,
                headers:{'Content-Type':'application/json'}
              });
            }
            throw e;
          }
        }
      }
    });
    client.auth.onAuthStateChange((event,session)=>{
      if(cliente!==client||perfil?.origem!=='nuvem')return;
      if(event==='SIGNED_OUT')invalidar();
      if(event==='TOKEN_REFRESHED' && session){
        try { persistir(session.refresh_token,{perfil,espacos:cachedEspacos}); } catch { invalidar(); }
      }
    });
    return cliente=client;
  }
  async function aceitar(client,resultado,signal,espacosAnteriores) {
    if(resultado.error?.status===429) throw new Aviso('Muitas tentativas. Aguarde antes de pedir outro código.');
    exigir(!resultado.error && resultado.data.session,'A sessão expirou ou o código é inválido. Tente novamente.');
    signal.throwIfAborted();
    const {data:{user},error}=await client.auth.getUser();
    signal.throwIfAborted();
    if(error && erroAutenticacaoPermanente(error)){
      const err=new Aviso('Não foi possível validar esta conta.');
      err.status=error.status;
      err.code=error.code;
      throw err;
    }
    exigir(!error&&user&&cliente===client,'Não foi possível validar esta conta.');
    let dadosPerfil=null, sugerido;
    try {
      const consulta=await client.rpc('ayllu_espacos',{pedido:{acao:'perfilConsultar'}});
      if(!consulta.error && consulta.data && typeof consulta.data==='object'){
        dadosPerfil=consulta.data.perfil || null;
        if(typeof consulta.data.sugerido==='string') sugerido=consulta.data.sugerido;
      }
    } catch {}
    signal.throwIfAborted();
    exigir(cliente===client,'Não foi possível validar esta conta.');
    if(Array.isArray(espacosAnteriores)) cachedEspacos=espacosAnteriores;
    else cachedEspacos=[];
    perfil=montarPerfil(user,dadosPerfil,sugerido);
    persistir(resultado.data.session.refresh_token,{perfil,espacos:cachedEspacos});
    return estado();
  }
  async function restaurarNuvem(anterior,signal,modo) {
    const cacheSalvo=decifrarCache(anterior);
    const client=await nuvem();
    const refresh_token=cofre.decryptString(Buffer.from(anterior.dados,'base64'));
    let res;
    falhaRapidaRefresh=true;
    try {
      res=await client.auth.refreshSession({refresh_token});
    } catch(e) {
      if(signal.aborted) throw e;
      res={data:{session:null,user:null},error:e};
    } finally {
      falhaRapidaRefresh=false;
    }
    signal.throwIfAborted();
    if(res.error || !res.data?.session){
      if(erroAutenticacaoPermanente(res.error)){
        invalidar();
        if(modo==='reconectar') return {sessaoEncerrada:true};
        return {dados:estado()};
      }
      try { client.auth.stopAutoRefresh?.(); } catch {}
      if(cliente===client) cliente=null;
      if(cacheSalvo?.perfil){
        perfil={...cacheSalvo.perfil,offline:true};
        cachedEspacos=cacheSalvo.espacos;
        restaurado=false;
        if(modo==='reconectar') throw new Aviso(mensagemRede);
        return {
          dados:{
            ...estado(),
            offline:true,
            aviso:'Sem internet. Trabalhando localmente com sua conta em cache.'
          }
        };
      }
      restaurado=false;
      if(modo==='reconectar') throw new Aviso(mensagemRede);
      return {
        dados:{
          ...estado(),
          aviso:'Não foi possível restaurar a conta. Você pode continuar localmente.'
        }
      };
    }
    try {
      const espacosCache=cacheSalvo?.perfil?.id===res.data.session.user?.id ? cacheSalvo.espacos : [];
      const dados=await aceitar(client,res,signal,espacosCache);
      restaurado=true;
      return {dados};
    } catch(e) {
      if(signal.aborted) throw e;
      if(erroAutenticacaoPermanente(e)){
        invalidar();
        if(modo==='reconectar') return {sessaoEncerrada:true};
        return {dados:estado()};
      }
      try { client.auth.stopAutoRefresh?.(); } catch {}
      if(cliente===client) cliente=null;
      if(cacheSalvo?.perfil){
        perfil={...cacheSalvo.perfil,offline:true};
        cachedEspacos=cacheSalvo.espacos;
        restaurado=false;
        if(modo==='reconectar') throw new Aviso(mensagemRede);
        return {
          dados:{
            ...estado(),
            offline:true,
            aviso:'Sem internet. Trabalhando localmente com sua conta em cache.'
          }
        };
      }
      throw e;
    }
  }
  async function auth(p,signal,codigo) {
    if(p.acao==='estado'){
      if(restaurado||perfil) return estado();
      restaurado=true;
      const anterior=lerArquivo();
      if(anterior){
        if(anterior.origem==='github'){
          const u=await perfilGithub(localizar('gh'),signal);
          signal.throwIfAborted();
          if(u.id===anterior.id) perfil=u;
        } else if(config && anterior.origem===config.url && anterior.dados) {
          const {dados}=await restaurarNuvem(anterior,signal,'estado');
          return dados;
        }
      }
      if(!perfil && process.env.AYLLU_TEST_DESKTOP==='1' && process.env.AYLLU_TEST_CONTA_EXIGIR!=='1' && process.env.AYLLU_TEST_SUPABASE!=='1' && process.env.AYLLU_TEST_CONTA_LOCAL!=='1'){
        perfil={
          id:'00000000-0000-4000-8000-000000000001',
          nome:'Integrante Teste',
          handle:'integrante.teste',
          provedor:'github',
          origem:'nuvem',
          offline:true
        };
      }
      return estado();
    }
    if(p.acao==='reconectar'){
      exigir(config,'A conta na nuvem não está configurada nesta versão.');
      const anterior=lerArquivo();
      exigir(anterior && anterior.origem===config.url && anterior.dados,'Nenhuma conta salva para reconectar.');
      const resultado=await restaurarNuvem(anterior,signal,'reconectar');
      if(resultado.sessaoEncerrada) return {__sessaoEncerrada:true};
      return resultado.dados;
    }
    exigir(!perfil,'Saia da conta atual antes de entrar em outra.');
    if(p.acao==='githubLocal'||(!config && p.acao==='github')){
      const bin=localizar('gh');
      exigir(bin,'Instale o GitHub CLI (gh) e reinicie o Ayllu para entrar.');
      let u;
      try { u=await perfilGithub(bin,signal); }
      catch {
        signal.throwIfAborted();
        exigir(await conectar(bin,signal,codigo),'Não foi possível entrar pelo GitHub CLI.');
        u=await perfilGithub(bin,signal);
      }
      signal.throwIfAborted();
      salvar({origem:'github',id:u.id});
      perfil=u;
      return estado();
    }
    const client=await nuvem();
    signal.throwIfAborted();
    const res=p.acao==='verificar' ? await client.auth.verifyOtp({email:p.email,token:p.token,type:'email'})
      : await entrarComRetorno(client,p,abrir,signal,codigo,focar);
    return aceitar(client,res,signal);
  }
  function cancelar() {controle?.abort();geracao++;}
  async function executarPedido(entrada,codigo=()=>{}) {
    const dados=pedido.safeParse(entrada);
    if(!dados.success) return {ok:false,erro:'Confira os campos e tente novamente.'};
    const p=dados.data;
    if(p.acao==='marcarNotificacao' && !p.id && p.todas!==true) return {ok:false,erro:'Confira os campos e tente novamente.'};
    try {
      // Trate aqui, antes do roteamento dos pedidos para a nuvem ou espaços locais.
      if(p.acao==='fotoConsultar'||p.acao==='fotoSalvar')return {ok:true,dados:fotoLocal(p)};
      if(p.acao==='metodos')return {ok:true,dados:await metodosEntrada(config)};
      if(p.acao==='cancelar'){ cancelar();return {ok:true}; }
      if(p.acao==='sair'){
        cancelar();
        const anterior=cliente;
        invalidar();
        if(anterior){
          const falhou=await anterior.auth.signOut({scope:'local'}).then(r=>!!r.error,()=>true);
          if(falhou)return {ok:true,dados:{...estado(),aviso:'Você saiu neste computador. Não foi possível confirmar a saída no servidor.'}};
        }
        return {ok:true,dados:estado()};
      }
      if(['githubLocal','github','google','email','verificar','estado','reconectar'].includes(p.acao)){
        if(p.acao==='estado' && controle) return {ok:true,dados:estado()};
        exigir(!controle,'Já existe um login em andamento.');
        controle=new AbortController();
        const signal=AbortSignal.any([controle.signal,AbortSignal.timeout(p.acao==='email'?600000:180000)]);
        try {
          const out=await auth(p,signal,codigo);
          if(out?.__sessaoEncerrada) return {ok:false,sessaoEncerrada:true,erro:'Sua sessão terminou. Entre novamente.'};
          return {ok:true,dados:out};
        }
        catch(e) {
          if(p.acao==='estado') {restaurado=false;return {ok:true,dados:{...estado(),aviso:'Não foi possível restaurar a conta. Você pode continuar localmente.'}};}
          if(signal.aborted) throw new Aviso('Login encerrado. Tente novamente.');
          throw e;
        } finally {controle=null;}
      }
      if(perfil?.origem==='github'){
        exigir(['criar','listar','consultar','excluir','vincular','desvincular'].includes(p.acao),'O espaço pessoal não aceita operações de equipe.');
        try { return {ok:true,dados:espacosLocais(dir,perfil.id,p)}; }
        catch { throw new Aviso('Não foi possível acessar o espaço neste computador.'); }
      }
      exigir(!['vincular','desvincular'].includes(p.acao),'Escolha um espaço pessoal.');
      if(perfil?.origem==='nuvem' && perfil?.offline===true){
        if(p.acao==='listar') return {ok:true,dados:{espacos:cachedEspacos||[],offline:true}};
        if(p.acao==='buscarPerfis') return {ok:true,dados:{perfis:[],offline:true}};
        throw new Aviso(mensagemRede);
      }
      exigir(perfil?.origem==='nuvem'&&cliente,'Entre com uma conta da equipe.');
      const atual=geracao;
      const sessao=cliente;
      let res=await sessao.rpc('ayllu_espacos',{pedido:p});
      if(sessao===cliente && res.status===401 && res.error?.message!=='Conta indisponível'){
        falhaRapidaRefresh=true;
        let renovada;
        try {
          renovada=await sessao.auth.refreshSession().catch(()=>({data:{session:null},error:new Error('refresh')}));
        } finally {
          falhaRapidaRefresh=false;
        }
        if(sessao===cliente && !renovada.error && renovada.data?.session){
          try { persistir(renovada.data.session.refresh_token,{perfil,espacos:cachedEspacos}); } catch {}
          res=await sessao.rpc('ayllu_espacos',{pedido:p});
        }
      }
      const {data,error,status}=res;
      if(sessao===cliente && (status===401||error?.message==='Conta indisponível'))invalidar();
      if(!perfil)return {ok:false,sessaoEncerrada:true,erro:'Sua sessão terminou. Entre novamente.'};
      if(error && (!status || status===0) && !error.code) throw new Aviso(mensagemRede);
      if(error?.code==='23505'){
        throw new Aviso(p.acao==='perfilSalvar' ? 'Este @ já está em uso. Escolha outro.' : 'Já existe um projeto com esse nome.');
      }
      if(error?.code==='PGRST202')throw new Aviso('O serviço de equipes ainda não foi configurado neste projeto.');
      exigir(atual===geracao&&perfil,'A conta mudou.');
      if(error){
        if(error.code==='P0001'){
          if(/Usuario nao encontrado/i.test(error.message)) throw new Aviso('Nenhuma conta encontrada com esse @.');
          if(/Integrante ja participa/i.test(error.message)) throw new Aviso('Essa pessoa já faz parte da equipe.');
          if(/Handle inv[aá]lido/i.test(error.message)) throw new Aviso('Escolha um @ válido (3 a 24 caracteres).');
          if(/Avatar inv[aá]lido/i.test(error.message)) throw new Aviso('Foto de perfil inválida. Escolha outra imagem.');
          if(/Cargo inv[aá]lido/i.test(error.message)) throw new Aviso('Cargo inválido (máximo de 48 caracteres).');
          if(/Bio inv[aá]lida/i.test(error.message)) throw new Aviso('Bio inválida (máximo de 160 caracteres).');
          throw new Aviso('Acesso negado ou convite inválido, expirado ou já utilizado.');
        }
        throw new Aviso('Não foi possível atualizar os espaços. Tente novamente.');
      }
      if(p.acao==='listar' && Array.isArray(data?.espacos)){
        cachedEspacos=data.espacos;
        atualizarCache();
      } else if(p.acao==='perfilSalvar' && data?.perfil){
        perfil=mesclarPerfil(perfil,data.perfil);
        delete perfil.sugerido;
        atualizarCache();
      } else if(p.acao==='perfilConsultar' && data && typeof data==='object'){
        if(data.perfil){
          perfil=mesclarPerfil(perfil,data.perfil);
          delete perfil.sugerido;
          atualizarCache();
        } else if(typeof data.sugerido==='string' && data.sugerido){
          perfil={...perfil,sugerido:data.sugerido};
          atualizarCache();
        }
      }
      return {ok:true,dados:data};
    } catch(e) {return {ok:false,erro:e instanceof Aviso?e.message:mensagemRede};}
  }
  return {executar:executarPedido,cancelar};
}
