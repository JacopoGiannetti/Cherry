import SwiftUI

// Il cook mode (web/src/components/CookMode.tsx, CookScreen.tsx, CookDone.tsx, Lightbox.tsx).
// Scuro: il video brilla, si legge da lontano. Una pagina per passo (o per spezzone del video),
// lo spezzone gira in loop finché non passi al successivo.

// MARK: - Rotazione: solo il cook mode va in orizzontale

enum Orientation {
    nonisolated(unsafe) static var mask: UIInterfaceOrientationMask = .portrait

    @MainActor static func allow(_ m: UIInterfaceOrientationMask) {
        mask = m
        for scene in UIApplication.shared.connectedScenes {
            guard let ws = scene as? UIWindowScene else { continue }
            ws.windows.first?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            if m == .portrait { ws.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
        }
    }
}

final class CherryAppDelegate: NSObject, UIApplicationDelegate {
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        Orientation.mask
    }
}

// MARK: - Schermata

struct CookScreen: View {
    let id: String
    nonisolated(unsafe) static var pendingServings: [String: Int] = [:]
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @State private var finished = false

    var body: some View {
        ZStack {
            W.ink.ignoresSafeArea()
            if let r = store.recipe(id), r.status == "ready" {
                let s = Self.pendingServings[id] ?? 0
                CookMode(recipe: r, factor: s > 0 && (r.servings ?? 0) > 0 ? Double(s) / Double(r.servings!) : 1,
                         onClose: close, onDone: { Usage.used("cook.done"); withAnimation { finished = true } })
                if finished {
                    CookDone(recipe: r) { close(); ReviewAsk.after("cook") }
                        .transition(.opacity)
                }
            } else {
                Spinner(color: W.paper)
            }
        }
        .toolbar(.hidden, for: .navigationBar)
        .statusBarHidden(true)
        .onAppear {
            Usage.used("cook.start")
            UIApplication.shared.isIdleTimerDisabled = true
            Orientation.allow([.portrait, .landscapeLeft, .landscapeRight])
            WebRouter.blockBack = true
        }
        .onDisappear {
            UIApplication.shared.isIdleTimerDisabled = false
            Orientation.allow(.portrait)
            WebRouter.blockBack = false
        }
    }

    private func close() { router.back() }
}

// MARK: - Pagine

struct CookPage: Hashable {
    var start: Double, end: Double
    var title: String
    var steps: [Int], ingredients: [Int]
    var fromVideo: Bool
}

enum CookPages {
    private static func fromMss(_ v: Double) -> Double { floor(v / 100) * 60 + v.truncatingRemainder(dividingBy: 100) }

    /// lib/timecode.ts: tempi "minuti e secondi incollati" (226 = 2:26) sulle ricette vecchie.
    static func repair(_ segs: [WSegment]?, duration: Double) -> [WSegment]? {
        guard let segs, !segs.isEmpty, duration > 0 else { return nil }
        let values = segs.flatMap { [$0.start, $0.end] }
        guard values.contains(where: { $0 >= 100 }), !values.contains(where: { $0 >= 60 && $0.truncatingRemainder(dividingBy: 100) >= 60 }),
              (values.max() ?? 0) > duration + 1.5 else { return nil }
        return segs.map { var s = $0; s.start = fromMss(s.start); s.end = fromMss(s.end); return s }
    }

    static func pages(_ r: WRecipe, segments: [WSegment]?) -> [CookPage] {
        let nS = r.steps.count, nI = r.ingredients.count
        let segs = (segments ?? []).map {
            CookPage(start: $0.start, end: $0.end, title: $0.title ?? "", steps: $0.steps.filter { $0 >= 0 && $0 < nS },
                     ingredients: $0.ingredients.filter { $0 >= 0 && $0 < nI }, fromVideo: true)
        }.filter { !$0.steps.isEmpty && $0.end > $0.start }
        let one = { (i: Int) in CookPage(start: 0, end: 0, title: "", steps: [i], ingredients: [], fromVideo: false) }
        if segs.count < 2 { return (0..<nS).map(one) }
        let covered = Set(segs.flatMap(\.steps))
        let loose = (0..<nS).filter { !covered.contains($0) }.map(one)
        return (segs + loose).sorted { ($0.steps.min() ?? 0) < ($1.steps.min() ?? 0) }
    }
}

