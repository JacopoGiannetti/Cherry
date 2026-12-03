import SwiftUI

// La lista della spesa (web/src/app/screens/ListScreen.tsx + components/Groceries.tsx).
// Sopra quello che manca, diviso per corsia; ciò che spunti scivola giù, nel carrello.
// Si può fare in due: un link, e chi lo apre vede e spunta la stessa lista, dal vivo.

struct NewItem { var name: String; var quantity: String = ""; var section: String? = nil; var emoji: String? = nil }

enum ListEdit {
    static func setChecked(_ id: String, _ on: Bool) -> (WGroceryList) -> WGroceryList {
        { l in var o = l; o.items = l.items.map { var i = $0; if i.id == id { i.checked = on }; return i }; return o }
    }
    static func add(_ add: [NewItem]) -> (WGroceryList) -> WGroceryList {
        { l in
            var o = l
            var fresh: [WGroceryItem] = []
            for a in add {
                let key = a.name.lowercased().trimmingCharacters(in: .whitespaces)
                if let i = o.items.firstIndex(where: { $0.name.lowercased().trimmingCharacters(in: .whitespaces) == key }) {
                    o.items[i].checked = false; continue
                }
                let g = Kitchen.guessItem(a.name)
                fresh.append(WGroceryItem(name: a.name, quantity: a.quantity, section: a.section.flatMap { $0 == "other" ? nil : $0 } ?? g.section,
                                          emoji: a.emoji ?? g.emoji, recipeIds: [], manual: true))
            }
            o.items = fresh + o.items
            return o
        }
    }
    static func clearChecked(_ l: WGroceryList) -> WGroceryList {
        var o = l
        o.items = l.items.filter { !$0.checked }
        let ids = Set(o.items.flatMap(\.recipeIds))
        o.recipeIds = l.recipeIds.filter { ids.contains($0) }
        return o
    }
}

struct ListScreen: View {
    @EnvironmentObject private var store: WebStore
    @State private var sheet: Panel?
    enum Panel: String, Identifiable { case recipes, more, past, share; var id: String { rawValue } }

