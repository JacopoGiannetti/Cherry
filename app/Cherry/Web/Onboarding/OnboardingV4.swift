import AppTrackingTransparency
import AVFoundation
import FirebaseAuth
import SwiftUI

// L'onboarding v4 della web app (web/src/app/screens/OnboardingV4.tsx + styles/flow-v4.css), uguale su iOS.
// Stessi passi, stessi testi, stesse ricette proposte (onboarding-picks.json), stessa cook mode.
// Alla fine si va al paywall di Superwall (placement onboarding_paywall): su iOS si paga solo lì.
//
//  welcome   promessa + "Get started" (sul sito "Try it free": su iOS non c'è la prova)
//  goal      cosa ti porta qui
//  platform  TikTok / Instagram
//  level     come cucini
//  track     solo iOS: perché chiediamo il tracciamento (ATT), poi il prompt di Apple; saltato se ha già risposto
//  start     "Start with a video."
//  pick      una delle ricette proposte o il proprio link
//  build     Cherry guarda il video
//  result    la ricetta vera + la cook mode vera
//  problem   scuro · il loro video non è la tua cucina
//  different scuro · cosa cambia
//  promise   scuro · la promessa
//  turn      "Here's how YOU cook it." → paywall

// MARK: - Stile (flow-v4.css)

enum V4 {
    static let ink = Color(w: 0x140C0D)
    static let ink2 = Color(w: 0x3A2F31)
    static let mute = Color(w: 0x66595C)
    static let mute2 = Color(w: 0xB9AEB0)
    static let tint = Color(w: 0xFFF6F7)
    static let line = Color(w: 0xEFEAEA)
    static let lineC = Color(w: 0xFFD3D9)
    static let c400 = Color(w: 0xF25C70)
    static let c = Color(w: 0xE8334A)
    static let c600 = Color(w: 0xCC2139)
    static let theirs = Color(w: 0xF5A524)
    static let magic = LinearGradient(stops: [
        .init(color: Color(w: 0xF5A524), location: 0), .init(color: Color(w: 0xF0566A), location: 0.45),
        .init(color: Color(w: 0xE8334A), location: 0.7), .init(color: Color(w: 0xD6246F), location: 1),
    ], startPoint: .leading, endPoint: .trailing)
    static let ease = Animation.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.5)

    /// Space Grotesk, per "fare".
    static func sans(_ size: CGFloat, _ weight: Int = 500) -> Font {
        let name = switch weight {
        case ..<450: "SpaceGroteskLight-Regular"
        case ..<550: "SpaceGroteskLight-Medium"
        case ..<650: "SpaceGroteskLight-SemiBold"
        default: "SpaceGroteskLight-Bold"
        }
        return .custom(name, fixedSize: size)
    }

    /// Source Serif 4, per "raccontare".
    static func serif(_ size: CGFloat, bold: Bool = true, italic: Bool = false) -> Font {
        .custom(bold ? (italic ? "SourceSerif4-BoldIt" : "SourceSerif4-Bold") : (italic ? "SourceSerif4-It" : "SourceSerif4-Regular"), fixedSize: size)
    }

    static func buzz() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
}

extension View {
    /// font + interlinea + spaziatura del CSS (`font: 700 33px/1.08`, `letter-spacing: -.04em`).
    func v4(_ font: Font, size: CGFloat, lh: CGFloat? = nil, em: CGFloat = 0) -> some View {
        self.font(font)
            .tracking(em * size)
            // L'interlinea naturale di questi font è circa 1.28: sotto si stringe con lineSpacing negativo
            // (lineHeight sotto 1 taglia le lettere), sopra si allarga.
            .lineSpacing(lh.map { max(0, ($0 - 1.28) * size) } ?? 0)
            .fixedSize(horizontal: false, vertical: true)
    }

    /// `--shadow-card`: 0 10px 30px -12px rgba(42, 15, 20, .16)
    func v4Card() -> some View { shadow(color: Color(w: 0x2A0F14, alpha: 0.08), radius: 10, y: 9) }

    /// `Fade` del web: entra salendo di 10 punti.
    func v4Fade(_ delay: Double = 0, y: CGFloat = 10) -> some View { modifier(V4Fade(delay: delay, y: y)) }
}

/// Titolo su più righe con l'interlinea stretta del CSS (1.05–1.15): SwiftUI non sa stringere sotto
/// l'interlinea naturale del font senza tagliare le lettere, UILabel sì.
struct V4Title: UIViewRepresentable {
    enum Face { case sans(Int), serif }
    let text: String
    var face: Face = .sans(700)
    var size: CGFloat
    var lh: CGFloat = 1.08
    var em: CGFloat = 0
    var color: UIColor = UIColor(V4.ink)
    var align: NSTextAlignment = .center

    func makeUIView(context: Context) -> UILabel {
        let l = UILabel()
        l.numberOfLines = 0
        l.lineBreakMode = .byWordWrapping
        l.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        l.setContentHuggingPriority(.required, for: .vertical)
        return l
    }

    func updateUIView(_ l: UILabel, context: Context) {
        let name: String = switch face {
        case .serif: "SourceSerif4-Bold"
        case .sans(let w): w >= 650 ? "SpaceGroteskLight-Bold" : w >= 550 ? "SpaceGroteskLight-SemiBold" : "SpaceGroteskLight-Medium"
        }
        let font = UIFont(name: name, size: size) ?? .systemFont(ofSize: size, weight: .bold)
        let para = NSMutableParagraphStyle()
        para.minimumLineHeight = size * lh
        para.maximumLineHeight = size * lh
        para.alignment = align
        para.lineBreakStrategy = .standard
        l.attributedText = NSAttributedString(string: text, attributes: [
            .font: font, .kern: em * size, .foregroundColor: color, .paragraphStyle: para,
            .baselineOffset: (size * lh - font.lineHeight) / 4,
        ])
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UILabel, context: Context) -> CGSize? {
        let w = proposal.width ?? 10_000
        let fit = uiView.sizeThatFits(CGSize(width: w, height: .greatestFiniteMagnitude))
        return CGSize(width: min(w, ceil(fit.width)), height: ceil(fit.height))
    }
}

struct V4Fade: ViewModifier {
    var delay: Double
    var y: CGFloat
    @State private var on = false
    func body(content: Content) -> some View {
        content
            .opacity(on ? 1 : 0)
            .offset(y: on ? 0 : y)
            .onAppear { withAnimation(V4.ease.delay(delay)) { on = true } }
    }
}

/// `.v4-btn` (ciliegia) e `.v4-btn--ghost`.
struct V4Btn: ButtonStyle {
    var ghost = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .v4(V4.sans(ghost ? 15 : 17, ghost ? 600 : 700), size: ghost ? 15 : 17, em: -0.015)
            .foregroundStyle(ghost ? V4.c600 : .white)
            .frame(maxWidth: .infinity)
            .frame(height: ghost ? 50 : 58)
            .background {
                if ghost {
                    Capsule().fill(V4.tint).overlay(Capsule().strokeBorder(V4.lineC, lineWidth: 1.5))
                } else {
                    Capsule().fill(LinearGradient(colors: [V4.c400, V4.c], startPoint: .leading, endPoint: .trailing))
                        .overlay(Capsule().fill(LinearGradient(stops: [.init(color: .white.opacity(0.18), location: 0), .init(color: .white.opacity(0), location: 0.55)], startPoint: .top, endPoint: .bottom)))
                        .overlay(Capsule().strokeBorder(LinearGradient(colors: [.white.opacity(0.3), .clear, Color(w: 0x6E0A1E, alpha: 0.22)], startPoint: .top, endPoint: .bottom), lineWidth: 1))
                }
            }
            .shadow(color: ghost || !enabled ? .clear : V4.c.opacity(0.42), radius: 10, y: 8)
            .opacity(enabled ? 1 : 0.42)
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
    }
}

// MARK: - Le ricette proposte (lib/onboarding-picks.json)

enum V4Picks {
    /// Tutte le TikTok; delle Instagram solo quelle con la foto di ogni step (come il filtro su PICKS del web).
    static let all: [WRecipe] = {
        guard let url = Bundle.main.url(forResource: "onboarding-picks", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let list = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else { return [] }
        return list.compactMap { d -> WRecipe? in
            guard let id = d["id"] as? String else { return nil }
            let r = WRecipe(id: id, d)
            if r.platform == "instagram", !(r.stepFrames ?? []).contains(where: { !$0.frames.isEmpty }) { return nil }
            return r
        }
    }()
}

private func handle(_ r: WRecipe) -> String {
    if let h = r.creator?.handle, !h.isEmpty { return "@" + h.replacingOccurrences(of: "^@", with: "", options: .regularExpression) }
    return "the creator"
}

private func videoSeconds(_ r: WRecipe) -> Double {
    let ends = (r.segments ?? []).map(\.end)
    return ends.max() ?? 45
}

private func mmss(_ s: Double) -> String { "\(Int(s) / 60):\(String(format: "%02d", Int(s.rounded()) % 60))" }

// MARK: - L'onboarding

struct OnboardingV4: View {
    enum Step: String, CaseIterable { case welcome, goal, platform, level, track, start, pick, build, result, problem, different, promise, turn }
    struct Job: Equatable { var url: String?; var demo = false }

