import SwiftUI
import FirebaseAuth

// Il ricettario (web/src/app/screens/Library.tsx): titolo, ricerca, chip dei filtri e delle categorie,
// griglia di card quadrate. La foto della card è la stessa che diventa la pagina della ricetta.

struct LibraryScreen: View {
    let zoom: Namespace.ID
    @EnvironmentObject private var store: WebStore
    @EnvironmentObject private var router: WebRouter
    @State private var filter = "all"
    @State private var q = ""
    @State private var searching = false
    @State private var catSheet: CatSheet?
    @FocusState private var searchFocus: Bool

    enum CatSheet: String, Identifiable { case new, edit, pick; var id: String { rawValue } }

    private var recipes: [WRecipe]? { store.recipes }
    private var activeCat: WCategory? {
        filter.hasPrefix("c:") ? store.categories?.first { $0.id == String(filter.dropFirst(2)) } : nil
    }

    private var filters: [(String, String)] {
        var cuisines: [String: Int] = [:]
        for r in recipes ?? [] { if let c = r.cuisine, !c.isEmpty { cuisines[c, default: 0] += 1 } }
        let top = cuisines.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.prefix(4).map { ($0.key, $0.key) }
        var base: [(String, String)] = [("all", "All")]
        base += (store.categories ?? []).map { ("c:\($0.id)", "\(($0.emoji ?? "").isEmpty ? "" : $0.emoji! + " ")\($0.name)") }
        if recipes?.contains(where: \.favorite) == true { base.append(("fav", "Favorites")) }
        base.append(("quick", "Quick"))
        return base + top
    }