    private var list: WGroceryList? { store.list }
    private var items: [WGroceryItem] { list?.items ?? [] }
    private var inList: [WRecipe] { (list?.recipeIds ?? []).compactMap { id in store.recipes?.first { $0.id == id } } }
    private var again: [WGroceryItem] { Kitchen.recurring(store.trips, list) }
    private var empty: Bool { store.listReady && items.isEmpty }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                header
                if !store.listReady {
                    Spinner().frame(maxWidth: .infinity).padding(.vertical, 28)
                } else if empty {
                    emptyState
                    if !again.isEmpty { BuyAgain(items: again) { add([NewItem(name: $0.name, quantity: $0.quantity, section: $0.section, emoji: $0.emoji)]) }.padding(.top, 26) }
                } else if let list {
                    if store.shareId != nil { liveBanner }
                    Progress(list: list) { faces }
                    QuickAdd(suggestions: again) { add($0) }
                    Aisles(list: list, onToggle: { i in edit(ListEdit.setChecked(i.id, !i.checked)) }, doneLabel: "Done shopping") { Task { await finish() } }
                }
            }
            .padding(.horizontal, W.pad).padding(.top, 6).padding(.bottom, 120)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(W.bg.ignoresSafeArea())
        .sheet(item: $sheet) { which in panel(which).autoSheet() }
    }

    private var header: some View {
        HStack(spacing: 4) {
            Text("Groceries").display(34, width: 80, opsz: 48).foregroundStyle(W.ink)
            Spacer()
            if !empty {
                Button { sheet = .share } label: { Icon(store.shareId != nil ? "people" : "share").foregroundStyle(store.shareId != nil ? W.cherry : W.ink) }
                    .buttonStyle(BarBtn()).accessibilityLabel(store.shareId != nil ? "Shared list" : "Share list")
            }
            Button { sheet = .past } label: { Icon("clock") }.buttonStyle(BarBtn()).accessibilityLabel("Past lists")
            if !empty { Button { sheet = .more } label: { Icon("dots") }.buttonStyle(BarBtn()).accessibilityLabel("More") }
        }
        .frame(height: 60).padding(.bottom, 6)
    }

    private var emptyState: some View {
        VStack(spacing: 10) {
            HStack(spacing: -20) {
                plate("v-curry", 84).rotationEffect(.degrees(-8)).offset(y: 10)
                plate("v-teriyaki", 104).zIndex(1)
                plate("v-beans", 84).rotationEffect(.degrees(8)).offset(y: 10)
            }
            .padding(.bottom, 18)
            Text("Nothing to buy yet").display(28).foregroundStyle(W.ink)
            Text("Pick a few recipes and Cherry makes one list, sorted by aisle.").font(W.body()).foregroundStyle(W.mute)
                .multilineTextAlignment(.center).frame(maxWidth: 300).padding(.bottom, 10)
            Button { sheet = .recipes } label: { HStack(spacing: 10) { Icon("plus", size: 18, stroke: 2.6); Text("Add recipes") } }
                .buttonStyle(Btn(kind: .cherry))
        }
        .frame(maxWidth: .infinity).padding(.top, 40)
    }

    private func plate(_ name: String, _ size: CGFloat) -> some View {
        Group { if let img = UIImage(named: "\(name).jpg") { Image(uiImage: img).resizable().scaledToFill() } else { W.paper2 } }
            .frame(width: size, height: size).clipShape(Circle()).shadow(color: W.ink.opacity(0.16), radius: 12, y: 10)
    }

    private var liveBanner: some View {
        Button { sheet = .share } label: {
            HStack(spacing: 8) {
                LiveDot()
                Text("Live").font(W.body(14, weight: 700)).foregroundStyle(W.cherry)
                Text("Anyone with the link can tick items off").font(W.body(14)).foregroundStyle(W.mute).lineLimit(1)
                Spacer(minLength: 0)
                Icon("next", size: 16).foregroundStyle(W.faint)
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(W.cherryWash))
        }
        .buttonStyle(Press(scale: 0.98))
        .padding(.bottom, 14)
    }

    private var faces: some View {
        Button { sheet = .recipes } label: {
            HStack(spacing: -9) {
                ForEach(inList.prefix(4)) { r in
                    ZStack { W.paper2; Photo(url: r.imageUrl) }
                        .frame(width: 34, height: 34).clipShape(Circle()).overlay(Circle().stroke(W.bg, lineWidth: 2.5))
                }
                ZStack {
                    W.surface
                    if inList.count > 4 { Text("+\(inList.count - 4)").font(W.body(11, weight: 700)) } else { Icon("plus", size: 14, stroke: 2.8) }
                }
                .foregroundStyle(W.ink)
                .frame(width: 34, height: 34).clipShape(Circle())
                .overlay(Circle().strokeBorder(W.hair, lineWidth: 1)).overlay(Circle().stroke(W.bg, lineWidth: 2.5))
            }
            .padding(3)
        }
        .buttonStyle(Press(scale: 0.95))
        .accessibilityLabel("Manage recipes")
    }

    // MARK: Azioni

    private func edit(_ fn: @escaping (WGroceryList) -> WGroceryList) {
        Usage.used("list.check")
        Task { do { try await store.editList(fn) } catch { toast(error.localizedDescription, "close") } }
    }

    private func add(_ n: [NewItem]) { Haptic.tap(); edit(ListEdit.add(n)) }

    /// Chiudere la spesa: ciò che è nel carrello va nelle spese passate, il resto resta.
    private func finish(all: Bool = false) async {
        guard let list else { return }
        let bought = list.items.filter(\.checked)
        if !bought.isEmpty { try? await store.saveTrip(items: bought, recipeIds: list.recipeIds); Usage.used("trip.done") }
        do {
            try await store.editList(all ? { l in var o = l; o.items = []; o.recipeIds = []; return o } : ListEdit.clearChecked)
        } catch { toast(error.localizedDescription, "close") }
        if !bought.isEmpty { toast("Saved to past lists", "check"); ReviewAsk.after("trip") }
    }

    @ViewBuilder private func panel(_ p: Panel) -> some View {
        switch p {
        case .recipes:
            RecipesSheet(list: list, recipes: store.recipes ?? [], inList: inList) { edit($0) }
        case .past:
            PastLists(trips: store.trips ?? [], recipes: store.recipes ?? [], onAgain: { t in
                add(t.items.map { NewItem(name: $0.name, quantity: $0.quantity, section: $0.section, emoji: $0.emoji) })
                sheet = nil
                toast("\(t.items.count) items back on your list", "cart")
            }, onDelete: { t in Task { try? await store.deleteTrip(t.id) } })
        case .share:
            SharePanel(name: store.user?.displayName?.split(separator: " ").first.map(String.init) ?? "", list: list) { sheet = nil }
        case .more:
            VStack(spacing: 8) {
                MenuRow(icon: "refresh", title: "Uncheck everything") {
                    edit { l in var o = l; o.items = l.items.map { var i = $0; i.checked = false; return i }; return o }
                    sheet = nil
                }
                MenuRow(icon: "clock", title: "Past lists") { sheet = nil; DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { sheet = .past } }
                MenuRow(icon: "trash", title: "Clear the whole list", danger: true) {
                    sheet = nil
                    Task { await finish(all: true); toast("List cleared", "trash") }
                }
            }
            .padding(.top, 6)
        }
    }
}