    @EnvironmentObject private var appState: AppState
    @State private var step: Step = .welcome
    @State private var forward = true
    @State private var goal: String?
    @State private var usesOn: String?
    @State private var level: String?
    @State private var recipe: WRecipe?
    @State private var job = Job()
    @State private var cooking = false
    @State private var leaving = false

    init() {
        #if DEBUG
        // Come ?step= del web: CHERRY_V4_STEP=result apre lì, con la prima ricetta proposta.
        if let raw = ProcessInfo.processInfo.environment["CHERRY_V4_STEP"], let s = Step(rawValue: raw) {
            _step = State(initialValue: s)
            let r = V4Picks.all.first { $0.id == ProcessInfo.processInfo.environment["CHERRY_V4_PICK"] } ?? V4Picks.all.first
            _recipe = State(initialValue: r)
            _job = State(initialValue: Job(url: r?.sourceUrl, demo: true))
        }
        #endif
    }

    private static let questions: [Step] = [.goal, .platform, .level]
    private static let story: [Step] = [.problem, .different, .promise]
    private var dark: Bool { Self.story.contains(step) }

    var body: some View {
        GeometryReader { g in
            let screenH = g.size.height + g.safeAreaInsets.top + g.safeAreaInsets.bottom
            ZStack {
                V4Background(step: step).ignoresSafeArea()
                VStack(spacing: 0) {
                    top.padding(.horizontal, 22)
                    ZStack {
                        screen(screenH: screenH, width: g.size.width)
                            .id(step)
                            .transition(.asymmetric(insertion: .opacity.combined(with: .offset(x: forward ? 24 : -24)),
                                                    removal: .opacity.combined(with: .offset(x: forward ? -24 : 24))))
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
                .padding(.top, 10)
            }
        }
        .onChange(of: dark, initial: true) { _, d in appState.darkChrome = d }
        .onDisappear { appState.darkChrome = false }
        .fullScreenCover(isPresented: $cooking) {
            if let recipe {
                ZStack {
                    W.ink.ignoresSafeArea()
                    CookMode(recipe: recipe, bare: true, onClose: { closeCook() }, onDone: { closeCook() })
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
        .onAppear { ping(step) }
        // Le copertine delle ricette proposte si scaricano subito, così "Pick a video" è già pieno quando ci arrivi.
        .task {
            let urls = V4Picks.all.compactMap { $0.imageUrl.flatMap(URL.init(string:)) }
            await withTaskGroup(of: Void.self) { group in
                for u in urls { group.addTask { _ = await ImageCache.load(u) } }
            }
        }
        .onChange(of: step) { _, s in ping(s) }
    }

    // MARK: barra in alto

    private var top: some View {
        ZStack {
            HStack(spacing: 14) {
                if step != .welcome && step != .build {
                    Button(action: back) {
                        Icon("back", size: 18, stroke: 2.4)
                            .foregroundStyle(dark ? .white : V4.ink)
                            .frame(width: 38, height: 38)
                            .background(Circle().fill(dark ? Color.white.opacity(0.08) : V4.ink.opacity(0.05)))
                            .overlay(Circle().strokeBorder(Color.white.opacity(dark ? 0.12 : 0), lineWidth: 1))
                    }
                    .buttonStyle(Press(scale: 0.92))
                    .accessibilityLabel("Back")
                }
                if let q = Self.questions.firstIndex(of: step) {
                    // flex-grow 2.4 per la domanda di adesso, 1 per le altre
                    GeometryReader { g in
                        let unit = (g.size.width - 12) / 4.4
                        HStack(spacing: 6) {
                            ForEach(0..<3, id: \.self) { i in
                                Capsule().fill(i <= q ? V4.c : Color(w: 0xEEE6E7))
                                    .frame(width: unit * (i == q ? 2.4 : 1), height: 5)
                            }
                        }
                        .frame(maxHeight: .infinity)
                    }
                    .frame(height: 5)
                    .padding(.trailing, 52)
                    .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.4), value: q)
                }
                Spacer(minLength: 0)
            }
            if let s = Self.story.firstIndex(of: step) {
                HStack(spacing: 6) {
                    ForEach(0..<3, id: \.self) { i in
                        Circle().fill(i == s ? Color.white : Color.white.opacity(0.25)).frame(width: 6, height: 6)
                    }
                }
            }
        }
        .frame(height: step == .welcome ? 0 : 44)
    }

    // MARK: schermate

    @ViewBuilder
    private func screen(screenH: CGFloat, width: CGFloat) -> some View {
        switch step {
        case .welcome:
            V4Welcome(phoneWidth: min(212, (width) * 0.56, max(120, (screenH - 535) * 0.46)), onNext: next)
                .padding(.horizontal, 22)
        case .goal:
            V4Question(title: "What brings you here?", value: goal, options: [
                .init(id: "cook-saved", emoji: "📌", label: "Actually cook what I save"),
                .init(id: "cook-more", emoji: "🍳", label: "Cook more at home"),
                .init(id: "easier", emoji: "🛒", label: "Easier grocery runs"),
                .init(id: "else", emoji: "👋", label: "Something else"),
            ]) { goal = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .platform:
            V4Question(title: "Where do you save recipes?", value: usesOn, options: [
                .init(id: "tiktok", logo: .tiktok, label: "Mostly TikTok"),
                .init(id: "instagram", logo: .instagram, label: "Mostly Instagram"),
                .init(id: "both", logo: .both, label: "Both, honestly"),
            ]) { usesOn = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .level:
            V4Question(title: "How do you cook?", value: level, options: [
                .init(id: "beginner", emoji: "🥚", label: "Total beginner", note: "Toast counts, right?"),
                .init(id: "basics", emoji: "🍝", label: "I know the basics", note: "Pasta, eggs, a stir-fry"),
                .init(id: "confident", emoji: "🍳", label: "Confident cook", note: "I follow most recipes fine"),
                .init(id: "chef", emoji: "👩‍🍳", label: "Basically a chef", note: "I just need the recipe"),
            ]) { level = $0; after(0.26, next) }
            .padding(.horizontal, 22)
        case .track:
            V4Track { status in
                appState.saveTrackingChoice(status)
                next()
            }
            .padding(.horizontal, 22)
        case .start:
            V4Start(onNext: next).padding(.horizontal, 22)
        case .pick:
            V4Pick(usesOn: usesOn, onDemo: { r in
                recipe = r; job = Job(url: r.sourceUrl, demo: true); go(.build)
            }, onOwn: { url in
                recipe = nil; job = Job(url: url, demo: false); go(.build)
            })
        case .build:
            V4Build(job: job, recipe: recipe, onRecipe: { recipe = $0 }, onDone: { go(.result) }, onFail: { go(.pick) })
                .padding(.horizontal, 22)
        case .result:
            if let recipe { V4Result(recipe: recipe, onCook: openCook) }
        case .problem:
            if let recipe { V4Problem(recipe: recipe, onNext: next).padding(.horizontal, 22) }
        case .different:
            if let recipe { V4Different(recipe: recipe, onNext: next).padding(.horizontal, 22) }
        case .promise:
            if let recipe { V4Promise(recipe: recipe, onNext: next).padding(.horizontal, 22) }
        case .turn:
            V4Turn(recipe: recipe, busy: leaving, onNext: finish).padding(.horizontal, 22)
        }
    }

    // MARK: navigazione

    private func go(_ target: Step) {
        let all = Step.allCases
        var to = target
        // Chi ha già risposto al tracciamento (o non può: restricted) non rivede la schermata.
        if to == .track, ATTrackingManager.trackingAuthorizationStatus != .notDetermined {
            to = (all.firstIndex(of: to) ?? 0) >= (all.firstIndex(of: step) ?? 0) ? .start : .level
        }
        forward = (all.firstIndex(of: to) ?? 0) >= (all.firstIndex(of: step) ?? 0)
        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: Self.story.contains(to) ? 0.45 : 0.24)) { step = to }
    }

    private func next() {
        let all = Step.allCases
        let i = all.firstIndex(of: step) ?? 0
        go(all[min(all.count - 1, i + 1)])
    }

    private func back() {
        V4.buzz()
        if step == .result || step == .build { return go(.pick) }
        let all = Step.allCases
        let i = all.firstIndex(of: step) ?? 0
        go(all[max(0, i - 1)])
    }

    private func after(_ s: Double, _ f: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: f)
    }

    private func openCook() {
        ping("cook")
        cooking = true
    }

    private func closeCook() {
        cooking = false
        after(0.35) { go(.problem) }
    }

    private func ping(_ s: Step) { ping(s.rawValue) }
    private func ping(_ id: String) {
        appState.jobs.ping("onboarding.step.v4.\(id)")
        Analytics.log("onboarding_step", ["step": id])
    }

    /// Come il web: il profilo va sul server, poi il paywall (qui Superwall).
    private func finish() {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        leaving = true
        var profile: [String: Any] = ["completed": true]
        if let goal { profile["goals"] = goal }
        if let level { profile["level"] = level }
        if let usesOn { profile["usesOn"] = usesOn }
        Task {
            _ = try? await WebAPI.call("/profile", profile)
        }
        var answers: [String: Any] = ["pick": job.demo ? "demo" : "own"]
        if let goal { answers["goal"] = goal }
        if let level { answers["level"] = level }
        if let usesOn { answers["uses_on"] = usesOn }
        appState.completeOnboarding(answers: answers)
    }
}

// MARK: - Sfondo

private struct V4Background: View {
    let step: OnboardingV4.Step
    var body: some View {
        ZStack {
            // chiaro: bianco con la sfumatura appena visibile di ToneAdapt
            Color.white
            EllipticalGradient(stops: [.init(color: V4.c.opacity(0.055), location: 0), .init(color: .white.opacity(0), location: 0.7)],
                               center: UnitPoint(x: 0.5, y: 0.38), startRadiusFraction: 0, endRadiusFraction: 1.2)
            // scuro: problema / differenza
            ZStack {
                Color(w: 0x160C0E)
                EllipticalGradient(stops: [.init(color: V4.c.opacity(0.30), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 1), startRadiusFraction: 0, endRadiusFraction: 0.95)
                EllipticalGradient(stops: [.init(color: V4.theirs.opacity(0.10), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.15, y: 0), startRadiusFraction: 0, endRadiusFraction: 0.7)
            }
            .opacity(step == .problem || step == .different ? 1 : 0)
            // la promessa
            ZStack {
                Color(w: 0x1A0C12)
                EllipticalGradient(stops: [.init(color: V4.c.opacity(0.42), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 0.25), startRadiusFraction: 0, endRadiusFraction: 1.1)
                EllipticalGradient(stops: [.init(color: Color(w: 0xD6246F).opacity(0.28), location: 0), .init(color: .clear, location: 0.7)],
                                   center: UnitPoint(x: 0.5, y: 1), startRadiusFraction: 0, endRadiusFraction: 0.8)
            }
            .opacity(step == .promise ? 1 : 0)
        }
        .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.6), value: step)
    }
}

// MARK: - Pezzi comuni

/// `.v4-cta`: il pulsante in fondo.
struct V4Cta: View {
    let title: String
    var icon: String?
    var disabled = false
    let action: () -> Void
    var body: some View {
        Button {
            V4.buzz()
            action()
        } label: {
            HStack(spacing: 8) {
                if let icon { Icon(icon, size: 16, filled: true) }
                Text(title)
            }
        }
        .buttonStyle(V4Btn())
        .disabled(disabled)
        .padding(.top, 22)
    }
}

/// "Tocca ovunque per continuare", come nelle schermate di racconto di ToneAdapt.
struct V4TapAnywhere<Content: View>: View {
    var after: Double
    var dark = false
    let onNext: () -> Void
    @ViewBuilder var content: Content
    @State private var armed = false

    var body: some View {
        VStack(spacing: 0) {
            content.frame(maxHeight: .infinity)
            Text("Tap anywhere to continue")
                .v4(V4.sans(11, 700), size: 11, em: 0.16)
                .textCase(.uppercase)
                .foregroundStyle(dark ? Color.white.opacity(0.55) : V4.mute2)
                .padding(.top, 18)
                .padding(.bottom, 4)
                .opacity(armed ? 1 : 0)
                .animation(.easeOut(duration: 0.4), value: armed)
        }
        .padding(.bottom, 18)
        .contentShape(Rectangle())
        .onTapGesture { if armed { V4.buzz(); onNext() } }
        .task {
            try? await Task.sleep(for: .seconds(after))
            armed = true
        }
        .accessibilityAddTraits(.isButton)
        .accessibilityLabel("Continue")
    }
}

struct V4Eyebrow: View {
    let text: String
    var color: Color = V4.c
    var body: some View {
        Text(text).v4(V4.sans(11, 700), size: 11, em: 0.16).textCase(.uppercase).foregroundStyle(color)
    }
}

// MARK: - Benvenuto

private struct V4Welcome: View {
    let phoneWidth: CGFloat
    let onNext: () -> Void
    @EnvironmentObject private var appState: AppState
    @State private var signIn = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Image(uiImage: UIImage(named: "cherry-icon") ?? UIImage()).resizable().frame(width: 30, height: 30)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                    .shadow(color: V4.c.opacity(0.35), radius: 4, y: 5)
                Text("Cherry").v4(V4.sans(18, 700), size: 18, em: -0.02).foregroundStyle(V4.ink)
            }
            .padding(.top, 6)
            .v4Fade()

            V4Title(text: "Cook every recipe you save", size: 33, lh: 1.08, em: -0.04)
                .frame(maxWidth: 260)
                .padding(.top, 14)
                .v4Fade(0.04)

            Text("No more lost links or endless rewinding. Paste any TikTok or Instagram video and cook it step by step.")
                .v4(V4.sans(15, 500), size: 15, lh: 1.5)
                .multilineTextAlignment(.center)
                .foregroundStyle(V4.mute)
                .frame(maxWidth: 300)
                .padding(.top, 10)
                .v4Fade(0.08)

            V4PhoneDemo(width: phoneWidth)
                .padding(.top, 22)
                .modifier(PhoneIn())

            VStack(spacing: 2) {
                (Text("★★★★★").font(.system(size: 17)).foregroundColor(Color(w: 0xF5A623)).tracking(2)
                 + Text(" 4.7").font(V4.sans(16, 700)).foregroundColor(V4.ink))
                Text("Join our family of happy home chefs")
                    .v4(V4.sans(13.5, 500), size: 13.5, lh: 1.4)
                    .foregroundStyle(V4.mute)
            }
            .accessibilityElement(children: .combine)
            .accessibilityLabel("4.7 out of 5. Join our family of happy home chefs")
            .padding(.top, 16)
            .padding(.bottom, 10)
            .v4Fade(0.3)

            Spacer(minLength: 0)
            // Su iOS non c'è la prova gratuita del sito (si paga con Superwall): niente "Try it free".
            V4Cta(title: "Get started", action: onNext)
            // Solo su iOS: chi ha già un account (pagato sul sito o su un altro iPhone) entra senza rifare tutto.
            Button { signIn = true } label: {
                Text("I already have an account").v4(V4.sans(14, 600), size: 14).foregroundStyle(V4.mute)
                    .padding(.vertical, 8).frame(maxWidth: .infinity)
            }
            .buttonStyle(Press())
            .padding(.top, 4)
        }
        .padding(.bottom, 26)
        .fullScreenCover(isPresented: $signIn) {
            WebSignIn(onSignedIn: {
                signIn = false
                Task { await appState.completeReturningUser() }
            }, onBack: { signIn = false })
            .environmentObject(appState)
        }
    }

