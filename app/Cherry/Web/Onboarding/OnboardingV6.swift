import AppTrackingTransparency
import AVFoundation
import SuperwallKit
import SwiftUI

// L'onboarding v6 della web app (web/src/app/screens/OnboardingV5.tsx + styles/flow-v5.css), uguale su iOS.
// Dal 4 dic 2026 è l'onboarding di tutti sul sito; nell'app arriva con la 1.1. Stessi passi, stessi testi,
// stesse immagini. I pezzi comuni (pulsanti, domande, titoli) sono quelli della v4 (OnboardingV4.swift).
// Alla fine si va al paywall di Superwall (placement onboarding_paywall): su iOS si paga solo lì.
//
//  welcome   titolo + la prima domanda (il goal) a un tocco
//  saved     quante ne hai salvate
//  platform  Instagram / TikTok
//  cooked    quante ne hai cucinate
//  identity  "You love good food." · "You just don't have the right tool."
//  level     come cucini
//  track     solo iOS: perché chiediamo il tracciamento (ATT), poi il prompt di Apple; saltato se ha già risposto
//  a1 a2 → obA · b1 b2 → obB · c1 c2 → obC   affermazioni Nope/Yup, poi il nome dell'ostacolo (scuro)
//  loop, list, book   il prodotto vero: la cook mode in un iPhone, la lista, il ricettario
//  build     caricamento con due domande in popup
//  plan      scuro · il tuo piano, con le risposte
//  reviews   le recensioni che scorrono
//  turn      "Here's how YOU cook them." → paywall

struct OnboardingV6: View {
    enum Step: String, CaseIterable {
        case welcome, saved, platform, cooked, identity, level, track, a1, a2, obA, b1, b2, obB, c1, c2, obC, loop, list, book, build, plan, reviews, turn
    }

    struct Answers {
        var goal: String?
        var count: String?
        var platform: String?
        var cooked: String?
        var level: String?
        var yes: [String: Bool] = [:]
        var others: Bool?
        var oneTrip: Bool?
        var cookFor: String?
        var shop: String?
    }

    @EnvironmentObject private var appState: AppState
    @State private var step: Step = .welcome
    @State private var forward = true
    @State private var a = Answers()
    @State private var cooking = false
    @State private var leaving = false

    init() {
        #if DEBUG
        // Come ?step= del web: CHERRY_V6_STEP=plan apre lì, con risposte d'esempio.
        if let raw = ProcessInfo.processInfo.environment["CHERRY_V6_STEP"], let s = Step(rawValue: raw) {
            _step = State(initialValue: s)
            _a = State(initialValue: Answers(goal: "saved", count: "lot", platform: "instagram", cooked: "few", level: "basics",
                                             yes: ["a1": true, "a2": true, "b1": true, "b2": false, "c1": true, "c2": true]))
        }
        #endif
    }

    private static let dark: [Step] = [.obA, .obB, .obC, .plan]
    private static let demos: [Step] = [.loop, .list, .book]
    /// I passi del sito, senza quello solo iOS: servono alla barra di avanzamento.
    private static let flow: [Step] = Step.allCases.filter { $0 != .track }
    private var isDark: Bool { Self.dark.contains(step) }