// MARK: - Pezzi

struct LiveDot: View {
    @State private var pulse = false
    var body: some View {
        Circle().fill(W.cherry).frame(width: 8, height: 8)
            .background(Circle().fill(W.cherry.opacity(pulse ? 0 : 0.5)).frame(width: pulse ? 22 : 8, height: pulse ? 22 : 8))
            .onAppear { withAnimation(.easeOut(duration: 1.8).repeatForever(autoreverses: false)) { pulse = true } }
    }
}

/// Quanti da comprare, quanti nel carrello, e la barra che si riempie.
struct Progress<Trailing: View>: View {
    let list: WGroceryList
    @ViewBuilder var trailing: () -> Trailing
    var body: some View {
        let todo = list.items.filter { !$0.checked }.count
        let done = list.items.count - todo
        let pct = list.items.isEmpty ? 0 : Double(done) / Double(list.items.count)
        VStack(spacing: 14) {
            HStack(alignment: .bottom) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(todo > 0 ? "\(todo)" : "Done").font(W.display(52, width: 76, opsz: 72)).tracking(-2.6).monospacedDigit().foregroundStyle(W.ink)
                        .contentTransition(.numericText(value: Double(todo)))
                        .animation(.spring(response: 0.3, dampingFraction: 0.8), value: todo)
                    Text(todo > 0 ? "to buy\(done > 0 ? " · \(done) in the cart" : "")" : "everything is in the cart")
                        .font(W.body(15, weight: 600)).foregroundStyle(W.mute)
                }
                Spacer()
                trailing()
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(W.ink.opacity(0.08))
                    Capsule().fill(W.cherry).frame(width: g.size.width * pct)
                        .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.5), value: pct)
                }
            }
            .frame(height: 6)
        }
        .padding(.top, 2).padding(.bottom, 22)
    }
}

/// Aggiungere a mano: una riga da scrivere, con i suggerimenti di ciò che compri spesso.
struct QuickAdd: View {
    var suggestions: [WGroceryItem]
    var onAdd: ([NewItem]) -> Void
    @State private var draft = ""
    @FocusState private var focus: Bool