    private struct PhoneIn: ViewModifier {
        @State private var on = false
        func body(content: Content) -> some View {
            content
                .opacity(on ? 1 : 0)
                .offset(y: on ? 0 : 30)
                .scaleEffect(on ? 1 : 0.95)
                .onAppear { withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.8).delay(0.15)) { on = true } }
        }
    }
}

/// Un iPhone con dentro l'app vera (components/PhoneDemo.tsx): le registrazioni dello schermo in loop, mute.
struct V4PhoneDemo: View {
    let width: CGFloat
    var body: some View {
        let w = width
        ZStack {
            RoundedRectangle(cornerRadius: w * 0.165, style: .continuous)
                .fill(LinearGradient(stops: [
                    .init(color: Color(w: 0x5B5754), location: 0), .init(color: Color(w: 0x2A2726), location: 0.22),
                    .init(color: Color(w: 0x171514), location: 0.5), .init(color: Color(w: 0x34302E), location: 0.78),
                    .init(color: Color(w: 0x6A6562), location: 1),
                ], startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay(RoundedRectangle(cornerRadius: w * 0.165, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
            DemoLoop()
                .background(Color(w: 0xF4EEE4))
                .clipShape(RoundedRectangle(cornerRadius: w * 0.14, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: w * 0.14, style: .continuous).strokeBorder(Color.black, lineWidth: max(1, w * 0.008)))
                .overlay(alignment: .top) {
                    GeometryReader { s in
                        Capsule().fill(Color.black)
                            .frame(width: s.size.width * 0.29, height: s.size.height * 0.041)
                            .position(x: s.size.width / 2, y: s.size.height * 0.017 + s.size.height * 0.0205)
                    }
                }
                .padding(w * 0.028)
        }
        .frame(width: w, height: w * 874 / 402)
        .overlay(alignment: .leading) {
            VStack(spacing: w * 0.26 - w * 874 / 402 * 0.09) {
                RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: w * 874 / 402 * 0.09)
                RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: w * 874 / 402 * 0.09)
            }
            .offset(x: -w * 0.01, y: -w * 874 / 402 * 0.155)
        }
        .overlay(alignment: .trailing) {
            RoundedRectangle(cornerRadius: 2).fill(Color(w: 0x2A2726)).frame(width: w * 0.012, height: w * 874 / 402 * 0.14)
                .offset(x: w * 0.01, y: -w * 874 / 402 * 0.13)
        }
        .shadow(color: Color(w: 0x1B1313, alpha: 0.32), radius: w * 0.11, y: w * 0.1)
        .shadow(color: Color(w: 0x1B1313, alpha: 0.28), radius: w * 0.025, y: w * 0.02)
        .accessibilityLabel("Cherry on an iPhone: the cookbook, a recipe and cook mode")
    }
}

/// Cook mode, ricetta, foto degli step, spesa, finale: una dopo l'altra, all'infinito.
private struct DemoLoop: UIViewRepresentable {
    static let clips = ["tiktok", "recipe", "instagram", "groceries", "finish"]

    final class PlayerView: UIView {
        override class var layerClass: AnyClass { AVPlayerLayer.self }
        var playerLayer: AVPlayerLayer { layer as! AVPlayerLayer }
        let poster = UIImageView()
        var looper: AVQueuePlayer?
        var observer: NSObjectProtocol?
    }

    func makeUIView(context: Context) -> PlayerView {
        let v = PlayerView()
        v.backgroundColor = UIColor(red: 0.957, green: 0.933, blue: 0.894, alpha: 1)
        v.poster.contentMode = .scaleAspectFill
        v.poster.clipsToBounds = true
        v.poster.frame = v.bounds
        v.poster.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        if let p = Bundle.main.path(forResource: "clip-tiktok", ofType: "jpg") { v.poster.image = UIImage(contentsOfFile: p) }
        v.addSubview(v.poster)
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: .mixWithOthers)
        let items = Self.clips.compactMap { Bundle.main.url(forResource: "clip-\($0)", withExtension: "mp4") }.map { AVPlayerItem(url: $0) }
        let player = AVQueuePlayer(items: items)
        player.isMuted = true
        player.actionAtItemEnd = .advance
        v.playerLayer.player = player
        v.playerLayer.videoGravity = .resizeAspectFill
        v.looper = player
        // Finita l'ultima clip, si riparte dalla prima.
        v.observer = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: nil, queue: .main) { [weak player] note in
            guard let player, let item = note.object as? AVPlayerItem, player.items().last === item else { return }
            let fresh = Self.clips.compactMap { Bundle.main.url(forResource: "clip-\($0)", withExtension: "mp4") }.map { AVPlayerItem(url: $0) }
            for it in fresh { player.insert(it, after: nil) }
        }
        player.play()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { UIView.animate(withDuration: 0.25) { v.poster.alpha = 0 } }
        return v
    }