    private var shown: [WRecipe] {
        var list = recipes ?? []
        switch filter {
        case "quick": list = list.filter { ($0.cookMinutes ?? 0) > 0 && ($0.cookMinutes ?? 0) <= 30 }
        case "fav": list = list.filter(\.favorite)
        case "all": break
        default:
            if filter.hasPrefix("c:") { let ids = Set(activeCat?.recipeIds ?? []); list = list.filter { ids.contains($0.id) } }
            else { list = list.filter { $0.cuisine == filter } }
        }
        let s = q.trimmingCharacters(in: .whitespaces).lowercased()
        if !s.isEmpty { list = list.filter { $0.title.lowercased().contains(s) || $0.ingredients.contains { $0.name.lowercased().contains(s) } } }
        return list
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                if searching {
                    SearchField(text: $q, placeholder: "Recipes or ingredients", focus: $searchFocus)
                        .padding(.top, 2).padding(.bottom, 12)
                        .transition(.opacity.combined(with: .move(edge: .top)))
                }
                content
            }
            .padding(.horizontal, W.pad)
            .padding(.top, 6)
            .padding(.bottom, 120)
        }
        .scrollDismissesKeyboard(.immediately)
        .background(W.bg.ignoresSafeArea())
        .onChange(of: store.categories) { _, cats in
            if filter.hasPrefix("c:"), let cats, !cats.contains(where: { "c:\($0.id)" == filter }) { filter = "all" }
        }
        .sheet(item: $catSheet) { which in
            catSheetView(which).autoSheet()
        }
    }

    private var header: some View {
        HStack(spacing: 12) {
            Text("Cookbook").display(34, width: 80, opsz: 48).foregroundStyle(W.ink)
            Spacer()
            if recipes?.isEmpty == false {
                Button {
                    withAnimation(.easeOut(duration: 0.22)) { searching.toggle() }
                    if searching { searchFocus = true } else { q = "" }
                } label: {
                    Icon(searching ? "close" : "search")
                }
                .buttonStyle(BarBtn())
                .accessibilityLabel("Search")
            }
            Button { router.go(.settings) } label: { Avatar(size: 34) }
                .buttonStyle(Press(scale: 0.9))
                .padding(.leading, 4)
                .accessibilityLabel("Account")
        }
        .frame(height: 60)
        .padding(.bottom, 6)
    }

    @ViewBuilder private var content: some View {
        if recipes == nil {
            LazyVGrid(columns: cols, spacing: 24) {
                ForEach(0..<4, id: \.self) { _ in
                    VStack(alignment: .leading, spacing: 10) {
                        Shimmer().aspectRatio(1, contentMode: .fit)
                        Shimmer(radius: 7).frame(height: 14).frame(maxWidth: .infinity, alignment: .leading).padding(.trailing, 40)
                    }
                }
            }
        } else if recipes?.isEmpty == true {
            EmptyCookbook { router.adding = true }
        } else {
            chips
            if let cat = activeCat { catBar(cat).transition(.opacity) }
            LazyVGrid(columns: cols, alignment: .leading, spacing: 24) {
                ForEach(Array(shown.enumerated()), id: \.element.id) { i, r in
                    RecipeCard(recipe: r, index: i, zoom: zoom)
                }
            }
            .animation(.spring(response: 0.38, dampingFraction: 0.86), value: shown.map(\.id))
            if shown.isEmpty {
                if let cat = activeCat, q.isEmpty {
                    VStack(spacing: 10) {
                        Text(cat.emoji ?? "📁").font(.system(size: 44))
                        Text("Nothing in \(cat.name) yet.").font(W.body()).foregroundStyle(W.mute)
                        Button { catSheet = .pick } label: { Label { Text("Add recipes") } icon: { Icon("plus", size: 16, stroke: 2.6) } }
                            .buttonStyle(Btn(kind: .cherry))
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 34)
                } else {
                    Text("No recipes match.").font(W.body(15)).foregroundStyle(W.mute)
                        .frame(maxWidth: .infinity).padding(.vertical, 28)
                }
            }
        }
    }

    private var cols: [GridItem] { [GridItem(.flexible(), spacing: 14, alignment: .top), GridItem(.flexible(), spacing: 14, alignment: .top)] }

    @Namespace private var chipNS

    private var chips: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 4) {
                    ForEach(filters, id: \.0) { id, label in
                        Button {
                            withAnimation(W.pill) { filter = id }
                            withAnimation { proxy.scrollTo(id, anchor: .center) }
                        } label: {
                            Text(label)
                                .font(W.body(14, weight: 600))
                                .foregroundStyle(filter == id ? W.white : W.mute)
                                .padding(.horizontal, 15).frame(height: 36)
                                .background {
                                    if filter == id { Capsule().fill(W.ink).matchedGeometryEffect(id: "chip", in: chipNS) }
                                }
                        }
                        .buttonStyle(.plain)
                        .id(id)
                    }
                    Button { catSheet = .new } label: {
                        HStack(spacing: 4) { Icon("plus", size: 14, stroke: 2.6); Text("New").font(W.body(14, weight: 600)) }
                            .foregroundStyle(W.cherry)
                            .padding(.horizontal, 15).frame(height: 36)
                            .overlay(Capsule().strokeBorder(W.cherry.opacity(0.25), lineWidth: 1.5))
                    }
                    .buttonStyle(Press(scale: 0.95))
                    .accessibilityLabel("New category")
                }
                .padding(.horizontal, W.pad)
            }
            .padding(.horizontal, -W.pad)
            .padding(.top, 2).padding(.bottom, 18)
        }
    }

    private func catBar(_ cat: WCategory) -> some View {
        let n = cat.recipeIds.filter { id in recipes?.contains { $0.id == id } == true }.count
        return HStack(spacing: 8) {
            Text("\(n) recipes").font(W.body(14)).foregroundStyle(W.mute)
            Spacer()
            catBtn("plus", "Add recipes") { catSheet = .pick }
            catBtn("pencil", "Edit") { catSheet = .edit }
        }
        .padding(.top, -6).padding(.bottom, 16)
    }

    private func catBtn(_ icon: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 6) { Icon(icon, size: 15, stroke: icon == "plus" ? 2.6 : 2.2); Text(label).font(W.body(14, weight: 600)) }
                .foregroundStyle(W.ink)
                .padding(.horizontal, 12).frame(height: 34)
                .background(Capsule().fill(W.surface))
                .overlay(Capsule().strokeBorder(W.hair, lineWidth: 1))
        }
        .buttonStyle(Press(scale: 0.95))
    }

    @ViewBuilder private func catSheetView(_ which: CatSheet) -> some View {
        switch which {
        case .new:
            CategoryForm(initial: nil) { name, emoji in
                let id = try await store.saveCategory(name: name, emoji: emoji)
                Usage.used("folder.use")
                filter = "c:\(id)"
                catSheet = nil
                try? await Task.sleep(for: .milliseconds(450))
                catSheet = .pick
            }
        case .edit:
            if let cat = activeCat {
                CategoryForm(initial: cat, onSave: { name, emoji in
                    try await store.saveCategory(id: cat.id, name: name, emoji: emoji)
                    catSheet = nil
                    toast("Category saved", "check")
                }, onDelete: {
                    catSheet = nil
                    filter = "all"
                    try? await store.deleteCategory(cat.id)
                    toast("Category deleted", "trash")
                })
            }
        case .pick:
            if let cat = activeCat, let recipes {
                RecipePicker(category: cat, recipes: recipes, onToggle: { rid, on in
                    Usage.used("folder.use")
                    store.setInCategory(cat.id, recipeId: rid, on: on)
                }, onDone: { catSheet = nil })
            }
        }
    }
}