    var body: some View {
        let q = draft.trimmingCharacters(in: .whitespaces).lowercased()
        let shown = suggestions.filter { q.isEmpty || $0.name.lowercased().contains(q) }
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Icon("plus", size: 17).foregroundStyle(W.ink)
                TextField("", text: $draft, prompt: Text("Add an item").foregroundStyle(W.mute))
                    .font(W.body(17)).foregroundStyle(W.ink)
                    .focused($focus).submitLabel(.done)
                    .onSubmit(submit)
                if !draft.trimmingCharacters(in: .whitespaces).isEmpty {
                    Button(action: submit) {
                        Icon("check", size: 16, stroke: 2.8).foregroundStyle(W.white).frame(width: 40, height: 40)
                            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.ink))
                    }
                    .buttonStyle(Press(scale: 0.9)).accessibilityLabel("Add")
                }
            }
            .padding(.horizontal, 4).frame(height: 50)
            .overlay(alignment: .bottom) { Rectangle().fill(W.ink).frame(height: 2) }
            .padding(.bottom, 8)
            if (focus || !draft.isEmpty) && !shown.isEmpty {
                BuyAgain(items: shown) { i in
                    onAdd([NewItem(name: i.name, quantity: i.quantity, section: i.section, emoji: i.emoji)])
                    draft = ""
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .animation(.easeOut(duration: 0.2), value: focus)
    }

    private func submit() {
        let t = draft.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        onAdd([NewItem(name: t)])
        draft = ""
        focus = true
    }
}

struct BuyAgain: View {
    let items: [WGroceryItem]
    var onAdd: (WGroceryItem) -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Buy again").font(W.body(13.5, weight: 600)).foregroundStyle(W.mute)
            FlowLayout(spacing: 8) {
                ForEach(items, id: \.name) { item in
                    Button { onAdd(item) } label: {
                        HStack(spacing: 7) {
                            Text(Kitchen.itemEmoji(item.emoji, item.section)).font(.system(size: 17))
                            Text(item.name).font(W.body(14.5, weight: 600)).foregroundStyle(W.ink)
                            Icon("plus", size: 14, stroke: 2.6).foregroundStyle(W.faint)
                        }
                        .padding(.leading, 10).padding(.trailing, 12).frame(height: 36)
                        .overlay(Capsule().strokeBorder(W.line2, lineWidth: 1.5))
                    }
                    .buttonStyle(Press(scale: 0.95))
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
                }
            }
        }
        .padding(.top, 14).padding(.bottom, 6)
    }
}

/// Le corsie: il nome in corsivo, quante cose, e le righe direttamente sulla pagina.
struct Aisles: View {
    let list: WGroceryList
    var onToggle: (WGroceryItem) -> Void
    var doneLabel: String?
    var onDone: (() -> Void)?

    var body: some View {
        let todo = list.items.filter { !$0.checked }
        let done = list.items.filter(\.checked)
        var by: [String: (order: Int, items: [WGroceryItem])] = [:]
        for i in todo {
            let s = Kitchen.section(i.section)
            by[s.label, default: (s.order, [])].items.append(i)
        }
        let aisles = by.sorted { $0.value.order != $1.value.order ? $0.value.order < $1.value.order : $0.key < $1.key }
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(aisles, id: \.key) { a in
                VStack(alignment: .leading, spacing: 0) {
                    label(a.key, a.value.items.count, W.cherry)
                    rows(a.value.items)
                }
                .padding(.top, 22).padding(.bottom, 6)
            }
            if !done.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(alignment: .firstTextBaseline) {
                        label("In the cart", done.count, W.mute)
                        Spacer()
                        if let doneLabel, let onDone {
                            Button(doneLabel, action: onDone).font(W.body(14, weight: 600)).foregroundStyle(W.cherry).padding(.vertical, 6)
                        }
                    }
                    rows(done)
                }
                .padding(.top, 22)
                .overlay(alignment: .top) { Rectangle().fill(W.ink).frame(height: 2) }
                .padding(.top, 18)
            }
        }
        .animation(.spring(response: 0.34, dampingFraction: 0.86), value: list.items)
    }

    private func label(_ t: String, _ n: Int, _ c: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(t).font(W.serif(25)).foregroundStyle(c)
            Text("\(n)").font(W.body(12.5, weight: 700)).monospacedDigit().foregroundStyle(W.mute)
        }
        .padding(.bottom, 4)
    }

    private func rows(_ items: [WGroceryItem]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { n, item in
                GroceryRow(item: item) { Haptic.tap(); onToggle(item) }
                    .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.line).frame(height: 1) } }
                    .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
    }
}

