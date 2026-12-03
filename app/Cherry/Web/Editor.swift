import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

// Scrivere una ricetta a mano (o correggerne una importata): web/src/app/screens/RecipeEditor.tsx
// e components/SyncEditor.tsx. Foto, ingredienti, passi e, se vuoi, un video (tuo o da
// TikTok/Instagram) con i passi sincronizzati per il cook mode.

private struct EIng: Identifiable, Equatable { let id = UUID(); var name = ""; var quantity = ""; var emoji: String?; var storeSection: String? }
struct EStep: Identifiable, Equatable { let id = UUID(); var text = ""; var start: Double?; var end: Double?; var title: String? }

struct RecipeEditor: View {
    let id: String?
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter

    @State private var loaded = false
    @State private var title = ""
    @State private var imageUrl: String?
    @State private var servings = 2
    @State private var minutes = ""
    @State private var cuisine = ""
    @State private var ings: [EIng] = [EIng(), EIng(), EIng()]
    @State private var steps: [EStep] = [EStep(), EStep()]
    @State private var embed: WEmbed?
    @State private var sourceUrl: String?
    @State private var dirty = false
    @State private var videoDirty = false
    @State private var timingDirty = false
    @State private var saving = false
    @State private var photoBusy = false
    @State private var videoPct: Double?
    @State private var link = ""
    @State private var linkBusy = false
    @State private var syncing = false
    @State private var leaving = false
    @State private var photoItem: PhotosPickerItem?
    @State private var videoItem: PhotosPickerItem?
    @FocusState private var focus: UUID?

