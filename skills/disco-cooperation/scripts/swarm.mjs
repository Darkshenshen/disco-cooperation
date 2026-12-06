#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { createSwarmRuntime } from './runtime.mjs';

try {
  const [command, ...args] = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--input' || !path.isAbsolute(args[1] ?? '')) throw new Error('仅接受 COMMAND --input ABS_JSON，必须提供 UTF-8 JSON 绝对路径');
  const file = args[1], stat = await fs.lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1 || stat.size > 65536) throw new Error('输入必须是小于64KiB的普通非链接 JSON 文件');
  const input = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/u, ''));
  const result = await createSwarmRuntime().run(command, input);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (command === 'life-check' && result.decision !== 'reuse') process.exitCode = 2;
} catch (error) {
  process.stderr.write(`Disco Cooperation：${error.message}\n`); process.exitCode = 1;
}
