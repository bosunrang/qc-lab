'use strict';
const ts = require('typescript');

const DYNAMIC = '\uFFFC';

function parseJsx(file, source) {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true,
    file.endsWith('.jsx') ? ts.ScriptKind.JSX : ts.ScriptKind.TSX);
}

function joinValues(left, right) {
  return left.flatMap(start => right.map(end => start + end));
}

/** Đọc giá trị viết tại chỗ và đánh dấu phần chỉ xác định được lúc chạy. */
function writtenValues(node, resolve = () => [DYNAMIC]) {
  const value = ts.skipOuterExpressions(node);
  const expand = expression => writtenValues(expression, resolve);
  if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) return [value.text];
  if (ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand)) return [value.getText()];
  if (ts.isConditionalExpression(value)) return [...expand(value.whenTrue), ...expand(value.whenFalse)];
  if (ts.isBinaryExpression(value)) {
    switch (value.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
        return joinValues(expand(value.left), expand(value.right));
      case ts.SyntaxKind.BarBarToken:
      case ts.SyntaxKind.QuestionQuestionToken:
        return [...expand(value.left), ...expand(value.right)];
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return ['', ...expand(value.right)];
    }
  }
  if (ts.isTemplateExpression(value)) {
    return value.templateSpans.reduce((parts, span) => (
      joinValues(parts, expand(span.expression)).map(part => part + span.literal.text)
    ), [value.head.text]);
  }
  return resolve(value, expand);
}

// Chỉ liên kết các hằng trong cùng tệp, theo phạm vi của TypeScript.
// Không thực thi biểu thức, không đọc gói phụ thuộc hoặc suy đoán dữ liệu lúc chạy.
function localConstants(tree) {
  let checker;
  const active = new Set();
  return (node, visit) => {
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node) && !ts.isElementAccessExpression(node)) return;
    if (!checker) {
      const options = { noLib: true, noResolve: true, allowJs: true, jsx: ts.JsxEmit.Preserve };
      const host = ts.createCompilerHost(options);
      host.getSourceFile = file => file === tree.fileName.replaceAll('\\', '/') ? tree : undefined;
      checker = ts.createProgram([tree.fileName], options, host).getTypeChecker();
    }
    const symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(ts.isElementAccessExpression(node) ? node.argumentExpression : node);
    const decl = symbol?.valueDeclaration;
    if (!decl || decl.getSourceFile() !== tree || active.has(decl)) return;
    if (ts.isVariableDeclaration(decl) && (decl.parent.flags & ts.NodeFlags.Const) === 0) return;
    if ((!ts.isVariableDeclaration(decl) && !ts.isPropertyAssignment(decl)) || !decl.initializer) return;
    active.add(decl);
    try { return visit(decl.initializer); }
    finally { active.delete(decl); }
  };
}

function inlineProperties(node, check, resolve) {
  const expand = expression => inlineProperties(expression, check, resolve);
  const value = ts.skipOuterExpressions(node);
  if (ts.isConditionalExpression(value)) {
    expand(value.whenTrue);
    expand(value.whenFalse);
  } else if (ts.isBinaryExpression(value) && [
    ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
  ].includes(value.operatorToken.kind)) {
    expand(value.left);
    expand(value.right);
  } else if (ts.isObjectLiteralExpression(value)) {
    for (const property of value.properties) {
      if (ts.isSpreadAssignment(property)) {
        expand(property.expression);
      } else if (ts.isShorthandPropertyAssignment(property)) {
        check(property.name.text, property.name);
      } else if (ts.isPropertyAssignment(property)) {
        const computed = ts.isComputedPropertyName(property.name);
        const name = computed ? ts.skipOuterExpressions(property.name.expression) : property.name;
        if (ts.isStringLiteralLike(name) || (!computed && ts.isIdentifier(name))) {
          check(name.text, property.initializer);
        }
      }
    }
  } else {
    resolve?.(value, expand);
  }
}

function visitJsxAttributes(tree, visitAttribute, resolve) {
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (value) visitAttribute(node.name.getText(tree), value);
    } else if (ts.isJsxSpreadAttribute(node)) {
      inlineProperties(node.expression, visitAttribute, resolve);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

module.exports = { DYNAMIC, localConstants, parseJsx, joinValues, writtenValues, inlineProperties, visitJsxAttributes };