    private var isNew: Bool { id == nil }
    private var existing: WRecipe? { id.flatMap { store.recipe($0) } }
    private var filledSteps: Int { steps.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }.count }
    private var timedCount: Int { steps.filter { !$0.text.trimmingCharacters(in: .whitespaces).isEmpty && ($0.end ?? 0) > ($0.start ?? .infinity) }.count }
    private var canSave: Bool {
        !title.trimmingCharacters(in: .whitespaces).isEmpty && (filledSteps > 0 || ings.contains { !$0.name.trimmingCharacters(in: .whitespaces).isEmpty })
            && !photoBusy && videoPct == nil
    }

    var body: some View {
        VStack(spacing: 0) {
            bar
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    photo
                    TextField("", text: $title, prompt: Text("Recipe name").foregroundStyle(W.faint), axis: .vertical)
                        .font(W.display(32, width: 80, opsz: 72)).tracking(-1.1).foregroundStyle(W.ink)
                        .onChange(of: title) { _, v in if v.contains("\n") { title = v.replacingOccurrences(of: "\n", with: " ") }; touch() }
                        .padding(.top, 18).padding(.bottom, 6)
                    facts
                    label("Ingredients")
                    ingredientList
                    addButton("Add ingredient") { let n = EIng(); ings.append(n); touch(); focus = n.id }
                    label("Steps")
                    stepList
                    addButton("Add step") { let n = EStep(); steps.append(n); timingDirty = true; touch(); focus = n.id }
                    label("Cook-along video", note: "optional")
                    videoCard
                }
                .padding(.horizontal, W.pad).padding(.bottom, 60)
            }
            .scrollDismissesKeyboard(.interactively)
        }
        .background(W.bg.ignoresSafeArea())
        .onAppear(perform: load)
        .onChange(of: store.recipes) { _, _ in load() }
        .onChange(of: photoItem) { _, i in if let i { pickPhoto(i) } }
        .onChange(of: videoItem) { _, i in if let i { pickVideo(i) } }
        .sheet(isPresented: $leaving) {
            VStack(spacing: 8) {
                Text("Leave without saving? Your changes will be lost.").font(W.body(17)).foregroundStyle(W.ink)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 4).padding(.bottom, 10)
                Button("Discard changes") { leaving = false; router.back() }.buttonStyle(Btn(kind: .danger, block: true))
                Button("Keep editing") { leaving = false }.buttonStyle(Btn(kind: .ghost, block: true))
            }
            .autoSheet()
        }
        .fullScreenCover(isPresented: $syncing) {
            if let embed {
                SyncEditor(embed: embed, recipeId: id, steps: steps.filter { !$0.text.trimmingCharacters(in: .whitespaces).isEmpty }) { timed in
                    for t in timed { if let i = steps.firstIndex(where: { $0.id == t.id }) { steps[i].start = t.start; steps[i].end = t.end } }
                    timingDirty = true; touch(); syncing = false
                } onCancel: { syncing = false }
            }
        }
    }

    private func touch() { if loaded || isNew { dirty = true } }

    private var bar: some View {
        HStack(spacing: 12) {
            Button { dirty ? (leaving = true) : router.back() } label: { Icon("close") }.buttonStyle(BarBtn()).accessibilityLabel("Close")
            Text(isNew ? "New recipe" : "Edit recipe").font(W.body(18, weight: 700)).tracking(-0.18).foregroundStyle(W.ink).frame(maxWidth: .infinity)
            Button("Save", action: save).buttonStyle(Btn(kind: .cherry, height: 40, font: 15, busy: saving))
                .disabled(!canSave).opacity(canSave ? 1 : 0.35)
        }
        .padding(.horizontal, W.pad).frame(minHeight: 60).padding(.top, 4).padding(.bottom, 8)
        .background(W.bg)
    }

    private var photo: some View {
        PhotosPicker(selection: $photoItem, matching: .images) {
            ZStack {
                W.surface
                if let imageUrl { Photo(url: imageUrl) }
                HStack(spacing: 8) {
                    if photoBusy { Spinner(size: 16) } else { Icon("camera", size: 20) }
                    Text(photoBusy ? "Uploading" : imageUrl == nil ? "Add a photo" : "Change photo").font(W.body(15, weight: 600))
                }
                .foregroundStyle(W.ink)
                .padding(.horizontal, 16).frame(height: 42)
                .background(Capsule().fill(Color.white.opacity(imageUrl == nil ? 1 : 0.92)))
                .shadow(color: W.ink.opacity(0.12), radius: 7, y: 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: imageUrl == nil ? .center : .bottomTrailing)
                .padding(imageUrl == nil ? 0 : 12)
            }
            .aspectRatio(4 / 3, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 22, style: .continuous).strokeBorder(W.hair, lineWidth: 1.5))
        }
        .buttonStyle(Press(scale: 0.98))
        .accessibilityLabel(imageUrl == nil ? "Add a photo" : "Change photo")
    }

    private var facts: some View {
        HStack(spacing: 8) {
            fact("Servings") { Counter(value: Binding(get: { servings }, set: { servings = $0; touch() }), range: 1...20, outlined: false).frame(height: 32) }
                .fixedSize()
            fact("Minutes") {
                TextField("", text: $minutes, prompt: Text("30").foregroundStyle(W.faint)).keyboardType(.numberPad)
                    .onChange(of: minutes) { _, v in let d = String(v.filter(\.isNumber).prefix(4)); if d != v { minutes = d }; touch() }
            }
            .frame(width: 74)
            fact("Cuisine") {
                TextField("", text: $cuisine, prompt: Text("Italian").foregroundStyle(W.faint))
                    .onChange(of: cuisine) { _, v in if v.count > 30 { cuisine = String(v.prefix(30)) }; touch() }
            }
        }
        .padding(.top, 10).padding(.bottom, 26)
    }

    private func fact<C: View>(_ t: String, @ViewBuilder _ c: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(t).font(W.body(12, weight: 600)).foregroundStyle(W.mute)
            c().font(W.body(16, weight: 600)).foregroundStyle(W.ink).frame(height: 32)
        }
        .padding(.horizontal, 12).padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.surface))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(W.hair, lineWidth: 1))
    }

    private func label(_ t: String, note: String? = nil) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(t).eyebrow()
            if let note { Text(note).font(W.body(12)).foregroundStyle(W.faint) }
        }
        .padding(.horizontal, 4).padding(.top, 4).padding(.bottom, 8)
    }

    private func addButton(_ t: String, _ f: @escaping () -> Void) -> some View {
        Button(action: f) { HStack(spacing: 8) { Icon("plus", size: 16, stroke: 2.6); Text(t).font(W.body(16, weight: 600)) }.foregroundStyle(W.cherry) }
            .frame(height: 44).padding(.horizontal, 6).padding(.top, 8).padding(.bottom, 26)
    }

    private var ingredientList: some View {
        VStack(spacing: 0) {
            ForEach(Array($ings.enumerated()), id: \.element.id) { n, $g in
                HStack(spacing: 10) {
                    Text(g.emoji ?? Kitchen.guessItem(g.name).emoji ?? "•").font(.system(size: 18)).frame(width: 24)
                    TextField("", text: $g.name, prompt: Text(n == 0 ? "e.g. Feta cheese" : "Ingredient").foregroundStyle(W.faint))
                        .font(W.body(16)).foregroundStyle(W.ink).focused($focus, equals: g.id)
                        .onChange(of: g.name) { _, _ in g.emoji = nil; g.storeSection = nil; touch() }
                    TextField("", text: $g.quantity, prompt: Text(n == 0 ? "200 g" : "Amount").foregroundStyle(W.faint))
                        .font(W.body(16)).foregroundStyle(W.mute).multilineTextAlignment(.trailing).frame(width: 92)
                        .onChange(of: g.quantity) { _, _ in touch() }
                        .onSubmit { let next = EIng(); ings.insert(next, at: n + 1); focus = next.id }
                    rowX { ings.count > 1 ? ings.removeAll { $0.id == g.id } : (ings = [EIng()]); touch() }
                }
                .padding(.leading, 14).padding(.trailing, 6).frame(minHeight: 54)
                .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.hair).frame(height: 1) } }
            }
        }
        .card()
        .animation(W.quick, value: ings.map(\.id))
    }

    private var stepList: some View {
        VStack(spacing: 0) {
            ForEach(Array($steps.enumerated()), id: \.element.id) { n, $s in
                HStack(alignment: .top, spacing: 12) {
                    Text("\(n + 1)").font(W.body(12.5, weight: 700)).foregroundStyle(W.white)
                        .frame(width: 26, height: 26).background(Circle().fill(W.ink)).padding(.top, 2)
                    TextField("", text: $s.text, prompt: Text(n == 0 ? "Preheat the oven to 200°C…" : "What happens next?").foregroundStyle(W.faint), axis: .vertical)
                        .font(W.body(16)).lineSpacing(4).foregroundStyle(W.ink).lineLimit(2...)
                        .focused($focus, equals: s.id)
                        .onChange(of: s.text) { _, _ in touch() }
                    rowX { steps.count > 1 ? steps.removeAll { $0.id == s.id } : (steps = [EStep()]); timingDirty = true; touch() }
                }
                .padding(.leading, 14).padding(.trailing, 6).padding(.top, 12).padding(.bottom, 10)
                .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.hair).frame(height: 1) } }
            }
        }
        .card()
        .animation(W.quick, value: steps.map(\.id))
    }

    private func rowX(_ f: @escaping () -> Void) -> some View {
        Button(action: f) { Icon("close", size: 15).foregroundStyle(W.faint).frame(width: 32, height: 32).contentShape(Circle()) }
            .buttonStyle(Press(scale: 0.88)).accessibilityLabel("Remove")
    }

    @ViewBuilder private var videoCard: some View {
        VStack(spacing: 12) {
            if let embed {
                HStack(spacing: 12) {
                    Icon({ if case .file = embed { return "play" }; return "link" }(), size: 18).foregroundStyle(W.white)
                        .frame(width: 40, height: 40).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.ink))
                    VStack(alignment: .leading, spacing: 1) {
                        Text({ switch embed { case .file: "Your video"; case .tiktok: "TikTok video"; case .instagram: "Instagram reel" } }()).font(W.body(16.5, weight: 700))
                        Text(timedCount > 0 ? "\(timedCount) of \(filledSteps) steps synced" : "Steps not synced yet").font(W.body(13)).foregroundStyle(W.mute)
                    }
                    Spacer()
                    Button("Remove") {
                        self.embed = nil; sourceUrl = nil; videoDirty = true; timingDirty = true; touch()
                        for i in steps.indices { steps[i].start = nil; steps[i].end = nil }
                    }
                    .font(W.body(14, weight: 600)).foregroundStyle(W.cherry)
                }
                Button { syncing = true } label: { HStack(spacing: 10) { Icon("refresh", size: 18); Text(timedCount > 0 ? "Edit the sync" : "Sync steps to the video") } }
                    .buttonStyle(Btn(kind: .cherry, block: true)).disabled(filledSteps == 0).opacity(filledSteps == 0 ? 0.38 : 1)
                if filledSteps == 0 { Text("Write your steps first, then sync them.").font(W.body(12.5)).foregroundStyle(W.faint) }
            } else {
                Text("Add a video and sync each step to its moment: in cook mode every step loops its own part of the video.")
                    .font(W.body(14.5)).foregroundStyle(W.mute).lineSpacing(3).frame(maxWidth: .infinity, alignment: .leading)
                HStack(spacing: 10) {
                    Icon("link", size: 17).foregroundStyle(W.faint)
                    TextField("", text: $link, prompt: Text("Paste a TikTok or Instagram link").foregroundStyle(W.faint))
                        .font(W.body(16)).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .onSubmit(useLink)
                    if !link.trimmingCharacters(in: .whitespaces).isEmpty {
                        Button(action: useLink) {
                            ZStack { if linkBusy { Spinner(size: 14, color: W.white) } else { Icon("check", size: 16, stroke: 2.8) } }
                                .foregroundStyle(W.white).frame(width: 40, height: 40).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.ink))
                        }
                        .buttonStyle(Press(scale: 0.9))
                    }
                }
                .padding(.leading, 16).padding(.trailing, 6).frame(height: 52)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.bg))
                HStack(spacing: 10) {
                    Rectangle().fill(W.hair).frame(height: 1)
                    Text("or").font(W.body(13)).foregroundStyle(W.faint)
                    Rectangle().fill(W.hair).frame(height: 1)
                }
                PhotosPicker(selection: $videoItem, matching: .videos) {
                    HStack(spacing: 10) {
                        if let p = videoPct { Spinner(size: 16); Text("Uploading \(Int(p * 100))%") } else { Icon("upload", size: 18); Text("Upload your own video") }
                    }
                }
                .buttonStyle(Btn(kind: .soft, block: true))
                .disabled(videoPct != nil)
                if let p = videoPct {
                    GeometryReader { g in
                        ZStack(alignment: .leading) { Capsule().fill(W.ink.opacity(0.08)); Capsule().fill(W.cherry).frame(width: g.size.width * p) }
                    }
                    .frame(height: 6)
                }
                Text("Up to \(Upload.maxVideoMB) MB. Only you can see it.").font(W.body(12.5)).foregroundStyle(W.faint)
            }
        }
        .padding(16)
        .card(20)
    }

    // MARK: Logica

    private func load() {
        guard !isNew, !loaded, let r = existing else { return }
        title = r.title
        imageUrl = r.imageUrl
        servings = r.servings ?? 2
        minutes = (r.cookMinutes ?? 0) > 0 ? "\(r.cookMinutes!)" : ""
        cuisine = r.cuisine ?? ""
        ings = r.ingredients.isEmpty ? [EIng()] : r.ingredients.map { EIng(name: $0.name, quantity: $0.quantity ?? "", emoji: $0.emoji, storeSection: $0.storeSection) }
        var timed: [Int: (Double, Double, String?, Bool)] = [:]
        for s in r.segments ?? [] { for (n, i) in s.steps.enumerated() { timed[i] = (s.start, s.end, s.title, n == 0) } }
        steps = r.steps.isEmpty ? [EStep()] : r.steps.enumerated().map { i, t in
            let x = timed[i]
            return EStep(text: t, start: x?.0, end: x?.1, title: (x?.3 ?? false) ? x?.2 : nil)
        }
        embed = r.embed
        sourceUrl = r.sourceUrl
        DispatchQueue.main.async { loaded = true; dirty = false }
    }

    private func pickPhoto(_ item: PhotosPickerItem) {
        guard let uid = store.uid else { return }
        photoBusy = true
        Task {
            defer { photoBusy = false; photoItem = nil }
            guard let data = try? await item.loadTransferable(type: Data.self), let img = UIImage(data: data) else { toast("Could not read that photo", "close"); return }
            do { imageUrl = try await Upload.photo(img, uid: uid); touch() } catch { toast(error.localizedDescription, "close") }
        }
    }

    private func pickVideo(_ item: PhotosPickerItem) {
        guard let uid = store.uid else { return }
        videoPct = 0
        Task {
            defer { videoPct = nil; videoItem = nil }
            guard let movie = try? await item.loadTransferable(type: MovieFile.self) else { toast("Could not read that video", "close"); return }
            do {
                let url = try await Upload.video(movie.url, uid: uid) { p in Task { @MainActor in videoPct = p } }
                embed = .file(url); sourceUrl = nil; videoDirty = true; touch()
                toast("Video ready. Now sync your steps.", "check")
            } catch { toast(error.localizedDescription, "close") }
        }
    }

    private func useLink() {
        let url = link.trimmingCharacters(in: .whitespaces)
        guard !url.isEmpty else { return }
        linkBusy = true
        Task {
            do {
                var found = WEmbed.from(url: url)
                if found == nil { found = try await WebAPI.embedFor(url) }
                guard let found else { throw ApiError(status: 0, code: "link", message: "Paste a TikTok or Instagram video link.") }
                embed = found; sourceUrl = url; videoDirty = true; link = ""; touch()
            } catch { toast(error.localizedDescription, "close") }
            linkBusy = false
        }
    }

    /// Tempi per passo → spezzoni: passi di fila con gli stessi tempi stanno nello stesso spezzone.
    private func segments(_ steps: [EStep], _ ings: [WIngredient]) -> [[String: Any]]? {
        var segs: [(start: Double, end: Double, title: String, steps: [Int])] = []
        for (i, s) in steps.enumerated() {
            guard let a = s.start, let b = s.end, b > a else { continue }
            if let last = segs.last, last.start == a, last.end == b, last.steps.last == i - 1 { segs[segs.count - 1].steps.append(i); continue }
            segs.append((a, b, s.title ?? "", [i]))
        }
        guard segs.count >= 2 else { return nil }
        return segs.map { seg in
            let text = seg.steps.map { steps[$0].text.lowercased() }.joined(separator: " ")
            let ingIdx = ings.enumerated().filter { _, g in
                g.name.lowercased().components(separatedBy: CharacterSet(charactersIn: " ,()")).filter { $0.count > 2 }
                    .contains { w in text.contains(w.hasSuffix("s") ? String(w.dropLast()) : w) }
            }.map(\.offset)
            return ["start": seg.start, "end": seg.end, "title": seg.title, "steps": seg.steps, "ingredients": ingIdx]
        }
    }

    private func save() {
        guard canSave, !saving else { return }
        saving = true
        let rid = id ?? WebStore.newRecipeId()
        let cleanIngs = ings.filter { !$0.name.trimmingCharacters(in: .whitespaces).isEmpty }.map { g -> WIngredient in
            let guess = Kitchen.guessItem(g.name)
            return WIngredient(name: g.name.trimmingCharacters(in: .whitespaces), quantity: g.quantity.trimmingCharacters(in: .whitespaces),
                               storeSection: g.storeSection ?? guess.section, emoji: g.emoji ?? guess.emoji ?? Kitchen.section(guess.section).emoji)
        }
        let cleanSteps = steps.filter { !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            .map { var s = $0; s.text = s.text.trimmingCharacters(in: .whitespacesAndNewlines); return s }
        let structural = isNew || timingDirty || videoDirty || cleanSteps.count != (existing?.steps.count ?? 0) || cleanIngs.count != (existing?.ingredients.count ?? 0)
        var data: [String: Any] = [
            "title": title.trimmingCharacters(in: .whitespaces),
            "imageUrl": imageUrl ?? NSNull(),
            "servings": servings,
            "cookMinutes": Int(minutes) ?? 0,
            "cuisine": cuisine.trimmingCharacters(in: .whitespaces).isEmpty ? NSNull() : cuisine.trimmingCharacters(in: .whitespaces),
            "ingredients": cleanIngs.map(\.dict),
            "steps": cleanSteps.map(\.text),
        ]
        if structural { data["segments"] = embed != nil ? (segments(cleanSteps, cleanIngs) ?? NSNull()) as Any : NSNull() }
        if isNew || videoDirty {
            switch embed {
            case .tiktok(let p): data["embed"] = ["type": "tiktok", "postId": p]; data["platform"] = "tiktok"
            case .instagram(let c): data["embed"] = ["type": "instagram", "shortcode": c]; data["platform"] = "instagram"
            case .file(let u): data["embed"] = ["type": "file", "url": u]; data["platform"] = "own"
            case .none: data["embed"] = NSNull(); data["platform"] = NSNull()
            }
            data["sourceUrl"] = sourceUrl ?? NSNull()
        }
        Task {
            do {
                try await store.saveRecipe(rid, data, isNew: isNew)
                Usage.used(isNew ? "recipe.create" : "recipe.edit")
                toast(isNew ? "Recipe saved" : "Changes saved", "check")
                dirty = false
                if isNew { router.path.removeLast(); router.go(.recipe(rid)) } else { router.back() }
            } catch {
                toast(error.localizedDescription, "close")
                saving = false
            }
        }
    }
}