    var body: some View {
        ZStack {
            V6Background(dark: isDark, promise: step == .plan).ignoresSafeArea()
            VStack(spacing: 0) {
                top.padding(.horizontal, 22)
                ZStack {
                    screen
                        .id(step)
                        .transition(.asymmetric(insertion: .opacity.combined(with: .offset(x: forward ? 24 : -24)),
                                                removal: .opacity.combined(with: .offset(x: forward ? -24 : 24))))
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .padding(.top, 10)
        }
        .onChange(of: isDark, initial: true) { _, d in appState.darkChrome = d }
        .onDisappear { appState.darkChrome = false }
        .fullScreenCover(isPresented: $cooking) {
            if let recipe = V6Demo.recipes.first {
                ZStack {
                    W.ink.ignoresSafeArea()
                    CookMode(recipe: recipe, bare: true, onClose: { cooking = false }, onDone: {
                        cooking = false
                        after(0.35) { go(.list) }
                    })
                    // Solo su iOS e solo per i video TikTok: il loop si segue meglio in orizzontale.
                    if case .tiktok = recipe.embed { V4RotateHint() }
                }
                .statusBarHidden(true)
                .onAppear {
                    UIApplication.shared.isIdleTimerDisabled = true
                    Orientation.allow([.portrait, .landscapeLeft, .landscapeRight])
                }
                .onDisappear {
                    UIApplication.shared.isIdleTimerDisabled = false
                    Orientation.allow(.portrait)
                }
            }
        }
        .onAppear { ping(step.rawValue) }
        .onChange(of: step) { _, s in ping(s.rawValue) }
    }

    // MARK: barra in alto

    private var top: some View {
        HStack(spacing: 14) {
            if step != .welcome && step != .build {
                Button(action: back) {
                    Icon("back", size: 18, stroke: 2.4)
                        .foregroundStyle(isDark ? .white : V4.ink)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(isDark ? Color.white.opacity(0.08) : V4.ink.opacity(0.05)))
                        .overlay(Circle().strokeBorder(Color.white.opacity(isDark ? 0.12 : 0), lineWidth: 1))
                }
                .buttonStyle(Press(scale: 0.92))
                .accessibilityLabel("Back")
            }
            if let d = Self.demos.firstIndex(of: step) {
                Spacer(minLength: 0)
                HStack(spacing: 6) {
                    ForEach(Array(["Step by step", "Groceries", "Cookbook"].enumerated()), id: \.offset) { i, t in
                        HStack(spacing: 5) {
                            if i < d { Icon("check", size: 11, stroke: 3.4) } else { Text("\(i + 1)") }
                            Text(t)
                        }
                        .font(V4.sans(12.5, 700))
                        .lineLimit(1)
                        .fixedSize()
                        .foregroundStyle(i == d ? .white : i < d ? V4.c600 : V4.mute2)
                        .padding(.horizontal, 11).padding(.vertical, 9)
                        .background {
                            if i == d {
                                Capsule().fill(LinearGradient(colors: [V4.c400, V4.c], startPoint: .leading, endPoint: .trailing))
                                    .shadow(color: V4.c.opacity(0.4), radius: 7, y: 6)
                            } else {
                                Capsule().fill(i < d ? V4.tint : Color(w: 0xF7F2F2))
                            }
                        }
                    }
                }
            } else if step != .welcome && step != .turn && step != .reviews && step != .track {
                // `.v5-prog`: una barra sola, che avanza a ogni slide
                let i = Self.flow.firstIndex(of: step) ?? 0
                GeometryReader { g in
                    ZStack(alignment: .leading) {
                        Capsule().fill(isDark ? Color.white.opacity(0.12) : Color(w: 0xEEE6E7))
                        Capsule().fill(isDark ? AnyShapeStyle(V4.magic) : AnyShapeStyle(V4.c))
                            .frame(width: g.size.width * CGFloat(i) / CGFloat(Self.flow.count - 1))
                    }
                }
                .frame(height: 5)
                .padding(.trailing, 52)
                .padding(.leading, step == .build ? 52 : 0)
                .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.4), value: i)
            } else {
                Spacer(minLength: 0)
            }
        }
        .frame(height: step == .welcome ? 0 : 44)
    }

    // MARK: schermate

    @ViewBuilder
    private var screen: some View {
        let saved = V6Demo.saved[a.count ?? "lot"] ?? V6Demo.saved["lot"]!
        switch step {
        case .welcome:
            V6Welcome(value: a.goal) { a.goal = $0; after(0.26, next) }
                .padding(.horizontal, 22)
        case .saved:
            V4Question(title: "How many\nrecipe videos\nhave you saved?", value: a.count, options: [
                .init(id: "few", emoji: "📌", label: "A few", note: "Under 20"),
                .init(id: "lot", emoji: "📚", label: "A lot", note: "20 to 100"),
                .init(id: "tons", emoji: "🤯", label: "Too many to count", note: "100+"),
            ]) { a.count = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .platform:
            V4Question(title: "Where do you save them?", sub: "So the examples come from there.", value: a.platform, options: [
                .init(id: "instagram", logo: .instagram, label: "Mostly Instagram"),
                .init(id: "tiktok", logo: .tiktok, label: "Mostly TikTok"),
                .init(id: "both", logo: .both, label: "Both, honestly"),
            ]) { a.platform = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .cooked:
            V4Question(title: "How many have you actually cooked?", sub: "No pressure, there's no wrong answer.", value: a.cooked, options: [
                .init(id: "none", emoji: "🫣", label: "None of them"),
                .init(id: "few", emoji: "🤏", label: "One or two"),
                .init(id: "some", emoji: "🍳", label: "A handful"),
                .init(id: "most", emoji: "👩‍🍳", label: "Most of them"),
            ]) { a.cooked = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .identity:
            V6Identity(label: saved.label, onNext: next).padding(.horizontal, 22)
        case .level:
            V4Question(title: "How do you cook?", sub: "So your plan matches your level.", value: a.level, options: [
                .init(id: "beginner", emoji: "🥚", label: "Total beginner", note: "Toast counts, right?"),
                .init(id: "basics", emoji: "🍝", label: "I know the basics", note: "Pasta, eggs, a stir-fry"),
                .init(id: "confident", emoji: "🍳", label: "Confident cook", note: "I follow most recipes fine"),
                .init(id: "chef", emoji: "👩‍🍳", label: "Basically a chef", note: "I just need the recipe"),
            ]) { a.level = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .track:
            V4Track { status in
                appState.saveTrackingChoice(status)
                next()
            }
            .padding(.horizontal, 22)
        case .a1, .a2, .b1, .b2, .c1, .c2:
            let k = step.rawValue
            let st = V6Demo.statements[k]!
            V6Statement(art: "v6-q-\(k).webp", group: st.group, n: k.hasSuffix("1") ? 1 : 2, text: st.text, value: a.yes[k]) { v in
                V4.buzz()
                a.yes[k] = v
                after(0.22, next)
            }
            .padding(.horizontal, 22)
        case .obA:
            V6Obstacle(kind: .rewind, name: ["The Rewind Loop"], line: "Pause. Rewind. Check the caption. Repeat.", said: said(["a1", "a2"]), onNext: next)
                .padding(.horizontal, 22)
        case .obB:
            V6Obstacle(kind: .scatter, name: ["The Scattered List"], line: "Your ingredients live in three places.", said: said(["b1", "b2"]), onNext: next)
                .padding(.horizontal, 22)
        case .obC:
            V6Obstacle(kind: .forget, name: ["Save-and-Forget"], line: "Saved in the moment. Never cooked.", said: said(["c1", "c2"]), onNext: next)
                .padding(.horizontal, 22)
        case .loop:
            V6Loop(onTry: {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                ping("cook")
                cooking = true
            }, onNext: next)
            .padding(.horizontal, 22)
        case .list:
            V6ListDemo(onNext: next).padding(.horizontal, 22)
        case .book:
            V6Book(onNext: next).padding(.horizontal, 22)
        case .build:
            V6Build(onAnswer: { k, v, id in
                if k == "others" { a.others = v; a.cookFor = id } else { a.oneTrip = v; a.shop = id }
            }, onDone: { go(.plan) })
            .padding(.horizontal, 22)
        case .plan:
            V6Plan(a: a, savedLabel: saved.label, onNext: next).padding(.horizontal, 22)
        case .reviews:
            V6Loved(onNext: next)
        case .turn:
            V6Turn(busy: leaving, onNext: finish).padding(.horizontal, 22)
        }
    }

    private func said(_ keys: [String]) -> [String] {
        keys.filter { a.yes[$0] == true }.compactMap { V6Demo.statements[$0]?.said }
    }

    // MARK: navigazione

    private func go(_ target: Step) {
        let all = Step.allCases
        var to = target
        let ahead = (all.firstIndex(of: to) ?? 0) >= (all.firstIndex(of: step) ?? 0)
        // Chi ha già risposto al tracciamento (o non può: restricted) non rivede la schermata.
        if to == .track, ATTrackingManager.trackingAuthorizationStatus != .notDetermined {
            to = ahead ? .a1 : .level
        }
        forward = ahead
        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: Self.dark.contains(to) ? 0.45 : 0.24)) { step = to }
    }

    private func next() {
        let all = Step.allCases
        let i = all.firstIndex(of: step) ?? 0
        go(all[min(all.count - 1, i + 1)])
    }

    private func back() {
        V4.buzz()
        if step == .plan { return go(.book) }
        let all = Step.allCases
        let i = all.firstIndex(of: step) ?? 0
        go(all[max(0, i - 1)])
    }

    private func after(_ s: Double, _ f: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f)
    }

    private func ping(_ id: String) {
        appState.jobs.ping("onboarding.step.v6.\(id)")
        Analytics.log("onboarding_step", ["step": id, "v": 6])
    }

    /// Come il web all'arrivo sul paywall: il profilo va sul server, poi il paywall (qui Superwall).
    /// Le risposte vanno anche a Superwall come attributi, così il paywall può usarle (per esempio
    /// "One grocery list for your whole week" per chi fa la spesa una volta a settimana).
    private func finish() {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        leaving = true
        var profile: [String: Any] = ["completed": true]
        if let v = a.goal { profile["goals"] = v }
        if let v = a.level { profile["level"] = v }
        if let v = a.platform { profile["usesOn"] = v }
        Task { _ = try? await WebAPI.call("/profile", profile) }

        var answers: [String: Any] = ["v": 6]
        if let v = a.goal { answers["goal"] = v }
        if let v = a.count { answers["saved_band"] = v }
        if let v = a.platform { answers["uses_on"] = v }
        if let v = a.cooked { answers["cooked_band"] = v }
        if let v = a.level { answers["level"] = v }
        if let v = a.cookFor { answers["cook_for"] = v }
        if let v = a.shop { answers["shop"] = v }
        for (k, v) in a.yes { answers["yes_\(k)"] = v }
        if !Secrets.superwallAPIKey.isEmpty {
            var attrs = answers
            attrs["cooks_for_others"] = a.others ?? false
            attrs["one_trip"] = a.oneTrip ?? false
            Superwall.shared.setUserAttributes(attrs)
        }
        appState.completeOnboarding(answers: answers)
    }
}

