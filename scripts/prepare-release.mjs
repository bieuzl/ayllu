import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import semver from 'semver';

const [requested, ...extra] = process.argv.slice(2);
const { version: current } = JSON.parse(readFileSync('package.json', 'utf8'));
const increments = ['patch', 'minor', 'major'];
const version = requested === 'current' ? current : increments.includes(requested)
  ? semver.inc(current, requested)
  : requested;

if (extra.length || !version || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version) ||
    !semver.valid(version) || (requested !== 'current' && !semver.gt(version, current))) {
  console.error('Uso: npm run release:bump -- patch|minor|major|X.Y.Z|current\nInforme uma versão estável superior à atual ou use current para publicar a versão atual.');
  process.exit(1);
}

const tag = `v${version}`;
if (execFileSync('git', ['tag', '--list', tag], { encoding: 'utf8' }).trim()) {
  console.error(`A tag local ${tag} já existe.`);
  process.exit(1);
}

const manifests = ['package.json', 'package-lock.json'];
if (requested !== 'current') {
  const changes = execFileSync('git', ['status', '--porcelain', '--', ...manifests], { encoding: 'utf8' });
  if (changes.trim()) {
    console.error('Faça commit das alterações pendentes nos manifests antes de alterar a versão.');
    process.exit(1);
  }
  execFileSync(process.execPath, [process.env.npm_execpath, 'version', version, '--no-git-tag-version', '--ignore-scripts'], { stdio: 'inherit' });
  console.log(`git commit --only -m "Release ${tag}" -- package.json package-lock.json`);
} else {
  console.log('Faça commit das alterações que devem entrar na release antes de criar a tag.');
}

console.log(`git tag -a ${tag} -m "Ayllu ${tag}" && git push origin refs/tags/${tag}`);