// MARK: - Card (RecipeCard.tsx)

struct RecipeCard: View {
    let recipe: WRecipe
    let index: Int
    let zoom: Namespace.ID
    @EnvironmentObject private var router: WebRouter
    @State private var appeared = false

    nonisolated(unsafe) static var seen = Set<String>()
    private static let stage = ["queued": "In queue", "reading": "Opening the post", "watching": "Watching the video"]

    var body: some View {
        let first = !Self.seen.contains(recipe.id)
        Button { router.go(.recipe(recipe.id)) } label: {
            VStack(alignment: .leading, spacing: 0) {
                ZStack {
                    W.paper2
                    if let url = recipe.imageUrl, !recipe.importing {
                        Photo(url: url)
                    } else {
                        Shimmer(radius: 0)
                    }
                    if recipe.importing { Spinner() }
                }
                .aspectRatio(1, contentMode: .fit)
                .overlay(alignment: .bottomLeading) {
                    if !recipe.importing, !recipe.failed, (recipe.segments?.count ?? 0) >= 2 {
                        HStack(spacing: 4) {
                            Icon("play", size: 10, filled: true)
                            Text("\(recipe.segments!.count)").font(W.body(11.5, weight: 700))
                        }
                        .foregroundStyle(W.white)
                        .padding(.horizontal, 8).frame(height: 24)
                        .background(Capsule().fill(.ultraThinMaterial.opacity(0.6)).overlay(Capsule().fill(W.ink.opacity(0.45))))
                        .padding(9)
                    }
                }
                .overlay(alignment: .topTrailing) {
                    if recipe.favorite {
                        Icon("heart", size: 14, filled: true)
                            .foregroundStyle(W.cherry)
                            .frame(width: 26, height: 26)
                            .background(Circle().fill(Color.white.opacity(0.92)))
                            .padding(9)
                    }
                }
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                .matchedTransitionSource(id: recipe.id, in: zoom) { $0.clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous)) }

                Text(recipe.importing ? "New recipe" : recipe.failed ? "Couldn’t read this one" : recipe.title)
                    .font(W.body(15, weight: 600))
                    .tracking(-0.075)
                    .lineLimit(2)
                    .lineSpacing(1)
                    .foregroundStyle(W.ink)
                    .multilineTextAlignment(.leading)
                    .padding(.top, 10)
                Text(meta)
                    .font(W.body(13))
                    .foregroundStyle(W.mute)
                    .lineLimit(1)
                    .padding(.top, 3)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(Rectangle()) // la card si tocca solo dentro il suo riquadro
        }
        .buttonStyle(CardPress())
        .opacity(appeared || !first ? 1 : 0)
        .offset(y: appeared || !first ? 0 : 12)
        .onAppear {
            guard first else { return }
            withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.35).delay(Double(min(index, 6)) * 0.035)) { appeared = true }
            Self.seen.insert(recipe.id)
        }
    }

    private var meta: String {
        if recipe.importing { return Self.stage[recipe.importStage ?? "reading"] ?? "Writing the steps" }
        if recipe.failed { return "Tap to try again" }
        let m = [Kitchen.minutes(recipe.cookMinutes), recipe.cuisine].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · ")
        return m.isEmpty ? "\(recipe.ingredients.count) ingredients" : m
    }
}

