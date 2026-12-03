import SwiftUI
import UIKit

// Il sistema di stile della web app (web/src/styles/tokens.css e app.css), uguale su iOS.
// Carta e inchiostro quieti, un solo colore forte (ciliegia) per l'azione principale e per dove sei.
// Titoli in Bricolage stretta (larghezza 75–80), una parola in corsivo Instrument Serif.

enum W {
    // MARK: Colori (tokens.css)
    static let paper = Color(w: 0xF4EEE4)
    static let paper2 = Color(w: 0xEAE2D5)
    static let paper3 = Color(w: 0xDDD3C3)
    static let white = Color(w: 0xFFFCF7)
    static let ink = Color(w: 0x1B1313)
    static let ink2 = Color(w: 0x3B302E)
    static let mute = Color(w: 0x7D706A)
    static let faint = Color(w: 0xA99D94)
    static let line = Color(w: 0x1B1313, alpha: 0.1)
    static let line2 = Color(w: 0x1B1313, alpha: 0.2)
    static let cherry = Color(w: 0xE8334A)
    static let cherryPress = Color(w: 0xC92239)
    static let cherryWash = Color(w: 0xFBE3E1)
    // app.css
    static let bg = Color(w: 0xF7F3EE)
    static let surface = Color.white
    static let hair = Color(w: 0x1B1313, alpha: 0.08)
    static let pad: CGFloat = 20

    // MARK: Moto
    static let press = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.12)
    static let quick = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.22)
    static let pill = Animation.spring(response: 0.28, dampingFraction: 0.86)
    static let sheet = Animation.spring(response: 0.36, dampingFraction: 0.9)

    // MARK: Tipi
    /// Titoli: Bricolage 800, larghezza 75–80, optical size alta.
    static func display(_ size: CGFloat, width: CGFloat = 75, opsz: CGFloat = 96, weight: CGFloat = 800) -> Font {
        Font(bricolage(size, weight: weight, width: width, opsz: opsz))
    }
    /// Testo: Bricolage larghezza 100, optical size 14.
    static func body(_ size: CGFloat = 16.5, weight: CGFloat = 500) -> Font {
        Font(bricolage(size, weight: weight, width: 100, opsz: 14))
    }
    /// La parola in corsivo: Instrument Serif.
    static func serif(_ size: CGFloat) -> Font { .custom("InstrumentSerif-Italic", size: size) }

    static func bricolage(_ size: CGFloat, weight: CGFloat, width: CGFloat, opsz: CGFloat) -> UIFont {
        let key = "\(size)-\(weight)-\(width)-\(opsz)"
        if let hit = fontCache[key] { return hit }
        let axes: [NSNumber: CGFloat] = [
            NSNumber(value: 0x7767_6874): weight, // wght
            NSNumber(value: 0x7764_7468): width, // wdth
            NSNumber(value: 0x6F70_737A): min(max(opsz, 12), 96), // opsz
        ]
        let attrs: [UIFontDescriptor.AttributeName: Any] = [
            .name: "BricolageGrotesque-96ptExtraBold",
            UIFontDescriptor.AttributeName(rawValue: kCTFontVariationAttribute as String): axes,
        ]
        let font = UIFont(descriptor: UIFontDescriptor(fontAttributes: attrs), size: size)
        let out = font.familyName.contains("Bricolage") ? font : .systemFont(ofSize: size, weight: weight >= 700 ? .bold : .medium)
        fontCache[key] = out
        return out
    }
    nonisolated(unsafe) private static var fontCache: [String: UIFont] = [:]
}

extension Color {
    init(w hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255, opacity: alpha)
    }
}

// MARK: - Testi

extension View {
    /// `.display`: titolo grande e stretto, spaziatura -0.035em.
    func display(_ size: CGFloat, width: CGFloat = 80, opsz: CGFloat = 48) -> some View {
        font(W.display(size, width: width, opsz: opsz)).tracking(-0.035 * size)
    }
    /// `.eyebrow` / `.group-label`: maiuscolo piccolo e spaziato.
    func eyebrow(_ color: Color = W.mute, size: CGFloat = 12) -> some View {
        font(W.body(size, weight: 700)).tracking(0.12 * size).textCase(.uppercase).foregroundStyle(color)
    }
}

/// Un titolo con una parola in corsivo ciliegia: `Headline("Your cookbook is *empty*")`.
struct Headline: View {
    let text: String
    var size: CGFloat = 30
    var color: Color = W.ink
    var body: some View {
        var out = Text("")
        for (i, part) in text.components(separatedBy: "*").enumerated() {
            out = out + (i % 2 == 1
                ? Text(part).font(W.serif(size * 1.06)).foregroundColor(W.cherry)
                : Text(part).font(W.display(size, width: 80, opsz: 48)).foregroundColor(color))
        }
        return out.tracking(-0.03 * size)
    }
}

// MARK: - Bottoni (.btn)

enum BtnKind { case cherry, ink, ghost, white, soft, danger }

struct Btn: ButtonStyle {
    var kind: BtnKind = .cherry
    var height: CGFloat = 58
    var font: CGFloat = 17
    var block = false
    var busy = false

