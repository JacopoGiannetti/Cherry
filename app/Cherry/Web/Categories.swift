import SwiftUI

// Le categorie del ricettario (web/src/components/Categories.tsx): il modulo (nome + emoji),
// la scelta delle ricette per una categoria, la scelta delle categorie per una ricetta.

let CATEGORY_EMOJI = ["🌙", "⚡️", "🥗", "🍝", "🍲", "🥩", "🐟", "🌮", "🍜", "🥘", "🍰", "🥞", "🎉", "🕯️", "❤️", "💪", "🌱", "👶", "🧊", "🔥"]

/// `.add__title`
struct SheetTitle: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).display(30, width: 80, opsz: 48).foregroundStyle(W.ink).frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// `.add__lead`
struct SheetLead: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(W.body()).foregroundStyle(W.mute).frame(maxWidth: .infinity, alignment: .leading).padding(.bottom, 6)
    }
}

struct CategoryForm: View {
    let initial: WCategory?
    var onSave: (String, String) async throws -> Void
    var onDelete: (() async -> Void)?
    @State private var name: String
    @State private var emoji: String
    @State private var busy = false
    @State private var asking = false
    @FocusState private var focus: Bool

    init(initial: WCategory?, onSave: @escaping (String, String) async throws -> Void, onDelete: (() async -> Void)? = nil) {
        self.initial = initial
        self.onSave = onSave
        self.onDelete = onDelete
        _name = State(initialValue: initial?.name ?? "")
        _emoji = State(initialValue: (initial?.emoji).flatMap { $0.isEmpty ? nil : $0 } ?? CATEGORY_EMOJI[0])
    }

    private var ok: Bool { !name.trimmingCharacters(in: .whitespaces).isEmpty }

    var body: some View {
        if asking, let onDelete {
            VStack(spacing: 8) {
                Text("Delete “\(initial?.name ?? "")”? The recipes stay in your cookbook.")
                    .font(W.body(17)).foregroundStyle(W.ink).frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, 4).padding(.bottom, 10)
                Button("Delete category") { Task { await onDelete() } }.buttonStyle(Btn(kind: .danger, block: true))
                Button("Keep it") { asking = false }.buttonStyle(Btn(kind: .ghost, block: true))
            }
        } else {
            VStack(spacing: 12) {
                SheetTitle(initial == nil ? "New category" : "Edit category")
                HStack(spacing: 12) {
                    Text(emoji).font(.system(size: 26))
                        .frame(width: 48, height: 48)
                        .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(W.bg))
                        .id(emoji)
                        .transition(.scale(scale: 0.6).combined(with: .opacity))
                    TextField("", text: $name, prompt: Text("Weeknight dinners").foregroundStyle(W.faint))
                        .font(W.body(18, weight: 600))
                        .foregroundStyle(W.ink)
                        .focused($focus)
                        .submitLabel(.done)
                        .onSubmit(submit)
                        .onChange(of: name) { _, v in if v.count > 40 { name = String(v.prefix(40)) } }
                }
                .padding(.leading, 10).padding(.trailing, 8).padding(.vertical, 8)
                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.surface))
                .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(W.hair, lineWidth: 1))

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 4), count: 10), spacing: 4) {
                    ForEach(CATEGORY_EMOJI, id: \.self) { e in
                        Button {
                            withAnimation(.spring(response: 0.25, dampingFraction: 0.5)) { emoji = e }
                        } label: {
                            Text(e).font(.system(size: 21))
                                .frame(maxWidth: .infinity).aspectRatio(1, contentMode: .fit)
                                .background {
                                    if emoji == e {
                                        RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.surface)
                                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(W.ink, lineWidth: 2))
                                    }
                                }
                        }
                        .buttonStyle(Press(scale: 0.9))
                    }
                }
                .padding(.vertical, 4)

                Button(initial == nil ? "Create category" : "Save", action: submit)
                    .buttonStyle(Btn(kind: .cherry, block: true, busy: busy))
                    .disabled(!ok)
                    .opacity(ok ? 1 : 0.38)
                if initial != nil, onDelete != nil {
                    Button("Delete category") { asking = true }
                        .font(W.body(14, weight: 600)).foregroundStyle(W.cherry)
                        .padding(.vertical, 6).padding(.top, 4)
                }
            }
            .onAppear { if initial == nil { focus = true } }
        }
    }

    private func submit() {
        guard ok, !busy else { return }
        busy = true
        Task {
            try? await onSave(name.trimmingCharacters(in: .whitespaces), emoji)
            busy = false
        }
    }
}

/// Le ricette dentro una categoria: si toccano per metterle o toglierle.
struct RecipePicker: View {
    let category: WCategory
    let recipes: [WRecipe]
    var onToggle: (String, Bool) -> Void
    var onDone: () -> Void
    @State private var q = ""
    @FocusState private var focus: Bool
    @EnvironmentObject private var store: WebStore