    func updateUIView(_ uiView: PlayerView, context: Context) {}

    static func dismantleUIView(_ uiView: PlayerView, coordinator: ()) {
        uiView.looper?.pause()
        if let o = uiView.observer { NotificationCenter.default.removeObserver(o) }
    }
}

// MARK: - Domande

struct V4Option: Identifiable {
    enum Logo { case tiktok, instagram, both }
    let id: String
    var emoji: String?
    var logo: Logo?
    let label: String
    var note: String?
}

struct V4Question: View {
    let title: String
    var sub: String? = nil
    let value: String?
    let options: [V4Option]
    let onPick: (String) -> Void

    var body: some View {
        VStack(spacing: 0) {
            V4Title(text: title, size: 30, lh: 1.08, em: -0.035)
                .frame(maxWidth: 270)
                .padding(.top, 34)
            if let sub {
                Text(sub).v4(V4.sans(15, 500), size: 15, lh: 1.5)
                    .multilineTextAlignment(.center).foregroundStyle(V4.mute)
                    .padding(.top, 10)
            }
            VStack(spacing: 12) {
                ForEach(Array(options.enumerated()), id: \.element.id) { i, o in
                    OptionRow(o: o, on: value == o.id) { V4.buzz(); onPick(o.id) }
                        .modifier(Stagger(delay: 0.05 * Double(i)))
                }
            }
            .padding(.top, 34)
            Spacer(minLength: 0)
        }
    }

    struct Stagger: ViewModifier {
        let delay: Double
        @State private var on = false
        func body(content: Content) -> some View {
            content.opacity(on ? 1 : 0).offset(y: on ? 0 : 12)
                .onAppear { withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.3).delay(delay)) { on = true } }
        }
    }

    struct OptionRow: View {
        let o: V4Option
        let on: Bool
        let action: () -> Void
        var body: some View {
            Button(action: action) {
                HStack(spacing: 14) {
                    Group {
                        if let logo = o.logo {
                            switch logo {
                            case .tiktok: TikTokLogo(size: 26)
                            case .instagram: InstagramLogo(size: 26)
                            case .both: HStack(spacing: -6) { InstagramLogo(size: 22); TikTokLogo(size: 22) }
                            }
                        } else if let e = o.emoji {
                            Text(e).font(.system(size: 23))
                        }
                    }
                    .frame(minWidth: 28)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(o.label).v4(V4.sans(16.5, 600), size: 16.5, lh: 1.25, em: -0.01).foregroundStyle(V4.ink)
                        if let n = o.note { Text(n).v4(V4.sans(13, 500), size: 13, lh: 1.3).foregroundStyle(V4.mute) }
                    }
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 14)
                .frame(minHeight: o.note == nil ? 64 : 72)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(on ? V4.tint : .white))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(on ? V4.c : V4.line, lineWidth: 1))
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(V4.c.opacity(on ? 0.12 : 0), lineWidth: 6))
                .v4Card()
                .animation(.easeOut(duration: 0.2), value: on)
            }
            .buttonStyle(Press(scale: 0.98))
            .accessibilityAddTraits(on ? .isSelected : [])
        }
    }
}

/// I loghi veri (forme semplificate di TikTok e Instagram), per le risposte sulla piattaforma.
struct TikTokLogo: View {
    var size: CGFloat = 26
    static let d = "M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"
    static let path = SVGPath.parse(d)

    struct Mark: Shape {
        var dx: CGFloat = 0, dy: CGFloat = 0
        func path(in rect: CGRect) -> Path {
            // viewBox="-1 -1 26 26"
            let s = rect.width / 26
            return TikTokLogo.path.applying(CGAffineTransform(translationX: 1 + dx, y: 1 + dy).concatenating(CGAffineTransform(scaleX: s, y: s)))
        }
    }

    var body: some View {
        ZStack {
            Mark(dx: -0.9, dy: -0.7).fill(Color(w: 0x25F4EE))
            Mark(dx: 0.9, dy: 0.7).fill(Color(w: 0xFE2C55))
            Mark().fill(Color.black)
        }
        .frame(width: size, height: size)
        .accessibilityLabel("TikTok")
    }
}

struct InstagramLogo: View {
    var size: CGFloat = 26
    var body: some View {
        let s = size / 24
        ZStack {
            RoundedRectangle(cornerRadius: 6.5 * s, style: .continuous)
                .fill(RadialGradient(stops: [
                    .init(color: Color(w: 0xFDF497), location: 0), .init(color: Color(w: 0xFDF497), location: 0.05),
                    .init(color: Color(w: 0xFD5949), location: 0.45), .init(color: Color(w: 0xD6249F), location: 0.6),
                    .init(color: Color(w: 0x285AEB), location: 0.9),
                ], center: UnitPoint(x: 0.3, y: 1.07), startRadius: 0, endRadius: 22 * s * 1.5))
                .frame(width: 22 * s, height: 22 * s)
            RoundedRectangle(cornerRadius: 4 * s, style: .continuous).stroke(Color.white, lineWidth: 1.9 * s).frame(width: 13 * s, height: 13 * s)
            Circle().stroke(Color.white, lineWidth: 1.9 * s).frame(width: 6.2 * s, height: 6.2 * s)
            Circle().fill(Color.white).frame(width: 2.1 * s, height: 2.1 * s).offset(x: 4.4 * s, y: -4.4 * s)
        }
        .frame(width: size, height: size)
        .accessibilityLabel("Instagram")
    }
}

// MARK: - Gira il telefono (solo iOS, solo TikTok)

/// Sopra la cook mode di un video TikTok, in verticale: un telefono che si gira, "Turn your phone".
/// Sparisce appena il telefono è in orizzontale (video a sinistra, passi a destra) o con "Keep it upright".
/// Era nell'onboarding del sito (RotateHint); lì è stato tolto perché nel browser di Meta non funzionava.
struct V4RotateHint: View {
    @Environment(\.verticalSizeClass) private var vClass
    @State private var skip = false
    @State private var turned = false

    var body: some View {
        let landscape = vClass == .compact
        ZStack {
            if !landscape && !skip {
                ZStack {
                    Color(w: 0x140C0D, alpha: 0.86).background(.ultraThinMaterial).ignoresSafeArea()
                    VStack(spacing: 10) {
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .strokeBorder(Color.white, lineWidth: 4)
                            .frame(width: 64, height: 112)
                            .overlay(alignment: .top) { Capsule().fill(Color.white).frame(width: 18, height: 4).padding(.top, 6) }
                            .rotationEffect(.degrees(turned ? 90 : 0))
                            .padding(.bottom, 22)
                        Text("Turn your phone").v4(V4.sans(26, 700), size: 26, em: -0.03).foregroundStyle(.white)
                        Text("The video on one side, the steps on the other.")
                            .v4(V4.sans(15, 500), size: 15, lh: 1.4)
                            .multilineTextAlignment(.center).foregroundStyle(.white.opacity(0.7))
                            .frame(maxWidth: 240)
                        Button("Keep it upright") { withAnimation(.easeOut(duration: 0.3)) { skip = true } }
                            .font(V4.sans(14, 600)).foregroundStyle(.white.opacity(0.6))
                            .underline()
                            .padding(.top, 22)
                    }
                    .padding(24)
                }
                .contentShape(Rectangle())
                .onTapGesture { withAnimation(.easeOut(duration: 0.3)) { skip = true } }
                .transition(.opacity)
                .task {
                    // Come l'animazione del sito: fermo, si gira, resta girato, torna (2,4 s, all'infinito).
                    while !Task.isCancelled {
                        try? await Task.sleep(for: .milliseconds(480))
                        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.72)) { turned = true }
                        try? await Task.sleep(for: .milliseconds(1560))
                        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.36)) { turned = false }
                        try? await Task.sleep(for: .milliseconds(360))
                    }
                }
            }
        }
        .animation(.easeOut(duration: 0.3), value: landscape)
    }
}

