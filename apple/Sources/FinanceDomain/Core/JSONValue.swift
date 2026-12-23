import Foundation

/// Any JSON value, kept exactly as read.
///
/// Used for parts of a saved document the Swift app does not model yet (so
/// they survive a load and save untouched) and for request fingerprints,
/// which must serialise the same way as the TypeScript engine.
public indirect enum JSONValue: Hashable, Sendable, Codable {
    case null
    case bool(Bool)
    /// Whole numbers. Every number in a Finance Sandbox document is an integer.
    case int(Int)
    /// Anything with a fraction; kept so foreign data is not silently changed.
    case double(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() { self = .null; return }
        if let value = try? container.decode(Bool.self) { self = .bool(value); return }
        if let value = try? container.decode(Int.self) { self = .int(value); return }
        if let value = try? container.decode(Double.self) {
            self = value.rounded() == value && abs(value) <= 9_007_199_254_740_991 ? .int(Int(value)) : .double(value)
            return
        }
        if let value = try? container.decode(String.self) { self = .string(value); return }
        if let value = try? container.decode([JSONValue].self) { self = .array(value); return }
        self = .object(try container.decode([String: JSONValue].self))
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null: try container.encodeNil()
        case .bool(let v): try container.encode(v)
        case .int(let v): try container.encode(v)
        case .double(let v): try container.encode(v)
        case .string(let v): try container.encode(v)
        case .array(let v): try container.encode(v)
        case .object(let v): try container.encode(v)
        }
    }

    public subscript(key: String) -> JSONValue? {
        if case .object(let dict) = self { return dict[key] }
        return nil
    }

    public var stringValue: String? { if case .string(let v) = self { return v }; return nil }
    public var intValue: Int? { if case .int(let v) = self { return v }; return nil }
    public var objectValue: [String: JSONValue]? { if case .object(let v) = self { return v }; return nil }
    public var arrayValue: [JSONValue]? { if case .array(let v) = self { return v }; return nil }

    /// Converts any Encodable value through JSONEncoder.
    public static func from<T: Encodable>(_ value: T) throws -> JSONValue {
        let data = try JSONEncoder().encode(value)
        return try JSONDecoder().decode(JSONValue.self, from: data)
    }

    public func decode<T: Decodable>(as type: T.Type) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONEncoder().encode(self))
    }
}

/// Request fingerprints, byte-compatible with `src/domain/core/fingerprint.ts`.
///
/// The ledger stores a fingerprint next to every idempotency key. A retried
/// request is a duplicate only when its fingerprint matches, so the Swift app
/// must hash a command exactly as the TypeScript engine and the server do.
public enum Fingerprint {
    /// Stable JSON: object keys sorted by UTF-16 code units, no whitespace, `JSON.stringify` escaping.
    public static func stableStringify(_ value: JSONValue) -> String {
        var out = ""
        write(value, into: &out)
        return out
    }

    /// FNV-1a (32-bit) over the UTF-16 code units of the stable serialisation, as 8 hex digits.
    public static func of(_ value: JSONValue) -> String {
        var hash: UInt32 = 0x811c_9dc5
        for unit in stableStringify(value).utf16 {
            hash ^= UInt32(unit)
            hash = hash &* 0x0100_0193
        }
        let hex = String(hash, radix: 16)
        return String(repeating: "0", count: 8 - hex.count) + hex
    }

    private static func write(_ value: JSONValue, into out: inout String) {
        switch value {
        case .null: out += "null"
        case .bool(let v): out += v ? "true" : "false"
        case .int(let v): out += String(v)
        case .double(let v): out += javascriptNumber(v)
        case .string(let v): quote(v, into: &out)
        case .array(let items):
            out += "["
            for (i, item) in items.enumerated() {
                if i > 0 { out += "," }
                write(item, into: &out)
            }
            out += "]"
        case .object(let dict):
            out += "{"
            // JavaScript sorts with `<` on strings, which compares UTF-16 code units.
            let keys = dict.keys.sorted { Array($0.utf16).lexicographicallyPrecedes(Array($1.utf16)) }
            for (i, key) in keys.enumerated() {
                if i > 0 { out += "," }
                quote(key, into: &out)
                out += ":"
                write(dict[key]!, into: &out)
            }
            out += "}"
        }
    }

    /// `JSON.stringify` for a string, including its escaping of lone surrogates.
    private static func quote(_ text: String, into out: inout String) {
        out += "\""
        let units = Array(text.utf16)
        var i = 0
        while i < units.count {
            let u = units[i]
            switch u {
            case 0x22: out += "\\\""
            case 0x5C: out += "\\\\"
            case 0x08: out += "\\b"
            case 0x0C: out += "\\f"
            case 0x0A: out += "\\n"
            case 0x0D: out += "\\r"
            case 0x09: out += "\\t"
            case 0x00..<0x20: out += String(format: "\\u%04x", u)
            case 0xD800...0xDBFF where i + 1 < units.count && (0xDC00...0xDFFF).contains(units[i + 1]):
                out += String(utf16CodeUnits: [u, units[i + 1]], count: 2)
                i += 1
            case 0xD800...0xDFFF: out += String(format: "\\u%04x", u)
            default: out += String(utf16CodeUnits: [u], count: 1)
            }
            i += 1
        }
        out += "\""
    }

    private static func javascriptNumber(_ value: Double) -> String {
        if value.isNaN || value.isInfinite { return "null" }
        if value.rounded() == value && abs(value) < 1e21 { return String(Int(value)) }
        return String(value)
    }
}