// MARK: - Cook mode

struct CookMode: View {
    let recipe: WRecipe
    var factor: Double = 1
    var onClose: () -> Void
    var onDone: () -> Void
    /// Onboarding v4: niente "Photos only" sul video e niente link al reel di Instagram, più spazio ai passi.
    var bare = false

    @Environment(\.verticalSizeClass) private var vClass
    @StateObject private var player = PlayerControl()
    @State private var videoSeconds: Double = 0
    @State private var index = 0
    @State private var pos: Int? = 0
    @State private var paused = false
    @State private var muted = true
    @State private var videoFailed = false
    @State private var igOff = false
    @State private var showIngs = false
    @State private var canControl: Bool
    @State private var ready = false
    @State private var videoOff = UserDefaults.standard.string(forKey: "cherry.cook.video") == "off"
    @State private var zoom: (step: Int, index: Int)?

    init(recipe: WRecipe, factor: Double = 1, bare: Bool = false, onClose: @escaping () -> Void, onDone: @escaping () -> Void) {
        self.recipe = recipe; self.factor = factor; self.bare = bare; self.onClose = onClose; self.onDone = onDone
        if case .tiktok = recipe.embed { _canControl = State(initialValue: true) } else { _canControl = State(initialValue: false) }
    }

    private var pages: [CookPage] { CookPages.pages(recipe, segments: CookPages.repair(recipe.segments, duration: videoSeconds) ?? recipe.segments) }
    private var frames: [Int: [WFrame]] { Dictionary((recipe.stepFrames ?? []).map { ($0.step, $0.frames) }, uniquingKeysWith: { a, _ in a }) }
    private var hasFrames: Bool { !frames.isEmpty }
    private var isIG: Bool { if case .instagram = recipe.embed { return true }; return false }
    private var isTT: Bool { if case .tiktok = recipe.embed { return true }; return false }
    private var preparing: Bool {
        recipe.embed != nil && recipe.stepFramesStatus == "working" && Date().timeIntervalSince1970 * 1000 - (recipe.stepFramesSince ?? 0) < 6 * 60_000
    }
    private var stills: Bool { isIG && hasFrames }
    private var compact: Bool { igOff || stills || (isIG && preparing) }
    private var tiktokOff: Bool { isTT && videoOff }
    private var showVideo: Bool { recipe.embed != nil && !videoFailed && !compact && !tiktokOff }
    private var showFrames: Bool { hasFrames && !preparing }
    private var anyVideo: Bool { pages.contains(where: \.fromVideo) }
    private var controllable: Bool { canControl && anyVideo }
    private var landscape: Bool { vClass == .compact }
    private var side: Bool { showFrames && !showVideo }

