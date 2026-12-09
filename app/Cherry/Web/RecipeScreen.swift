import SwiftUI
import PhotosUI

// La pagina della ricetta (web/src/app/screens/RecipeScreen.tsx + styles/pages.css).

struct RecipeScreen: View {
    let id: String
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter

    var body: some View {
        Group {
            if let r = store.recipe(id) {
                if r.importing { Importing(recipe: r) }
                else if r.failed { Failed(recipe: r) }
                else { RecipeReady(recipe: r, household: household) }
            } else if store.recipes == nil {
                Spinner().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    BackBar()
                    VStack(spacing: 10) {
                        Text("Recipe not found").display(28)
                        Text("It may have been deleted.").font(W.body()).foregroundStyle(W.mute)
                    }
                    .frame(maxWidth: .infinity).padding(.top, 40)
                    Spacer()
                }
                .padding(.horizontal, W.pad)
            }
        }
        .background(W.bg.ignoresSafeArea())
    }

    private var household: Int {
        let h = (store.doc?["webProfile"] as? [String: Any])?["household"]
        if let s = h as? String { return Int(s) ?? 0 }
        return (h as? Int) ?? 0
    }
}

/// Barra con solo "indietro".
struct BackBar: View {
    @EnvironmentObject private var router: WebRouter
    var body: some View {
        HStack {
            Button { router.back() } label: { Icon("back") }.buttonStyle(BarBtn()).accessibilityLabel("Back")
            Spacer()
        }
        .frame(height: 60)
    }
}

// MARK: - In lettura

private struct Importing: View {
    let recipe: WRecipe
    @State private var t = 0
    private let stages = ["Opening the post", "Watching the whole video", "Writing every step"]

    var body: some View {
        let at = recipe.importStage == "watching" ? (t > 14 ? 2 : 1) : 0
        // Il server legge al massimo 2 video per persona: gli altri aspettano in fila.
        let queued = recipe.importStage == "queued"
        VStack(spacing: 0) {
            BackBar()
            VStack(spacing: 10) {
                ZStack {
                    Circle().stroke(W.ink.opacity(0.07), lineWidth: 6)
                    Circle().trim(from: 0, to: min(0.92, Double(t) / 45))
                        .stroke(W.cherry, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                        .rotationEffect(.degrees(-90))
                        .animation(.linear(duration: 1), value: t)
                    Text("\(t)s").font(W.display(28, width: 75)).foregroundStyle(W.ink)
                }
                .frame(width: 120, height: 120).padding(.bottom, 12)
                Text(queued ? "In queue" : "Reading your recipe").display(28)
                Text(queued ? "Your other recipes are being read first. This one starts in a moment, you can leave this screen." : "You can leave this screen. It will be in your cookbook when it’s ready.")
                    .font(W.body()).foregroundStyle(W.mute).multilineTextAlignment(.center).frame(maxWidth: 300)
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(stages.enumerated()), id: \.offset) { i, s in
                        HStack(spacing: 12) {
                            ZStack {
                                if i < at {
                                    Circle().fill(W.ink)
                                    Icon("check", size: 12, stroke: 3.2).foregroundStyle(W.white)
                                } else {
                                    Circle().strokeBorder(i == at ? W.cherry : W.ink.opacity(0.18), lineWidth: i == at ? 2 : 1.5)
                                        .scaleEffect(i == at && t % 2 == 0 ? 1.08 : 1)
                                        .animation(.easeInOut(duration: 1.2), value: t)
                                }
                            }
                            .frame(width: 22, height: 22)
                            Text(s).font(W.body(16.5, weight: 600)).foregroundStyle(i <= at ? W.ink : W.faint)
                        }
                    }
                }
                .padding(.top, 18)
            }
            .padding(.top, 30)
            Spacer()
        }
        .padding(.horizontal, W.pad)
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(1))
                t += 1
            }
        }
    }
}

private struct Failed: View {
    let recipe: WRecipe
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @State private var busy = false