struct GroceryRow: View {
    let item: WGroceryItem
    var onTap: () -> Void
    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8, style: .continuous).fill(item.checked ? W.cherry : .clear)
                    if !item.checked { RoundedRectangle(cornerRadius: 8, style: .continuous).strokeBorder(W.ink, lineWidth: 1.75) }
                    if item.checked { Icon("check", size: 13, stroke: 3.4).foregroundStyle(W.white).transition(.scale) }
                }
                .frame(width: 26, height: 26)
                Text(Kitchen.itemEmoji(item.emoji, item.section)).font(.system(size: 20)).frame(width: 26)
                    .opacity(item.checked ? 0.45 : 1).saturation(item.checked ? 0.4 : 1)
                Text(item.name.firstUpper).font(W.body(16.5)).foregroundStyle(item.checked ? W.faint : W.ink)
                    .strikethrough(item.checked, color: W.ink.opacity(0.25))
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !item.quantity.isEmpty {
                    Text(item.quantity).font(W.body(15, weight: item.checked ? 500 : 700)).foregroundStyle(item.checked ? W.faint : W.ink)
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: UIScreen.main.bounds.width * 0.4, alignment: .trailing)
                }
            }
            .padding(.vertical, 12).frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(RowPress())
        .accessibilityAddTraits(item.checked ? .isSelected : [])
    }
}

private struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { configuration.label.opacity(configuration.isPressed ? 0.6 : 1) }
}

/// Le chip che vanno a capo.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x > 0 && x + z.width > w { x = 0; y += row + spacing; row = 0 }
            x += z.width + spacing; row = max(row, z.height); maxX = max(maxX, x - spacing)
        }
        return CGSize(width: proposal.width ?? maxX, height: y + row)
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = b.minX, y = b.minY, row: CGFloat = 0
        for s in subviews {
            let z = s.sizeThatFits(.unspecified)
            if x > b.minX && x + z.width > b.maxX { x = b.minX; y += row + spacing; row = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(z))
            x += z.width + spacing; row = max(row, z.height)
        }
    }
}

// MARK: - Pannelli

private struct RecipesSheet: View {
    let list: WGroceryList?
    let recipes: [WRecipe]
    let inList: [WRecipe]
    var onChange: (@escaping (WGroceryList) -> WGroceryList) -> Void

    var body: some View {
        let others = recipes.filter { $0.status == "ready" && !(list?.recipeIds.contains($0.id) ?? false) }
        VStack(alignment: .leading, spacing: 0) {
            if !inList.isEmpty {
                title("On your list")
                VStack(spacing: 8) {
                    ForEach(inList) { r in row(r, sub: nil, add: false) { onChange { Kitchen.remove($0, recipe: r.id) } } }
                }
                .padding(.bottom, 14)
            }
            title(inList.isEmpty ? "What are you cooking?" : "Add more")
            if others.isEmpty { Text("Every recipe is already on your list.").font(W.body(15)).foregroundStyle(W.mute).frame(maxWidth: .infinity).padding(.vertical, 28) }
            VStack(spacing: 8) {
                ForEach(others) { r in row(r, sub: "\(r.ingredients.count) ingredients", add: true) { Haptic.tap(); onChange { Kitchen.merge($0, [r]) } } }
            }
        }
        .padding(.top, 4)
    }

    private func title(_ t: String) -> some View {
        Text(t).eyebrow().padding(.horizontal, 4).padding(.top, 8).padding(.bottom, 10)
    }

    private func row(_ r: WRecipe, sub: String?, add: Bool, _ f: @escaping () -> Void) -> some View {
        HStack(spacing: 12) {
            ZStack { W.paper2; Photo(url: r.imageUrl) }.frame(width: 48, height: 48).clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(r.title).font(W.body(15, weight: 600)).foregroundStyle(W.ink).lineLimit(2)
                if let sub { Text(sub).font(W.body(13)).foregroundStyle(W.mute) }
            }
            Spacer(minLength: 0)
            Button(action: f) {
                Icon(add ? "plus" : "minus", size: 16, stroke: 2.6).foregroundStyle(add ? W.white : W.ink)
                    .frame(width: 36, height: 36).background(Circle().fill(add ? W.ink : W.ink.opacity(0.06)))
            }
            .buttonStyle(Press(scale: 0.88))
            .accessibilityLabel(add ? "Add \(r.title)" : "Remove \(r.title)")
        }
        .padding(.leading, 8).padding(.trailing, 10).padding(.vertical, 8)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.surface))
    }
}

