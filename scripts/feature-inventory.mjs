import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const read = path => readFileSync(path, 'utf8');
const migrationsPath = 'apps/server/migrations';
const migrations = JSON.parse(read(join(migrationsPath, 'meta/_journal.json'))).entries;
const sqlFiles = readdirSync(migrationsPath).filter(name => name.endsWith('.sql')).sort();
assert.deepEqual(migrations.map(entry => entry.tag + '.sql'), sqlFiles);
for (const [index, migration] of migrations.entries()) {
  assert.equal(migration.idx, index);
  if (index) assert.ok(migration.when > migrations[index - 1].when);
}

const serverDir = 'apps/server/src';
const routeFiles = readdirSync(serverDir).filter(name => name.endsWith('.ts')).sort();
const methods = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);
const routes = [];
const events = [];
const web = new Set();
for (const path of [...routeFiles.map(name => `${serverDir}/${name}`), 'apps/game-server/src/index.ts', 'apps/web/src/App.tsx']) {
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true,
    path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  function visit(node) {
    if (ts.isCallExpression(node)) {
      const arg = node.arguments[0];
      const method = ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '';
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      if (arg && ts.isStringLiteralLike(arg)) {
        if (ts.isPropertyAccessExpression(node.expression) && node.expression.expression.getText(source) === 'app' &&
            methods.has(method) && arg.text.startsWith('/')) {
          const prefix = /\/(adminRoutes|adminOperations)\.ts$/.test(path) ? '/api/admin' : '';
          routes.push({ method: method.toUpperCase(), path: prefix + arg.text, source: `${path}:${line}` });
        }
        if ((method === 'on' || method === 'emit' || node.expression.getText(source) === 'event') &&
            arg.text.includes(':')) {
          events.push({ event: arg.text, direction: method === 'emit' ? 'emit' : 'receive', source: `${path}:${line}` });
        }
      }
    }
    if (path.endsWith('App.tsx') && ts.isStringLiteralLike(node) && /^\/[a-z/-]*$/.test(node.text)) web.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
}

console.log(JSON.stringify({
  webRouteLiterals: [...web].sort(),
  httpRoutes: routes,
  eventBindings: events,
  migrations: sqlFiles,
}, null, 2));
