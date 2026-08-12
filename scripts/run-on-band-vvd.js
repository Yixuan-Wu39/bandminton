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

    if (!match) {
      throw error;
    }

    return require(path.resolve(
      pnpmDir,
      match,
      'node_modules',
      '@aiot-toolkit',
      'emulator'
    ));
  }
}

const {
  VELAHOME,
  VelaImageType,
  VvdManager,
  findInstance,
  getRunningVvds,
} = loadEmulatorPackage();

const vvdName = process.argv[2] || 'VelaBandminton';
const target = process.argv[3] || 'app';
const manifestName = target === 'collector' ? 'manifest.collector.json' : 'manifest.json';
const manifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'src', manifestName), 'utf8')
);
const packageName = manifest.package;

function latestRpk() {
  const dist = path.resolve(__dirname, '..', 'dist');
  return fs
    .readdirSync(dist)
    .filter((file) => file.endsWith('.rpk') && file.indexOf(packageName) === 0)
    .map((file) => {
      const fullPath = path.resolve(dist, file);
      return {
        fullPath,
        mtimeMs: fs.statSync(fullPath).mtimeMs,
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.fullPath;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const rpkPath = latestRpk();
  if (!rpkPath) {
    throw new Error(`No ${target} RPK found in dist. Run pnpm run build${target === 'collector' ? ':collector' : ''} first.`);
  }

  const running = await getRunningVvds();
  const target = running.find((item) => item['avd.name'] === vvdName);
  let instance;

  if (target) {
    instance = findInstance(VelaImageType.VELA_MIWEAR_WATCH_5, {
      serialPort: target['port.serial'],
      vvdName,
      onStdout: console.log,
      onErrout: console.error,
    });
  } else {
    console.log(`${vvdName} is not running. Starting it now...`);
    const manager = new VvdManager({
      sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
      vvdHome: path.resolve(os.homedir(), VELAHOME.VVD),
    });
    const startRes = await manager.startVvd({
      vvdName,
      stdoutCallback: () => {},
      stderrCallback: () => {},
    });
    instance = startRes.emulatorInstance;
  }

  try {
    const connected = await instance.isConnected();
    if (!connected) {
      throw new Error(`ADB is not connected to emulator-${target['port.serial']}`);
    }

    console.log(`Using ${rpkPath}`);
    const targetPath = await instance.pushRpk(rpkPath, packageName);
    await instance.install(targetPath, {
      packageName,
      size: fs.statSync(rpkPath).size,
    });
    await instance.closeApp(packageName).catch(() => {});
    await sleep(1800);
    await instance.startApp(packageName, false);
    console.log(`Started ${packageName} on ${vvdName}`);
  } finally {
    instance.disposeReadlines?.();
    instance.logcatProcess?.kill?.();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
