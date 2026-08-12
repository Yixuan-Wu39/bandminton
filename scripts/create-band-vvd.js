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
  IVvdArchType,
  SDKParts,
  VELAHOME,
  VelaImageType,
  VvdManager,
} = loadEmulatorPackage();

const vvdName = process.argv[2] || 'VelaBandminton';
const profile = os.homedir();
const sdkHome = path.resolve(profile, VELAHOME.SDK);
const vvdHome = path.resolve(profile, VELAHOME.VVD);
const imageType = VelaImageType.VELA_MIWEAR_WATCH_5;
const imageDir = path.resolve(sdkHome, SDKParts.SYSTEM_IMAGES, imageType);
const skinName = 'xiaomi_band_pro';
const skinPath = path.resolve(sdkHome, SDKParts.SKINS, 'builtin', skinName);

function requirePath(target, label) {
  if (!fs.existsSync(target)) {
    throw new Error(`${label} not found: ${target}`);
  }
}

requirePath(imageDir, 'Vela system image');
requirePath(path.resolve(imageDir, 'nuttx'), 'Vela nuttx image');
requirePath(skinPath, 'Band Pro skin');

const manager = new VvdManager({ sdkHome, vvdHome });
const vvdIni = path.resolve(vvdHome, `${vvdName}.ini`);

if (fs.existsSync(vvdIni)) {
  const info = manager.getVvdInfo(vvdName);
  console.log(`VVD already exists: ${vvdName}`);
  console.log(JSON.stringify(info, null, 2));
  process.exit(0);
}

manager.createVvd({
  name: vvdName,
  arch: IVvdArchType.arm,
  imageDir,
  imageType,
  skin: skinName,
  'skin.path': skinPath,
  width: '336',
  height: '480',
  shape: 'rect',
  density: '340',
  flavor: 'band',
  customLcdRadius: '40',
});

console.log(`Created VVD: ${vvdName}`);
console.log(JSON.stringify(manager.getVvdInfo(vvdName), null, 2));