/// Solo la foto si rimpicciolisce (`.card:active .card__img { scale(.97) }`): qui tutta la card, quasi uguale.
private struct CardPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .animation(W.quick, value: configuration.isPressed)
    }
}

// MARK: - Stato vuoto

struct EmptyCookbook: View {
    var onAdd: () -> Void
    var body: some View {
        VStack(spacing: 10) {
            HStack(spacing: -20) {
                plate("v-tacos", 84).rotationEffect(.degrees(-8)).offset(y: 10)
                plate("v-ramen", 104).zIndex(1)
                plate("v-dumplings", 84).rotationEffect(.degrees(8)).offset(y: 10)
            }
            .padding(.bottom, 18)
            Text("Your cookbook is empty").display(28).foregroundStyle(W.ink).multilineTextAlignment(.center)
            Text("Save a recipe video from TikTok or Instagram and it shows up here, ready to cook.")
                .font(W.body()).foregroundStyle(W.mute).multilineTextAlignment(.center)
                .frame(maxWidth: 300).padding(.bottom, 10)
            Button(action: onAdd) {
                HStack(spacing: 10) { Icon("plus", size: 18, stroke: 2.6); Text("Add your first recipe") }
            }
            .buttonStyle(Btn(kind: .cherry))
        }
        .frame(maxWidth: .infinity)
        .padding(.top, 40).padding(.horizontal, 8)
    }

    private func plate(_ name: String, _ size: CGFloat) -> some View {
        Group {
            if let img = UIImage(named: "\(name).jpg") { Image(uiImage: img).resizable().scaledToFill() } else { W.paper2 }
        }
        .frame(width: size, height: size)
        .scaleEffect(1.04)
        .clipShape(Circle())
        .shadow(color: W.ink.opacity(0.16), radius: 12, y: 10)
    }
}

// MARK: - Pezzi comuni

/// `.field.field--quiet` con la lente.
struct SearchField: View {
    @Binding var text: String
    var placeholder: String
    var focus: FocusState<Bool>.Binding
    var body: some View {
        HStack(spacing: 10) {
            Icon("search", size: 17).foregroundStyle(W.faint)
            TextField("", text: $text, prompt: Text(placeholder).foregroundStyle(W.faint))
                .font(W.body(16))
                .foregroundStyle(W.ink)
                .focused(focus)
                .submitLabel(.search)
                .autocorrectionDisabled()
        }
        .padding(.leading, 16).padding(.trailing, 6)
        .frame(height: 52)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.ink.opacity(0.045)))
    }
}

/// `.bar__avatar`: la foto dell'account, o l'omino.
struct Avatar: View {
    var size: CGFloat = 34
    @EnvironmentObject private var store: WebStore
    var body: some View {
        ZStack {
            W.surface
            if let url = store.user?.photoURL?.absoluteString { Photo(url: url) } else { Icon("user", size: size * 0.53).foregroundStyle(W.mute) }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(W.hair, lineWidth: 1))
    }
}

// MARK: - Retention (lib/usage.ts)

enum Usage {
    /// Un evento per tipo al giorno: alla dashboard servono i giorni, non i clic.
    static func used(_ event: String) {
        guard Auth.auth().currentUser?.isAnonymous == false else { return }
        let day = ISO8601DateFormatter.string(from: Date(), timeZone: .gmt, formatOptions: [.withFullDate])
        let key = "cherry.used.\(day)"
        let d = UserDefaults.standard
        var done = d.stringArray(forKey: key) ?? []
        guard !done.contains(event) else { return }
        for k in d.dictionaryRepresentation().keys where k.hasPrefix("cherry.used.") && k != key { d.removeObject(forKey: k) }
        done.append(event)
        d.set(done, forKey: key)
        Task {
            do { try await WebAPI.call("/event", ["event": event]) } catch {
                d.set(done.filter { $0 != event }, forKey: key)
            }
        }
    }
}
