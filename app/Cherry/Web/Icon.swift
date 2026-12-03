import SwiftUI

// Le icone del sito (web/src/components/Icon.tsx): gli stessi tracciati SVG 24×24,
// tratto tondo, disegnati qui da una piccola lettura del tracciato. Identiche al web.

enum IconPaths {
    static let all: [String: String] = [
        "plus": "M12 5v14M5 12h14",
        "minus": "M5 12h14",
        "dots": "M5 12h.01M12 12h.01M19 12h.01",
        "aisle": "M4 6h16M4 12h10M4 18h6",
        "close": "M6 6l12 12M18 6L6 18",
        "back": "M15 18l-6-6 6-6",
        "next": "M9 6l6 6-6 6",
        "down": "M6 9l6 6 6-6",
        "book": "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5",
        "cart": "M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2M10 21h.01M17 21h.01",
        "user": "M20 21a8 8 0 0 0-16 0M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
        "play": "M7 4.5v15l13-7.5z",
        "pause": "M8 5v14M16 5v14",
        "sound": "M11 5L6 9H3v6h3l5 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12",
        "mute": "M11 5L6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6",
        "clock": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
        "people": "M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
        "check": "M5 12.5l4.5 4.5L19 7",
        "trash": "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
        "link": "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
        "paste": "M9 4h6v3H9zM15 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2",
        "share": "M12 3v13M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7",
        "heart": "M12 20s-7-4.4-9.3-9A5.2 5.2 0 0 1 12 6a5.2 5.2 0 0 1 9.3 5c-2.3 4.6-9.3 9-9.3 9z",
        "search": "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
        "sparkle": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
        "list": "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
        "external": "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
        "home": "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
        "flame": "M12 22c4 0 7-2.7 7-6.8 0-4.1-3.5-6.7-4.5-10.2-.6 2.4-2 3.6-3.4 4.6C9.5 8 9 6 9.4 3.5 6.6 5.6 5 9 5 15.2 5 19.3 8 22 12 22z",
        "refresh": "M20 11a8 8 0 0 0-14.9-3.9M4 4v4h4M4 13a8 8 0 0 0 14.9 3.9M20 20v-4h-4",
        "lock": "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
        "camera": "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
        "upload": "M12 16V4M7 9l5-5 5 5M5 20h14",
        "pencil": "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
        "image": "M4 5h16v14H4zM4 15l4-4 5 5M14 14l2-2 4 4M15 9h.01",
        "flag": "M5 21V4M5 4h11l-2 4 2 4H5",
    ]

    nonisolated(unsafe) private static var cache: [String: Path] = [:]
    static func path(_ name: String) -> Path {
        if let p = cache[name] { return p }
        let p = SVGPath.parse(all[name] ?? "")
        cache[name] = p
        return p
    }
}

/// `<Icon name size stroke fill>` del web.
struct Icon: View {
    let name: String
    var size: CGFloat = 20
    var stroke: CGFloat = 2.2
    var filled = false

    init(_ name: String, size: CGFloat = 20, stroke: CGFloat = 2.2, filled: Bool = false) {
        self.name = name; self.size = size; self.stroke = stroke; self.filled = filled
    }

