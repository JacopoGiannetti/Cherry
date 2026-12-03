import SwiftUI

// "Set up Cherry" su iPhone (gemella di web/src/components/SetupGuide.tsx): un passo per schermata.
// Sul sito servivano la Home e il comando iCloud; qui l'app è già installata, il pulsante Condividi
// c'è già (CherryShare) e "Add to Cherry" lo porta l'app stessa (AddToCherryIntent).
//
//  share     Condividi → Cherry da TikTok o Instagram
//  button    nell'app Comandi: un comando con l'azione "Add to Cherry iOS" (il tocco posteriore
//            mostra solo i comandi della libreria, non le azioni delle app: provato su iPhone il 3 dic)
//  backtap   doppio tocco sul retro = quel comando (sul link copiato)
//  paste     Impostazioni › Cherry › Incolla da altre app: Consenti (così iOS non chiede ogni volta)

struct SetupGuide: View {
    let onDone: () -> Void
    @Environment(\.openURL) private var openURL
    @State private var i = 0

    private enum Step: CaseIterable { case share, button, backtap, paste }
    private let steps = Step.allCases

    var body: some View {
        let id = steps[i]
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                HStack(spacing: 6) {
                    ForEach(steps.indices, id: \.self) { n in
                        Capsule().fill(n == i ? W.cherry : n < i ? W.ink.opacity(0.45) : W.ink.opacity(0.14))
                            .frame(width: 22, height: 5)
                    }
                }
                .accessibilityLabel("Step \(i + 1) of \(steps.count)")
                Spacer()
                Button("Skip", action: onDone).font(W.body(15, weight: 600)).foregroundStyle(W.mute).padding(.vertical, 8)
            }
            .frame(height: 40)

            VStack(alignment: .leading, spacing: 10) {
                Text("Step \(i + 1) of \(steps.count)").eyebrow(W.cherry, size: 13)
                Text(title(id)).display(min(40, max(30, UIScreen.main.bounds.width * 0.084)))
                    .foregroundStyle(W.ink).fixedSize(horizontal: false, vertical: true)
                Text(line(id)).font(W.body(17)).foregroundStyle(W.ink2).lineSpacing(3)
                    .fixedSize(horizontal: false, vertical: true)
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(Array(taps(id).enumerated()), id: \.offset) { n, t in
                        HStack(spacing: 12) {
                            Text("\(n + 1)").font(W.body(15, weight: 800)).foregroundStyle(.white)
                                .frame(width: 32, height: 32).background(Circle().fill(W.cherry))
                            Text(t).font(W.body(19, weight: 600)).foregroundStyle(W.ink)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .frame(maxHeight: .infinity)
                actions(id)
            }
            .padding(.top, 8)
            .id(i)
            .transition(.asymmetric(insertion: .opacity.combined(with: .offset(x: 24)), removal: .opacity.combined(with: .offset(x: -24))))
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 20)
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(W.paper.ignoresSafeArea())
    }

    private func next() {
        Haptic.tap()
        if i + 1 < steps.count { withAnimation(.easeOut(duration: 0.25)) { i += 1 } } else { onDone() }
    }

    private func title(_ s: Step) -> String {
        switch s {
        case .share: "Save from TikTok or Instagram"
        case .button: "Add the “Add to Cherry iOS” button"
        case .backtap: "Save recipes with a double tap"
        case .paste: "Let Cherry read the link"
        }
    }

    private func line(_ s: Step) -> String {
        switch s {
        case .share: "Tap Share on any recipe video, then Cherry. It lands in your cookbook, ready to cook."
        case .button: "One time only, in the Shortcuts app. Then a double tap on the back of your iPhone saves any recipe."
        case .backtap: "Copy the link of a video, then double tap the back of your iPhone. Cherry saves it, you keep watching."
        case .paste: "So your iPhone doesn’t ask every time you double tap."
        }
    }

    private func taps(_ s: Step) -> [String] {
        switch s {
        case .share: ["Open a recipe video", "Tap Share", "Tap More (…) if Cherry isn’t there", "Tap Cherry"]
        // Il comando nuovo si chiama "New Shortcut" (provato nel simulatore): va rinominato, se no nel menu del
        // tocco posteriore non si riconosce.
        case .button: ["Tap Open Shortcuts below", "Scroll down, tap Cherry", "Tap “Add to Cherry iOS”", "Tap “New Shortcut” at the top, then Rename", "Type “Add to Cherry iOS”, tap Done"]
        case .backtap: ["Open the Settings app", "Tap Accessibility", "Tap Touch", "Scroll down, tap Back Tap", "Tap Double Tap", "Tap Shortcuts, pick “Add to Cherry iOS”"]
        case .paste: ["Tap Open Settings below", "Tap Paste from Other Apps", "Choose Allow"]
        }
    }

    @ViewBuilder private func actions(_ s: Step) -> some View {
        VStack(spacing: 10) {
            if s == .button {
                Button {
                    if let u = URL(string: "shortcuts://create-shortcut") { openURL(u) }
                } label: { HStack(spacing: 6) { Text("Open Shortcuts"); Icon("external", size: 18) } }
                    .buttonStyle(Btn(kind: .cherry, height: 54, block: true))
                Button("Done, next step", action: next).font(W.body(16, weight: 600)).foregroundStyle(W.ink2).padding(.vertical, 6)
            } else if s == .paste {
                Button {
                    if let u = URL(string: UIApplication.openSettingsURLString) { openURL(u) }
                } label: { HStack(spacing: 6) { Text("Open Settings"); Icon("external", size: 18) } }
                    .buttonStyle(Btn(kind: .cherry, height: 54, block: true))
                Button("Done", action: next).font(W.body(16, weight: 600)).foregroundStyle(W.ink2).padding(.vertical, 6)
                Text("Or just say: “Hey Siri, add to Cherry.”").font(W.body(14)).foregroundStyle(W.mute)
                    .frame(maxWidth: .infinity)
            } else {
                Button { next() } label: { HStack(spacing: 6) { Text("Done, next step"); Icon("next", size: 18, stroke: 2.6) } }
                    .buttonStyle(Btn(kind: .cherry, height: 54, block: true))
            }
        }
    }
}