    var body: some View {
        let live = store.categories?.first { $0.id == category.id } ?? category
        let inside = Set(live.recipeIds)
        let s = q.trimmingCharacters(in: .whitespaces).lowercased()
        let shown = recipes.filter { !$0.importing && (s.isEmpty || $0.title.lowercased().contains(s)) }
        VStack(spacing: 12) {
            SheetTitle("\(live.emoji ?? "") \(live.name)")
            SheetLead(inside.isEmpty ? "Tap the recipes that belong here." : "\(inside.count) recipe\(inside.count == 1 ? "" : "s") inside. Tap to add or remove.")
            if recipes.count > 6 { SearchField(text: $q, placeholder: "Search recipes", focus: $focus) }
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 3), spacing: 14) {
                    ForEach(shown) { r in
                        let on = inside.contains(r.id)
                        Button {
                            Haptic.tap()
                            onToggle(r.id, !on)
                        } label: {
                            VStack(alignment: .leading, spacing: 6) {
                                ZStack(alignment: .topTrailing) {
                                    W.paper2
                                    Photo(url: r.imageUrl)
                                    ZStack {
                                        Circle().fill(on ? W.cherry : Color.white.opacity(0.85))
                                        if !on { Circle().strokeBorder(W.ink.opacity(0.2), lineWidth: 1.5) }
                                        if on { Icon("check", size: 14, stroke: 3.2).foregroundStyle(W.white).transition(.scale) }
                                    }
                                    .frame(width: 24, height: 24)
                                    .padding(6)
                                }
                                .aspectRatio(1, contentMode: .fit)
                                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(on ? W.cherry : .clear, lineWidth: 3))
                                .scaleEffect(on ? 0.94 : 1)
                                Text(r.title).font(W.body(13, weight: 600)).foregroundStyle(W.ink).lineLimit(2).multilineTextAlignment(.leading)
                            }
                            .animation(.spring(response: 0.25, dampingFraction: 0.7), value: on)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(2)
            }
            .frame(maxHeight: UIScreen.main.bounds.height * 0.52)
            Button("Done", action: onDone).buttonStyle(Btn(kind: .cherry, block: true)).padding(.top, 6)
        }
    }
}

/// Dalla ricetta: in quali categorie sta.
struct CategoryChooser: View {
    let recipeId: String
    var onNew: () -> Void
    @EnvironmentObject private var store: WebStore

    var body: some View {
        let categories = store.categories ?? []
        VStack(spacing: 12) {
            SheetTitle("Categories")
            if categories.isEmpty { SheetLead("Group recipes your way: weeknights, date night, meal prep…") }
            if !categories.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(categories.enumerated()), id: \.element.id) { i, c in
                        let on = c.recipeIds.contains(recipeId)
                        Button {
                            Haptic.tap()
                            store.setInCategory(c.id, recipeId: recipeId, on: !on)
                        } label: {
                            HStack(spacing: 12) {
                                Text(c.emoji.flatMap { $0.isEmpty ? nil : $0 } ?? "📁").font(.system(size: 20))
                                Text(c.name).font(W.body(16, weight: on ? 700 : 500)).foregroundStyle(W.ink)
                                Spacer()
                                ZStack {
                                    Circle().fill(on ? W.ink : .clear)
                                    if !on { Circle().strokeBorder(W.ink.opacity(0.2), lineWidth: 1.5) }
                                    if on { Icon("check", size: 14, stroke: 3).foregroundStyle(W.white) }
                                }
                                .frame(width: 26, height: 26)
                            }
                            .padding(.horizontal, 16).frame(height: 52)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        if i < categories.count - 1 { Divider().overlay(W.hair) }
                    }
                }
                .card()
            }
            OwnRow(icon: "plus", title: "New category", sub: "Name it and this recipe goes inside", action: onNew)
        }
    }
}

/// `.add__own`: riga bianca con icona ciliegia, titolo, sottotitolo e freccia.
struct OwnRow: View {
    let icon: String
    let title: String
    let sub: String
    var action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Icon(icon, size: 18, stroke: icon == "plus" ? 2.6 : 2.2)
                    .foregroundStyle(W.cherry)
                    .frame(width: 40, height: 40)
                    .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.cherryWash))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(W.body(16.5, weight: 700)).foregroundStyle(W.ink)
                    Text(sub).font(W.body(13)).foregroundStyle(W.mute).multilineTextAlignment(.leading)
                }
                Spacer(minLength: 0)
                Icon("next", size: 18).foregroundStyle(W.faint)
            }
            .padding(14)
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(W.surface))
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(W.hair, lineWidth: 1))
        }
        .buttonStyle(Press(scale: 0.98))
    }
}