    var body: some View {
        let pages = self.pages
        Group {
            if landscape && (showVideo || side) {
                HStack(spacing: 0) {
                    leftColumn(pages)
                        .frame(width: UIScreen.main.bounds.width * 0.38)
                        .clipShape(RoundedRectangle(cornerRadius: side ? 20 : 24, style: .continuous))
                        .padding(.vertical, 10).padding(.leading, 12)
                    VStack(spacing: 0) {
                        top(pages)
                        scroller(pages)
                    }
                }
            } else {
                VStack(spacing: 0) {
                    top(pages)
                    if showVideo { videoBox(pages).frame(height: min(UIScreen.main.bounds.height * 0.42, 520)).clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous)).padding(.horizontal, 16) }
                    if !landscape {
                        if tiktokOff && !videoFailed { origRow(title: "Show the video", sub: "Each step loops its moment", icon: "down") { setVideo(true) } }
                        if compact && !bare { origRow(title: "Open original video", sub: "No looping on Instagram", icon: "external") { openOriginal() } }
                    }
                    scroller(pages)
                }
            }
        }
        .overlay(alignment: landscape ? .bottomTrailing : .bottom) { bottom(pages) }
        .foregroundStyle(W.paper)
        .background(W.ink.ignoresSafeArea())
        .overlay { if let z = zoom, let photos = frames[z.step] { Lightbox(photos: photos, index: Binding(get: { zoom?.index ?? 0 }, set: { zoom?.index = $0 }), onClose: { withAnimation(.easeOut(duration: 0.2)) { zoom = nil } }).transition(.opacity) } }
        .onAppear {
            let urls = (recipe.stepFrames ?? []).flatMap { $0.frames.compactMap { URL(string: $0.url) } }
            Task { await ImageCache.preload(urls) }
        }
        .onChange(of: pos) { _, p in
            guard let p, p != index else { return }
            index = p
            paused = false
            Haptic.soft()
            restart(pages)
        }
    }

    // MARK: In alto

    private func top(_ pages: [CookPage]) -> some View {
        HStack(spacing: 12) {
            Button(action: onClose) { Icon("close") }.buttonStyle(BarBtn(dark: true)).accessibilityLabel("Close cook mode")
            HStack(spacing: 4) {
                ForEach(0..<pages.count, id: \.self) { n in
                    Capsule().fill(n <= index ? W.cherry : W.paper.opacity(0.16)).frame(height: 3)
                }
            }
            .animation(W.quick, value: index)
            Text("\(min(index + 1, pages.count))/\(pages.count)").font(W.body(13, weight: 600)).monospacedDigit().opacity(0.6).frame(minWidth: 34, alignment: .trailing)
        }
        .padding(.horizontal, 16)
        .padding(.top, landscape ? 8 : 10).padding(.bottom, landscape ? 4 : 10)
    }

    // MARK: Video e foto a sinistra

    @ViewBuilder private func leftColumn(_ pages: [CookPage]) -> some View {
        if showVideo { videoBox(pages) } else { sidePhotos(pages) }
    }

    private func videoBox(_ pages: [CookPage]) -> some View {
        ZStack {
            Color.black
            if let e = recipe.embed {
                CookVideo(embed: e, recipeId: recipe.id, control: player,
                          onControl: { canControl = $0 },
                          onReady: { ready = true; player.mute(muted); restart(pages) },
                          onTime: { t, d in onTime(t, d, pages) },
                          onEnded: { if !paused { restart(pages) } },
                          onFail: { if !isIG { videoFailed = true } },
                          onUnavailable: { igOff = true })
            }
        }
        .overlay(alignment: .bottomTrailing) {
            if controllable {
                HStack(spacing: 10) {
                    glass(paused ? "play" : "pause", filled: paused) { togglePlay() }.accessibilityLabel(paused ? "Play" : "Pause")
                    glass(muted ? "mute" : "sound") { muted.toggle(); player.mute(muted) }.accessibilityLabel(muted ? "Sound on" : "Sound off")
                }
                .padding(12)
            }
        }
        .overlay(alignment: .topLeading) {
            if isTT && !bare {
                Button { setVideo(false) } label: {
                    HStack(spacing: 6) { Icon("image", size: 15); Text(hasFrames ? "Photos only" : "Hide video").font(W.body(12.5, weight: 700)) }
                        .foregroundStyle(.white).padding(.horizontal, 11).frame(height: 30)
                        .background(Capsule().fill(.ultraThinMaterial).overlay(Capsule().fill(Color.black.opacity(0.35))))
                }
                .buttonStyle(Press(scale: 0.95)).padding(12)
            }
        }
        .overlay(alignment: .bottomLeading) {
            if controllable, index < pages.count, pages[index].fromVideo {
                HStack(spacing: 6) {
                    Icon("refresh", size: 13, stroke: 2.6)
                    Text("Looping \(Kitchen.fmtTime(pages[index].start))–\(Kitchen.fmtTime(pages[index].end))").font(W.body(12, weight: 600))
                }
                .padding(.horizontal, 10).frame(height: 28)
                .background(Capsule().fill(.ultraThinMaterial).overlay(Capsule().fill(Color.black.opacity(0.3))))
                .padding(.leading, 12).padding(.bottom, 14)
            }
        }
    }

    private func glass(_ icon: String, filled: Bool = false, _ f: @escaping () -> Void) -> some View {
        Button(action: f) {
            Icon(icon, filled: filled).foregroundStyle(.white).frame(width: 40, height: 40).background(Circle().fill(Color.black.opacity(0.4)))
        }
        .buttonStyle(Press(scale: 0.9))
    }

    /// In orizzontale, senza video: le foto dello step che stai leggendo. Una sola riempie, due affiancate,
    /// tre con la prima alta, quattro a griglia.
    @ViewBuilder private func sidePhotos(_ pages: [CookPage]) -> some View {
        let page = index < pages.count ? pages[index] : nil
        let items: [(step: Int, k: Int, f: WFrame)] = page.map { p in p.steps.flatMap { s in (frames[s] ?? []).enumerated().map { (s, $0.offset, $0.element) } } } ?? []
        let shown = Array(items.prefix(4))
        GeometryReader { g in
            let gap: CGFloat = 6
            let w = g.size.width, h = g.size.height
            Group {
                if shown.isEmpty {
                    if let u = recipe.imageUrl { Photo(url: u).frame(width: w, height: h).clipped() } else { Color.white.opacity(0.08) }
                } else if shown.count == 1 {
                    sideTile(shown[0]).frame(width: w, height: h)
                } else if shown.count == 2 {
                    HStack(spacing: gap) { ForEach(0..<2, id: \.self) { sideTile(shown[$0]) } }
                } else if shown.count == 3 {
                    HStack(spacing: gap) {
                        sideTile(shown[0])
                        VStack(spacing: gap) { sideTile(shown[1]); sideTile(shown[2]) }
                    }
                } else {
                    VStack(spacing: gap) {
                        HStack(spacing: gap) { sideTile(shown[0]); sideTile(shown[1]) }
                        HStack(spacing: gap) { sideTile(shown[2]); sideTile(shown[3]) }
                    }
                }
            }
            .animation(W.quick, value: index)
        }
    }

    private func sideTile(_ it: (step: Int, k: Int, f: WFrame)) -> some View {
        Button { withAnimation(.easeOut(duration: 0.2)) { zoom = (it.step, it.k) } } label: {
            ZStack(alignment: .bottomLeading) {
                Color.white.opacity(0.08)
                Photo(url: it.f.url)
                if !it.f.caption.isEmpty {
                    Text(it.f.caption).font(W.body(12.5, weight: 600)).lineLimit(2).foregroundStyle(.white)
                        .padding(.horizontal, 10).padding(.top, 22).padding(.bottom, 8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(LinearGradient(colors: [.clear, .black.opacity(0.72)], startPoint: .top, endPoint: .bottom))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        }
        .buttonStyle(.plain)
    }

    private func origRow(title: String, sub: String, icon: String, _ f: @escaping () -> Void) -> some View {
        Button(action: f) {
            HStack(spacing: 10) {
                ZStack {
                    Color.white.opacity(0.1)
                    if let u = recipe.imageUrl { Photo(url: u) }
                    Icon("play", size: 10, filled: true).foregroundStyle(.white).padding(4).background(Circle().fill(Color.black.opacity(0.55)))
                }
                .frame(width: 30, height: 40).clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(W.body(14, weight: 700))
                    Text(sub).font(W.body(12)).opacity(0.6).lineLimit(1)
                }
                Spacer()
                Icon(icon, size: 15)
            }
            .padding(5).padding(.trailing, 7)
            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.white.opacity(0.08)))
        }
        .buttonStyle(Press(scale: 0.98))
        .padding(.horizontal, 16).padding(.top, 2)
    }

    // MARK: Le pagine

    private func scroller(_ pages: [CookPage]) -> some View {
        ScrollView(.vertical) {
            LazyVStack(spacing: 0) {
                ForEach(Array(pages.enumerated()), id: \.offset) { n, p in
                    page(n, p, pages.count)
                        .containerRelativeFrame(.vertical)
                        .id(n)
                }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollPosition(id: $pos)
        .scrollIndicators(.hidden)
        .contentMargins(.vertical, 0, for: .scrollContent)
        .ignoresSafeArea(.container, edges: .bottom)
    }

    private func page(_ n: Int, _ p: CookPage, _ total: Int) -> some View {
        let content = VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Text("Step \(n + 1) of \(total)").font(W.body(12, weight: 700)).tracking(1.7).textCase(.uppercase).opacity(0.55)
                if p.fromVideo { Text(Kitchen.fmtTime(p.start)).font(W.body(12, weight: 700)).tracking(0.5).foregroundStyle(W.cherry) }
            }
            if !p.title.isEmpty {
                Text(p.title).font(W.display(landscape ? 30 : min(44, max(32, UIScreen.main.bounds.width * 0.086)), width: 75, opsz: 96))
                    .tracking(-1.2).foregroundStyle(W.paper)
                    .padding(.top, landscape ? 6 : 10).padding(.bottom, landscape ? 12 : 18)
            } else {
                Spacer().frame(height: 18)
            }
            if !p.ingredients.isEmpty { StepIngredients(recipe: recipe, ids: p.ingredients, factor: factor, open: $showIngs) }
            if preparing {
                HStack(spacing: 10) {
                    Spinner(size: 16, color: W.cherry)
                    Text("Picking photos from the video for each step…").font(W.body(14, weight: 600)).opacity(0.85)
                }
                .padding(.horizontal, 14).padding(.vertical, 10)
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(Color.white.opacity(0.07)))
                .padding(.bottom, 16)
            }
            VStack(alignment: .leading, spacing: landscape ? 14 : 16) {
                ForEach(p.steps, id: \.self) { i in
                    HStack(alignment: .top, spacing: 14) {
                        Text("\(i + 1)").font(W.body(13, weight: 700)).foregroundStyle(.white)
                            .frame(width: 28, height: 28).background(Circle().fill(W.cherry)).padding(.top, 1)
                        VStack(alignment: .leading, spacing: 0) {
                            Text(recipe.steps[i]).font(W.body(landscape ? 19 : min(21, max(18, UIScreen.main.bounds.width * 0.048)))).lineSpacing(6)
                                .fixedSize(horizontal: false, vertical: true)
                            if showFrames, let fs = frames[i], !fs.isEmpty, !side || !landscape {
                                ScrollView(.horizontal, showsIndicators: false) {
                                    HStack(alignment: .top, spacing: landscape ? 6 : 8) {
                                        ForEach(Array(fs.enumerated()), id: \.offset) { k, f in
                                            Button { withAnimation(.easeOut(duration: 0.2)) { zoom = (i, k) } } label: {
                                                VStack(alignment: .leading, spacing: 5) {
                                                    // Misura fissa 3:4 (come .cook__frame img del sito): con solo aspectRatio, quando il
                                                    // testo del passo è lungo SwiftUI la schiacciava in una striscia.
                                                    let w: CGFloat = landscape ? 72 : min(150, max(104, UIScreen.main.bounds.width * 0.28))
                                                    Photo(url: f.url)
                                                        .frame(width: w, height: w * 4 / 3)
                                                        .background(Color.white.opacity(0.08))
                                                        .clipShape(RoundedRectangle(cornerRadius: landscape ? 10 : 14, style: .continuous))
                                                    if !f.caption.isEmpty && !landscape {
                                                        Text(f.caption).font(W.body(12.5)).opacity(0.7).lineLimit(3)
                                                            .fixedSize(horizontal: false, vertical: true)
                                                            .frame(width: min(150, max(104, UIScreen.main.bounds.width * 0.28)), alignment: .leading)
                                                    }
                                                }
                                            }
                                            .buttonStyle(.plain)
                                        }
                                    }
                                }
                                .padding(.top, landscape ? 8 : 12)
                            } else if preparing {
                                HStack(spacing: 8) {
                                    ForEach(0..<3, id: \.self) { _ in
                                        Shimmer(radius: 14).opacity(0.12).frame(width: 110, height: 110 * 4 / 3)
                                    }
                                }
                                .padding(.top, 12)
                            }
                        }
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, landscape ? 20 : 22)
        .padding(.top, landscape ? 8 : 22)
        .padding(.bottom, landscape ? 64 : 88)
        .frame(maxWidth: 640, alignment: .leading)
        .frame(maxWidth: .infinity, alignment: .leading)

        return ViewThatFits(in: .vertical) {
            content
            ScrollView(.vertical, showsIndicators: false) { content }
        }
    }

    // MARK: In basso

    private func bottom(_ pages: [CookPage]) -> some View {
        let last = index >= pages.count - 1
        return HStack(spacing: 10) {
            if !landscape {
                Button { go(index - 1) } label: { Icon("back") }.buttonStyle(BarBtn(dark: true))
                    .disabled(index == 0).opacity(index == 0 ? 0.3 : 1).accessibilityLabel("Previous step")
            }
            Button { last ? onDone() : go(index + 1) } label: {
                HStack(spacing: 10) {
                    Text(last ? "Done, enjoy!" : "Next step")
                    Icon(last ? "check" : "down", stroke: 2.6)
                }
                .id(last)
                .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity.combined(with: .offset(y: -6))))
            }
            .buttonStyle(Btn(kind: .cherry, height: landscape ? 44 : 48, font: 16))
            .animation(.easeOut(duration: 0.18), value: last)
        }
        .frame(maxWidth: landscape ? nil : .infinity)
        .padding(.horizontal, 16)
        .padding(.top, landscape ? 0 : 14)
        .padding(.bottom, landscape ? 10 : 12)
        .background {
            if !landscape {
                LinearGradient(stops: [.init(color: W.ink.opacity(0), location: 0), .init(color: W.ink, location: 0.45)], startPoint: .top, endPoint: .bottom)
                    .ignoresSafeArea()
            }
        }
    }

    // MARK: Logica del loop

    private func go(_ n: Int) {
        guard n >= 0, n < pages.count else { return }
        withAnimation(.easeInOut(duration: 0.35)) { pos = n }
    }

    private func restart(_ pages: [CookPage]) {
        guard ready, index < pages.count, pages[index].fromVideo, controllable else { return }
        player.seek(pages[index].start)
        paused ? player.pause() : player.play()
    }

    private func onTime(_ t: Double, _ d: Double?, _ pages: [CookPage]) {
        if let d, abs(d - videoSeconds) > 1 { videoSeconds = d }
        guard index < pages.count, !paused, controllable else { return }
        let p = pages[index]
        guard p.fromVideo else { return }
        if t >= p.end - 0.15 || t < p.start - 1 { restart(pages) }
    }

    private func togglePlay() {
        paused.toggle()
        paused ? player.pause() : player.play()
    }

    private func setVideo(_ on: Bool) {
        ready = false
        withAnimation(W.quick) { videoOff = !on }
        UserDefaults.standard.set(on ? "on" : "off", forKey: "cherry.cook.video")
    }

    private func openOriginal() {
        var s = recipe.sourceUrl
        if s == nil, case .instagram(let code) = recipe.embed { s = "https://www.instagram.com/reel/\(code)/" }
        if let s, let u = URL(string: s) { UIApplication.shared.open(u) }
    }
}