// MARK: - Dati (gli stessi di OnboardingV5.tsx)

enum V6Demo {
    /// Le 3 ricette d'esempio delle demo: quelle con la foto di ogni step.
    static let recipes: [WRecipe] = ["Crispy Butter Chicken Tacos", "Gnocchi alla Sorrentina", "Creamy Coconut Noodles with Crispy Pork"]
        .compactMap { t in V4Picks.all.first { $0.title == t } }

    /// Quante ne ha salvate: si ripete la sua risposta, mai un numero inventato.
    static let saved: [String: (label: String, phrase: String)] = [
        "few": ("Under 20", "a few"), "lot": ("20 to 100", "dozens of"), "tons": ("100+", "more than 100"),
    ]

    static let statements: [String: (group: String, text: String, said: String)] = [
        "a1": ("Cooking from a video", "When I cook from a video, I keep pausing and rewinding", "Pausing and rewinding"),
        "a2": ("Cooking from a video", "I jump between the video and the caption to find the amounts", "Jumping to the caption"),
        "b1": ("My groceries", "I screenshot the ingredients or copy them into Notes", "Screenshots and notes"),
        "b2": ("My groceries", "I get home from the store and something's missing", "Something always missing"),
        "c1": ("My saved recipes", "I've scrolled my Saved folder for one recipe and given up", "Lost in Saved"),
        "c2": ("My saved recipes", "I forget what I've saved", "Saved, then forgotten"),
    ]

    private static var cache: [String: UIImage] = [:]
    /// Le immagini dell'onboarding stanno nell'app (Web/Onboarding/V6): niente da scaricare.
    static func image(_ file: String) -> UIImage {
        if let hit = cache[file] { return hit }
        let parts = file.split(separator: ".")
        let img = Bundle.main.path(forResource: String(parts[0]), ofType: parts.count > 1 ? String(parts[1]) : nil).flatMap(UIImage.init(contentsOfFile:)) ?? UIImage()
        cache[file] = img
        return img
    }
}

// MARK: - Sfondo

private struct V6Background: View {
    let dark: Bool
    let promise: Bool
    var body: some View {
        ZStack {
            Color.white
            EllipticalGradient(stops: [.init(color: V4.c.opacity(0.055), location: 0), .init(color: .white.opacity(0), location: 0.7)],
                               center: UnitPoint(x: 0.5, y: 0.38), startRadiusFraction: 0, endRadiusFraction: 1.2)
            // scuro: il nome dell'ostacolo
            ZStack {
                Color(w: 0x160C0E)
                EllipticalGradient(stops: [.init(color: V4.c.opacity(0.30), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 1), startRadiusFraction: 0, endRadiusFraction: 0.95)
                EllipticalGradient(stops: [.init(color: V4.theirs.opacity(0.10), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.15, y: 0), startRadiusFraction: 0, endRadiusFraction: 0.7)
            }
            .opacity(dark && !promise ? 1 : 0)
            // il piano
            ZStack {
                Color(w: 0x1A0C12)
                EllipticalGradient(stops: [.init(color: V4.c.opacity(0.42), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 0.25), startRadiusFraction: 0, endRadiusFraction: 1.1)
                EllipticalGradient(stops: [.init(color: Color(w: 0xD6246F).opacity(0.28), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 1), startRadiusFraction: 0, endRadiusFraction: 0.8)
            }
            .opacity(promise ? 1 : 0)
        }
        .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.6), value: dark)
        .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.6), value: promise)
    }
}

// MARK: - Pezzi comuni

/// Un titolo a righe decise a mano, con pezzi in sfumatura (`.v4-magic`): SwiftUI non stringe l'interlinea
/// sotto quella naturale del font, quindi ogni riga è un Text e le righe si avvicinano con lo spacing.
struct V6Lines: View {
    struct Seg { let text: String; var magic = false }
    let lines: [[Seg]]
    let font: Font
    let size: CGFloat
    var lh: CGFloat = 1.08
    var em: CGFloat = 0
    var color: Color = V4.ink

    var body: some View {
        VStack(spacing: size * lh - size * 1.28) {
            ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                line.reduce(Text("")) { t, s in
                    t + (s.magic ? Text(s.text).foregroundStyle(V4.magic) : Text(s.text).foregroundStyle(color))
                }
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            }
        }
        .font(font)
        .tracking(em * size)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
    }
}

private func seg(_ t: String, _ magic: Bool = false) -> V6Lines.Seg { .init(text: t, magic: magic) }

/// `.phone` (styles/phone.css): un iPhone disegnato, con dentro quello che serve.
struct V6Phone<Content: View>: View {
    let width: CGFloat
    @ViewBuilder var content: Content

    var body: some View {
        let w = width
        let h = w * 874 / 402
        ZStack {
            RoundedRectangle(cornerRadius: w * 0.165, style: .continuous)
                .fill(LinearGradient(stops: [
                    .init(color: Color(w: 0x5B5754), location: 0), .init(color: Color(w: 0x2A2726), location: 0.22),
                    .init(color: Color(w: 0x171514), location: 0.5), .init(color: Color(w: 0x34302E), location: 0.78),
                    .init(color: Color(w: 0x6A6562), location: 1),
                ], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(RoundedRectangle(cornerRadius: w * 0.165, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
            Color(w: 0xF4EEE4)
                .overlay { content }
                .clipShape(RoundedRectangle(cornerRadius: w * 0.14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: w * 0.14, style: .continuous).strokeBorder(Color.black, lineWidth: max(1, w * 0.008)))
                .padding(w * 0.028)
        }
        .frame(width: w, height: h)
        .overlay(alignment: .leading) {
            VStack(spacing: w * 0.26 - h * 0.09) {
                RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: h * 0.09)
                RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: h * 0.09)
            }
            .offset(x: -w * 0.01, y: -h * 0.155)
        }
        .overlay(alignment: .trailing) {
            RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: h * 0.14)
                .offset(x: w * 0.01, y: -h * 0.13)
        }
        .shadow(color: Color(w: 0x1B1313, alpha: 0.32), radius: w * 0.11, y: w * 0.1)
        .shadow(color: Color(w: 0x1B1313, alpha: 0.28), radius: w * 0.025, y: w * 0.02)
    }
}

/// Il telefono che prende l'altezza che resta (`.v5-shot`): largo al massimo il 64% dello schermo.
private struct V6Shot<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        GeometryReader { g in
            let w = max(80, min(UIScreen.main.bounds.width * 0.64, g.size.height * 402 / 874))
            V6Phone(width: w) { content }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .padding(.top, 14)
    }
}