    var body: some View {
        Group {
            if filled {
                IconShape(name: name).fill()
            } else {
                IconShape(name: name).stroke(style: StrokeStyle(lineWidth: stroke * size / 24, lineCap: .round, lineJoin: .round))
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

struct IconShape: Shape {
    let name: String
    func path(in rect: CGRect) -> Path {
        IconPaths.path(name).applying(CGAffineTransform(scaleX: rect.width / 24, y: rect.height / 24))
    }
}

/// Lettura minima di un tracciato SVG: M L H V C S A Z, assoluti e relativi.
enum SVGPath {
    static func parse(_ d: String) -> Path {
        var path = Path()
        let tokens = tokenize(d)
        var i = 0
        var cmd: Character = "M"
        var cur = CGPoint.zero, start = CGPoint.zero, lastCtrl: CGPoint?
        func num() -> CGFloat {
            guard i < tokens.count, case .num(let v) = tokens[i] else { return 0 }
            i += 1
            return v
        }
        func hasNum() -> Bool { i < tokens.count && { if case .num = tokens[i] { return true }; return false }() }

        while i < tokens.count {
            if case .cmd(let c) = tokens[i] { cmd = c; i += 1 }
            let rel = cmd.isLowercase
            let base = rel ? cur : .zero
            switch cmd.uppercased().first! {
            case "M":
                let p = CGPoint(x: base.x + num(), y: base.y + num())
                path.move(to: p); cur = p; start = p; lastCtrl = nil
                cmd = rel ? "l" : "L" // le coppie dopo M sono linee
            case "L":
                let p = CGPoint(x: base.x + num(), y: base.y + num())
                path.addLine(to: p); cur = p; lastCtrl = nil
            case "H":
                let p = CGPoint(x: (rel ? cur.x : 0) + num(), y: cur.y)
                path.addLine(to: p); cur = p; lastCtrl = nil
            case "V":
                let p = CGPoint(x: cur.x, y: (rel ? cur.y : 0) + num())
                path.addLine(to: p); cur = p; lastCtrl = nil
            case "C":
                let c1 = CGPoint(x: base.x + num(), y: base.y + num())
                let c2 = CGPoint(x: base.x + num(), y: base.y + num())
                let p = CGPoint(x: base.x + num(), y: base.y + num())
                path.addCurve(to: p, control1: c1, control2: c2); cur = p; lastCtrl = c2
            case "S":
                let c1 = lastCtrl.map { CGPoint(x: 2 * cur.x - $0.x, y: 2 * cur.y - $0.y) } ?? cur
                let c2 = CGPoint(x: base.x + num(), y: base.y + num())
                let p = CGPoint(x: base.x + num(), y: base.y + num())
                path.addCurve(to: p, control1: c1, control2: c2); cur = p; lastCtrl = c2
            case "A":
                let rx = num(), ry = num(), rot = num(), large = num() != 0, sweep = num() != 0
                let p = CGPoint(x: base.x + num(), y: base.y + num())
                arc(&path, from: cur, to: p, rx: rx, ry: ry, rotation: rot, large: large, sweep: sweep)
                cur = p; lastCtrl = nil
            case "Z":
                path.closeSubpath(); cur = start; lastCtrl = nil
                if hasNum() { i += 1 }
            default:
                i += 1
            }
        }
        return path
    }

    private enum Tok { case cmd(Character), num(CGFloat) }

    private static func tokenize(_ d: String) -> [Tok] {
        var out: [Tok] = []
        var buf = ""
        func flush() { if !buf.isEmpty, let v = Double(buf) { out.append(.num(CGFloat(v))) }; buf = "" }
        for ch in d {
            if ch.isLetter && ch != "e" {
                flush(); out.append(.cmd(ch))
            } else if ch == "-" {
                if buf.last == "e" { buf.append(ch) } else { flush(); buf = "-" }
            } else if ch == "." {
                if buf.contains(".") { flush() }
                buf.append(ch)
            } else if ch == " " || ch == "," {
                flush()
            } else {
                buf.append(ch)
            }
        }
        flush()
        return out
    }

    /// Arco SVG → arco con centro (qui gli archi sono tutti circolari).
    private static func arc(_ path: inout Path, from p0: CGPoint, to p1: CGPoint, rx: CGFloat, ry: CGFloat,
                            rotation: CGFloat, large: Bool, sweep: Bool) {
        var r = max(abs(rx), abs(ry))
        guard r > 0, p0 != p1 else { path.addLine(to: p1); return }
        let dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2
        let d2 = dx * dx + dy * dy
        if d2 > r * r { r = sqrt(d2) }
        var k = sqrt(max(0, (r * r - d2) / d2))
        if large == sweep { k = -k }
        let cx = (p0.x + p1.x) / 2 + k * dy
        let cy = (p0.y + p1.y) / 2 - k * dx
        let a0 = atan2(p0.y - cy, p0.x - cx)
        let a1 = atan2(p1.y - cy, p1.x - cx)
        path.addArc(center: CGPoint(x: cx, y: cy), radius: r, startAngle: .radians(a0), endAngle: .radians(a1), clockwise: !sweep)
    }
}
