import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import jsxSource from '../scripts/jsx-source.cjs';

const { parseJsx, writtenValues } = jsxSource;
const renderer = fileURLToPath(new URL('../renderer/', import.meta.url));
const print = {
  component: 'PrintIcon', module: 'PrintIcon', keyword: /pdf|in bản/i,
  label: /^(?:in\s*(?:\/\s*)?pdf\b|in bản (?:đã|chưa) ký|pdf\b|(?:xuất|tạo|in)\s+.*\bpdf\b)/i,
};
const spreadsheet = {
  component: 'SpreadsheetIcon', module: 'BtnIcons', keyword: /excel|xlsx/i,
  label: /^(?:excel\b|(?:xuất|kết xuất|tải)\s+.*\b(?:excel|xlsx)\b)/i,
};

// Đọc từng nút và từng mục menu riêng để icon ở nút bên cạnh không che lỗi.
// Đọc cả hai nhánh của nhãn động khi đang in hoặc khi đổi trạng thái ký.
function inspect(file, source, rule) {
  const tree = parseJsx(file, source);
  const iconModule = join(renderer, 'components', rule.module);
  const icons = new Set();
  for (const node of tree.statements) {
    if (!ts.isImportDeclaration(node) || resolve(dirname(file), node.moduleSpecifier.text) !== iconModule) continue;
    const imports = node.importClause?.namedBindings;
    if (imports && ts.isNamedImports(imports)) {
      for (const item of imports.elements) {
        if ((item.propertyName ?? item.name).text === rule.component) icons.add(item.name.text);
      }
    }
  }
  const errors = [];
  let count = 0;
  function check(node, labels, icon) {
    const label = labels.find(text => rule.label.test(text.trim()));
    if (!label) return;
    count++;
    if (icon && ts.isJsxSelfClosingElement(icon) && icons.has(icon.tagName.getText(tree))) return;
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    errors.push(relative(renderer, file) + ':' + (line + 1) + ' — ' + label.trim());
  }
  function visit(node) {
    if (ts.isJsxElement(node) && ['button', 'AsyncButton'].includes(node.openingElement.tagName.getText(tree))) {
      const children = node.children.filter(child => !ts.isJsxText(child) || child.text.trim());
      const labels = children.flatMap(child => {
        if (ts.isJsxText(child)) return [child.text];
        return ts.isJsxExpression(child) && child.expression ? writtenValues(child.expression) : [];
      });
      check(node, labels, children[0]);
    } else if (ts.isObjectLiteralExpression(node)) {
      const prop = key => node.properties.find(p => ts.isPropertyAssignment(p) && p.name.text === key)?.initializer;
      const label = prop('label');
      if (label && prop('run')) check(node, writtenValues(label), prop('icon'));
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return { count, errors };
}

function checkRenderer(rule) {
  const errors = [];
  let count = 0;
  for (const name of readdirSync(renderer, { recursive: true })) {
    if (!name.endsWith('.tsx')) continue;
    const file = join(renderer, name);
    const source = readFileSync(file, 'utf8');
    if (!rule.keyword.test(source)) continue;
    const result = inspect(file, source, rule);
    errors.push(...result.errors);
    count += result.count;
  }
  assert.deepEqual(errors, [], 'Dùng <' + rule.component + ' /> từ components/' + rule.module + ' ở đầu nút hoặc trong thuộc tính icon của menu.');
  return count;
}

test('mọi nút và mục menu in PDF dùng PrintIcon của Báo cáo & Biểu mẫu', () => {
  assert.ok(checkRenderer(print) >= 11, 'Chưa kiểm tra đủ các vị trí in PDF hiện có.');
});

test('mọi nút và mục menu xuất Excel dùng SpreadsheetIcon', () => {
  // Thẻ kho và Đối chiếu kho cùng dùng Exports, nên 9 vị trí có 8 khai báo.
  assert.ok(checkRenderer(spreadsheet) >= 8, 'Chưa kiểm tra đủ các nút xuất Excel hiện có.');
});

test('phát hiện thiếu icon, dùng sai mẫu và bỏ qua nút nhập tệp PDF', () => {
  const result = inspect(join(renderer, 'pages', 'Mau.tsx'), [
    "import { PrintIcon } from '../components/BtnIcons';",
    '<button><PrintIcon />In PDF</button>;',
    "<AsyncButton>{signed ? 'In bản đã ký' : 'In bản chưa ký'}</AsyncButton>;",
    "const menu = [{ label: 'In PDF', icon: <Icon />, run: onPrint }];",
    '<button>Nhập báo cáo PDF</button>;',
  ].join('\n'), print);
  assert.equal(result.count, 3);
  assert.equal(result.errors.length, 3);
});

test('nhận diện đúng nút xuất Excel, kể cả khi đổi nhãn, và bỏ qua thao tác nhập kho', () => {
  const result = inspect(join(renderer, 'pages', 'Mau.tsx'), [
    "import { DownloadIcon, SpreadsheetIcon as Arrow } from '../components/BtnIcons';",
    '<button><Arrow />Xuất Excel</button>;',
    '<button><DownloadIcon />Excel kỳ này</button>;',
    "<AsyncButton>{busy ? 'Đang xuất…' : 'Xuất Excel'}</AsyncButton>;",
    "const menu = [{ label: 'Xuất Excel', icon: <Icon />, run: onExport }];",
    '<button>Nhập sổ Excel cũ</button>;',
    '<button>Chọn sổ Excel</button>;',
    '<button>Nhập kho</button>;',
  ].join('\n'), spreadsheet);
  assert.equal(result.count, 4);
  assert.equal(result.errors.length, 3);
});