/// Una registrazione dello schermo in loop, muta.
private struct V6Clip: UIViewRepresentable {
    let name: String

    final class PlayerView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
        var player: AVQueuePlayer?
        var looper: AVPlayerLooper?
    }

    func makeUIView(context: Context) -> PlayerView {
        let v = PlayerView()
        v.backgroundColor = UIColor(red: 0.957, green: 0.933, blue: 0.894, alpha: 1)
        if let p = Bundle.main.path(forResource: name, ofType: "jpg"), let img = UIImage(contentsOfFile: p) {
            v.layer.contents = nil
            let poster = UIImageView(image: img)
            poster.contentMode = .scaleAspectFill
            poster.clipsToBounds = true
            poster.frame = v.bounds
            poster.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            v.addSubview(poster)
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { UIView.animate(withDuration: 0.25) { poster.alpha = 0 } }
        }
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
        guard let url = Bundle.main.url(forResource: name, withExtension: "mp4") else { return v }
        let player = AVQueuePlayer()
        player.isMuted = true
        v.looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url))
        v.player = player
        v.playerLayer.player = player
        v.playerLayer.videoGravity = .resizeAspectFill
        player.play()
        return v
    }

    func updateUIView(_ uiView: PlayerView, context: Context) {}

    static func dismantleUIView(_ uiView: PlayerView, coordinator: ()) {
        uiView.player?.pause()
        uiView.looper?.disableLooping()
    }
}

/// `.v4-cta` in fondo alla schermata.
private struct V6Bottom: View {
    let title: String
    var disabled = false
    let action: () -> Void
    var body: some View {
        V4Cta(title: title, disabled: disabled, action: action).padding(.bottom, 18)
    }
}

// MARK: - Benvenuto = la prima domanda

private struct V6Welcome: View {
    let value: String?
    let onPick: (String) -> Void
    @EnvironmentObject private var appState: AppState
    @State private var signIn = false

    private let goals: [V4Option] = [
        .init(id: "saved", emoji: "🍳", label: "Cook the recipes I save"),
        .init(id: "faster", emoji: "⏱️", label: "Get dinner done faster"),
        .init(id: "takeout", emoji: "💸", label: "Spend less on takeout"),
        .init(id: "calm", emoji: "😌", label: "Make cooking less stressful"),
        .init(id: "unsure", emoji: "🤔", label: "Not sure yet"),
    ]

    var body: some View {
        ScrollView(showsIndicators: false) {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    Image(uiImage: UIImage(named: "cherry-icon") ?? UIImage()).resizable().frame(width: 30, height: 30)
                        .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                        .shadow(color: V4.c.opacity(0.35), radius: 4, y: 5)
                    Text("Cherry").v4(V4.sans(18, 700), size: 18, em: -0.02).foregroundStyle(V4.ink)
                }
                .padding(.top, 10)
                .v4Fade()

                V6Lines(lines: [[seg("Cook every")], [seg("recipe "), seg("you save", true)]], font: V4.sans(33, 700), size: 33, lh: 1.08, em: -0.04)
                    .padding(.top, 16)
                    .v4Fade(0.05)

                Text("1-minute quiz")
                    .v4(V4.sans(11, 700), size: 11, em: 0.14).textCase(.uppercase)
                    .foregroundStyle(V4.c600)
                    .padding(.horizontal, 13).padding(.vertical, 7)
                    .background(Capsule().fill(V4.tint))
                    .padding(.top, 14)
                    .v4Fade(0.1)

                Text("What's your goal?")
                    .v4(V4.sans(19, 700), size: 19, lh: 1.2, em: -0.025)
                    .foregroundStyle(V4.ink)
                    .padding(.top, 22)
                    .v4Fade(0.16)

                VStack(spacing: 12) {
                    ForEach(Array(goals.enumerated()), id: \.element.id) { i, o in
                        V4Question.OptionRow(o: o, on: value == o.id) { V4.buzz(); onPick(o.id) }
                            .modifier(V4Question.Stagger(delay: 0.05 * Double(i)))
                    }
                }
                .padding(.top, 18)

                // Solo su iOS: chi ha già un account (pagato sul sito o su un altro iPhone) entra senza rifare tutto.
                Button { signIn = true } label: {
                    Text("I already have an account").v4(V4.sans(14, 600), size: 14).foregroundStyle(V4.mute)
                        .padding(.vertical, 8).frame(maxWidth: .infinity)
                }
                .buttonStyle(Press())
                .padding(.top, 14)
                .padding(.bottom, 16)
            }
            .padding(.horizontal, 2)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollClipDisabled()
        .fullScreenCover(isPresented: $signIn) {
            WebSignIn(onSignedIn: {
                signIn = false
                Task { await appState.completeReturningUser() }
            }, onBack: { signIn = false })
            .environmentObject(appState)
        }
    }
}

// MARK: - Reazione d'identità

private struct V6Identity: View {
    let label: String
    let onNext: () -> Void

    var body: some View {
        V4TapAnywhere(after: 1.8, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "\(label) saved recipes say one thing").padding(.bottom, 14).v4Fade()
                Image(uiImage: V6Demo.image("v6-stack.webp")).resizable().scaledToFit()
                    .frame(width: 224, height: 160)
                    .padding(.bottom, 6)
                    .v4Fade(0.1, y: 20)
                V6Lines(lines: [[seg("You love "), seg("good food.", true)]], font: V4.serif(36), size: 36, lh: 1.08, em: -0.02)
                    .v4Fade(0.3)
                (Text("If you had cooked them all, you'd have learned a lot. And your friends would call you ").foregroundStyle(V4.mute)
                 + Text("the chef").font(V4.serif(16.5)).foregroundStyle(V4.ink)
                 + Text(".").foregroundStyle(V4.mute))
                    .v4(V4.serif(16.5, bold: false), size: 16.5, lh: 1.45)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 300)
                    .padding(.top, 10)
                    .v4Fade(0.5)
                VStack(spacing: 0) {
                    V4.line.frame(height: 1)
                    V6Lines(lines: [[seg("You just don't have")], [seg("the right tool.", true)]], font: V4.serif(30), size: 30, lh: 1.1, em: -0.02)
                        .padding(.top, 22)
                    Text("Instagram and TikTok are made for watching. Not for cooking.")
                        .v4(V4.sans(15, 500), size: 15, lh: 1.45)
                        .multilineTextAlignment(.center).foregroundStyle(V4.mute)
                        .frame(maxWidth: 260)
                        .padding(.top, 10)
                }
                .padding(.top, 22)
                .v4Fade(0.7)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

// MARK: - Affermazione Nope / Yup

private struct V6Statement: View {
    let art: String
    let group: String
    let n: Int
    let text: String
    let value: Bool?
    let onSay: (Bool) -> Void

