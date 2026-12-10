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

function inlineProperties(node, check) {
  const value = ts.skipOuterExpressions(node);
  if (ts.isConditionalExpression(value)) {
    inlineProperties(value.whenTrue, check);
    inlineProperties(value.whenFalse, check);
  } else if (ts.isBinaryExpression(value) && [
    ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken,
  ].includes(value.operatorToken.kind)) {
    inlineProperties(value.left, check);
    inlineProperties(value.right, check);
  } else if (ts.isObjectLiteralExpression(value)) {
    for (const property of value.properties) {
      if (ts.isSpreadAssignment(property)) {
        inlineProperties(property.expression, check);
      } else if (ts.isPropertyAssignment(property)) {
        const computed = ts.isComputedPropertyName(property.name);
        const name = computed ? ts.skipOuterExpressions(property.name.expression) : property.name;
        if (ts.isStringLiteralLike(name) || (!computed && ts.isIdentifier(name))) {
          check(name.text, property.initializer);
        }
      }
    }
  }
}

function visitJsxAttributes(tree, visitAttribute) {
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (value) visitAttribute(node.name.getText(tree), value);
    } else if (ts.isJsxSpreadAttribute(node)) {
      inlineProperties(node.expression, visitAttribute);
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
}

module.exports = { DYNAMIC, parseJsx, joinValues, writtenValues, inlineProperties, visitJsxAttributes };
