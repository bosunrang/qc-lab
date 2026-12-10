'use strict';
const { readFileSync, readdirSync } = require('node:fs');
const path = require('node:path');
const { parse: parseCss } = require('postcss');
const selectorParser = require('postcss-selector-parser');
const ts = require('typescript');
const { DYNAMIC, joinValues, writtenValues, visitJsxAttributes } = require('./jsx-source.cjs');

const RENDERER = path.join(__dirname, '..', 'renderer');
const TSCONFIG = path.join(RENDERER, '..', '..', 'tsconfig.app-renderer.json');
const CLASS_SPACE = /[\t\n\f\r ]+/;

function selectorClasses(source, file) {
  const selectors = new Set();
  const names = new Set();
  // Chỉ lấy selector có khai báo áp dụng, kể cả quy tắc dùng & lồng bên trong.
  parseCss(source, { from: file }).walkDecls(declaration => {
    for (let rule = declaration.parent; rule; rule = rule.parent) {
      if (rule.type === 'rule') selectors.add(rule.selector);
    }
  });
  const parser = selectorParser(ast => {
    ast.walkClasses(node => { names.add(node.value); });
    ast.walkAttributes(node => {
      if (node.attribute === 'class' && node.operator === '~=') names.add(node.value);
      if (node.attribute === 'class' && node.operator === '=') {
        for (const name of node.value.split(CLASS_SPACE).filter(Boolean)) names.add(name);
      }
    });
  });
  for (const selector of selectors) parser.astSync(selector);
  return names;
}

function inlineClassExpression(value, expand) {
  if (value.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(value) && value.text === 'undefined')) return [''];
  if (ts.isArrowFunction(value) && !ts.isBlock(value.body)) return expand(value.body);
  if (!ts.isCallExpression(value) || !ts.isPropertyAccessExpression(value.expression)) return;
  const { name, expression: receiver } = value.expression;
  if (name.text === 'trim' && value.arguments.length === 0) return expand(receiver).map(part => part.trim());
  const separator = value.arguments[0];
  if (name.text !== 'join' || !separator || !ts.isStringLiteralLike(separator) || !/^[\t\n\f\r ]+$/.test(separator.text)) return;

  let list = ts.skipOuterExpressions(receiver);
  if (ts.isCallExpression(list) && ts.isPropertyAccessExpression(list.expression)
    && list.expression.name.text === 'filter' && list.arguments[0]?.getText() === 'Boolean') {
    list = ts.skipOuterExpressions(list.expression.expression);
  }
  if (!ts.isArrayLiteralExpression(list)) return;
  return list.elements.reduce((parts, element, index) =>
    joinValues(parts, expand(element)).map(part => part + (index === list.elements.length - 1 ? '' : separator.text)), ['']);
}

function classTypeValues(type) {
  if (!type) return [DYNAMIC];
  if (type.isUnion()) return type.types.flatMap(classTypeValues);
  if (type.isStringLiteral() || type.isNumberLiteral()) return [String(type.value)];
  return [DYNAMIC];
}

function classUses(tree, typeChecker) {
  const uses = [];
  const resolve = (value, expand) => inlineClassExpression(value, expand)
    ?? classTypeValues(typeChecker?.getTypeAtLocation(value));
  visitJsxAttributes(tree, (name, expression) => {
    if (name !== 'className') return;
    const line = tree.getLineAndCharacterOfPosition(expression.getStart(tree)).line + 1;
    const names = new Set(writtenValues(expression, resolve).flatMap(text => text.split(CLASS_SPACE)));
    // Chỉ đối chiếu tên đầy đủ, tránh coi tiền tố như levels- là một class.
    for (const cls of names) if (cls && !cls.includes(DYNAMIC)) uses.push({ cls, line });
  });
  return uses;
}

function screenStyles(html) {
  const links = html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<link\b[^>]*>/gi);
  return Array.from(links, ([link]) => /\srel\s*=\s*["']stylesheet["']/i.test(link)
    ? /\shref\s*=\s*["'](\.\/styles\/[^"']+\.css)["']/i.exec(link)?.[1] : undefined).filter(Boolean);
}

function rendererProgram(renderer) {
  const files = readdirSync(renderer, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && /\.[jt]sx?$/.test(entry.name))
    .map(entry => path.join(entry.parentPath, entry.name));
  const config = ts.getParsedCommandLineOfConfigFile(TSCONFIG, { allowJs: true }, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'));
    },
  });
  return { files: files.filter(file => /\.[jt]sx$/.test(file)), program: ts.createProgram(files, config.options) };
}

function checkRenderer(renderer = RENDERER) {
  const cssCache = new Map();
  const cssNames = (file) => {
    if (!cssCache.has(file)) cssCache.set(file, selectorClasses(readFileSync(file, 'utf8'), file));
    return cssCache.get(file);
  };
  const screen = new Set(screenStyles(readFileSync(path.join(renderer, 'index.html'), 'utf8'))
    .flatMap(href => [...cssNames(path.resolve(renderer, href))]));
  const used = new Set();
  const missing = [];
  const { files, program } = rendererProgram(renderer);
  const typeChecker = program.getTypeChecker();
  for (const file of files) {
    const tree = program.getSourceFile(file);
    // Một tệp JSX xuất bản in có thể dùng thêm CSS mà chính nó nạp qua ?raw.
    const print = tree.statements.flatMap(statement => {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) return [];
      const specifier = statement.moduleSpecifier.text;
      return /^\.{1,2}\/.*\.css\?raw$/.test(specifier)
        ? [cssNames(path.resolve(path.dirname(file), specifier.slice(0, -4)))] : [];
    });
    for (const { cls, line } of classUses(tree, typeChecker)) {
      used.add(cls);
      if (!screen.has(cls) && !print.some(names => names.has(cls))) missing.push({ cls, line, file: path.relative(renderer, file) });
    }
  }
  return { count: used.size, missing };
}

if (require.main === module) {
  const { count, missing } = checkRenderer();
  if (missing.length) {
    console.error('Class JSX thiếu quy tắc CSS:');
    for (const { file, line, cls } of missing) console.error(` - ${file}:${line} .${cls}`);
    process.exitCode = 1;
  } else {
    console.log(`Class JSX: ${count} tên kiểm được, tất cả đều có quy tắc CSS.`);
  }
}

module.exports = { classUses, selectorClasses, checkRenderer };