// MARK: - Tracciamento (solo iOS)

/// Come la vecchia TrustView (stesse promesse, stessa mano alzata), nello stile della v4.
/// Prima del prompt di Apple dice a cosa serve. Guideline 5.1.2: nessun premio, nessun pulsante
/// "Allow", niente che somigli al prompt di sistema; il prompt parte solo dal tocco su Continue.
struct V4Track: View {
    let onDone: (ATTrackingManager.AuthorizationStatus) -> Void
    @State private var shown = 0
    @State private var halo = false
    @State private var asking = false
    @Environment(\.openURL) private var openURL

    private let promises: [(icon: String, title: String, detail: String)] = [
        ("hand.raised.fill", "No ads. Not one.", "Cherry is paid for by the people who use it. You're the customer, never the product."),
        ("lock.fill", "We don't sell your data", "Not to brands, not to supermarkets, not to anyone. What you cook is nobody else's business."),
        ("trash.fill", "Leave whenever you want", "One tap in Settings deletes your account, recipes and lists. All of it, for good."),
        ("megaphone.fill", "One thing we ask back", "We find new people through Instagram and TikTok ads. Apple lets you tell us if one brought you here: a yes or no, and nothing about what you cook."),
    ]

    var body: some View {
        VStack(spacing: 0) {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 0) {
                    emblem
                        .opacity(shown >= 1 ? 1 : 0)
                        .scaleEffect(shown >= 1 ? 1 : 0.7)
                    V4Title(text: "Thank you for trusting us", size: 28, lh: 1.08, em: -0.035)
                        .frame(maxWidth: 260)
                        .padding(.top, 4)
                        .opacity(shown >= 2 ? 1 : 0)
                        .offset(y: shown >= 2 ? 0 : 14)
                    Text("Before your first recipe, here's our side of the deal.")
                        .v4(V4.sans(14, 500), size: 14, lh: 1.4)
                        .multilineTextAlignment(.center).foregroundStyle(V4.mute)
                        .frame(maxWidth: 300)
                        .padding(.top, 6)
                        .opacity(shown >= 2 ? 1 : 0)
                    VStack(spacing: 8) {
                        ForEach(promises.indices, id: \.self) { i in
                            row(promises[i])
                                .opacity(shown >= 3 + i ? 1 : 0)
                                .offset(y: shown >= 3 + i ? 0 : 16)
                        }
                    }
                    .padding(.top, 16)
                    .padding(.bottom, 8)
                }
                .frame(maxWidth: .infinity)
                .padding(.horizontal, 2) // le ombre delle schede non si tagliano ai lati
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollClipDisabled()
            VStack(spacing: 0) {
                V4Cta(title: "Continue", disabled: asking) { ask(attempt: 1) }
                Button { openURL(AppConfig.Legal.privacyURL) } label: {
                    Text("Read our privacy policy").v4(V4.sans(13, 600), size: 13).foregroundStyle(V4.c600)
                        .padding(.vertical, 8)
                }
                .buttonStyle(Press())
            }
            .opacity(shown >= 7 ? 1 : 0)
        }
        .padding(.bottom, 8)
        .onAppear(perform: reveal)
    }

    /// La mano alzata dentro un alone ciliegia che respira: il gesto della promessa.
    private var emblem: some View {
        ZStack {
            Circle().fill(V4.c.opacity(0.18))
                .frame(width: 84, height: 84)
                .scaleEffect(halo ? 1.12 : 0.92)
                .blur(radius: 18)
                .animation(.easeInOut(duration: 2.8).repeatForever(autoreverses: true), value: halo)
            Image(systemName: "hand.raised.fill")
                .font(.system(size: 28, weight: .medium))
                .foregroundStyle(LinearGradient(colors: [V4.c400, V4.c600], startPoint: .topLeading, endPoint: .bottomTrailing))
                .frame(width: 64, height: 64)
                .background(Circle().fill(.white))
                .overlay(Circle().strokeBorder(V4.line, lineWidth: 1))
                .v4Card()
        }
        .frame(height: 96)
        .onAppear { halo = true }
    }

    private func row(_ p: (icon: String, title: String, detail: String)) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: p.icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(V4.c)
                .frame(width: 34, height: 34)
                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(V4.tint))
            VStack(alignment: .leading, spacing: 3) {
                Text(p.title).v4(V4.sans(15.5, 700), size: 15.5, lh: 1.25, em: -0.01).foregroundStyle(V4.ink)
                Text(p.detail).v4(V4.sans(12.5, 500), size: 12.5, lh: 1.35).foregroundStyle(V4.mute)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 11)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(.white))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
        .v4Card()
    }

    private func reveal() {
        for step in 1...7 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15 + Double(step - 1) * 0.26) {
                withAnimation(.spring(duration: 0.5, bounce: 0.22)) { shown = step }
                if step <= 3 { V4.buzz() }
            }
        }
    }

    /// Un notDetermined immediato capita (app non ancora attiva): si riprova un paio di volte, poi si va avanti.
    private func ask(attempt: Int) {
        asking = true
        guard ATTrackingManager.trackingAuthorizationStatus == .notDetermined else { return onDone(ATTrackingManager.trackingAuthorizationStatus) }
        ATTrackingManager.requestTrackingAuthorization { status in
            DispatchQueue.main.async {
                if status == .notDetermined, attempt < 3 {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.7) { ask(attempt: attempt + 1) }
                } else {
                    onDone(status)
                }
            }
        }
    }
}

// MARK: - Stacco

