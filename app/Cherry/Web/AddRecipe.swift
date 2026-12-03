import SwiftUI

// "Add a recipe" (web/src/components/AddRecipe.tsx): incolla un link, la ricetta compare nel
// ricettario e si riempie da sola. Sale dal + della barra in basso.

struct AddRecipe: View {
    var initialLink: String?
    var onDone: () -> Void
    @EnvironmentObject private var router: WebRouter
    @State private var value = ""
    @State private var busy = false
    @State private var error: String?
    @State private var started = false
    @FocusState private var focus: Bool

    var body: some View {
        VStack(spacing: 12) {
            SheetTitle("Add a recipe")
            SheetLead("Paste a TikTok or Instagram link. Cherry writes the recipe and syncs every step to the video.")

            Button(action: paste) {
                HStack(spacing: 10) { Icon("paste", size: 19); Text(busy ? "Reading the link" : "Paste link") }
            }
            .buttonStyle(Btn(kind: .cherry, block: true, busy: busy))

            HStack(spacing: 10) {
                Icon("link", size: 18).foregroundStyle(focus ? W.ink : W.faint)
                TextField("", text: $value, prompt: Text("or type the link").foregroundStyle(W.faint))
                    .font(W.body(16)).foregroundStyle(W.ink)
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    .focused($focus)
                    .submitLabel(.go)
                    .onSubmit { submit(value) }
                    .onChange(of: value) { _, _ in error = nil }
                if !value.trimmingCharacters(in: .whitespaces).isEmpty {
                    Button { submit(value) } label: {
                        Icon("next", size: 18, stroke: 2.6).foregroundStyle(W.white)
                            .frame(width: 40, height: 40)
                            .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(W.ink))
                    }
                    .buttonStyle(Press(scale: 0.9))
                    .disabled(busy)
                    .accessibilityLabel("Add")
                }
            }
            .padding(.leading, 16).padding(.trailing, 6)
            .frame(height: 52)
            .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(W.surface))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(focus ? W.ink : W.hair, lineWidth: focus ? 1.5 : 1))

            if let error {
                Text(error).font(W.body(14.5, weight: 600)).foregroundStyle(W.cherryPress)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            VStack(spacing: 0) {
                how(1, "Open the recipe on TikTok or Instagram")
                how(2, "Tap Share, then Copy link")
                how(3, "Come back and tap Paste link")
            }
            .padding(.top, 10)

            OwnRow(icon: "share", title: "Add from the Share menu",
                   sub: "On any recipe video tap Share, then Cherry. No copy and paste.") { }
                .allowsHitTesting(false)
            OwnRow(icon: "pencil", title: "Write your own recipe", sub: "Your ingredients, steps, photo and video") {
                onDone()
                router.go(.editor(nil))
            }
        }
        .onAppear {
            if let l = initialLink, Kitchen.extractLink(l) != nil, !started {
                started = true
                value = l
                submit(l)
            }
        }
    }

    private func how(_ n: Int, _ text: String) -> some View {
        HStack(spacing: 12) {
            Text("\(n)").font(W.body(12, weight: 700)).foregroundStyle(W.mute)
                .frame(width: 24, height: 24).background(Circle().fill(W.ink.opacity(0.06)))
            Text(text).font(W.body(15)).foregroundStyle(W.ink2)
            Spacer(minLength: 0)
        }
        .padding(.vertical, 12)
        .overlay(alignment: .top) { Rectangle().fill(W.hair).frame(height: 1) }
    }

    private func paste() {
        let text = UIPasteboard.general.string ?? ""
        if let link = Kitchen.extractLink(text) {
            value = link
            submit(link)
        } else {
            error = "Copy a TikTok or Instagram link first, then tap Paste."
            focus = true
        }
    }

    private func submit(_ raw: String) {
        guard let link = Kitchen.extractLink(raw.trimmingCharacters(in: .whitespaces)) else {
            error = "That doesn’t look like a TikTok or Instagram link."
            return
        }
        busy = true
        error = nil
        Task {
            do {
                let r = try await WebAPI.importRecipe(link)
                onDone()
                router.go(.recipe(r.id))
            } catch {
                self.error = error.localizedDescription
                busy = false
            }
        }
    }
}
