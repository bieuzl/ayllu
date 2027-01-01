// Diagnóstico sem privilégios. Nunca aceita credenciais de administração.
import { configuracao,metodosEntrada } from '../electron/conta.js';
import { writeFileSync,renameSync,rmSync } from 'node:fs';
import {randomUUID} from 'node:crypto';

async function verificar(){
  const salvar=process.argv.includes('--salvar');
  const config=configuracao();
  if(!config)throw Error('Defina a URL e a chave pública do Supabase para verificar o projeto.');
  if(salvar&&(!process.env.AYLLU_SUPABASE_URL||!process.env.AYLLU_SUPABASE_PUBLISHABLE_KEY))
    throw Error('Informe as duas variáveis públicas para gravar a configuração.');
  const metodos=await metodosEntrada(config);
  const callback=config.url+'/auth/v1/callback';
  console.log('Métodos habilitados no Auth — '+metodos.join(', '));
  if(metodos.includes('github')){
    console.log('GitHub: ativo para entrada de equipes.');
  }else{
    console.log('GitHub: pendente no Supabase Auth.\n  1. Crie um GitHub OAuth App em https://github.com/settings/developers com callback '+callback+'\n  2. Ative o provedor GitHub no painel Auth do Supabase com Client ID e Client Secret.');
  }
  if(metodos.includes('google')){
    console.log('Google: ativo para entrada de equipes.');
  }else{
    console.log('Google: pendente no Supabase Auth.\n  1. Crie credenciais OAuth 2.0 no Google Cloud Console com redirect URI '+callback+'\n  2. Ative o provedor Google no painel Auth do Supabase com Client ID e Client Secret.');
  }
  const resposta=await fetch(config.url+'/rest/v1/rpc/ayllu_espacos',{
    method:'POST',headers:{apikey:config.chave,'Content-Type':'application/json'},
    body:JSON.stringify({pedido:{acao:'listar'}}),redirect:'error',signal:AbortSignal.timeout(10000)
  });
  const erro=await resposta.json().catch(()=>null);
  if(resposta.ok)throw Error('A consulta de equipes aceitou um acesso anônimo. Revise a migração.');
  if(![401,403].includes(resposta.status)||erro?.code!=='42501')
    throw Error('Não foi possível confirmar a função ayllu_espacos e suas permissões. Verifique a migração e a API de dados.');
  console.log('O banco bloqueou a consulta de equipes sem autenticação.');
  if(salvar){
    const destino=new URL('../electron/nuvem-publica.json',import.meta.url);
    const temporario=new URL(destino.href+'.'+randomUUID());
    try{
      writeFileSync(temporario,JSON.stringify(config,null,2)+'\n',{mode:0o600,flag:'wx',flush:true});
      renameSync(temporario,destino);
    }finally{rmSync(temporario,{force:true});}
    console.log('Configuração pública gravada. Reinicie o Ayllu.');
  }
  console.log('O diagnóstico não envia e-mails nem testa contas autenticadas.');
}
verificar().catch(e=>{console.error(e.message);process.exitCode=1;});