private struct V4Start: View {
    let onNext: () -> Void
    var body: some View {
        V4TapAnywhere(after: 1.1, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "Your first recipe").padding(.bottom, 14).v4Fade()
                V4Title(text: "Start with a video.", face: .serif, size: 36, lh: 1.08, em: -0.02)
                    .v4Fade(0.12)
                Text("Pick a recipe video you love. We'll watch it and turn it into something you can actually cook.")
                    .v4(V4.serif(18, bold: false), size: 18, lh: 1.45)
                    .multilineTextAlignment(.center).foregroundStyle(V4.mute)
                    .frame(maxWidth: 290)
                    .padding(.top, 16)
                    .v4Fade(0.3)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

// MARK: - Scegli o incolla

private struct V4Pick: View {
    let usesOn: String?
    let onDemo: (WRecipe) -> Void
    let onOwn: (String) -> Void

    enum Choice: Equatable { case none, own, pick(Int) }
    @State private var chosen: Choice = .none
    @State private var url = ""
    @FocusState private var focused: Bool

    /// Prima quelle della piattaforma che usa.
    private var list: [WRecipe] {
        let all = V4Picks.all
        guard usesOn == "tiktok" || usesOn == "instagram" else { return all }
        return all.filter { $0.platform == usesOn } + all.filter { $0.platform != usesOn }
    }
    private var valid: Bool { url.trimmingCharacters(in: .whitespaces).range(of: #"^https?://\S*(tiktok\.com|instagram\.com)\S*"#, options: [.regularExpression, .caseInsensitive]) != nil }
    private var ready: Bool {
        switch chosen { case .own: valid; case .pick: true; case .none: false }
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView(showsIndicators: false) {
                VStack(spacing: 0) {
                    Text("Pick a video")
                        .v4(V4.sans(30, 700), size: 30, lh: 1.08, em: -0.035)
                        .foregroundStyle(V4.ink)
                        .padding(.top, 18)
                    Text("Paste one you saved, or try one of ours.")
                        .v4(V4.sans(15, 500), size: 15, lh: 1.5)
                        .foregroundStyle(V4.mute)
                        .padding(.top, 10)
                    search.padding(.top, 22)
                    HStack(spacing: 6) {
                        Text("🔥").font(.system(size: 11.5))
                        Text("Popular").v4(V4.sans(11.5, 700), size: 11.5, em: 0.12).textCase(.uppercase).foregroundStyle(V4.mute)
                        Spacer()
                    }
                    .padding(.top, 26)
                    .padding(.bottom, 12)
                    LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)], spacing: 12) {
                        ForEach(Array(list.enumerated()), id: \.element.id) { i, r in
                            Cover(recipe: r, on: chosen == .pick(i)) {
                                V4.buzz()
                                focused = false
                                chosen = .pick(i)
                            }
                            .modifier(CoverIn(delay: Double(min(i, 8)) * 0.04))
                        }
                    }
                    .padding(.bottom, 6)
                    Color.clear.frame(height: 110)
                }
                .padding(.horizontal, 22)
            }
            .scrollDismissesKeyboard(.interactively)

            VStack(spacing: 0) {
                Button {
                    UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    switch chosen {
                    case .own: onOwn(url.trimmingCharacters(in: .whitespaces))
                    case .pick(let i): onDemo(list[i])
                    case .none: break
                    }
                } label: { Text(ready ? "Watch this video" : "Pick a video") }
                    .buttonStyle(V4Btn())
                    .disabled(!ready)
            }
            .padding(.horizontal, 22)
            .padding(.top, 26)
            .padding(.bottom, 22)
            .background(LinearGradient(stops: [.init(color: .white.opacity(0), location: 0), .init(color: .white, location: 0.34)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        }
    }

    private var search: some View {
        let on = chosen == .own
        return HStack(spacing: 10) {
            Icon("link", size: 17)
            TextField("", text: $url, prompt: Text("TikTok or Instagram link").foregroundStyle(V4.mute))
                .font(V4.sans(15, 500))
                .foregroundStyle(V4.ink)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .focused($focused)
                .onChange(of: focused) { _, f in if f { chosen = .own } }
                .onChange(of: url) { _, _ in chosen = .own }
                .accessibilityLabel("Video link")
            if url.isEmpty {
                Button {
                    if let t = UIPasteboard.general.string?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty {
                        url = t; chosen = .own
                    }
                } label: {
                    Text("Paste").v4(V4.sans(13, 700), size: 13).foregroundStyle(V4.c600)
                        .padding(.horizontal, 14).padding(.vertical, 10)
                        .background(Capsule().fill(.white)).v4Card()
                }
                .buttonStyle(Press())
            }
        }
        .foregroundStyle(V4.mute)
        .padding(.leading, 16)
        .padding(.trailing, 8)
        .frame(height: 54)
        .background(Capsule().fill(on ? Color.white : Color(w: 0xF7F3F3)))
        .overlay(Capsule().strokeBorder(on ? V4.c : .clear, lineWidth: 1.5))
        .animation(.easeOut(duration: 0.2), value: on)
    }

    private struct CoverIn: ViewModifier {
        let delay: Double
        @State private var on = false
        func body(content: Content) -> some View {
            content.opacity(on ? 1 : 0).offset(y: on ? 0 : 14)
                .onAppear { withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.35).delay(delay)) { on = true } }
        }
    }

    private struct Cover: View {
        let recipe: WRecipe
        let on: Bool
        let action: () -> Void
        var body: some View {
            Button(action: action) {
                Color(w: 0x222222)
                    .aspectRatio(1 / 1.12, contentMode: .fit)
                    .overlay { Photo(url: recipe.imageUrl) }
                    .overlay(LinearGradient(stops: [.init(color: .black.opacity(0), location: 0.4), .init(color: .black.opacity(0.78), location: 1)], startPoint: .top, endPoint: .bottom))
                    .overlay(alignment: .topLeading) {
                        Text(recipe.platform == "instagram" ? "Instagram" : "TikTok")
                            .v4(V4.sans(10.5, 700), size: 10.5, em: 0.04)
                            .foregroundStyle(V4.ink)
                            .padding(.horizontal, 9).padding(.vertical, 6)
                            .background(Capsule().fill(Color.white.opacity(0.92)))
                            .padding(10)
                    }
                    .overlay(alignment: .topTrailing) {
                        if on {
                            Icon("check", size: 14, stroke: 3.2).foregroundStyle(.white)
                                .frame(width: 26, height: 26).background(Circle().fill(V4.c)).padding(10)
                        }
                    }
                    .overlay(alignment: .bottomLeading) {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(recipe.title).v4(V4.sans(14.5, 700), size: 14.5, lh: 1.15, em: -0.01).foregroundStyle(.white)
                                .multilineTextAlignment(.leading)
                            Text(handle(recipe)).v4(V4.sans(12, 500), size: 12).foregroundStyle(.white.opacity(0.75))
                                .lineLimit(1).minimumScaleFactor(0.6) // intero, mai tagliato: si rimpicciolisce
                        }
                        .padding(.horizontal, 12).padding(.bottom, 11)
                    }
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .padding(-1)
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? V4.c : .clear, lineWidth: 3).padding(-4))
                    .padding(1)
                    .v4Card()
                    .animation(.easeOut(duration: 0.2), value: on)
            }
            .buttonStyle(Press(scale: 0.97))
        }
    }
}

// MARK: - Il lavoro che si vede

private struct V4Build: View {
    let job: OnboardingV4.Job
    let recipe: WRecipe?
    let onRecipe: (WRecipe) -> Void
    let onDone: () -> Void
    let onFail: () -> Void

    static let ms: Double = 6.5
    static let stages: [(label: String, line: String)] = [
        ("Watching the video", "Watching the whole video…"),
        ("Reading the amounts", "Writing out every amount…"),
        ("Finding the steps", "Splitting it into steps…"),
    ]

    @State private var p: Double = 0
    @State private var cap: Double = 1
    @State private var error = ""
    @State private var glow = false
    @State private var finished = false

    var body: some View {
        let at = min(Self.stages.count - 1, Int(p * Double(Self.stages.count)))
        VStack(spacing: 0) {
            ZStack {
                Color(w: 0xF5EEEE)
                if let cover = recipe?.imageUrl {
                    Photo(url: cover)
                } else {
                    Icon("play", size: 40, filled: true).foregroundStyle(V4.c)
                }
            }
            .frame(width: 190, height: 190)
            .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
            .shadow(color: V4.c.opacity(glow ? 0.45 : 0.25), radius: glow ? 32 : 26, y: 20)
            .onAppear { withAnimation(.easeInOut(duration: 1.1).repeatForever(autoreverses: true)) { glow = true } }

            if let r = recipe {
                VStack(spacing: 5) {
                    V4Title(text: r.title, size: 21, lh: 1.15, em: -0.02)
                    Text("by \(handle(r))").v4(V4.sans(14, 500), size: 14).foregroundStyle(V4.mute)
                }
                .padding(.top, 20)
            }

            if !error.isEmpty {
                Text(error).v4(V4.sans(15, 600), size: 15).foregroundStyle(V4.c600).multilineTextAlignment(.center).padding(.top, 22)
                Spacer(minLength: 0).frame(maxHeight: 60)
                V4Cta(title: "Pick another video", action: onFail)
            } else {
                VStack(spacing: 0) {
                    V4Eyebrow(text: Self.stages[at].label).padding(.bottom, 10)
                    Text(Self.stages[at].line)
                        .v4(V4.sans(15, 600), size: 15, lh: 1.3)
                        .foregroundStyle(V4.ink2)
                        .id(at)
                        .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity.combined(with: .offset(y: -6))))
                        .padding(.bottom, 16)
                    GeometryReader { g in
                        Capsule().fill(Color(w: 0xF1EAEA))
                            .overlay(alignment: .leading) { Capsule().fill(V4.magic).frame(width: g.size.width * p) }
                    }
                    .frame(height: 5)
                }
                .frame(maxWidth: 270)
                .padding(.top, 34)
                .animation(.easeOut(duration: 0.25), value: at)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task { await tick() }
        .task { await readOwn() }
    }

    private func tick() async {
        if !job.demo { cap = 0.62 }
        let start = Date()
        while !Task.isCancelled {
            p = max(p, min(cap, Date().timeIntervalSince(start) / Self.ms))
            if p >= 1, recipe != nil, !finished {
                finished = true
                try? await Task.sleep(for: .milliseconds(450))
                if !Task.isCancelled { onDone() }
                return
            }
            try? await Task.sleep(for: .milliseconds(33))
        }
    }

    /// Il proprio link: si legge davvero (POST /v1/preview, poi GET /v1/preview/:id).
    private func readOwn() async {
        guard !job.demo, let url = job.url else { return }
        do {
            let started = try await WebAPI.call("/preview", ["url": url])
            guard let id = started["id"] as? String else { throw ApiError(status: 0, code: "preview", message: "We couldn't read that video.") }
            let t0 = Date()
            while !Task.isCancelled {
                let r = try await WebAPI.call("/preview/\(id)")
                if r["status"] as? String == "done", let d = r["recipe"] as? [String: Any] {
                    onRecipe(WRecipe(id: d["id"] as? String ?? id, d))
                    cap = 1
                    return
                }
                if r["status"] as? String == "error" { throw ApiError(status: 0, code: "preview", message: r["error"] as? String ?? "We couldn't read that video.") }
                if Date().timeIntervalSince(t0) > 120 { throw ApiError(status: 0, code: "slow", message: "This one is taking too long. Try another link, or one of ours.") }
                if r["stage"] as? String == "watching" { cap = 0.8 }
                try await Task.sleep(for: .milliseconds(1500))
            }
        } catch {
            if Task.isCancelled { return }
            self.error = error.localizedDescription.isEmpty ? "We couldn't read that video." : error.localizedDescription
        }
    }
}

// MARK: - La ricetta vera (gratis)

private struct V4Result: View {
    let recipe: WRecipe
    let onCook: () -> Void
    @Environment(\.openURL) private var openURL

    private struct Phase: Identifiable { let id: Int; let title: String; let at: Double?; let steps: [Int] }

    /// Il metodo diviso nelle fasi del video (titolo + momento), come phasesOf del web.
    private var phases: (video: Bool, list: [Phase]) {
        let n = recipe.steps.count
        let video = (recipe.segments?.count ?? 0) >= 2
        var seen = Set<Int>()
        var segs: [(String, Double?, [Int])] = []
        if video {
            for g in recipe.segments ?? [] {
                let steps = g.steps.filter { $0 >= 0 && $0 < n && !seen.contains($0) }
                steps.forEach { seen.insert($0) }
                if !steps.isEmpty { segs.append((g.title ?? "", g.start, steps)) }
            }
        }
        let loose = (0..<n).filter { !seen.contains($0) }
        if segs.isEmpty { return (video, [Phase(id: 0, title: "", at: nil, steps: loose)]) }
        if !loose.isEmpty { segs.append(("", nil, loose)) }
        let sorted = segs.sorted { ($0.2.min() ?? 0) < ($1.2.min() ?? 0) }
        return (video, sorted.enumerated().map { Phase(id: $0.offset, title: $0.element.0, at: $0.element.1, steps: $0.element.2) })
    }