    var body: some View {
        VStack(spacing: 0) {
            Spacer(minLength: 0)
            V4Eyebrow(text: "\(group) · \(n) of 2").padding(.bottom, 12)
            Image(uiImage: V6Demo.image(art)).resizable().scaledToFit()
                .frame(width: min(UIScreen.main.bounds.width * 0.78, 300))
                .mask(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.12), .init(color: .black, location: 0.88), .init(color: .clear, location: 1)], startPoint: .leading, endPoint: .trailing))
                .blendMode(.multiply)
                .padding(.bottom, -6)
            V4Title(text: text, face: .serif, size: 23, lh: 1.16, em: -0.02)
                .frame(maxWidth: .infinity)
                .padding(.top, 34).padding(.horizontal, 20).padding(.bottom, 24)
                .background(RoundedRectangle(cornerRadius: 28, style: .continuous).fill(.white))
                .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                .shadow(color: Color(w: 0x500E1E, alpha: 0.14), radius: 22, y: 18)
                .overlay(alignment: .top) {
                    Text("“").font(V4.serif(44)).foregroundStyle(.white)
                        .frame(width: 52, height: 52)
                        .offset(y: 9)
                        .background(Circle().fill(V4.magic))
                        .clipShape(Circle())
                        .shadow(color: V4.c.opacity(0.45), radius: 9, y: 8)
                        .offset(y: -26)
                }
            HStack(spacing: 12) {
                sayButton("👎", "Nope", on: value == false) { onSay(false) }
                sayButton("👍", "Yup", on: value == true) { onSay(true) }
            }
            .padding(.top, 22)
            Spacer(minLength: 0)
            Spacer(minLength: 0).frame(height: UIScreen.main.bounds.height * 0.02)
        }
    }

    private func sayButton(_ emoji: String, _ label: String, on: Bool, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Text(emoji).font(.system(size: 24))
                Text(label).v4(V4.sans(17, 700), size: 17).foregroundStyle(V4.ink)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 64)
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(on ? V4.tint : .white))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? V4.c : V4.line, lineWidth: 1))
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(V4.c.opacity(on ? 0.12 : 0), lineWidth: 6))
            .v4Card()
            .animation(.easeOut(duration: 0.2), value: on)
        }
        .buttonStyle(Press(scale: 0.97))
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

// MARK: - Scuro: il nome dell'ostacolo

private struct V6Obstacle: View {
    enum Kind { case rewind, scatter, forget }
    let kind: Kind
    let name: [String]
    let line: String
    let said: [String]
    let onNext: () -> Void
    @State private var spin = false
    @State private var appeared = false

    var body: some View {
        V4TapAnywhere(after: 1.6, dark: true, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "Cooking obstacle", color: .white.opacity(0.5)).padding(.bottom, 14).v4Fade()
                art
                    .padding(.top, 14).padding(.bottom, 26)
                    .opacity(appeared ? 1 : 0)
                    .scaleEffect(appeared ? 1 : 0.9)
                V6Lines(lines: name.map { [seg($0, true)] }, font: V4.serif(36), size: 36, lh: 1.08, em: -0.02)
                    .v4Fade(0.35)
                Text(line)
                    .v4(V4.sans(21, 700), size: 21, lh: 1.25, em: -0.02)
                    .multilineTextAlignment(.center).foregroundStyle(.white)
                    .frame(maxWidth: 225)
                    .padding(.top, 16)
                    .v4Fade(0.55)
                if !said.isEmpty {
                    V6Wrap(spacing: 8) {
                        ForEach(said, id: \.self) { s in
                            HStack(spacing: 6) {
                                Icon("check", size: 12, stroke: 3.4)
                                Text(s).font(V4.sans(13, 600))
                            }
                            .foregroundStyle(Color(w: 0xFFD9A0))
                            .padding(.horizontal, 12).padding(.vertical, 8)
                            .background(Capsule().fill(V4.theirs.opacity(0.14)))
                            .overlay(Capsule().strokeBorder(V4.theirs.opacity(0.38), lineWidth: 1))
                        }
                    }
                    .padding(.top, 22)
                    .v4Fade(0.8)
                }
                Spacer(minLength: 0)
            }
            .padding(.top, 18)
            .frame(maxWidth: .infinity)
        }
        .onAppear {
            withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.6).delay(0.1)) { appeared = true }
            spin = true
        }
    }

    @ViewBuilder private var art: some View {
        switch kind {
        case .rewind:
            ZStack {
                Image(uiImage: V6Demo.image("v6-f2.jpg")).resizable().scaledToFill()
                    .frame(width: 162, height: 230)
                    .brightness(-0.3)
                    .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(Color.white.opacity(0.9), lineWidth: 3))
                    .overlay(alignment: .bottom) {
                        GeometryReader { g in
                            ZStack(alignment: .leading) {
                                Capsule().fill(Color.white.opacity(0.3))
                                Capsule().fill(Color.white)
                                    .frame(width: g.size.width * (spin ? 0.3 : 0.62))
                                    .animation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true), value: spin)
                            }
                        }
                        .frame(width: 130, height: 6)
                        .padding(.bottom, 22)
                    }
                    .rotationEffect(.degrees(-4))
                    .shadow(color: .black.opacity(0.5), radius: 26, y: 22)
                Icon("refresh", size: 34, stroke: 2.6).foregroundStyle(.white)
                    .rotationEffect(.degrees(spin ? -360 : 0))
                    .animation(.linear(duration: 2.4).repeatForever(autoreverses: false), value: spin)
                    .frame(width: 84, height: 84)
                    .background(Circle().fill(V4.magic))
                    .background(Circle().stroke(V4.c.opacity(0.25), lineWidth: 20))
                    .shadow(color: V4.c.opacity(0.6), radius: 14, y: 12)
            }
            .frame(width: 230, height: 230)
        case .scatter:
            ZStack {
                scrap("📸", "Screenshot").rotationEffect(.degrees(-9)).position(x: -22 + 62, y: 6 + 56)
                scrap("📝", "Notes", paper: Color(w: 0xFFF3C4), bar: Color(w: 0x140C0D, alpha: 0.12)).rotationEffect(.degrees(8)).position(x: 230 + 22 - 62, y: 30 + 56)
                scrap("💬", "Caption").rotationEffect(.degrees(-2)).position(x: 46 + 62, y: 230 + 4 - 56)
            }
            .frame(width: 230, height: 230)
        case .forget:
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(78), spacing: 8), count: 3), spacing: 8) {
                ForEach(0..<6, id: \.self) { i in
                    let img = Image(uiImage: V6Demo.image("v6-t\(i).jpg")).resizable().scaledToFill()
                        .frame(width: 78, height: 78)
                    if i == 1 {
                        img.clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(Color.white, lineWidth: 3))
                            .shadow(color: .black.opacity(0.5), radius: 12, y: 12)
                            .zIndex(1)
                    } else {
                        img.grayscale(0.85).brightness(-0.25).opacity(0.75)
                            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                }
            }
            .frame(width: 250)
            .overlay(alignment: .bottom) {
                HStack(spacing: 6) {
                    Icon("flag", size: 15)
                    Text("Saved").font(V4.sans(13, 700))
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 14).padding(.vertical, 8)
                .background(Capsule().fill(V4.magic))
                .shadow(color: V4.c.opacity(0.6), radius: 10, y: 10)
                .offset(y: 14)
            }
            .padding(.bottom, 8)
        }
    }

    private func scrap(_ emoji: String, _ title: String, paper: Color = .white, bar: Color = Color(w: 0xEEE6E7)) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(emoji).font(.system(size: 26))
            Text(title).font(V4.sans(14, 700)).foregroundStyle(Color(w: 0x140C0D)).padding(.vertical, 8)
            VStack(alignment: .leading, spacing: 6) {
                Capsule().fill(bar).frame(height: 6)
                Capsule().fill(bar).frame(height: 6)
                Capsule().fill(bar).frame(width: 58, height: 6)
            }
        }
        .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 16)
        .frame(width: 124, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(paper))
        .shadow(color: .black.opacity(0.5), radius: 20, y: 18)
    }
}