    var body: some View {
        VStack(spacing: 0) {
            BackBar()
            VStack(spacing: 10) {
                Text("We couldn’t read this one").display(28).multilineTextAlignment(.center)
                Text(recipe.error ?? "Something went wrong.").font(W.body()).foregroundStyle(W.mute)
                    .multilineTextAlignment(.center).frame(maxWidth: 300).padding(.bottom, 10)
                VStack(spacing: 10) {
                    if let src = recipe.sourceUrl {
                        Button("Try again") {
                            busy = true
                            Task {
                                do { _ = try await WebAPI.importRecipe(src) } catch { toast(error.localizedDescription, "close"); busy = false }
                            }
                        }
                        .buttonStyle(Btn(kind: .cherry, block: true, busy: busy))
                    }
                    Button("Remove") {
                        Task { try? await store.deleteRecipe(recipe.id); router.home() }
                    }
                    .buttonStyle(Btn(kind: .ghost, block: true))
                }
                .frame(width: 300)
            }
            .padding(.top, 40)
            Spacer()
        }
        .padding(.horizontal, W.pad)
    }
}

// MARK: - Pronta

struct RecipeReady: View {
    let recipe: WRecipe
    let household: Int
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @State private var servings: Int
    @State private var optimistic: Bool?
    @State private var cartPulse = false
    @State private var menu = false
    @State private var confirm = false
    @State private var catView: CatView?
    @State private var coverBusy = false
    @State private var pickPhoto = false
    @State private var photoItem: PhotosPickerItem?

    enum CatView: String, Identifiable { case list, new; var id: String { rawValue } }

    init(recipe: WRecipe, household: Int) {
        self.recipe = recipe
        self.household = household
        let base = recipe.servings ?? 2
        _servings = State(initialValue: household > 0 && household != base ? household : base)
    }

