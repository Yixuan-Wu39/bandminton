var CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function utf8Bytes(input) {
  var bytes = []
  var i
  for (i = 0; i < input.length; i += 1) {
    var code = input.charCodeAt(i)

    if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      var next = input.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00)
        i += 1
      }
    }

    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6))
      bytes.push(0x80 | (code & 0x3f))
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12))
      bytes.push(0x80 | ((code >> 6) & 0x3f))
      bytes.push(0x80 | (code & 0x3f))
    } else {
      bytes.push(0xf0 | (code >> 18))
      bytes.push(0x80 | ((code >> 12) & 0x3f))
      bytes.push(0x80 | ((code >> 6) & 0x3f))
      bytes.push(0x80 | (code & 0x3f))
    }
  }
  return bytes
}

function encodeBytes(bytes) {
  var result = ""
  var i
  for (i = 0; i < bytes.length; i += 3) {
    var b1 = bytes[i]
    var b2 = i + 1 < bytes.length ? bytes[i + 1] : 0
    var b3 = i + 2 < bytes.length ? bytes[i + 2] : 0
    var n = (b1 << 16) | (b2 << 8) | b3

    result += CHARS.charAt((n >> 18) & 63)
    result += CHARS.charAt((n >> 12) & 63)
    result += i + 1 < bytes.length ? CHARS.charAt((n >> 6) & 63) : "="
    result += i + 2 < bytes.length ? CHARS.charAt(n & 63) : "="
  }
  return result
}

function encodeString(input) {
  return encodeBytes(utf8Bytes(input || ""))
}

module.exports = {
  encodeString: encodeString,
  utf8Bytes: utf8Bytes
}
