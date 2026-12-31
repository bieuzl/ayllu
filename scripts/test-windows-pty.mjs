// Limite externo para sinalizar um ConPTY preso antes do timeout do executor.
import { spawn } from 'node:child_process';
const proc = spawn(process.execPath,['--test','--test-reporter=spec','--test-name-pattern=PTY real','tests/provider-terminal.test.js'],{stdio:'inherit'});
const limite = setTimeout(()=>{console.error('O teste do ConPTY ultrapassou 45 s.');proc.kill();},45000);
proc.on('exit',code=>{clearTimeout(limite);process.exitCode=code??1;});