    private var base: Int { max(1, recipe.servings ?? 2) }
    private var factor: Double { Double(servings) / Double(base) }
    private var savedInList: Bool { store.list?.recipeIds.contains(recipe.id) == true }
    private var inList: Bool { optimistic ?? savedInList }
    private var video: Bool { (recipe.segments?.count ?? 0) >= 2 }
    private var inCats: [WCategory] { (store.categories ?? []).filter { $0.recipeIds.contains(recipe.id) } }
    private var framesBusy: Bool {
        recipe.stepFramesStatus == "working" && Date().timeIntervalSince1970 * 1000 - (recipe.stepFramesSince ?? 0) < 6 * 60_000
    }
    private var canFrames: Bool {
        "\(recipe.platform ?? "") \(recipe.sourceUrl ?? "")".range(of: "instagram|tiktok", options: [.regularExpression, .caseInsensitive]) != nil
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            ScrollView {
                VStack(spacing: 0) {
                    media
                    bodySection
                        .padding(.horizontal, W.pad)
                        .padding(.top, 24)
                        .padding(.bottom, 120)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(UnevenRoundedRectangle(topLeadingRadius: 26, topTrailingRadius: 26, style: .continuous).fill(W.bg))
                        .padding(.top, -26)
                }
            }
            .ignoresSafeArea(edges: .top)
            .scrollIndicators(.hidden)
            cta
        }
        .overlay(alignment: .top) { topBar }
        .background(W.bg.ignoresSafeArea())
        .onAppear {
            Usage.used("recipe.open")
            let urls = (recipe.stepFrames ?? []).flatMap { $0.frames.compactMap { URL(string: $0.url) } }
            Task { await ImageCache.preload(urls) }
            if recipe.embed == nil, let s = recipe.sourceUrl, s.range(of: "tiktok", options: .caseInsensitive) != nil {
                Task { _ = try? await WebAPI.resolveEmbed(recipe.id) }
            }
        }
        .onChange(of: savedInList) { _, v in if optimistic == v { optimistic = nil } }
        .sheet(item: $catView) { which in catSheet(which).autoSheet() }
        .sheet(isPresented: $menu, onDismiss: { confirm = false }) { menuSheet.autoSheet() }
        .photosPicker(isPresented: $pickPhoto, selection: $photoItem, matching: .images)
        .onChange(of: photoItem) { _, item in if let item { ownPhoto(item) } }
    }

    // MARK: Foto in alto

    private var media: some View {
        GeometryReader { g in
            let w = g.size.width
            ZStack {
                W.paper2
                if let url = recipe.imageUrl { Photo(url: url) } else { Shimmer(radius: 0) }
                if recipe.imageUrl == nil {
                    Button {
                        if recipe.sourceUrl != nil { getCover() } else { pickPhoto = true }
                    } label: {
                        HStack(spacing: 10) {
                            Icon(recipe.sourceUrl != nil ? "refresh" : "camera", size: 17)
                            Text(recipe.sourceUrl != nil ? "Get the cover from the video" : "Add a photo")
                        }
                    }
                    .buttonStyle(Btn(kind: .soft, busy: coverBusy))
                }
                if coverBusy && recipe.imageUrl != nil {
                    Color.white.opacity(0.4)
                    Spinner()
                }
            }
            .frame(width: w, height: w)
            .clipped()
        }
        .frame(height: min(UIScreen.main.bounds.width, UIScreen.main.bounds.height * 0.54))
    }

    private var topBar: some View {
        HStack {
            Button { router.back() } label: { Icon("back") }.buttonStyle(BarBtn(float: true)).accessibilityLabel("Back")
            Spacer()
            HStack(spacing: 4) {
                Button {
                    Haptic.tap()
                    store.setFavorite(recipe.id, !recipe.favorite)
                } label: {
                    Icon("heart", filled: recipe.favorite)
                        .foregroundStyle(recipe.favorite ? W.cherry : W.ink)
                        .overlay { if recipe.favorite { Icon("heart").foregroundStyle(W.cherry) } }
                        .id(recipe.favorite)
                        .transition(.scale(scale: 0.6).animation(.spring(response: 0.25, dampingFraction: 0.45)))
                }
                .buttonStyle(BarBtn(float: true))
                .accessibilityLabel(recipe.favorite ? "Remove from favorites" : "Add to favorites")
                Button { menu = true } label: { Icon("dots") }.buttonStyle(BarBtn(float: true)).accessibilityLabel("More")
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 10)
    }

    // MARK: Testo

    private var bodySection: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let c = recipe.cuisine, !c.isEmpty {
                Text(c).eyebrow(W.cherry).tracking(1.7).padding(.bottom, 8)
            }
            Text(recipe.title)
                .font(W.display(min(40, max(30, UIScreen.main.bounds.width * 0.086)), width: 80, opsz: 72))
                .tracking(-0.035 * 34)
                .foregroundStyle(W.ink)
                .fixedSize(horizontal: false, vertical: true)
            facts.padding(.top, 16)
            credit
            ingredients
            method
        }
    }

    private var facts: some View {
        let items: [(String, String)] = [
            (Kitchen.minutes(recipe.cookMinutes) ?? "—", "Time"),
            ("\(recipe.ingredients.count)", "Ingredients"),
            ("\(video ? recipe.segments!.count : recipe.steps.count)", video ? "Video steps" : "Steps"),
        ]
        return HStack(alignment: .top, spacing: 22) {
            ForEach(Array(items.enumerated()), id: \.offset) { i, f in
                HStack(spacing: 22) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(f.0).font(W.display(26, width: 78, opsz: 48)).tracking(-0.78).foregroundStyle(W.ink).lineLimit(1)
                        Text(f.1).font(W.body(12.5, weight: 600)).foregroundStyle(W.mute)
                    }
                    if i < items.count - 1 { Rectangle().fill(W.line).frame(width: 1) }
                }
                .fixedSize()
            }
        }
    }

    @ViewBuilder private var credit: some View {
        if recipe.creator != nil || recipe.sourceUrl != nil {
            HStack(spacing: 14) {
                if let c = recipe.creator {
                    Link(destination: URL(string: c.profileUrl) ?? URL(string: "https://hellocherry.app")!) {
                        HStack(spacing: 7) {
                            ZStack {
                                W.paper2
                                if let a = c.avatar { Photo(url: a) } else { Text(c.handle.prefix(1).uppercased()).font(W.body(12, weight: 700)).foregroundStyle(W.mute) }
                            }
                            .frame(width: 24, height: 24).clipShape(Circle())
                            .overlay(Circle().strokeBorder(W.hair, lineWidth: 1))
                            Text("@\(c.handle)").foregroundStyle(W.ink)
                        }
                    }
                }
                if let s = recipe.sourceUrl, let u = URL(string: s) {
                    Link(destination: u) {
                        HStack(spacing: 4) { Text("Original video"); Icon("external", size: 12) }.foregroundStyle(W.mute)
                    }
                }
            }
            .font(W.body(13.5, weight: 600))
            .frame(minHeight: 28)
            .padding(.top, 16)
        }
    }

    private var ingredients: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .bottom) {
                Text("Ingredients").font(W.display(30, width: 78, opsz: 72)).tracking(-1.05).foregroundStyle(W.ink)
                Spacer()
                HStack(spacing: 10) {
                    Text("Serves").font(W.body(13.5, weight: 600)).foregroundStyle(W.mute)
                    Counter(value: $servings, range: 1...20)
                }
            }
            .padding(.bottom, 12)
            .overlay(alignment: .bottom) { Rectangle().fill(W.ink).frame(height: 2) }
            .padding(.top, 34).padding(.bottom, 6)

            ForEach(Array(recipe.ingredients.enumerated()), id: \.offset) { i, g in
                HStack(spacing: 12) {
                    Text(g.emoji ?? Kitchen.guessItem(g.name).emoji ?? Kitchen.section(g.storeSection).emoji)
                        .font(.system(size: 19)).frame(width: 30, height: 30)
                    Text(g.name.firstUpper).font(W.body(16.5)).foregroundStyle(W.ink).lineSpacing(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(Kitchen.scale(g.quantity, factor)).font(W.body(15, weight: 700)).foregroundStyle(W.ink)
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: UIScreen.main.bounds.width * 0.44, alignment: .trailing)
                        .contentTransition(.numericText())
                        .animation(.spring(response: 0.3), value: servings)
                }
                .padding(.vertical, 13)
                .overlay(alignment: .bottom) { if i < recipe.ingredients.count - 1 { Rectangle().fill(W.line).frame(height: 1) } }
            }
        }
    }

    private struct Phase: Identifiable { let id: Int; let title: String; let at: Double?; let steps: [Int] }

    private var phases: [Phase] {
        let n = recipe.steps.count
        var seen = Set<Int>()
        var segs: [Phase] = []
        if video {
            for (k, g) in recipe.segments!.enumerated() {
                let steps = g.steps.filter { $0 >= 0 && $0 < n && !seen.contains($0) }
                steps.forEach { seen.insert($0) }
                if !steps.isEmpty { segs.append(Phase(id: k, title: g.title ?? "", at: g.start, steps: steps)) }
            }
        }
        let loose = (0..<n).filter { !seen.contains($0) }
        if segs.isEmpty { return [Phase(id: 0, title: "", at: nil, steps: loose)] }
        if !loose.isEmpty { segs.append(Phase(id: 999, title: "", at: nil, steps: loose)) }
        return segs.sorted { ($0.steps.min() ?? 0) < ($1.steps.min() ?? 0) }
    }

    private var method: some View {
        let thumbs = Dictionary((recipe.stepFrames ?? []).compactMap { f in f.frames.first.map { (f.step, $0.url) } }, uniquingKeysWith: { a, _ in a })
        let ph = phases
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .bottom) {
                Text("Method").font(W.display(30, width: 78, opsz: 72)).tracking(-1.05).foregroundStyle(W.ink)
                Spacer()
                Text("\(recipe.steps.count) steps\(video ? " · each one on video" : "")").font(W.body(13.5, weight: 600)).foregroundStyle(W.mute).padding(.bottom, 2)
            }
            .padding(.bottom, 12)
            .overlay(alignment: .bottom) { Rectangle().fill(W.ink).frame(height: 2) }
            .padding(.top, 34).padding(.bottom, 6)

            ForEach(Array(ph.enumerated()), id: \.element.id) { k, p in
                VStack(alignment: .leading, spacing: 0) {
                    if !p.title.isEmpty {
                        HStack(alignment: .firstTextBaseline) {
                            Text(p.title).font(W.serif(25)).foregroundStyle(W.cherry)
                            Spacer()
                            if let at = p.at {
                                Text(Kitchen.fmtTime(at)).font(W.body(12.5, weight: 700)).monospacedDigit().foregroundStyle(W.mute)
                                    .padding(.horizontal, 8).padding(.vertical, 3)
                                    .background(Capsule().fill(W.ink.opacity(0.055)))
                            }
                        }
                        .padding(.bottom, 10)
                    }
                    ForEach(p.steps, id: \.self) { i in
                        HStack(alignment: .top, spacing: 12) {
                            Text("\(i + 1)").font(W.display(24, width: 78, opsz: 48)).tracking(-0.96).monospacedDigit()
                                .foregroundStyle(W.ink).frame(width: 30, alignment: .leading).padding(.top, 1)
                            Text(recipe.steps[i]).font(W.body(16.5)).lineSpacing(4).foregroundStyle(W.ink)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .fixedSize(horizontal: false, vertical: true)
                            if let t = thumbs[i] {
                                Photo(url: t).frame(width: 52, height: 68).background(W.paper2)
                                    .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous)).padding(.top, 2)
                            }
                        }
                        .padding(.top, 10).padding(.bottom, 14)
                    }
                }
                .padding(.top, 20).padding(.bottom, 4)
                .overlay(alignment: .bottom) { if k < ph.count - 1 { Rectangle().fill(W.line).frame(height: 1) } }
            }
        }
    }

    // MARK: In basso: spesa + cucina

    private var cta: some View {
        HStack(spacing: 10) {
            Button(action: toggleList) {
                VStack(spacing: 2) {
                    Icon(inList ? "check" : "cart", size: 21, stroke: inList ? 2.8 : 2.2)
                        .id(inList)
                        .transition(.scale(scale: 0.5).combined(with: .opacity))
                    Text(inList ? "On list" : "Groceries").font(W.body(11, weight: 600))
                }
                .foregroundStyle(inList ? W.white : W.ink)
                .frame(width: 74, height: 58)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(inList ? W.ink : W.surface))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(inList ? .clear : W.hair, lineWidth: 1))
                .shadow(color: W.ink.opacity(inList ? 0 : 0.08), radius: 7, y: 4)
                .scaleEffect(cartPulse ? 1.12 : 1)
                .animation(W.quick, value: inList)
            }
            .buttonStyle(Press(scale: 0.94))
            .accessibilityLabel(inList ? "Remove from groceries" : "Add ingredients to groceries")

            Button { router.go(.cook(recipe.id)); CookScreen.pendingServings[recipe.id] = servings } label: {
                HStack(spacing: 10) { Icon("play", size: 16, filled: true); Text("Start cooking") }
            }
            .buttonStyle(Btn(kind: .cherry, block: true))
        }
        .padding(.horizontal, W.pad)
        .padding(.top, 18)
        .padding(.bottom, 14)
        .background(LinearGradient(stops: [.init(color: W.bg.opacity(0), location: 0), .init(color: W.bg, location: 0.34)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
    }

    private func toggleList() {
        Haptic.tap()
        let adding = !(inList && store.list != nil)
        withAnimation(W.quick) { optimistic = adding }
        if adding {
            withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.23)) { cartPulse = true }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.23) { withAnimation(.timingCurve(0.22, 1, 0.36, 1, duration: 0.23)) { cartPulse = false } }
        }
        let f = factor
        let r = recipe
        Task {
            do {
                if !adding {
                    try await store.editList { Kitchen.remove($0, recipe: r.id) }
                    toast("Removed from groceries", "cart")
                } else {
                    var scaled = r
                    scaled.ingredients = r.ingredients.map { var g = $0; g.quantity = Kitchen.scale(g.quantity, f); return g }
                    try await store.editList { Kitchen.merge($0, [scaled]) }
                    Usage.used("list.add")
                    toast("\(r.ingredients.count) items added to groceries", "cart")
                }
            } catch {
                optimistic = nil
                toast(error.localizedDescription.isEmpty ? "Could not update groceries. Try again." : error.localizedDescription, "close")
            }
        }
    }

    // MARK: Menu e categorie

    private var menuSheet: some View {
        VStack(spacing: 8) {
            if !confirm {
                MenuRow(icon: "flag", title: inCats.isEmpty ? "Add to a category" : "In \(inCats.map(\.name).joined(separator: ", "))") {
                    menu = false
                    after { catView = .list }
                }
                MenuRow(icon: "pencil", title: "Edit recipe") { menu = false; router.go(.editor(recipe.id)) }
                MenuRow(icon: "camera", title: "Use my own photo") { menu = false; after { pickPhoto = true } }
                if recipe.sourceUrl != nil {
                    MenuRow(icon: "refresh", title: coverBusy ? "Getting the cover…" : "Get the cover again", busy: coverBusy) { getCover() }
                }
                if canFrames {
                    MenuRow(icon: "image", title: framesBusy ? "Picking step photos…" : recipe.hasFrames ? "Pick step photos again" : "Get step photos from the video", busy: framesBusy) { getFrames() }
                }
                MenuRow(icon: "trash", title: "Delete recipe", danger: true) { withAnimation { confirm = true } }
            } else {
                Text("Delete “\(recipe.title)”? This can’t be undone.").font(W.body(17)).foregroundStyle(W.ink)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4).padding(.bottom, 10)
                Button("Delete") {
                    let r = recipe
                    let wasIn = inList
                    Task {
                        if wasIn { try? await store.editList { Kitchen.remove($0, recipe: r.id) } }
                        try? await store.deleteRecipe(r.id)
                        menu = false
                        toast("Recipe deleted", "trash")
                        router.home()
                    }
                }
                .buttonStyle(Btn(kind: .danger, block: true))
                Button("Keep it") { withAnimation { confirm = false } }.buttonStyle(Btn(kind: .ghost, block: true))
            }
        }
        .padding(.top, 6)
    }

    @ViewBuilder private func catSheet(_ which: CatView) -> some View {
        switch which {
        case .new:
            CategoryForm(initial: nil) { name, emoji in
                let id = try await store.saveCategory(name: name, emoji: emoji)
                Usage.used("folder.use")
                store.setInCategory(id, recipeId: recipe.id, on: true)
                catView = nil
                after { catView = .list }
                toast("Added to \(name)", "check")
            }
        case .list:
            CategoryChooser(recipeId: recipe.id) { catView = nil; after { catView = .new } }
        }
    }

    private func after(_ f: @escaping () -> Void) { DispatchQueue.main.asyncAfter(deadline: .now() + 0.45, execute: f) }

    private func getCover() {
        coverBusy = true
        Task {
            do { _ = try await WebAPI.refreshCover(recipe.id); toast("New cover from the video", "check"); menu = false }
            catch { toast(error.localizedDescription, "close") }
            coverBusy = false
        }
    }

    private func getFrames() {
        menu = false
        Task {
            do { try await WebAPI.regenerateFrames(recipe.id); toast("Picking step photos from the video. About a minute.", "check") }
            catch { toast(error.localizedDescription, "close") }
        }
    }

    private func ownPhoto(_ item: PhotosPickerItem) {
        guard let uid = store.uid else { return }
        coverBusy = true
        Task {
            defer { coverBusy = false; photoItem = nil }
            guard let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) else {
                toast("Could not read that photo", "close"); return
            }
            do {
                let url = try await Upload.photo(img, uid: uid)
                try await store.saveRecipe(recipe.id, ["imageUrl": url], isNew: false)
                toast("Photo updated", "check")
            } catch { toast(error.localizedDescription, "close") }
        }
    }
}

