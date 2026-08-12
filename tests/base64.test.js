var assert = require("assert")
var base64 = require("../src/common/base64")

var text = "Bandminton 右手·进\n{\"labelName\":\"进攻\",\"samples\":[[0,1,2,3]]}\n"
var encoded = base64.encodeString(text)
var decoded = Buffer.from(encoded, "base64").toString("utf8")

assert.strictEqual(decoded, text, "base64 encoder should preserve UTF-8 collector text")
assert(/^[A-Za-z0-9+/=]+$/.test(encoded), "base64 export should be log-safe ASCII")

console.log("base64 tests passed")
