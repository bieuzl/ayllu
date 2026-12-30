import { recuperarPerfil } from '../build-ts/src/db/recovery.js';

const [backup, destino, extra] = process.argv.slice(2);
if (!backup || !destino || extra) throw new Error('Uso: node scripts/recuperar-perfil.mjs <pasta-de-recuperação> <nova-pasta>');
recuperarPerfil(backup, destino);
console.log('Banco e cofre copiados para o novo perfil. A pasta original foi preservada.');
