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

const {
  VELAHOME,
  VelaImageType,
  VvdManager,
  findInstance,
  getRunningVvds,
} = loadEmulatorPackage();

const VVD_NAME = process.argv[2] || 'VelaBandminton';
const manifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, '..', 'src', 'manifest.json'), 'utf8')
);
const packageName = manifest.package;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

async function resolveInstance() {
  const running = await getRunningVvds();
  const target = running.find((item) => item['avd.name'] === VVD_NAME);

  if (target) {
    return findInstance(VelaImageType.VELA_MIWEAR_WATCH_5, {
      serialPort: target['port.serial'],
      vvdName: VVD_NAME,
      onStdout: () => {},
      onErrout: () => {},
    });
  }

  const manager = new VvdManager({
    sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
    vvdHome: path.resolve(os.homedir(), VELAHOME.VVD),
  });
  const started = await manager.startVvd({
    vvdName: VVD_NAME,
    stdoutCallback: () => {},
    stderrCallback: () => {},
  });
  return started.emulatorInstance;
}

function sendMouse(agent, x, y, buttons) {
  return new Promise((resolve, reject) => {
    agent.client.sendMouse({ x, y, buttons, display: 0 }, agent.authMate, (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

async function tap(agent, x, y) {
  await sendMouse(agent, x, y, 1);
  await sleep(120);
  await sendMouse(agent, x, y, 0);
}

function setAcceleration(agent, data) {
  return new Promise((resolve, reject) => {
    agent.client.setSensor(
      {
        target: 'ACCELERATION',
        value: { data },
      },
      agent.authMate,
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function swingFrames(peakG, side) {
  const frames = [];
  const factors = [0.12, 0.36, 0.68, 1, 0.72, 0.34, 0.1];
  const extraZ = (peakG - 1) * 9.80665;

  factors.forEach((factor) => {
    frames.push([
      side * factor * peakG * 2.4,
      factor * peakG * 0.9,
      9.80665 + extraZ * factor,
    ]);
  });

  for (let i = 0; i < 18; i += 1) {
    frames.push([0, 0, 9.80665]);
  }

  return frames;
}

function buildSessionPlan() {
  const base = [
    ['warm_clear', 1.38, 520],
    ['warm_drive', 1.62, 430],
    ['lift', 1.52, 660],
    ['flat_drive', 1.9, 360],
    ['drop', 1.42, 520],
    ['clear', 2.05, 760],
    ['defense', 1.7, 380],
    ['smash', 2.85, 880],
  ];
  const plan = [];

  for (let rally = 0; rally < 4; rally += 1) {
    base.forEach((item, index) => {
      const fatigue = rally * 0.04;
      const variation = index % 3 === 0 ? 0.08 : index % 3 === 1 ? -0.04 : 0.02;
      const peakG = Math.max(1.28, item[1] + variation - fatigue);
      plan.push({
        label: `r${rally + 1}_${item[0]}`,
        peakG,
        gapMs: item[2] + rally * 90,
      });
    });
  }

  return plan;
}

async function installAndStart(instance) {
  const rpkPath = latestRpk();
  if (!rpkPath) {
    throw new Error('No RPK found in dist. Run pnpm run build first.');
  }

  const connected = await instance.isConnected();
  if (!connected) throw new Error(`ADB is not connected for ${VVD_NAME}.`);

  console.log(`Using ${rpkPath}`);
  const targetPath = await instance.pushRpk(rpkPath, packageName);
  await instance.install(targetPath, {
    packageName,
    size: fs.statSync(rpkPath).size,
  });
  await instance.closeApp(packageName).catch(() => {});
  await sleep(1600);
  await instance.startApp(packageName, false);
  await sleep(1800);
}

async function resolveAgent() {
  const manager = new VvdManager({
    sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
    vvdHome: path.resolve(os.homedir(), VELAHOME.VVD),
  });
  const running = await manager.startVvd({
    vvdName: VVD_NAME,
    stdoutCallback: () => {},
    stderrCallback: () => {},
  });
  return running.getAgent();
}

async function main() {
  const startedAt = Date.now();
  const instance = await resolveInstance();
  const outDir = path.resolve(__dirname, '..', 'outputs');
  fs.mkdirSync(outDir, { recursive: true });

  try {
    await installAndStart(instance);

    const agent = await resolveAgent();
    await agent.waitForReady();
    await sleep(2500);

    // Start sampling. Three taps move a fresh app through start/pause/continue
    // and leave it sampling even if the first render is a little late.
    for (let i = 0; i < 3; i += 1) {
      await tap(agent, 126, 420);
      await sleep(520);
    }
    await sleep(900);

    for (let i = 0; i < 30; i += 1) {
      await setAcceleration(agent, [0, 0, 9.80665]);
      await sleep(24);
    }

    const plan = buildSessionPlan();
    for (let i = 0; i < plan.length; i += 1) {
      const swing = plan[i];
      const side = i % 2 === 0 ? 1 : -1;
      const frames = swingFrames(swing.peakG, side);

      for (const frame of frames) {
        await setAcceleration(agent, frame);
        await sleep(24);
      }
      await sleep(swing.gapMs);
      console.log(
        `swing ${String(i + 1).padStart(2, '0')}/${plan.length}: ${swing.label} peakG=${swing.peakG.toFixed(2)}`
      );
    }

    for (let i = 0; i < 24; i += 1) {
      await setAcceleration(agent, [0, 0, 9.80665]);
      await sleep(24);
    }
    await sleep(1400);

    const screenshot = await agent.getScreenshot();
    const screenshotPath = path.resolve(outDir, 'VelaBandminton-session-demo.png');
    fs.writeFileSync(screenshotPath, screenshot);

    const summary = {
      vvdName: VVD_NAME,
      packageName,
      plannedSwings: plan.length,
      durationMs: Date.now() - startedAt,
      screenshotPath,
      plan,
    };
    const summaryPath = path.resolve(outDir, 'session-sim-summary.json');
    fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);

    console.log(`Session simulation complete: ${plan.length} planned swings`);
    console.log(`Screenshot: ${screenshotPath}`);
    console.log(`Summary: ${summaryPath}`);
    agent.close();
  } finally {
    instance.disposeReadlines?.();
    instance.logcatProcess?.kill?.();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});
