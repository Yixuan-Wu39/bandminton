const fs = require("fs")
const os = require("os")
const path = require("path")

function loadEmulatorPackage() {
  try {
    return require("@aiot-toolkit/emulator")
  } catch (error) {
    const pnpmDir = path.resolve(__dirname, "..", "node_modules", ".pnpm")
    const match = fs
      .readdirSync(pnpmDir)
      .filter((name) => name.startsWith("@aiot-toolkit+emulator@"))
      .sort()
      .pop()

    if (!match) throw error

    return require(path.resolve(
      pnpmDir,
      match,
      "node_modules",
      "@aiot-toolkit",
      "emulator"
    ))
  }
}

const {
  VELAHOME,
  VelaImageType,
  VvdManager,
  findInstance,
  getRunningVvds
} = loadEmulatorPackage()

const vvdName = process.argv[2] || "VelaBandminton"
const sourcePath = process.argv[3]
const manifest = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "..", "src", "manifest.json"), "utf8")
)
const packageName = manifest.package

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function latestRpk() {
  const dist = path.resolve(__dirname, "..", "dist")
  return fs
    .readdirSync(dist)
    .filter((file) => file.endsWith(".rpk") && file.indexOf(packageName) === 0)
    .map((file) => {
      const fullPath = path.resolve(dist, file)
      return { fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs }
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0]?.fullPath
}

function loadSamples(filePath) {
  const records = fs
    .readFileSync(filePath, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
  const chunks = records
    .filter((record) => record.type === "segment_chunk")
    .sort((a, b) => (a.chunkIndex || 0) - (b.chunkIndex || 0))
  const samples = []
  const seen = new Set()

  chunks.forEach((chunk) => {
    ;(chunk.samples || []).forEach((sample) => {
      const key = sample.slice(0, 4).join(",")
      if (!seen.has(key)) {
        seen.add(key)
        samples.push(sample)
      }
    })
  })

  return samples
}

async function resolveInstance() {
  const running = await getRunningVvds()
  const target = running.find((item) => item["avd.name"] === vvdName)

  if (target) {
    return findInstance(VelaImageType.VELA_MIWEAR_WATCH_5, {
      serialPort: target["port.serial"],
      vvdName: vvdName,
      onStdout: () => {},
      onErrout: () => {}
    })
  }

  const manager = new VvdManager({
    sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
    vvdHome: path.resolve(os.homedir(), VELAHOME.VVD)
  })
  const started = await manager.startVvd({
    vvdName: vvdName,
    stdoutCallback: () => {},
    stderrCallback: () => {}
  })
  return started.emulatorInstance
}

async function resolveAgent() {
  const manager = new VvdManager({
    sdkHome: path.resolve(os.homedir(), VELAHOME.SDK),
    vvdHome: path.resolve(os.homedir(), VELAHOME.VVD)
  })
  const running = await manager.startVvd({
    vvdName: vvdName,
    stdoutCallback: () => {},
    stderrCallback: () => {}
  })
  return running.getAgent()
}

function sendMouse(agent, x, y, buttons) {
  return new Promise((resolve, reject) => {
    agent.client.sendMouse({ x, y, buttons, display: 0 }, agent.authMate, (error) => {
      if (error) reject(error)
      else resolve()
    })
  })
}

async function tap(agent, x, y) {
  await sendMouse(agent, x, y, 1)
  await sleep(100)
  await sendMouse(agent, x, y, 0)
}

function wakeDisplay(agent) {
  return sendMouse(agent, 324, 24, 1)
    .then(() => sleep(35))
    .then(() => sendMouse(agent, 324, 24, 0))
}

function setAcceleration(agent, data) {
  return new Promise((resolve, reject) => {
    agent.client.setSensor(
      { target: "ACCELERATION", value: { data } },
      agent.authMate,
      (error) => {
        if (error) reject(error)
        else resolve()
      }
    )
  })
}

async function installAndStart(instance) {
  const rpkPath = latestRpk()
  if (!rpkPath) throw new Error("No current main RPK found in dist")
  if (!(await instance.isConnected())) throw new Error("VVD is not connected")

  const targetPath = await instance.pushRpk(rpkPath, packageName)
  await instance.install(targetPath, {
    packageName: packageName,
    size: fs.statSync(rpkPath).size
  })
  await instance.closeApp(packageName).catch(() => {})
  await sleep(1200)
  await instance.startApp(packageName, false)
  await sleep(1800)
}

async function main() {
  if (!sourcePath) {
    throw new Error("Usage: node scripts/replay-on-band-testset.js VelaBandminton <collect.ndjson>")
  }

  const resolvedSource = path.resolve(sourcePath)
  const samples = loadSamples(resolvedSource)
  if (!samples.length) throw new Error("No accelerometer samples found")

  const instance = await resolveInstance()
  let agent
  try {
    await installAndStart(instance)
    agent = await resolveAgent()
    await agent.waitForReady()
    await sleep(2500)
    for (let index = 0; index < 3; index += 1) {
      await tap(agent, 126, 420)
      await sleep(520)
    }
    await sleep(900)
    console.log("Sensor replay started")

    let lastWakeAt = samples[0][0]
    for (let index = 0; index < samples.length; index += 1) {
      const sample = samples[index]
      await setAcceleration(agent, [sample[1] / 1000, sample[2] / 1000, sample[3] / 1000])
      if (sample[0] - lastWakeAt >= 3000) {
        await wakeDisplay(agent)
        lastWakeAt = sample[0]
      }
      const next = samples[index + 1]
      if (next) {
        const delay = Math.max(12, Math.min(120, next[0] - sample[0]))
        await sleep(delay)
      }
    }

    await sleep(1300)
    const outDir = path.resolve(__dirname, "..", "outputs")
    fs.mkdirSync(outDir, { recursive: true })
    const baseName = path.basename(resolvedSource, path.extname(resolvedSource))
    const screenshotPath = path.resolve(outDir, "VelaBandminton-replay-" + baseName + ".png")
    fs.writeFileSync(screenshotPath, await agent.getScreenshot())
    console.log("Screenshot: " + screenshotPath)
  } finally {
    if (agent) agent.close()
    instance.disposeReadlines?.()
    instance.logcatProcess?.kill?.()
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : error)
  process.exit(1)
})