// MARK: - Ingredienti del passo

private struct StepIngredients: View {
    let recipe: WRecipe
    let ids: [Int]
    let factor: Double
    @Binding var open: Bool

    private func emoji(_ g: WIngredient) -> String { g.emoji ?? Kitchen.guessItem(g.name).emoji ?? Kitchen.section(g.storeSection).emoji }

    var body: some View {
        let items = ids.compactMap { $0 < recipe.ingredients.count ? recipe.ingredients[$0] : nil }
        VStack(alignment: .leading, spacing: 8) {
            Button { Haptic.tap(); withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.24)) { open.toggle() } } label: {
                HStack(spacing: 10) {
                    HStack(spacing: -7) {
                        ForEach(Array(items.prefix(5).enumerated()), id: \.offset) { _, g in
                            Text(emoji(g)).font(.system(size: 17)).frame(width: 32, height: 32)
                                .background(Circle().fill(Color(w: 0x2A2020))).overlay(Circle().stroke(W.ink, lineWidth: 2))
                        }
                        if items.count > 5 {
                            Text("+\(items.count - 5)").font(W.body(11, weight: 700)).frame(width: 32, height: 32)
                                .background(Circle().fill(Color(w: 0x2A2020))).overlay(Circle().stroke(W.ink, lineWidth: 2))
                        }
                    }
                    .padding(.leading, 2)
                    Text(open ? "Hide" : "\(items.count) ingredient\(items.count == 1 ? "" : "s")").font(W.body(14, weight: 600)).lineLimit(1)
                    Icon("down", size: 16, stroke: 2.6).opacity(0.6).rotationEffect(.degrees(open ? 180 : 0))
                }
                .foregroundStyle(W.paper)
                .padding(.leading, 6).padding(.trailing, 12).frame(height: 44)
                .background(Capsule().fill(W.paper.opacity(open ? 0.14 : 0.08)))
                .overlay(Capsule().strokeBorder(W.paper.opacity(0.1), lineWidth: 1))
            }
            .buttonStyle(Press(scale: 0.97))
            if open {
                VStack(spacing: 0) {
                    ForEach(Array(items.enumerated()), id: \.offset) { n, g in
                        HStack(spacing: 12) {
                            Text(emoji(g)).font(.system(size: 19)).frame(width: 24)
                            Text(g.name.firstUpper).font(W.body(15.5, weight: 600)).frame(maxWidth: .infinity, alignment: .leading)
                            if let q = g.quantity, !q.isEmpty { Text(Kitchen.scale(q, factor)).font(W.body(14)).opacity(0.6).multilineTextAlignment(.trailing) }
                        }
                        .padding(.horizontal, 14).padding(.vertical, 11)
                        .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.paper.opacity(0.08)).frame(height: 1) } }
                    }
                }
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.paper.opacity(0.06)))
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .padding(.top, -4).padding(.bottom, 18)
    }
}