private struct PastLists: View {
    let trips: [WTrip]
    let recipes: [WRecipe]
    var onAgain: (WTrip) -> Void
    var onDelete: (WTrip) -> Void
    @State private var openId: String?

    init(trips: [WTrip], recipes: [WRecipe], onAgain: @escaping (WTrip) -> Void, onDelete: @escaping (WTrip) -> Void) {
        self.trips = trips; self.recipes = recipes; self.onAgain = onAgain; self.onDelete = onDelete
        _openId = State(initialValue: trips.first?.id)
    }

    private func day(_ ms: Double) -> String {
        let date = Date(timeIntervalSince1970: ms / 1000)
        let d = Int((Date().timeIntervalSince1970 * 1000 - ms) / 864e5 + 0.5)
        if d < 1 { return "Today" }
        if d < 2 { return "Yesterday" }
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US")
        f.dateFormat = d < 7 ? "EEEE" : "MMMM d"
        return f.string(from: date)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            SheetTitle("Past lists")
            if trips.isEmpty {
                SheetLead("When you tap “Done shopping”, what you bought lands here, ready to buy again.")
            }
            VStack(spacing: 8) {
                ForEach(trips) { t in
                    let on = openId == t.id
                    let names = t.recipeIds.compactMap { id in recipes.first { $0.id == id }?.title }
                    VStack(spacing: 0) {
                        Button { withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.22)) { openId = on ? nil : t.id } } label: {
                            HStack(spacing: 12) {
                                Text(t.items.prefix(4).map { Kitchen.itemEmoji($0.emoji, $0.section) }.joined()).font(.system(size: 18)).tracking(-2)
                                    .frame(minWidth: 64, alignment: .leading)
                                VStack(alignment: .leading, spacing: 0) {
                                    Text(day(t.at)).font(W.body(16.5, weight: 700)).foregroundStyle(W.ink)
                                    Text("\(t.items.count) \(t.items.count == 1 ? "item" : "items")\(names.isEmpty ? "" : " · " + names.joined(separator: ", "))")
                                        .font(W.body(13)).foregroundStyle(W.mute).lineLimit(1)
                                }
                                Spacer(minLength: 0)
                                Icon("down", size: 18).foregroundStyle(W.ink).rotationEffect(.degrees(on ? 180 : 0))
                            }
                            .padding(.horizontal, 16).padding(.vertical, 14).contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if on {
                            VStack(spacing: 0) {
                                ForEach(Array(t.items.enumerated()), id: \.offset) { n, i in
                                    HStack(spacing: 10) {
                                        Text(Kitchen.itemEmoji(i.emoji, i.section)).frame(width: 22)
                                        Text(i.name).font(W.body(15)).foregroundStyle(W.ink)
                                        Spacer()
                                        if !i.quantity.isEmpty { Text(i.quantity).font(W.body(13.5)).foregroundStyle(W.mute) }
                                    }
                                    .padding(.vertical, 10)
                                    .overlay(alignment: .top) { if n > 0 { Rectangle().fill(W.hair).frame(height: 1) } }
                                }
                            }
                            .padding(.horizontal, 16)
                            .overlay(alignment: .top) { Rectangle().fill(W.hair).frame(height: 1) }
                            HStack(spacing: 8) {
                                Button { onAgain(t) } label: { HStack(spacing: 10) { Icon("refresh", size: 17); Text("Add all to my list") } }
                                    .buttonStyle(Btn(kind: .cherry, block: true))
                                Button { onDelete(t) } label: { Icon("trash", size: 18) }.buttonStyle(BarBtn()).accessibilityLabel("Delete this list")
                            }
                            .padding(.leading, 16).padding(.trailing, 12).padding(.top, 12).padding(.bottom, 14)
                        }
                    }
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.surface))
                    .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                }
            }
        }
    }
}