    private var thumbs: [Int: String] {
        var m: [Int: String] = [:]
        for f in recipe.stepFrames ?? [] { if let u = f.frames.first?.url, m[f.step] == nil { m[f.step] = u } }
        return m
    }

    var body: some View {
        let ph = phases
        let r = recipe
        ZStack(alignment: .bottom) {
            ScrollView(showsIndicators: false) {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 8) {
                        Icon("check", size: 12, stroke: 3.4).foregroundStyle(.white).frame(width: 20, height: 20).background(Circle().fill(V4.c))
                        Text("Ready · from \(handle(r))'s video").v4(V4.sans(13, 600), size: 13).foregroundStyle(V4.ink2)
                    }
                    .padding(.top, 2).padding(.bottom, 12)
                    .v4Fade()

                    Color(w: 0xF5EEEE)
                        .aspectRatio(4 / 3, contentMode: .fit)
                        .overlay { Photo(url: r.imageUrl) }
                        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                        .shadow(color: Color(w: 0x500E1E, alpha: 0.2), radius: 22, y: 20)
                        .v4Fade(0.05)

                    VStack(alignment: .leading, spacing: 0) {
                        if let c = r.cuisine, !c.isEmpty { V4Eyebrow(text: c).padding(.bottom, 8) }
                        V4Title(text: r.title, size: 30, lh: 1.06, em: -0.035, align: .left)
                    }
                    .padding(.top, (r.cuisine ?? "").isEmpty ? 20 : 22)
                    .v4Fade(0.1)

                    facts(r, video: ph.video).padding(.top, 18).v4Fade(0.15)

                    if let c = r.creator {
                        HStack(spacing: 10) {
                            ZStack {
                                V4.tint
                                if let a = c.avatar { Photo(url: a) } else {
                                    Text(String(c.handle.prefix(1)).uppercased()).v4(V4.sans(14, 700), size: 14).foregroundStyle(V4.c600)
                                }
                            }
                            .frame(width: 30, height: 30).clipShape(Circle())
                            // Il nome del creator sempre intero: se non ci sta col pulsante, il pulsante va sotto.
                            ViewThatFits(in: .horizontal) {
                                HStack(spacing: 8) {
                                    creatorName(c).fixedSize()
                                    Spacer(minLength: 8)
                                    originalButton(r)
                                }
                                VStack(alignment: .leading, spacing: 8) {
                                    creatorName(c).fixedSize(horizontal: false, vertical: true)
                                    originalButton(r)
                                }
                            }
                        }
                        .padding(.top, 14)
                        .v4Fade(0.2)
                    }

                    section("Ingredients", "every amount")
                    VStack(spacing: 0) {
                        ForEach(Array(r.ingredients.enumerated()), id: \.offset) { i, g in
                            HStack(alignment: .center, spacing: 10) {
                                Text(Kitchen.itemEmoji(g.emoji, g.storeSection)).frame(width: 22)
                                Text(g.name).v4(V4.sans(14.5, 500), size: 14.5, lh: 1.25).foregroundStyle(V4.ink).frame(maxWidth: .infinity, alignment: .leading)
                                Text((g.quantity ?? "").isEmpty ? "to taste" : g.quantity!)
                                    .v4(V4.sans(14.5, 700), size: 14.5, lh: 1.25).foregroundStyle(V4.c600)
                                    .multilineTextAlignment(.trailing)
                                    .frame(maxWidth: 140, alignment: .trailing)
                            }
                            .padding(.vertical, 11)
                            .overlay(alignment: .top) { if i > 0 { V4.line.frame(height: 1) } }
                        }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 6)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(.white))
                    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                    .v4Card()

                    section("Method", "\(r.steps.count) steps\(ph.video ? " · each one on video" : "")")
                    ForEach(ph.list) { phase in
                        VStack(alignment: .leading, spacing: 8) {
                            if !phase.title.isEmpty {
                                HStack(alignment: .firstTextBaseline, spacing: 12) {
                                    Text(phase.title).v4(V4.serif(18, italic: true), size: 18, lh: 1.2).foregroundStyle(V4.ink)
                                    Spacer()
                                    if let at = phase.at {
                                        Text(Kitchen.fmtTime(at)).v4(V4.sans(11.5, 700), size: 11.5).monospacedDigit()
                                            .foregroundStyle(V4.theirs)
                                            .padding(.horizontal, 8).padding(.vertical, 5)
                                            .background(Capsule().fill(V4.theirs.opacity(0.12)))
                                    }
                                }
                            }
                            ForEach(phase.steps, id: \.self) { i in
                                HStack(alignment: .top, spacing: 12) {
                                    Text("\(i + 1)").v4(V4.sans(12.5, 700), size: 12.5).foregroundStyle(.white)
                                        .frame(width: 26, height: 26).background(Circle().fill(V4.c))
                                    Text(r.steps[i]).v4(V4.sans(14.5, 500), size: 14.5, lh: 1.45).foregroundStyle(V4.ink2)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .padding(.top, 2)
                                    if let t = thumbs[i] {
                                        Photo(url: t).frame(width: 56, height: 56).clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                                    }
                                }
                                .padding(.horizontal, 14).padding(.vertical, 12)
                                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(.white))
                                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(V4.line, lineWidth: 1))
                                .v4Card()
                            }
                        }
                        .padding(.bottom, 14)
                    }
                    Color.clear.frame(height: 110)
                }
                .padding(.horizontal, 22)
            }

            Button {
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                onCook()
            } label: {
                HStack(spacing: 8) { Icon("play", size: 16, filled: true); Text("Start cooking") }
            }
            .buttonStyle(V4Btn())
            .padding(.horizontal, 22)
            .padding(.top, 26)
            .padding(.bottom, 22)
            .background(LinearGradient(stops: [.init(color: .white.opacity(0), location: 0), .init(color: .white, location: 0.34)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        }
    }

    private func creatorName(_ c: WCreator) -> some View {
        Text("@" + c.handle.replacingOccurrences(of: "^@", with: "", options: .regularExpression))
            .v4(V4.sans(14, 600), size: 14).foregroundStyle(V4.ink)
    }

    @ViewBuilder private func originalButton(_ r: WRecipe) -> some View {
        if let s = r.sourceUrl, let u = URL(string: s) {
            Button { openURL(u) } label: {
                HStack(spacing: 5) { Text("Original video"); Icon("external", size: 12) }
                    .v4(V4.sans(13, 600), size: 13).foregroundStyle(V4.c600)
                    .padding(.horizontal, 12).padding(.vertical, 8)
                    .background(Capsule().fill(V4.tint))
            }
            .buttonStyle(Press())
        }
    }

    private func facts(_ r: WRecipe, video: Bool) -> some View {
        let items: [(String, String)] = [
            (Kitchen.minutes(r.cookMinutes) ?? "—", "Time"),
            (String(r.ingredients.count), "Ingredients"),
            (String(video ? (r.segments?.count ?? 0) : r.steps.count), video ? "Video steps" : "Steps"),
        ]
        return HStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.offset) { i, it in
                VStack(alignment: .leading, spacing: 7) {
                    Text(it.1).v4(V4.sans(10.5, 700), size: 10.5, em: 0.14).textCase(.uppercase).foregroundStyle(V4.mute)
                    Text(it.0).v4(V4.sans(22, 700), size: 22, em: -0.03).monospacedDigit().foregroundStyle(V4.ink).lineLimit(1).minimumScaleFactor(0.7)
                }
                .padding(.vertical, 12)
                .padding(.leading, i > 0 ? 14 : 0)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(alignment: .leading) { if i > 0 { V4.line.frame(width: 1) } }
            }
        }
        .overlay(alignment: .top) { V4.line.frame(height: 1) }
        .overlay(alignment: .bottom) { V4.line.frame(height: 1) }
    }

    private func section(_ title: String, _ note: String) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).v4(V4.sans(21, 700), size: 21, em: -0.025).foregroundStyle(V4.ink)
            Spacer()
            Text(note).v4(V4.sans(13, 500), size: 13).foregroundStyle(V4.mute)
        }
        .padding(.top, 28)
        .padding(.bottom, 12)
    }
}

// MARK: - Scuro 1: il problema

private struct V4Problem: View {
    let recipe: WRecipe
    let onNext: () -> Void