    func makeBody(configuration: Configuration) -> some View {
        let pressed = configuration.isPressed
        return configuration.label
            .font(W.body(font, weight: 700))
            .tracking(-0.01 * font)
            .lineLimit(1)
            .padding(.horizontal, height >= 58 ? 28 : 20)
            .frame(maxWidth: block ? .infinity : nil)
            .frame(height: height)
            .foregroundStyle(fg)
            .background(Capsule().fill(bg(pressed)))
            .overlay(Capsule().strokeBorder(W.line2, lineWidth: kind == .ghost ? 1.5 : 0))
            .overlay(alignment: .bottomLeading) { if busy { BusyBar(color: fg) } }
            .clipShape(Capsule())
            .shadow(color: shadow(pressed), radius: pressed ? 6 : 13, y: pressed ? 4 : 10)
            .scaleEffect(pressed ? 0.965 : 1)
            .animation(W.press, value: pressed)
            .allowsHitTesting(!busy)
    }

    private var fg: Color {
        switch kind {
        case .cherry, .danger: W.white
        case .ink: W.paper
        case .ghost, .white, .soft: W.ink
        }
    }
    private func bg(_ pressed: Bool) -> Color {
        switch kind {
        case .cherry: pressed ? W.cherryPress : W.cherry
        case .danger: W.cherry
        case .ink: W.ink
        case .ghost: .clear
        case .white: W.white
        case .soft: W.surface
        }
    }
    private func shadow(_ pressed: Bool) -> Color {
        switch kind {
        case .cherry: W.cherry.opacity(pressed ? 0.3 : 0.28)
        case .white: W.ink.opacity(0.06)
        default: .clear
        }
    }
}

/// L'attesa dentro un bottone: una barra che scorre, il testo resta.
struct BusyBar: View {
    var color: Color
    @State private var go = false
    var body: some View {
        GeometryReader { g in
            Capsule().fill(color.opacity(0.55))
                .frame(width: g.size.width * 0.4, height: 4)
                .offset(x: go ? g.size.width * 1.04 : -g.size.width * 0.4, y: g.size.height - 4)
                .onAppear { withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 1.1).repeatForever(autoreverses: false)) { go = true } }
        }
    }
}

/// Qualsiasi cosa che si rimpicciolisce quando la tocchi (`:active { transform: scale(.97) }`).
struct Press: ButtonStyle {
    var scale: CGFloat = 0.97
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .scaleEffect(configuration.isPressed ? scale : 1)
            .animation(W.press, value: configuration.isPressed)
    }
}

/// `.bar__btn`: tondo da 40, sfondo solo quando premuto (o vetro, `float`).
struct BarBtn: ButtonStyle {
    var float = false
    var dark = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(dark ? W.paper : W.ink)
            .frame(width: 40, height: 40)
            .background {
                if float {
                    Circle().fill(.ultraThinMaterial).overlay(Circle().fill(Color.white.opacity(0.7)))
                        .shadow(color: W.ink.opacity(0.12), radius: 1.5, y: 1)
                } else if dark {
                    Circle().fill(W.paper.opacity(0.1))
                } else {
                    Circle().fill(W.ink.opacity(configuration.isPressed ? 0.07 : 0))
                }
            }
            .contentShape(Circle())
            .scaleEffect(configuration.isPressed ? 0.9 : 1)
            .animation(W.press, value: configuration.isPressed)
    }
}

// MARK: - Superfici

extension View {
    /// `.rows` / `.group`: bianco, angoli 18, filo sottile.
    func card(_ radius: CGFloat = 18) -> some View {
        background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(W.surface))
            .overlay(RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(W.hair, lineWidth: 1))
            .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
    }

    /// La prima lettera maiuscola (`::first-letter { text-transform: uppercase }`).
    func page() -> some View {
        frame(maxWidth: 640).frame(maxWidth: .infinity).background(W.bg.ignoresSafeArea())
    }
}

extension String {
    var firstUpper: String { prefix(1).uppercased() + dropFirst() }
}

/// Lo scheletro che luccica mentre arrivano i dati (`.shimmer`).
struct Shimmer: View {
    var radius: CGFloat = 22
    @State private var x: CGFloat = 1
    var body: some View {
        RoundedRectangle(cornerRadius: radius, style: .continuous)
            .fill(LinearGradient(stops: [.init(color: W.paper2, location: 0.3), .init(color: Color(w: 0xF1EADD), location: 0.5), .init(color: W.paper2, location: 0.7)],
                                 startPoint: UnitPoint(x: x - 1, y: 0.4), endPoint: UnitPoint(x: x + 1, y: 0.6)))
            .onAppear { withAnimation(.linear(duration: 1.6).repeatForever(autoreverses: false)) { x = -1 } }
    }
}

/// `.spinner`: anello che gira.
struct Spinner: View {
    var size: CGFloat = 20
    var color: Color = W.ink
    @State private var turn = false
    var body: some View {
        Circle().stroke(W.line2, lineWidth: 2.5)
            .overlay(Circle().trim(from: 0, to: 0.25).stroke(color, style: StrokeStyle(lineWidth: 2.5, lineCap: .round)))
            .frame(width: size, height: size)
            .rotationEffect(.degrees(turn ? 360 : 0))
            .onAppear { withAnimation(.linear(duration: 0.7).repeatForever(autoreverses: false)) { turn = true } }
    }
}

enum Haptic {
    static func tap() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    static func soft() { UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.6) }
    static func done() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
}
