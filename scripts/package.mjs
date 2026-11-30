// assemble a portable windows release from the pinned electron runtime

import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const runtime = path.dirname(require('electron'));
const release = path.resolve('release');
const output = path.join(release, 'Side Quest');
const work = path.join(release, '.packaging');
const staged = path.join(work, 'new');
const previous = path.join(work, 'previous');
const { name, version, main, type, author, build } = JSON.parse(
  await fs.readFile('package.json', 'utf8'),
);
const { productName, copyright } = build;
const filename = productName + '.exe';
const archiveOnly = process.argv.includes('--zip');
const archiveName = `Side-Quest-v${version}-Windows-${process.arch}.zip`;

async function assemblePackage() {
  await fs.cp(runtime, staged, {
    recursive: true,
    filter: (file) => path.basename(file) !== 'default_app.asar',
  });

  // install the renderer and desktop entry points under the packaged app directory
  const contents = path.join(staged, 'resources', 'app');
  await fs.mkdir(contents, { recursive: true });
  for (const folder of ['dist', 'electron']) {
    await fs.cp(folder, path.join(contents, folder), { recursive: true });
  }
  const notices = path.join(contents, 'notices');
  await fs.mkdir(notices);
  for (const library of ['react', 'react-dom', 'scheduler', 'lucide-react']) {
    await fs.copyFile(
      path.join('node_modules', library, 'LICENSE'),
      path.join(notices, library + '.txt'),
    );
  }
  await fs.copyFile('LICENSE.txt', path.join(staged, 'Side Quest Terms.txt'));
  const executable = path.join(staged, filename);
  await fs.writeFile(
    path.join(contents, 'package.json'),
    JSON.stringify({ name, version, main, type, productName, author }),
  );
  await fs.rename(path.join(staged, 'electron.exe'), executable);

  // set the windows executable metadata after renaming the runtime
  execFileSync(
    require.resolve('electron-winstaller/vendor/rcedit.exe'),
    [
      executable,
      '--set-icon',
      path.resolve(build.win.icon),
      '--set-version-string',
      'ProductName',
      productName,
      '--set-version-string',
      'FileDescription',
      productName,
      '--set-version-string',
      'CompanyName',
      author,
      '--set-version-string',
      'LegalCopyright',
      copyright,
      '--set-version-string',
      'InternalName',
      filename,
      '--set-version-string',
      'OriginalFilename',
      filename,
      '--set-file-version',
      version,
      '--set-product-version',
      version,
    ],
    { windowsHide: true },
  );
}

// replace only files shipped by the app and roll back if windows locks a file
async function installPackage() {
  const saved = [];
  const installed = [];
  try {
    for (const entry of await fs.readdir(staged)) {
      const target = path.join(output, entry);
      try {
        await fs.rename(target, path.join(previous, entry));
        saved.push(entry);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await fs.rename(path.join(staged, entry), target);
      installed.push(entry);
    }
  } catch (error) {
    for (const entry of installed.reverse()) {
      await fs.rename(path.join(output, entry), path.join(staged, entry));
    }
    for (const entry of saved) {
      await fs.rename(path.join(previous, entry), path.join(output, entry));
    }
    throw new Error('Could not update the main release. Close Side Quest and retry.', {
      cause: error,
    });
  }
}

await fs.mkdir(archiveOnly ? release : output, { recursive: true });
// reserve the staging directory so two builds cannot replace the release together
await fs.mkdir(work);
try {
  await fs.mkdir(previous);
  await assemblePackage();
  if (archiveOnly) {
    // package the fresh runtime without private showcase covers or portable player data
    const art = path.join(staged, 'resources', 'app', 'dist', 'art');
    const covers = JSON.parse(await fs.readFile(path.join(art, 'sources.json'), 'utf8'));
    for (const { file } of covers) {
      if (path.basename(file) !== file) throw new Error('Invalid showcase filename.');
      await fs.rm(path.join(art, file), { force: true });
    }
    const zip = path.join(work, archiveName);
    execFileSync('tar.exe', ['-a', '-cf', zip, '-C', staged, '.'], { windowsHide: true });
    await fs.rename(zip, path.join(release, archiveName));
  } else {
    await installPackage();
    await fs.writeFile(
      path.join(release, 'latest.json'),
      JSON.stringify({ directory: path.basename(output), version }, null, 2),
    );
  }
} catch (error) {
  // retain the previous files if windows interrupted rollback
  if ((await fs.readdir(previous)).length === 0) await fs.rm(work, { recursive: true });
  throw error;
}
await fs.rm(work, { recursive: true });
console.log(
  'Portable application ready at',
  archiveOnly ? path.join(release, archiveName) : path.join(output, filename),
);
