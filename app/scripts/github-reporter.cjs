// Ghi từng bài kiểm thử hỏng thành chú thích lỗi (`::error`) của GitHub
// Actions, để tên bài và lỗi hiện ngay ở trang tóm tắt lượt chạy mà không
// phải mở nhật ký. Chỉ bật khi chạy trên GitHub; máy cá nhân in như cũ.
'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const REPO_ROOT = path.join(__dirname, '..', '..');
// GitHub cắt chú thích dài; phần đầu đủ để biết phép kiểm nào hỏng.
const MAX_MESSAGE = 1500;

// Lệnh của GitHub Actions nằm trên một dòng, nên phải mã hoá ký tự đặc biệt.
const escapeData = (text) => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (text) => escapeData(text).replace(/:/g, '%3A').replace(/,/g, '%2C');

function annotation({ name, file, line, details }) {
  const error = details?.error;
  const cause = error?.cause;
  // `stack` đã gồm thông báo lỗi và chỉ ra dòng hỏng trong tệp kiểm thử.
  const text = String(cause?.stack || cause?.message || cause || error?.message || 'Không rõ lỗi');
  const properties = [`title=${escapeProperty(name)}`];
  if (file) properties.unshift(`file=${escapeProperty(path.relative(REPO_ROOT, file).split(path.sep).join('/'))}`);
  if (line) properties.push(`line=${line}`);
  return `::error ${properties.join(',')}::${escapeData(text.slice(0, MAX_MESSAGE))}\n`;
}

module.exports = async function* githubReporter(source) {
  for await (const { type, data } of source) {
    // Bài cha chỉ hỏng vì bài con thì bỏ qua, bài con đã được ghi riêng.
    if (type !== 'test:fail' || data.details?.error?.failureType === 'subtestsFailed') continue;
    // Bài đánh dấu `todo` không làm lượt chạy hỏng.
    if (data.todo !== undefined) continue;
    yield annotation(data);
  }
};

/** Tham số thêm cho `node --test`: rỗng khi không chạy trên GitHub. */
module.exports.reporterArgs = () => (process.env.GITHUB_ACTIONS === 'true' ? [
  '--test-reporter=spec', '--test-reporter-destination=stdout',
  `--test-reporter=${pathToFileURL(__filename).href}`, '--test-reporter-destination=stdout',
] : []);