/// Le pillole che vanno a capo, centrate (`flex-wrap: wrap; justify-content: center`).
private struct V6Wrap: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(proposal.width ?? .infinity, subviews)
        let h = rows.reduce(0) { $0 + $1.height } + CGFloat(max(0, rows.count - 1)) * spacing
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: h)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(bounds.width, subviews) {
            var x = bounds.minX + (bounds.width - row.width) / 2
            for i in row.items {
                let s = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y + (row.height - s.height) / 2), proposal: .unspecified)
                x += s.width + spacing
            }
            y += row.height + spacing
        }
    }

    private func rows(_ width: CGFloat, _ subviews: Subviews) -> [(items: [Int], width: CGFloat, height: CGFloat)] {
        var out: [(items: [Int], width: CGFloat, height: CGFloat)] = []
        for i in subviews.indices {
            let s = subviews[i].sizeThatFits(.unspecified)
            if var last = out.last, last.width + spacing + s.width <= width {
                last.items.append(i); last.width += spacing + s.width; last.height = max(last.height, s.height)
                out[out.count - 1] = last
            } else {
                out.append(([i], s.width, s.height))
            }
        }
        return out
    }
}

// MARK: - Le 3 demo

private struct V6DemoHead: View {
    let eyebrow: String
    let lines: [[V6Lines.Seg]]
    var lead: String?
    var body: some View {
        VStack(spacing: 0) {
            Text(eyebrow).v4(V4.sans(13, 700), size: 13, em: 0.14).textCase(.uppercase).foregroundStyle(V4.c)
                .padding(.top, 8).padding(.bottom, 10)
                .v4Fade()
            V6Lines(lines: lines, font: V4.sans(26, 700), size: 26, lh: 1.08, em: -0.035)
                .v4Fade(0.05)
            if let lead {
                Text(lead).v4(V4.sans(14.5, 500), size: 14.5, lh: 1.5)
                    .multilineTextAlignment(.center).foregroundStyle(V4.mute)
                    .frame(maxWidth: 300)
                    .padding(.top, 6)
                    .v4Fade(0.1)
            }
        }
    }
}

/// DEMO 1: la cook mode vera che gira in un iPhone.
private struct V6Loop: View {
    let onTry: () -> Void
    let onNext: () -> Void
    var body: some View {
        VStack(spacing: 0) {
            V6DemoHead(eyebrow: "The fix for the rewind loop", lines: [[seg("The video")], [seg("waits "), seg("for you.", true)]],
                       lead: "Each step loops on the video until you tap next.")
            V6Shot { V6Clip(name: "clip-tiktok") }
            V4Cta(title: "Continue", action: onNext).padding(.top, -8)
            Button(action: onTry) {
                Text("Try it yourself").font(V4.sans(14, 600)).underline(true, color: V4.line).foregroundStyle(V4.mute)
                    .padding(8)
            }
            .buttonStyle(Press())
            .padding(.top, 2)
            .padding(.bottom, 6)
        }
    }
}

/// DEMO 2: la lista della spesa (i numeri delle 3 ricette d'esempio + la schermata vera dell'app).
private struct V6ListDemo: View {
    let onNext: () -> Void
    private static let numbers: (recipes: Int, items: Int, aisles: Int) = {
        let list = Kitchen.merge(nil, V6Demo.recipes)
        return (V6Demo.recipes.count, list.items.count, Set(list.items.map { Kitchen.section($0.section).label }).count)
    }()

    var body: some View {
        let n = Self.numbers
        VStack(spacing: 0) {
            V6DemoHead(eyebrow: "The fix for the scattered list", lines: [[seg("3 videos. "), seg("One trip.", true)]])
            HStack(spacing: 8) {
                stat("\(n.recipes)", "recipes")
                stat("\(n.items)", "ingredients")
                stat("\(n.aisles)", "aisles")
                stat("1", "list", on: true)
            }
            .padding(.top, 12)
            .v4Fade(0.15)
            V6Shot { Image(uiImage: V6Demo.image("v6-shot-groceries.webp")).resizable().scaledToFill().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top) }
            V6Bottom(title: "Continue", action: onNext).padding(.top, -8)
        }
    }

    private func stat(_ value: String, _ label: String, on: Bool = false) -> some View {
        VStack(spacing: 5) {
            Text(value).v4(V4.sans(20, 700), size: 20, em: -0.03).foregroundStyle(on ? Color.white : V4.ink)
            Text(label).font(V4.sans(11, 600)).foregroundStyle(on ? Color.white : V4.mute)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 8)
        .background {
            if on {
                RoundedRectangle(cornerRadius: 16, style: .continuous).fill(LinearGradient(colors: [V4.c400, V4.c], startPoint: .topLeading, endPoint: .bottomTrailing))
                    .shadow(color: V4.c.opacity(0.4), radius: 10, y: 8)
            } else {
                RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.white)
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                    .v4Card()
            }
        }
    }
}

/// DEMO 3: il ricettario.
private struct V6Book: View {
    let onNext: () -> Void
    var body: some View {
        VStack(spacing: 0) {
            V6DemoHead(eyebrow: "The fix for save-and-forget", lines: [[seg("Every video you")], [seg("save, "), seg("in one place.", true)]],
                       lead: "Your own cookbook. Sorted your way, found in a second.")
            V6Shot { Image(uiImage: V6Demo.image("v6-shot-cookbook.webp")).resizable().scaledToFill().frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top) }
            V6Bottom(title: "Build my plan", action: onNext).padding(.top, -8)
        }
    }
}

// MARK: - Caricamento con le domande in popup

private struct V6Build: View {
    let onAnswer: (_ key: String, _ value: Bool, _ id: String) -> Void
    let onDone: () -> Void

