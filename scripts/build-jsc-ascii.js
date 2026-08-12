var childProcess = require("child_process")
var fs = require("fs")
var os = require("os")
var path = require("path")

var root = path.resolve(__dirname, "..")
var target = process.argv[2] || "app"
var targetNames = {
  app: "app",
  main: "app",
  collector: "collector",
  "9pro": "band9pro",
  "10pro": "band10pro",
  "9": "band9",
  "10": "band10"
}
target = targetNames[target] || target
var deviceTargets = {
  band9pro: true,
  band10pro: true,
  band9: true,
  band10: true
}
if (target !== "app" && target !== "collector" && !deviceTargets[target]) {
  throw new Error("Unknown build target: " + target)
}

var stage = path.join(os.tmpdir(), "bandminton_" + target + "_jsc_" + Date.now())
var copied = [
  "src",
  "tests",
  "docs",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "README.md"
]

function runPnpm(args, cwd) {
  var npmExecPath = process.env.npm_execpath || ""
  var bundledPnpmMjs = path.join(
    os.homedir(),
    ".cache",
    "codex-runtimes",
    "codex-primary-runtime",
    "dependencies",
    "node",
    "node_modules",
    "pnpm",
    "bin",
    "pnpm.mjs"
  )
  var command = process.platform === "win32" ? "pnpm.cmd" : "pnpm"
  var finalArgs = args

  if (fs.existsSync(bundledPnpmMjs)) {
    command = process.execPath
    finalArgs = [bundledPnpmMjs].concat(args)
  } else if (npmExecPath.indexOf("pnpm") !== -1) {
    command = process.execPath
    finalArgs = [npmExecPath].concat(args)
  }

  var result = childProcess.spawnSync(command, finalArgs, {
    cwd: cwd,
    stdio: "inherit",
    shell: false
  })

  if (result.error) {
    console.error(result.error.message)
    process.exit(1)
  }

  if (result.status !== 0) {
    process.exit(result.status || 1)
  }
}

function copyProject() {
  fs.mkdirSync(stage, {recursive: true})
  for (var i = 0; i < copied.length; i++) {
    var name = copied[i]
    var source = path.join(root, name)
    var target = path.join(stage, name)
    if (fs.existsSync(source)) {
      copyRecursive(source, target)
    }
  }
}

function removeInsideStage(relativePath) {
  var targetPath = path.resolve(stage, relativePath)
  var resolvedStage = path.resolve(stage)
  if (targetPath.indexOf(resolvedStage) !== 0) {
    throw new Error("Refusing to remove outside stage: " + targetPath)
  }
  fs.rmSync(targetPath, {recursive: true, force: true})
}

function prepareTarget() {
  if (target === "collector") {
    fs.copyFileSync(
      path.join(stage, "src", "manifest.collector.json"),
      path.join(stage, "src", "manifest.json")
    )
    fs.copyFileSync(
      path.join(stage, "src", "app.collector.ux"),
      path.join(stage, "src", "app.ux")
    )
    removeInsideStage(path.join("src", "pages", "index"))
    removeInsideStage(path.join("src", "common", "actionClassifier.js"))
    removeInsideStage(path.join("src", "common", "styleAnalyzer.js"))
    removeInsideStage(path.join("src", "common", "heartRateProbe.js"))
    removeInsideStage(path.join("src", "common", "calorieProbe.js"))
    removeInsideStage(path.join("src", "common", "physioTracker.js"))
    removeInsideStage(path.join("src", "common", "base64.js"))
  } else {
    if (deviceTargets[target]) {
      fs.copyFileSync(
        path.join(stage, "src", "manifest." + target + ".json"),
        path.join(stage, "src", "manifest.json")
      )
    }
    removeInsideStage(path.join("src", "pages", "collect"))
    removeInsideStage(path.join("src", "common", "collectionRecorder.js"))
    removeInsideStage(path.join("src", "common", "heartRateProbe.js"))
    removeInsideStage(path.join("src", "common", "calorieProbe.js"))
    removeInsideStage(path.join("src", "common", "physioTracker.js"))
    removeInsideStage(path.join("src", "common", "base64.js"))
  }

  removeInsideStage(path.join("src", "manifest.collector.json"))
  removeInsideStage(path.join("src", "manifest.band9pro.json"))
  removeInsideStage(path.join("src", "manifest.band10pro.json"))
  removeInsideStage(path.join("src", "manifest.band9.json"))
  removeInsideStage(path.join("src", "manifest.band10.json"))
  removeInsideStage(path.join("src", "app.collector.ux"))
}

function copyRecursive(source, target) {
  var stat = fs.statSync(source)
  if (stat.isDirectory()) {
    fs.mkdirSync(target, {recursive: true})
    var entries = fs.readdirSync(source)
    for (var i = 0; i < entries.length; i++) {
      copyRecursive(path.join(source, entries[i]), path.join(target, entries[i]))
    }
    return
  }
  fs.mkdirSync(path.dirname(target), {recursive: true})
  fs.copyFileSync(source, target)
}

function copyRpkBack() {
  var stageDist = path.join(stage, "dist")
  var files = fs.readdirSync(stageDist).filter(function (name) {
    return name.slice(-4) === ".rpk"
  })

  if (!files.length) {
    throw new Error("No RPK generated in " + stageDist)
  }

  var dist = path.join(root, "dist")
  fs.mkdirSync(dist, {recursive: true})
  for (var i = 0; i < files.length; i++) {
    fs.copyFileSync(path.join(stageDist, files[i]), path.join(dist, files[i]))
  }
}

function cleanup() {
  var tempRoot = path.resolve(os.tmpdir())
  var resolvedStage = path.resolve(stage)
  if (resolvedStage.indexOf(tempRoot) === 0 && path.basename(resolvedStage).indexOf("bandminton_" + target + "_jsc_") === 0) {
    fs.rmSync(resolvedStage, {recursive: true, force: true})
  }
}

try {
  console.log("Staging " + target + " JSC build in " + stage)
  copyProject()
  prepareTarget()
  console.log("Installing staged dependencies")
  runPnpm(["install"], stage)
  console.log("Building staged JSC RPK")
  runPnpm(["run", "build:jsc"], stage)
  copyRpkBack()
  console.log("JSC RPK copied to " + path.join(root, "dist"))
} catch (err) {
  console.error(err && err.stack ? err.stack : err)
  process.exitCode = 1
} finally {
  cleanup()
}