    var body: some View {
        let secs = videoSeconds(recipe)
        let theirs: [(String, String)] = [
            ("play", "\(recipe.steps.count) steps in a \(mmss(secs)) video, sped up"),
            ("sparkle", "Amounts on screen for a second"),
            ("flag", "Lost in your Saved folder"),
        ]
        let yours: [(String, String)] = [
            ("list", "Every step written out and explained"),
            ("check", "Every amount, before you start"),
            ("search", "Easy to find again next week"),
        ]
        V4TapAnywhere(after: 2.6, dark: true, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "The problem", color: .white.opacity(0.5)).padding(.bottom, 14).v4Fade()
                V4Title(text: "Their video isn't your kitchen.", face: .serif, size: 36, lh: 1.08, em: -0.02, color: .white)
                    .v4Fade(0.1)
                VStack(alignment: .leading, spacing: 0) {
                    label("Their video gives you", V4.theirs).v4Fade(0.45)
                    ForEach(Array(theirs.enumerated()), id: \.offset) { i, t in
                        row(t.0, t.1, mine: false).v4Fade(0.55 + 0.12 * Double(i), y: 6)
                    }
                    HStack(spacing: 10) {
                        LinearGradient(colors: [V4.theirs.opacity(0), V4.theirs.opacity(0.7)], startPoint: .leading, endPoint: .trailing).frame(height: 1)
                        Text("VS").v4(V4.sans(10.5, 700), size: 10.5, em: 0.14).foregroundStyle(.white)
                            .padding(.horizontal, 12).padding(.vertical, 7)
                            .background(Capsule().fill(Color.white.opacity(0.07)))
                            .overlay(Capsule().strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                        LinearGradient(colors: [V4.c400.opacity(0.7), V4.c400.opacity(0)], startPoint: .leading, endPoint: .trailing).frame(height: 1)
                    }
                    .padding(.top, 8).padding(.bottom, 20)
                    .v4Fade(1.0, y: 0)
                    label("Your kitchen needs", V4.c400).v4Fade(1.2)
                    ForEach(Array(yours.enumerated()), id: \.offset) { i, t in
                        row(t.0, t.1, mine: true).v4Fade(1.3 + 0.12 * Double(i), y: 6)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.top, 26)
                Spacer(minLength: 0)
                Text("A great video isn't a recipe you can cook from. Yet.")
                    .v4(V4.sans(15, 500), size: 15, lh: 1.5)
                    .multilineTextAlignment(.center).foregroundStyle(.white.opacity(0.62))
                    .frame(maxWidth: 290)
                    .padding(.top, 22)
                    .v4Fade(1.9)
            }
            .padding(.top, 6)
        }
    }

    private func label(_ t: String, _ c: Color) -> some View {
        Text(t).v4(V4.sans(11, 700), size: 11, em: 0.16).textCase(.uppercase).foregroundStyle(c).padding(.bottom, 12)
    }

    private func row(_ icon: String, _ text: String, mine: Bool) -> some View {
        let c = mine ? V4.c400 : V4.theirs
        return HStack(spacing: 12) {
            Icon(icon, size: 16).foregroundStyle(c)
                .frame(width: 34, height: 34)
                .background(RoundedRectangle(cornerRadius: 9, style: .continuous).fill((mine ? V4.c : V4.theirs).opacity(mine ? 0.16 : 0.14)))
                .overlay(RoundedRectangle(cornerRadius: 9, style: .continuous).strokeBorder(c.opacity(mine ? 0.42 : 0.38), lineWidth: 1))
            Text(text).v4(V4.sans(14.5, 600), size: 14.5, lh: 1.3).foregroundStyle(.white.opacity(0.92))
        }
        .padding(.bottom, 10)
    }
}

// MARK: - Scuro 2: cosa cambia

private struct V4Different: View {
    let recipe: WRecipe
    let onNext: () -> Void

    var body: some View {
        let secs = videoSeconds(recipe)
        let rows: [(String, String, String)] = [
            ("Steps", "Shown fast", "Written, explained"),
            ("Amounts", "Flash on screen", "Every one, listed"),
            ("Pace", "\(Int(secs.rounded())) seconds", "About \(recipe.cookMinutes ?? 20) min"),
            ("Each step", "Gone in a blink", "A photo to check"),
            ("Next week", "Lost in Saved", "In a category"),
        ]
        V4TapAnywhere(after: 2.2, dark: true, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "What's different", color: .white.opacity(0.5)).padding(.bottom, 14).v4Fade()
                VStack(spacing: 0) {
                    HStack(spacing: 10) {
                        Color.clear.frame(width: 84, height: 1)
                        Text("Their video").foregroundStyle(V4.theirs).frame(maxWidth: .infinity, alignment: .leading)
                        Text("You need").foregroundStyle(V4.c400).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .v4(V4.sans(11, 700), size: 11, lh: 1.2, em: 0.06)
                    .textCase(.uppercase)
                    .padding(.bottom, 12)
                    ForEach(Array(rows.enumerated()), id: \.offset) { i, r in
                        HStack(spacing: 10) {
                            Text(r.0).v4(V4.sans(12.5, 600), size: 12.5, lh: 1.3).foregroundStyle(.white.opacity(0.5)).frame(width: 84, alignment: .leading)
                            Text(r.1).v4(V4.sans(13.5, 500), size: 13.5, lh: 1.3).foregroundStyle(V4.theirs.opacity(0.9)).frame(maxWidth: .infinity, alignment: .leading)
                            Text(r.2).v4(V4.sans(13.5, 700), size: 13.5, lh: 1.3).foregroundStyle(.white).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(.vertical, 13)
                        .overlay(alignment: .top) { Color.white.opacity(0.08).frame(height: 1) }
                        .v4Fade(0.5 + Double(i) * 0.16, y: 6)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.top, 16)
                .padding(.bottom, 6)
                .glass()
                .padding(.top, 18)
                .v4Fade(0.1)
                Spacer(minLength: 0)
                Text("Same recipe. Different needs.")
                    .v4(V4.sans(15, 500), size: 15, lh: 1.5)
                    .multilineTextAlignment(.center).foregroundStyle(.white.opacity(0.62))
                    .padding(.top, 22)
                    .v4Fade(1.9)
            }
            .padding(.top, 6)
        }
    }
}

private extension View {
    /// `.v4-glass`: vetro scuro.
    func glass() -> some View {
        background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Color.white.opacity(0.045)))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(Color.white.opacity(0.1), lineWidth: 1))
    }
}

// MARK: - Scuro 3: la promessa

private struct V4Promise: View {
    let recipe: WRecipe
    let onNext: () -> Void

    var body: some View {
        let items: [(String, String, String)] = [
            ("list", "Clear steps, explained", "\(recipe.steps.count) steps, in plain words"),
            ("check", "Every amount", "\(recipe.ingredients.count) ingredients, ready before you start"),
            ("image", "A photo for every step", "See what it should look like"),
            ("refresh", "Each step loops on the video", "It waits until you tap next"),
            ("book", "Saved in categories", "Find it again in a second"),
        ]
        V4TapAnywhere(after: 2.4, dark: true, onNext: onNext) {
            VStack(spacing: 0) {
                V4Eyebrow(text: "The promise", color: .white.opacity(0.5)).padding(.bottom, 14).v4Fade()
                // Sul web va a capo dopo "We make" (il serif variabile è più largo): stesso a capo qui.
                VStack(spacing: 38 * 1.08 - 38 * 1.28) {
                    Text("We make").foregroundStyle(.white)
                    (Text("it ").foregroundStyle(.white) + Text("cookable.").foregroundStyle(V4.magic))
                }
                .v4(V4.serif(38), size: 38, em: -0.02)
                .v4Fade(0.1)
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.offset) { i, it in
                        HStack(spacing: 12) {
                            Icon(it.0, size: 15).foregroundStyle(.white)
                                .frame(width: 32, height: 32)
                                .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(V4.magic))
                            VStack(alignment: .leading, spacing: 3) {
                                Text(it.1).v4(V4.sans(14.5, 700), size: 14.5, lh: 1.2).foregroundStyle(.white)
                                Text(it.2).v4(V4.sans(12.5, 500), size: 12.5, lh: 1.3).foregroundStyle(.white.opacity(0.6))
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(.top, i == 0 ? 2 : 11)
                        .padding(.bottom, 11)
                        .overlay(alignment: .top) { if i > 0 { Color.white.opacity(0.07).frame(height: 1) } }
                        .v4Fade(0.6 + Double(i) * 0.16, y: 6)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 18)
                .padding(.bottom, 16)
                .glass()
                .padding(.top, 26)
                .v4Fade(0.45)
                Spacer(minLength: 0)
                Text("The creator's recipe, made for your kitchen.")
                    .v4(V4.sans(15, 500), size: 15, lh: 1.5)
                    .multilineTextAlignment(.center).foregroundStyle(.white.opacity(0.62))
                    .padding(.top, 22)
                    .v4Fade(1.9)
            }
            .padding(.top, 6)
        }
    }
}

// MARK: - Tocca a te

private struct V4Turn: View {
    let recipe: WRecipe?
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
                    V4Title(text: "cook it.", face: .serif, size: 40, lh: 1.05, em: -0.02)
                }
                .foregroundStyle(V4.ink)
                .v4Fade(0.15)
                if let r = recipe {
                    HStack(spacing: 8) {
                        Photo(url: r.imageUrl).frame(width: 30, height: 30).clipShape(Circle())
                        Text(r.title).v4(V4.sans(13.5, 600), size: 13.5).foregroundStyle(V4.ink2).lineLimit(1)
                    }
                    .padding(.leading, 6).padding(.trailing, 14).padding(.vertical, 6)
                    .background(Capsule().fill(.white))
                    .overlay(Capsule().strokeBorder(V4.line, lineWidth: 1))
                    .v4Card()
                    .padding(.top, 26)
                    .v4Fade(0.4)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            V4Cta(title: busy ? "One moment…" : "Cook it at my pace", disabled: busy, action: onNext)
        }
        .padding(.bottom, 18)
    }
}