    private struct Ask { let at: Double; let key: String; let q: String; let opts: [(emoji: String, label: String, value: Bool, id: String)] }
    private static let asks: [Ask] = [
        Ask(at: 0.34, key: "others", q: "Who do you cook for?", opts: [("🙋", "Just me", false, "me"), ("💑", "Me and my partner", true, "partner"), ("👨‍👩‍👧", "My family", true, "family"), ("🍻", "Friends, often", true, "friends")]),
        Ask(at: 0.68, key: "oneTrip", q: "How do you shop for food?", opts: [("🗓️", "Once for the whole week", true, "week"), ("🛒", "A few times a week", false, "few"), ("🏃", "When I run out", false, "out")]),
    ]
    private static let stages = ["Reading your answers", "Matching your level", "Building your plan"]

    @State private var p = 0.0
    @State private var asked = 0
    private var ask: Ask? { asked < Self.asks.count && p >= Self.asks[asked].at ? Self.asks[asked] : nil }

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                V4Eyebrow(text: "Building your plan").padding(.bottom, 14)
                Text("One moment…").v4(V4.serif(32), size: 32, em: -0.02).foregroundStyle(V4.ink)
                VStack(spacing: 18) {
                    ForEach(Array(Self.stages.enumerated()), id: \.offset) { i, s in
                        let v = max(0, min(1, p * 3 - Double(i)))
                        VStack(spacing: 8) {
                            HStack {
                                Text(s).font(V4.sans(14, 600)).foregroundStyle(V4.ink2)
                                Spacer()
                                if v >= 1 { Icon("check", size: 13, stroke: 3.2).foregroundStyle(V4.c) }
                                else { Text("\(Int((v * 100).rounded()))%").font(V4.sans(14, 700)).monospacedDigit().foregroundStyle(V4.mute) }
                            }
                            GeometryReader { g in
                                ZStack(alignment: .leading) {
                                    Capsule().fill(Color(w: 0xF1EAEA))
                                    Capsule().fill(V4.magic).frame(width: g.size.width * v)
                                }
                            }
                            .frame(height: 6)
                        }
                    }
                }
                .frame(maxWidth: 300)
                .padding(.top, 30)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if let ask {
                ZStack {
                    // Il velo copre tutto lo schermo, anche la barra in alto.
                    Color(w: 0x140C0D, alpha: 0.42).background(.ultraThinMaterial.opacity(0.6))
                        .frame(width: UIScreen.main.bounds.width, height: UIScreen.main.bounds.height * 2)
                    VStack(spacing: 0) {
                        Text(ask.q).v4(V4.sans(20, 700), size: 20, lh: 1.2, em: -0.025)
                            .multilineTextAlignment(.center).foregroundStyle(V4.ink)
                        VStack(spacing: 8) {
                            ForEach(ask.opts, id: \.id) { o in
                                Button {
                                    V4.buzz()
                                    onAnswer(ask.key, o.value, o.id)
                                    withAnimation(.easeOut(duration: 0.2)) { asked += 1 }
                                } label: {
                                    HStack(spacing: 12) {
                                        Text(o.emoji).font(.system(size: 21))
                                        Text(o.label).font(V4.sans(16, 600)).foregroundStyle(V4.ink)
                                        Spacer(minLength: 0)
                                    }
                                    .padding(.horizontal, 16)
                                    .frame(height: 54)
                                    .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.white))
                                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                                    .v4Card()
                                }
                                .buttonStyle(Press(scale: 0.98))
                            }
                        }
                        .padding(.top, 20)
                    }
                    .padding(.horizontal, 20).padding(.top, 24).padding(.bottom, 20)
                    .frame(maxWidth: 330)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(.white))
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                    .v4Card()
                    .padding(.horizontal, 6)
                    .transition(.scale(scale: 0.92).combined(with: .opacity))
                }
                .transition(.opacity)
                .zIndex(2)
            }
        }
        .animation(.easeOut(duration: 0.2), value: asked)
        .animation(.easeOut(duration: 0.2), value: ask != nil)
        .task {
            // Come il sito: 1,2% ogni 60 ms, fermo finché c'è una domanda aperta.
            while p < 1 {
                try? await Task.sleep(for: .milliseconds(60))
                if Task.isCancelled { return }
                if ask == nil { p = min(1, p + 0.012) }
            }
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled { onDone() }
        }
    }
}

// MARK: - Scuro: il tuo piano

private struct V6Plan: View {
    let a: OnboardingV6.Answers
    let savedLabel: String
    let onNext: () -> Void

    var body: some View {
        let plat = a.platform == "tiktok" ? "TikTok" : a.platform == "both" ? "Instagram + TikTok" : "Instagram"
        let level = ["beginner": "Beginner", "basics": "Knows the basics", "confident": "Confident cook", "chef": "Chef of the house"][a.level ?? "basics"] ?? "Knows the basics"
        let rows: [(icon: String, was: String, now: String)] = [
            ("refresh", "Pause, rewind, repeat", "Every step waits for you"),
            ("cart", "Screenshots and notes", a.others == true ? "One list, shared live" : a.oneTrip == true ? "One list for the week" : "One list, by aisle"),
            ("book", "Lost in Saved", "One cookbook, sorted"),
        ]
        VStack(spacing: 0) {
            V4Eyebrow(text: "Your Cherry plan", color: .white.opacity(0.5)).padding(.bottom, 14).v4Fade()
            V6Lines(lines: [[seg("Your plan is "), seg("ready.", true)]], font: V4.serif(36), size: 36, lh: 1.08, em: -0.02, color: .white)
                .v4Fade(0.1)
            V6Wrap(spacing: 8) {
                ForEach([savedLabel + " saved", plat, level], id: \.self) { t in
                    Text(t).font(V4.sans(13, 600)).foregroundStyle(.white)
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(Capsule().fill(Color.white.opacity(0.1)))
                        .overlay(Capsule().strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
                }
            }
            .padding(.top, 16)
            .v4Fade(0.3)
            VStack(spacing: 10) {
                ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                    HStack(spacing: 14) {
                        Icon(r.icon, size: 22).foregroundStyle(.white)
                            .frame(width: 50, height: 50)
                            .background(RoundedRectangle(cornerRadius: 15, style: .continuous).fill(V4.magic))
                            .shadow(color: V4.c.opacity(0.55), radius: 10, y: 10)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(r.was).font(V4.sans(13, 500)).strikethrough(true, color: V4.theirs.opacity(0.8)).foregroundStyle(.white.opacity(0.5))
                            Text(r.now).v4(V4.sans(19, 700), size: 19, lh: 1.15, em: -0.02).foregroundStyle(.white)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(14)
                    .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.white.opacity(0.07)))
                    .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
                    .v4Fade(0.5 + Double(i) * 0.18, y: 12)
                }
            }
            .padding(.top, 22)
            Spacer(minLength: 0)
            V6Bottom(title: "Continue", action: onNext)
        }
        .padding(.top, 14)
    }
}

// MARK: - Le recensioni che scorrono (components/Reviews.tsx)

