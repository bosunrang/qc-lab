'use strict';
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync, statSync, writeFileSync } = require('node:fs');
const { join, basename } = require('node:path');
const pkg = require('../../package.json');

function signingOptions(env) {
  const publisherName = env.QCLAB_PUBLISHER?.trim();
  if (!publisherName) throw new Error('Chưa cấu hình nhà phát hành QCLAB_PUBLISHER.');
  const fingerprint = env.QCLAB_SIGNING_THUMBPRINT?.trim();
  if (fingerprint) {
    if (!/^[0-9a-f]{40}$/i.test(fingerprint)) throw new Error('Mã nhận diện chứng thư ký mã không hợp lệ.');
    return { signtoolOptions: { certificateSha1: fingerprint, publisherName, signingHashAlgorithms: ['sha256'],
      rfc3161TimeStampServer: 'http://timestamp.digicert.com' } };
  }
  const { QCLAB_SIGNING_ENDPOINT: endpoint, QCLAB_SIGNING_ACCOUNT: codeSigningAccountName,
    QCLAB_SIGNING_PROFILE: certificateProfileName } = env;
  if (!endpoint || !/^https:\/\/[a-z0-9-]+\.codesigning\.azure\.net\/?$/i.test(endpoint) || !codeSigningAccountName || !certificateProfileName) {
    throw new Error('Thiếu chứng thư ký mã Windows hoặc cấu hình ký Microsoft Artifact Signing.');
  }
  return { azureSignOptions: { endpoint, codeSigningAccountName, certificateProfileName, publisherName,
    fileDigest: 'SHA256', timestampDigest: 'SHA256' } };
}

function verify(file, env = process.env) {
  // PowerShell dùng đường dẫn nguyên văn. Không chèn tên pháp nhân hay tên tệp vào mã lệnh.
  const script = [
    "$ErrorActionPreference = 'Stop'",
    '$s = Get-AuthenticodeSignature -LiteralPath $env:QC_SIGNED_FILE',
    "if ($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate) { throw 'Missing valid timestamped signature' }",
    "if ($s.SignerCertificate.GetNameInfo('SimpleName', $false) -cne $env:QCLAB_PUBLISHER) { throw 'Unexpected publisher' }",
    "if ($env:QCLAB_SIGNING_THUMBPRINT -and $s.SignerCertificate.Thumbprint -ne $env:QCLAB_SIGNING_THUMBPRINT) { throw 'Unexpected signer' }",
  ].join('; ');
  const child = { ...env, QC_SIGNED_FILE: file };
  // Windows PowerShell phải dùng kho mô-đun hệ thống, kể cả khi gọi từ pwsh.
  delete child.PSModulePath;
  execFileSync(join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script],
    { env: child, windowsHide: true, stdio: 'pipe' });
}

async function release(publish) {
  const win = signingOptions(process.env);
  if (process.platform !== 'win32') throw new Error('Cần Windows để xác minh chữ ký bản phát hành.');
  const { build, Platform } = require('electron-builder');
  const output = join(process.cwd(), 'dist', 'signed-' + pkg.version + '-' + Date.now());
  let uninstallerVerified = false;
  await build({
    targets: Platform.WINDOWS.createTarget('nsis'), publish: 'never',
    config: {
      forceCodeSigning: true, win, directories: { output },
      afterPack({ packager }) {
        // NSIS xoá bộ gỡ ngay sau khi nhúng. Kiểm tra nó ngay sau bước ký
        // của electron-builder và dừng nếu phiên bản builder đổi quy trình.
        const sign = packager.signIf.bind(packager);
        packager.signIf = async file => {
          const result = await sign(file);
          if (file.endsWith('__uninstaller.exe')) {
            verify(file);
            uninstallerVerified = true;
          }
          return result;
        };
      },
    },
  });
  if (!uninstallerVerified) throw new Error('Chưa xác minh được chữ ký bộ gỡ cài đặt.');
  const installer = join(output, 'QC-Lab-Setup-' + pkg.version + '.exe');
  const blockmap = installer + '.blockmap';
  verify(join(output, 'win-unpacked', 'QC Lab.exe'));
  verify(installer);
  if (!existsSync(blockmap) || !statSync(blockmap).size) throw new Error('Thiếu blockmap của bộ cài vừa ký.');
  const sha512 = createHash('sha512').update(readFileSync(installer)).digest('base64');
  const metadata = join(output, 'latest.yml');
  const path = basename(installer);
  // JSON là tập con của YAML. Chỉ tạo chỉ mục từ chính bộ cài đã xác minh.
  writeFileSync(metadata, JSON.stringify({ version: pkg.version, files: [{ url: path, size: statSync(installer).size, sha512 }],
    path, sha512, releaseDate: new Date().toISOString() }, null, 2));
  if (publish) {
    const tag = 'v' + pkg.version;
    const { owner, repo } = pkg.build.publish;
    const gh = (...args) => execFileSync('gh', ['release', ...args, '--repo', owner + '/' + repo], { stdio: 'inherit', windowsHide: true });
    gh('create', tag, '--verify-tag', '--draft', '--title', tag, '--generate-notes', installer, blockmap, metadata);
    gh('edit', tag, '--draft=false');
  }
  console.log('Đã kiểm tra bản cài tại', output);
}

module.exports = { signingOptions, verify };
if (require.main === module) {
  if (process.argv.includes('--check')) signingOptions(process.env);
  else release(process.argv.includes('--publish')).catch(error => { console.error(error.message); process.exitCode = 1; });
}
