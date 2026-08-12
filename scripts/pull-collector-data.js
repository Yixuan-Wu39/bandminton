const fs = require('fs');
const os = require('os');
const path = require('path');

function loadEmulatorPackage() {
  try {
    return require('@aiot-toolkit/emulator');
  } catch (error) {
    const pnpmDir = path.resolve(__dirname, '..', 'node_modules', '.pnpm');
    const match = fs
      .readdirSync(pnpmDir)
      .filter((name) => name.startsWith('@aiot-toolkit+emulator@'))
      .sort()
      .pop();

    if (!match) throw error;

    return require(path.resolve(
      pnpmDir,
      match,
      'node_modules',
      '@aiot-toolkit',
      'emulator'
    ));
  }
}

function loadAdbPackage() {
  try {
    return require('@miwt/adb');
  } catch (error) {
    const pnpmDir = path.resolve(__dirname, '..', 'node_modules', '.pnpm');
    const match = fs
      .readdirSync(pnpmDir)
      .filter((name) => name.startsWith('@miwt+adb@'))
      .sort()
      .pop();

    if (!match) throw error;

    return require(path.resolve(pnpmDir, match, 'node_modules', '@miwt', 'adb'));
  }
}

const {
  VELAHOME,
  VelaImageType,
  VvdManager,
  findInstance,
  getRunningVvds,
} = loadEmulatorPackage();
const { execAdbCmdAsync } = loadAdbPackage();

const DATA_FILE = 'bandminton_collect.ndjson';
const vvdName = process.argv[2] || 'VelaBandminton';
const manifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'src', 'manifest.collector.json'), 'utf8')
);
const packageName = manifest.package;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function quote(value) {
  return `"${String(value).replace(/"/g, '\\"')}"`;
}

function timestampForFile() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
}

async function adb(command) {
  try {
    return String(await execAdbCmdAsync(command, { timeout: 15000 }) || '').trim();
  } catch (error) {
    return String(error && (error.stdout || error.stderr || error.message || error)).trim();
  }
}

async function resolveSerial() {
  let running = await getRunningVvds();
  let target = running.find((item) => item['avd.name'] === vvdName);

  if (!target) {
    const manager = new VvdManager({
      sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
      vvdHome: path.resolve(os.homedir(), VELAHOME.VVD),
    });
    const started = await manager.startVvd({
      vvdName,
      stdoutCallback: () => {},
      stderrCallback: () => {},
    });
    const instance = started.emulatorInstance || findInstance(VelaImageType.VELA_MIWEAR_WATCH_5, {
      vvdName,
    });
    await sleep(1200);
    instance.disposeReadlines?.();
    instance.logcatProcess?.kill?.();
    running = await getRunningVvds();
    target = running.find((item) => item['avd.name'] === vvdName);
  }

  if (!target) {
    throw new Error(`Cannot find running emulator ${vvdName}.`);
  }

  return `emulator-${target['port.serial']}`;
}

function hasMissingText(text) {
  return (
    !text ||
    text.indexOf('No such file') >= 0 ||
    text.indexOf('not found') >= 0 ||
    text.indexOf('cannot access') >= 0 ||
    text.indexOf('No such') >= 0 ||
    text.indexOf('stat failed') >= 0
  );
}

async function findRemoteFile(serial) {
  const candidates = [
    `/data/files/${packageName}/${DATA_FILE}`,
    `/data/app/${packageName}/files/${DATA_FILE}`,
    `/data/app/${packageName}/${DATA_FILE}`,
    `/data/quickapp/app/${packageName}/files/${DATA_FILE}`,
    `/data/data/${packageName}/files/${DATA_FILE}`,
  ];

  for (const remote of candidates) {
    const stat = await adb(`adb -s ${serial} shell ls -l ${remote}`);
    if (!hasMissingText(stat)) {
      return remote;
    }
  }

  const appDir = await adb(`adb -s ${serial} shell ls -l /data/app/${packageName}`);
  throw new Error(
    `Collector data file was not found.\nChecked:\n${candidates.join('\n')}\n\n/data/app listing:\n${appDir}`
  );
}

async function main() {
  const serial = await resolveSerial();
  const remote = await findRemoteFile(serial);
  const outDir = path.resolve(__dirname, '..', 'outputs');
  fs.mkdirSync(outDir, { recursive: true });
  const local = path.resolve(outDir, `bandminton-collector-${timestampForFile()}.ndjson`);
  const content = await adb(`adb -s ${serial} shell cat ${remote}`);

  if (!content || content.indexOf('{') < 0) {
    throw new Error(`Collector file exists but could not be read.\n${content}`);
  }
  fs.writeFileSync(local, content.endsWith('\n') ? content : `${content}\n`, 'utf8');

  console.log(`Read ${remote}`);
  console.log(`Saved ${local}`);
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