private struct V6Loved: View {
    let onNext: () -> Void

    static let reviews: [(who: String, stars: Int, text: String)] = [
        ("R", 5, "I have like 200 TikTok recipes saved and never made any of them. Pasted 3 links last night and actually cooked one."),
        ("T", 5, "The loop on each step is the whole thing for me. No more scrubbing back through the video with greasy hands."),
        ("K", 4, "Works great with TikTok. Instagram links work too, I just wish they had the step loop as well."),
        ("B", 5, "Creators never say the amounts out loud. Cherry writes the full recipe and that alone is worth it."),
        ("M", 5, "Paste link, get recipe, get grocery list. That’s it, and that’s exactly what I needed."),
        ("D", 4, "Took a couple tries to figure out which links work best, but now I use it a few times a week."),
        ("L", 5, "Cook mode is so much easier than pausing a video every 4 seconds."),
        ("P", 5, "My girlfriend sends me recipe reels all day. Now I just throw them in Cherry and we actually make them."),
        ("S", 4, "Really good. One recipe was missing a small ingredient but it was easy to tell from the video."),
        ("H", 5, "I’ve tried screenshotting, notes, saved folders. This is the first thing that turned my saves into dinners."),
        ("G", 5, "The grocery list in one tap is so underrated. I paste the link at the store and I’m done."),
        ("W", 4, "Great for weeknights. I’d love a way to group recipes I’ve already made."),
        ("C", 5, "Seeing the exact moment of each step loop helps a lot when the technique matters, like folding dumplings."),
        ("A", 5, "I’m a beginner and following along step by step makes me way less nervous in the kitchen."),
        ("F", 4, "Does what it promises. Some videos with no voiceover come out a bit less detailed."),
        ("N", 5, "We’ve cooked more of the stuff we save instead of ordering takeout and saying “we should make that sometime”."),
        ("J", 5, "No ads, no 2,000-word blog intro, just the recipe from the video I wanted."),
        ("V", 4, "Mostly use it for pasta and rice bowls from TikTok. Super quick."),
        ("E", 5, "Sent the link to my sister after the first recipe. She’s hooked too."),
        ("O", 5, "The 6pm “what do we eat” problem is solved by my own saved videos now."),
        ("R", 4, "Solid. Cook mode is clean and the list is right every time I’ve checked."),
        ("Z", 5, "Fast. I paste the link and the recipe is ready before I’ve even got the pan out."),
        ("I", 5, "I meal prep from reels on Sundays and this saves me so much rewatching."),
        ("Y", 4, "Love it. Some creators cook way faster than real life but the loop helps me keep up."),
        ("U", 5, "Three weeks in and I’ve made more saved recipes than in the whole past year."),
    ]

    var body: some View {
        let half = (Self.reviews.count + 1) / 2
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text("★★★★★").font(.system(size: 30)).tracking(4).foregroundStyle(Color(w: 0xF5A623))
                Text("4.7").v4(V4.sans(30, 700), size: 30, em: -0.03).foregroundStyle(V4.ink)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("4.7 out of 5")
            .padding(.top, 8)
            .v4Fade()
            V6Lines(lines: [[seg("Join our family of")], [seg("happy home chefs", true)]], font: V4.sans(30, 700), size: 30, lh: 1.08, em: -0.035)
                .padding(.top, 14)
                .padding(.horizontal, 22)
                .v4Fade(0.08)
            VStack(spacing: 10) {
                V6Marquee(items: Array(Self.reviews[..<half]), reverse: false)
                V6Marquee(items: Array(Self.reviews[half...]), reverse: true)
            }
            .mask(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.06), .init(color: .black, location: 0.94), .init(color: .clear, location: 1)], startPoint: .leading, endPoint: .trailing))
            .frame(maxHeight: .infinity)
            .padding(.top, 18)
            .v4Fade(0.2)
            V6Bottom(title: "Continue", action: onNext).padding(.horizontal, 22).padding(.top, -10)
        }
    }
}

/// Una riga di recensioni che scorre da sola, all'infinito: la riga è scritta due volte di fila.
private struct V6Marquee: View {
    let items: [(who: String, stars: Int, text: String)]
    let reverse: Bool
    private let cardW: CGFloat = 236
    private let gap: CGFloat = 10
    @Environment(\.accessibilityReduceMotion) private var still
    private let start = Date()

    var body: some View {
        let half = CGFloat(items.count) * (cardW + gap)
        let duration = Double(items.count) * 3.2
        TimelineView(.animation(paused: still)) { t in
            let k = CGFloat(t.date.timeIntervalSince(start).truncatingRemainder(dividingBy: duration) / duration)
            HStack(alignment: .top, spacing: gap) {
                ForEach(0..<(items.count * 2), id: \.self) { i in card(items[i % items.count]) }
            }
            .fixedSize()
            .offset(x: -half * (reverse ? 1 - k : k))
            .frame(width: UIScreen.main.bounds.width, alignment: .leading)
            .padding(.vertical, 10)
            .clipped()
        }
    }

    private func card(_ r: (who: String, stars: Int, text: String)) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 2) {
                ForEach(1...5, id: \.self) { k in
                    Image(systemName: "star.fill").font(.system(size: 11.5))
                        .foregroundStyle(k <= r.stars ? V4.c : Color(w: 0x1B1313, alpha: 0.14))
                }
            }
            .accessibilityLabel("\(r.stars) out of 5 stars")
            Text(r.text).font(.system(size: 13.5)).lineSpacing(13.5 * 0.14).foregroundStyle(Color(w: 0x1B1313))
                .fixedSize(horizontal: false, vertical: true)
                .frame(height: 96, alignment: .top)
            Text("\(r.who).").font(.system(size: 12.5, weight: .bold)).foregroundStyle(Color(w: 0x1B1313))
        }
        .padding(.horizontal, 14).padding(.top, 14).padding(.bottom, 12)
        .frame(width: cardW, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(.white))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Color(w: 0x1B1313, alpha: 0.07), lineWidth: 1))
        .shadow(color: Color(w: 0x1B1313, alpha: 0.06), radius: 10, y: 8)
    }
}

// MARK: - Tocca a te

private struct V6Turn: View {
    let busy: Bool
    let onNext: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 0) {
                Text("Now… your turn.").v4(V4.sans(16, 500), size: 16).foregroundStyle(V4.mute).padding(.bottom, 14).v4Fade()
                VStack(spacing: 4) {
                    V4Title(text: "Here's how", face: .serif, size: 40, lh: 1.05, em: -0.02)
                    Text("YOU").v4(V4.serif(84), size: 84, em: -0.03).foregroundStyle(V4.magic)
                        .frame(height: 84)
                    V4Title(text: "cook them.", face: .serif, size: 40, lh: 1.05, em: -0.02)
                }
                .v4Fade(0.15)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            V4Cta(title: busy ? "One moment…" : "Cook what I saved", disabled: busy, action: onNext)
        }
        .padding(.bottom, 18)
    }
}