// MARK: - Foto a tutto schermo

struct Lightbox: View {
    let photos: [WFrame]
    @Binding var index: Int
    var onClose: () -> Void
    @State private var drag: CGSize = .zero

    var body: some View {
        ZStack(alignment: .topTrailing) {
            Color(w: 0x0A0808, alpha: 0.96).ignoresSafeArea().onTapGesture(perform: onClose)
            VStack(spacing: 0) {
                TabView(selection: $index) {
                    ForEach(Array(photos.enumerated()), id: \.offset) { n, p in
                        Photo(url: p.url, contentMode: .fit)
                            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
                            .shadow(color: .black.opacity(0.5), radius: 30, y: 24)
                            .padding(.horizontal, 18)
                            .padding(.top, 64).padding(.bottom, 8)
                            .tag(n)
                    }
                }
                .tabViewStyle(.page(indexDisplayMode: .never))
                .offset(y: max(0, drag.height))
                .gesture(DragGesture().onChanged { v in if abs(v.translation.height) > abs(v.translation.width) { drag = v.translation } }
                    .onEnded { v in if v.translation.height > 90 || v.predictedEndTranslation.height > 300 { onClose() } else { withAnimation(.spring) { drag = .zero } } })
                VStack(spacing: 14) {
                    Text(index < photos.count && !photos[index].caption.isEmpty ? photos[index].caption : " ")
                        .font(W.body(17, weight: 600)).foregroundStyle(W.paper).multilineTextAlignment(.center)
                        .id(index).transition(.opacity)
                    if photos.count > 1 {
                        HStack(spacing: 2) {
                            ForEach(0..<photos.count, id: \.self) { n in
                                Button { withAnimation(.spring(response: 0.3)) { index = n } } label: {
                                    Capsule().fill(n == index ? W.paper : W.paper.opacity(0.3)).frame(width: n == index ? 18 : 7, height: 7)
                                        .frame(width: 22, height: 22)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                    }
                }
                .padding(.horizontal, 24).padding(.top, 14).padding(.bottom, 26)
                .animation(.easeOut(duration: 0.16), value: index)
            }
            Button(action: onClose) {
                Icon("close", size: 20, stroke: 2.4).foregroundStyle(W.paper).frame(width: 44, height: 44).background(Circle().fill(W.paper.opacity(0.12)))
            }
            .padding(.trailing, 16).padding(.top, 14)
            .accessibilityLabel("Close photos")
        }
    }
}

// MARK: - Fine: il piatto arriva in tavola

struct CookDone: View {
    let recipe: WRecipe
    var onEnd: () -> Void
    @State private var go = false
    @State private var ended = false

    var body: some View {
        ZStack {
            Color(w: 0x171010).ignoresSafeArea()
            RadialGradient(colors: [W.cherry.opacity(0.42), W.cherry.opacity(0)], center: .center, startRadius: 0, endRadius: 200)
                .frame(width: min(UIScreen.main.bounds.width * 1.2, 620), height: min(UIScreen.main.bounds.width * 1.2, 620))
                .scaleEffect(go ? 1 : 0.4).opacity(go ? 1 : 0)
                .offset(y: -UIScreen.main.bounds.height * 0.1)
                .animation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.9), value: go)
            VStack(spacing: 30) {
                Spacer()
                ZStack {
                    Color(w: 0x2A2020)
                    if let u = recipe.imageUrl { Photo(url: u) }
                }
                .frame(width: min(UIScreen.main.bounds.width * 0.64, 280), height: min(UIScreen.main.bounds.width * 0.64, 280))
                .clipShape(Circle())
                .overlay(Circle().stroke(W.paper.opacity(0.08), lineWidth: 6))
                .shadow(color: .black.opacity(0.55), radius: 35, y: 34)
                .scaleEffect(go ? 1 : 0.3).rotationEffect(.degrees(go ? 0 : -50)).offset(y: go ? 0 : 60)
                .animation(.spring(response: 0.55, dampingFraction: 0.58).delay(0.08), value: go)
                VStack(spacing: 10) {
                    Text("DINNER'S READY.").font(W.display(min(60, max(44, UIScreen.main.bounds.width * 0.125)), width: 76, opsz: 72))
                        .tracking(-2.4).foregroundStyle(W.paper)
                        .offset(y: go ? 0 : 70).clipped()
                        .animation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.7).delay(0.35), value: go)
                    Text(recipe.title).font(W.serif(22)).foregroundStyle(W.paper.opacity(0.8)).multilineTextAlignment(.center)
                        .frame(maxWidth: 300)
                        .opacity(go ? 1 : 0).offset(y: go ? 0 : 10)
                        .animation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.5).delay(0.75), value: go)
                }
                Spacer()
            }
            .padding(.horizontal, 24)
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: end)
        .accessibilityLabel("Dinner is ready. Tap to continue")
        .onAppear {
            go = true
            Haptic.done()
            DispatchQueue.main.asyncAfter(deadline: .now() + 2.3, execute: end)
        }
    }

    private func end() {
        guard !ended else { return }
        ended = true
        onEnd()
    }
}

/// La recensione nei momenti in cui l'app ha appena mantenuto la promessa.
@MainActor enum ReviewAsk {
    static func after(_ moment: String) {
        ReviewPrompt.request(moment == "trip" ? .tripDone : .cookDone, after: 1.2)
    }
}