private struct SharePanel: View {
    let name: String
    let list: WGroceryList?
    var onClose: () -> Void
    @EnvironmentObject private var store: WebStore
    @State private var busy = false
    @State private var copied = false
    @State private var dash: CGFloat = 0

    var body: some View {
        if let id = store.shareId {
            let url = WebStore.shareURL(id)
            VStack(spacing: 12) {
                HStack(spacing: 12) { LiveDot(); Text("Your list is live").display(30) }.frame(maxWidth: .infinity, alignment: .leading)
                SheetLead("Anyone with this link can see the list and tick items off. You’ll see their changes as they happen.")
                HStack(spacing: 10) {
                    Icon("link", size: 17).foregroundStyle(W.faint)
                    Text(url.absoluteString.replacingOccurrences(of: "https://", with: "")).font(W.body(15)).foregroundStyle(W.ink2).lineLimit(1)
                    Spacer()
                    Button {
                        UIPasteboard.general.string = url.absoluteString
                        Haptic.tap()
                        withAnimation(.spring(response: 0.25)) { copied = true }
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { withAnimation { copied = false } }
                    } label: {
                        Icon(copied ? "check" : "paste", size: 16, stroke: copied ? 2.8 : 2.2).foregroundStyle(W.white)
                            .id(copied).transition(.scale(scale: 0.4).combined(with: .opacity))
                            .frame(width: 40, height: 40).background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.ink))
                    }
                    .buttonStyle(Press(scale: 0.9)).accessibilityLabel("Copy link")
                }
                .padding(.leading, 16).padding(.trailing, 6).frame(height: 52)
                .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.surface))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(W.hair, lineWidth: 1))
                ShareLink(item: url, subject: Text("Our grocery list"), message: Text("Here’s our grocery list — tick things off as you shop:")) {
                    HStack(spacing: 10) { Icon("share", size: 18); Text("Send the link") }
                }
                .buttonStyle(Btn(kind: .cherry, block: true))
                Button("Stop sharing") {
                    busy = true
                    Task {
                        do { try await store.stopSharing(); onClose(); toast("Link turned off", "lock") } catch { toast(error.localizedDescription, "close") }
                        busy = false
                    }
                }
                .buttonStyle(Btn(kind: .ghost, block: true, busy: busy))
                .foregroundStyle(W.cherry)
            }
        } else {
            VStack(spacing: 12) {
                HStack(spacing: 10) {
                    Text("🛒").font(.system(size: 34))
                    DashLine().frame(width: 54, height: 2)
                    Text("📱").font(.system(size: 34))
                }
                .frame(height: 76).frame(maxWidth: .infinity)
                SheetTitle("Shop together")
                SheetLead("Send a link. Whoever opens it sees this list and can tick items off — live, no app or account needed.")
                Button {
                    busy = true
                    Task {
                        do { _ = try await store.shareList(ownerName: name); Usage.used("list.share") } catch { toast(error.localizedDescription, "close") }
                        busy = false
                    }
                } label: { HStack(spacing: 10) { Icon("link", size: 18); Text("Create a live link") } }
                .buttonStyle(Btn(kind: .cherry, block: true, busy: busy))
                ShareLink(item: asText) { Text("Send as text instead") }.buttonStyle(Btn(kind: .ghost, block: true))
            }
        }
    }

    private var asText: String {
        (list?.items ?? []).filter { !$0.checked }.map { "\(Kitchen.itemEmoji($0.emoji, $0.section)) \($0.name)\($0.quantity.isEmpty ? "" : " — \($0.quantity)")" }.joined(separator: "\n")
    }
}

private struct DashLine: View {
    @State private var phase: CGFloat = 0
    var body: some View {
        Line().stroke(W.cherry, style: StrokeStyle(lineWidth: 2, dash: [6, 5], dashPhase: phase))
            .onAppear { withAnimation(.linear(duration: 1).repeatForever(autoreverses: false)) { phase = -11 } }
    }
    private struct Line: Shape {
        func path(in r: CGRect) -> Path { Path { $0.move(to: CGPoint(x: 0, y: r.midY)); $0.addLine(to: CGPoint(x: r.maxX, y: r.midY)) } }
    }
}