/// `.menu__row`
struct MenuRow: View {
    let icon: String
    let title: String
    var busy = false
    var danger = false
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 14) {
                Icon(icon, size: 19).foregroundStyle(danger ? W.cherry : W.mute)
                Text(title).font(W.body(16, weight: 600)).foregroundStyle(danger ? W.cherry : W.ink).lineLimit(1)
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16).frame(height: 56)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.surface))
            .opacity(busy ? 0.6 : 1)
        }
        .buttonStyle(Press(scale: 0.98))
        .disabled(busy)
    }
}

/// `.stepper`: − numero +, il numero scorre quando cambia.
struct Counter: View {
    @Binding var value: Int
    var range: ClosedRange<Int>
    var outlined = true
    var body: some View {
        HStack(spacing: 2) {
            btn("minus", value > range.lowerBound) { value -= 1 }.accessibilityLabel("Fewer")
            Text("\(value)").font(W.body(16.5, weight: 700)).monospacedDigit().foregroundStyle(W.ink)
                .frame(minWidth: 26)
                .contentTransition(.numericText(value: Double(value)))
                .animation(.spring(response: 0.3, dampingFraction: 0.8), value: value)
            btn("plus", value < range.upperBound) { value += 1 }.accessibilityLabel("More")
        }
        .padding(.horizontal, 4)
        .frame(height: 36)
        .overlay(Capsule().strokeBorder(outlined ? W.ink : .clear, lineWidth: 1.5))
    }
    private func btn(_ icon: String, _ on: Bool, _ f: @escaping () -> Void) -> some View {
        Button { Haptic.tap(); f() } label: { Icon(icon, size: 16, stroke: 2.6).foregroundStyle(W.ink).frame(width: 28, height: 28).contentShape(Circle()) }
            .buttonStyle(Press(scale: 0.88))
            .disabled(!on).opacity(on ? 1 : 0.3)
    }
}
