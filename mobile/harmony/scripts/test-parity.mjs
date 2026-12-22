import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));
const repository = fileURLToPath(new URL('../../../', import.meta.url));
const compiler = process.env.TSC_PATH
  ? path.resolve(process.env.TSC_PATH)
  : path.join(repository, 'node_modules/typescript/lib/tsc.js');
if (!existsSync(compiler)) {
  console.error('请在 BIIN 仓库根目录安装锁定依赖，或用 TSC_PATH 指定 TypeScript 编译器。');
  process.exit(1);
}

const core = path.join(project, 'entry/src/main/ets/core');
const tests = path.join(project, 'tests');
const output = mkdtempSync(path.join(repository, '.test-biin-harmony-parity-'));
try {
  writeFileSync(path.join(output, 'package.json'), '{"type":"commonjs"}\n');
  const sources = readdirSync(core).filter(file => file.endsWith('.ts')).map(file => path.join(core, file));
  const compile = spawnSync(process.execPath, [
    compiler, '--strict', '--target', 'ES2019', '--module', 'commonjs', '--outDir', output, ...sources
  ], { cwd: repository, stdio: 'inherit' });
  if (compile.error) throw compile.error;
  process.exitCode = compile.status ?? 1;
  if (process.exitCode === 0) {
    const cases = readdirSync(tests).filter(file => file.endsWith('.test.cjs')).map(file => path.join(tests, file));
    const result = spawnSync(process.execPath, ['--test', ...cases], {
      cwd: repository,
      env: { ...process.env, TSC_PATH: compiler, CORE_BUILD_DIR: output },
      stdio: 'inherit'
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(output, { recursive: true, force: true });
}