/// Il video scelto dalla libreria, copiato in un file temporaneo per caricarlo.
struct MovieFile: Transferable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { SentTransferredFile($0.url) } importing: { received in
            let dest = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).\(received.file.pathExtension.isEmpty ? "mov" : received.file.pathExtension)")
            try FileManager.default.copyItem(at: received.file, to: dest)
            return MovieFile(url: dest)
        }
    }
}

// MARK: - Sincronizzare i passi col video

struct SyncEditor: View {
    let embed: WEmbed
    let recipeId: String?
    let steps: [EStep]
    var onDone: ([EStep]) -> Void
    var onCancel: () -> Void

    @StateObject private var player = PlayerControl()
    @State private var times: [UUID: (start: Double?, end: Double?)] = [:]
    @State private var sel = 0
    @State private var now: Double = 0
    @State private var paused = false
    @State private var muted = true
    @State private var looping = false

    private func fmt(_ t: Double?) -> String {
        guard let t, !t.isNaN else { return "–:––" }
        let m = Int(t / 60), s = t - Double(m * 60)
        return "\(m):\(s < 10 ? "0" : "")\(String(format: "%.1f", s))"
    }
    private func ok(_ id: UUID) -> Bool { if let a = times[id]?.start, let b = times[id]?.end { return b > a }; return false }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button(action: onCancel) { Icon("close") }.buttonStyle(BarBtn(dark: true)).accessibilityLabel("Cancel")
                VStack(spacing: 0) {
                    Text("Sync steps").font(W.body(16.5, weight: 700))
                    Text("\(steps.filter { ok($0.id) }.count) of \(steps.count) synced").font(W.body(12.5)).opacity(0.55)
                }
                .frame(maxWidth: .infinity)
                Button("Done") { onDone(steps.map { var s = $0; s.start = times[s.id]?.start; s.end = times[s.id]?.end; return s }) }
                    .buttonStyle(Btn(kind: .cherry, height: 40, font: 15))
            }
            .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 10)

            ZStack(alignment: .topLeading) {
                Color.black
                CookVideo(embed: embed, recipeId: recipeId ?? "", control: player, onControl: { _ in },
                          onReady: { player.mute(true); player.play() }, onTime: { t, _ in onTime(t) },
                          onEnded: { paused = true }, onFail: {}, onUnavailable: {})
                Text(fmt(now)).font(W.body(13, weight: 700)).monospacedDigit().foregroundStyle(.white)
                    .padding(.horizontal, 10).frame(height: 28).background(Capsule().fill(Color.black.opacity(0.55))).padding(12)
            }
            .frame(height: min(UIScreen.main.bounds.height * 0.36, 440))
            .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
            .padding(.horizontal, 16)

            HStack(spacing: 12) {
                transport("−2s") { seek(now - 2) }
                Button { paused ? play() : pause() } label: { Icon(paused ? "play" : "pause", filled: paused).foregroundStyle(W.ink).frame(width: 52, height: 52).background(Circle().fill(W.paper)) }
                    .buttonStyle(Press(scale: 0.9))
                transport("+2s") { seek(now + 2) }
                Button { muted.toggle(); player.mute(muted) } label: { Icon(muted ? "mute" : "sound") }.buttonStyle(BarBtn(dark: true))
            }
            .padding(.top, 12).padding(.bottom, 4)

            (Text("Play the video. When ") + Text("step \(sel + 1)").bold() + Text(" begins tap ") + Text("Start").bold() + Text(", when it’s done tap ") + Text("End").bold() + Text(": the next step starts there."))
                .font(W.body(13.5)).opacity(0.7).multilineTextAlignment(.center).padding(.horizontal, 22).padding(.top, 6).padding(.bottom, 8)

            ScrollViewReader { proxy in
                ScrollView {
                    VStack(spacing: 8) {
                        ForEach(Array(steps.enumerated()), id: \.element.id) { i, s in stepRow(i, s).id(i) }
                    }
                    .padding(.horizontal, 16).padding(.top, 4).padding(.bottom, 20)
                }
                .onChange(of: sel) { _, v in withAnimation { proxy.scrollTo(v, anchor: .center) } }
            }
        }
        .foregroundStyle(W.paper)
        .background(W.ink.ignoresSafeArea())
        .onAppear {
            for s in steps { times[s.id] = (s.start, s.end) }
            sel = max(0, steps.firstIndex { $0.start == nil || $0.end == nil } ?? 0)
        }
    }

    private func transport(_ t: String, _ f: @escaping () -> Void) -> some View {
        Button(action: f) { Text(t).font(W.body(12, weight: 700)) }.buttonStyle(BarBtn(dark: true))
    }

    private func stepRow(_ i: Int, _ s: EStep) -> some View {
        let on = i == sel, done = ok(s.id), tm = times[s.id]
        return VStack(spacing: 0) {
            Button { select(i) } label: {
                HStack(spacing: 12) {
                    ZStack {
                        Circle().fill(done ? W.cherry : W.paper.opacity(0.14))
                        if done { Icon("check", size: 13, stroke: 3) } else { Text("\(i + 1)").font(W.body(12.5, weight: 700)) }
                    }
                    .frame(width: 26, height: 26)
                    Text(s.text).font(W.body(14.5)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
                    Text(done ? "\(fmt(tm?.start)) → \(fmt(tm?.end))" : tm?.start != nil ? "\(fmt(tm?.start)) → …" : "Not synced")
                        .font(W.body(12)).monospacedDigit().opacity(0.6)
                }
                .foregroundStyle(W.paper).padding(.horizontal, 14).padding(.vertical, 12).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            if on {
                HStack(spacing: 8) {
                    mark("Start", tm?.start.map(fmt) ?? "Tap at the start", end: false, action: markStart)
                    mark("End", tm?.end.map(fmt) ?? "Tap at the end", end: true, action: markEnd).disabled(now <= (tm?.start ?? 0)).opacity(now <= (tm?.start ?? 0) ? 0.4 : 1)
                }
                .padding(.horizontal, 14)
                HStack {
                    Button {
                        guard let a = tm?.start, tm?.end != nil else { return }
                        looping = true; seek(a); play()
                    } label: { HStack(spacing: 6) { Icon("refresh", size: 14, stroke: 2.6); Text(looping ? "Looping this step" : "Loop this step") } }
                        .disabled(!(tm?.start != nil && tm?.end != nil))
                    Spacer()
                    if tm?.start != nil || tm?.end != nil {
                        Button("Clear") { times[s.id] = (nil, nil); looping = false }.foregroundStyle(W.cherry)
                    }
                }
                .font(W.body(14, weight: 600)).padding(.horizontal, 14).padding(.top, 6).padding(.bottom, 10)
            }
        }
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.paper.opacity(on ? 0.12 : 0.06)))
        .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(on ? W.cherry : .clear, lineWidth: 1.5))
        .animation(.easeOut(duration: 0.18), value: on)
    }

    private func mark(_ small: String, _ big: String, end: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 2) {
                Text(small).font(W.body(11.5, weight: 700)).tracking(0.9).textCase(.uppercase).foregroundStyle(end ? Color.white.opacity(0.75) : W.mute)
                Text(big).font(W.body(16, weight: 700)).monospacedDigit().foregroundStyle(end ? .white : W.ink)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 12).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(end ? W.cherry : W.paper))
        }
        .buttonStyle(Press(scale: 0.97))
    }

    private func onTime(_ x: Double) {
        now = x
        guard sel < steps.count, looping, let a = times[steps[sel].id]?.start, let b = times[steps[sel].id]?.end else { return }
        if x >= b || x < a - 0.5 { player.seek(a) }
    }
    private func seek(_ x: Double) { player.seek(max(0, x)); now = max(0, x) }
    private func play() { player.play(); paused = false }
    private func pause() { player.pause(); paused = true }
    private func select(_ i: Int) {
        sel = i; looping = false
        if let a = times[steps[i].id]?.start { seek(a); play() }
    }
    private func markStart() {
        let id = steps[sel].id
        let e = times[id]?.end
        times[id] = (now, (e ?? 0) > now ? e : nil)
        Haptic.tap()
    }
    private func markEnd() {
        let id = steps[sel].id
        let a = times[id]?.start ?? 0
        guard now > a else { return }
        times[id] = (a, now)
        Haptic.tap()
        if sel + 1 < steps.count {
            let next = steps[sel + 1].id
            if times[next]?.start == nil { times[next] = (now, times[next]?.end) }
            sel += 1
        }
    }
}
