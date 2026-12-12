import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packager } from '@electron/packager';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const platform = process.platform;
const iconType = { win32: 'ico', darwin: 'icns', linux: 'png' }[platform];
if (!iconType) throw new Error('Build Stilltime on Windows, macOS or Linux.');

// All runtime code is in desktop/ and web/. Development tools and user files
// at the repository root must never become part of the downloadable app.
const runtimePath = /^\/(?:package\.json$|web(?:\/|$)|desktop(?:$|\/(?:(?:main|vault|workspace)\.js$|preload\.cjs$|icons(?:\/|$))))/;
const [folder] = await packager({
  dir: root,
  name: 'Stilltime',
  out: dist,
  overwrite: true,
  asar: true,
  prune: false,
  ignore: file => file !== '' && !runtimePath.test(file),
  icon: path.join(root, 'desktop/icons/stilltime.' + iconType),
  appBundleId: 'io.github.sarkerson.stilltime',
  appCategoryType: 'public.app-category.productivity',
  osxSign: platform === 'darwin' ? {
    identity: '-',
    identityValidation: false,
    preAutoEntitlements: false,
    preEmbedProvisioningProfile: false,
    continueOnError: false,
    optionsForFile: () => ({ hardenedRuntime: false, timestamp: 'none' }),
  } : undefined,
});

const basename = path.basename(folder);
const archive = path.join(dist, basename + (platform === 'linux' ? '.tar.gz' : '.zip'));
if (platform === 'darwin') {
  const bundle = path.join(folder, 'Stilltime.app');
  execFileSync('codesign', ['--verify', '--deep', '--strict', bundle], { stdio: 'inherit' });
  execFileSync('ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', bundle, archive]);
} else if (platform === 'linux') {
  execFileSync('tar', ['-czf', archive, '-C', dist, basename]);
} else {
  // Windows ships bsdtar, whose -a selects ZIP from the extension.
  execFileSync('tar.exe', ['-acf', archive, '-C', dist, basename]);
}
console.log('Packaged ' + archive);
