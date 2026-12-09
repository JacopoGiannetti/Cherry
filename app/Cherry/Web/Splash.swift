import SwiftUI

// L'apertura dell'app. iOS mostra la sua schermata di avvio (Info.plist › UILaunchScreen: il rosa
// `LaunchPink` con le ciliegie `launch-logo` al centro); quando l'app prende il suo posto, questa vista
// parte identica (stesso colore, stessa immagine, stesso punto, stessa misura), quindi non c'è stacco:
// le ciliegie cominciano solo a muoversi.
//
//  1. un alone ciliegia si accende dietro il logo e un anello si allarga piano
//  2. le ciliegie dondolano appese al picciolo, come appena toccate, e si fermano
//  3. "Cherry" compare sotto, una lettera dopo l'altra
//  4. quando l'app è pronta (mai prima di 1,7 s) il logo sale verso chi guarda e si dissolve sull'app
//
// `launch-logo` è ritagliato dall'icona chiara (AppIcon-1024-light): se l'icona cambia va rifatto,
// o tra la schermata di avvio e l'animazione si vede uno scatto.

struct CherrySplash: View {
    /// L'app ha deciso dove andare (onboarding, paywall, ricettario).
    let ready: Bool
    let onDone: () -> Void

    @Environment(\.accessibilityReduceMotion) private var still
    @State private var began = Date()
    @State private var glow = false
    @State private var ring = false
    @State private var swing = 0.0
    @State private var letters = 0
    @State private var leaving = false

    private static let word = Array("Cherry")
    private static let cherry = Color(w: 0xE8334A)
    /// Dove il picciolo incontra la foglia: le ciliegie dondolano da lì.
    private static let pivot = UnitPoint(x: 0.53, y: 0.17)

    var body: some View {
        ZStack {
            Color("LaunchPink")
                .opacity(leaving ? 0 : 1)

            // l'alone dietro il logo
            Circle()
                .fill(RadialGradient(colors: [Self.cherry.opacity(0.20), Self.cherry.opacity(0.06), Self.cherry.opacity(0)], center: .center, startRadius: 0, endRadius: 210))
                .frame(width: 420, height: 420)
                .scaleEffect(glow ? 1 : 0.35)
                .opacity(glow && !leaving ? 1 : 0)

            // l'anello che si allarga una volta
            Circle()
                .strokeBorder(Self.cherry.opacity(0.28), lineWidth: 1.5)
                .frame(width: 180, height: 180)
                .scaleEffect(ring ? 2.5 : 0.85)
                .opacity(ring ? 0 : (glow ? 0.9 : 0))

            Image("launch-logo")
                .rotationEffect(.degrees(swing), anchor: Self.pivot)
                .shadow(color: Self.cherry.opacity(glow && !leaving ? 0.28 : 0), radius: 26, y: 18)
                .scaleEffect(leaving ? 1.22 : 1)
                .blur(radius: leaving ? 8 : 0)
                .opacity(leaving ? 0 : 1)
                .accessibilityHidden(true)

            HStack(spacing: 0) {
                ForEach(Self.word.indices, id: \.self) { i in
                    Text(String(Self.word[i]))
                        .opacity(i < letters ? 1 : 0)
                        .offset(y: i < letters ? 0 : 10)
                        .blur(radius: i < letters ? 0 : 4)
                }
            }
            .font(V4.sans(34, 700))
            .tracking(-0.7)
            .foregroundStyle(Color(w: 0x140C0D))
            .offset(y: leaving ? 134 : 122)
            .opacity(leaving ? 0 : 1)
            .accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .ignoresSafeArea()
        .accessibilityLabel("Cherry")
        .onAppear(perform: play)
        .task(id: ready) {
            guard ready else { return }
            // Il logo resta il tempo di finire il suo gesto, anche se l'app è già pronta.
            let wait = (still ? 0.6 : 1.7) - Date().timeIntervalSince(began)
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            withAnimation(.timingCurve(0.5, 0, 0.2, 1, duration: still ? 0.3 : 0.55)) { leaving = true }
            try? await Task.sleep(for: .seconds(still ? 0.3 : 0.55))
            onDone()
        }
    }

    private func play() {
        began = .now
        guard !still else { letters = Self.word.count; return }
        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.9)) { glow = true }
        after(0.12) {
            // una spinta, poi il dondolio che si spegne da solo
            withAnimation(.easeOut(duration: 0.3)) { swing = 7 }
            after(0.3) { withAnimation(.interpolatingSpring(stiffness: 60, damping: 3.4)) { swing = 0 } }
        }
        after(0.35) { withAnimation(.easeOut(duration: 1.25)) { ring = true } }
        for i in Self.word.indices {
            after(0.5 + Double(i) * 0.055) {
                withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.45)) { letters = i + 1 }
            }
        }
        after(0.5) { UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.6) }
    }

    private func after(_ s: Double, _ f: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f)
    }
}
