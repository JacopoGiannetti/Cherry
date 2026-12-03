import AppIntents
import FirebaseAuth
import UIKit

// "Add to Cherry" come azione dell'app (App Intents): compare da sola nell'app Comandi, con Siri,
// nel tasto Azione e nel menu del doppio tocco sul retro. È il gemello del comando iCloud del sito
// (che apre hellocherry.app), ma salva la ricetta senza aprire l'app: si resta su TikTok o Instagram.
//
// Il link: quello passato all'azione (menu Condividi di un comando) oppure quello copiato.
// Per leggere gli appunti senza aprire l'app serve "Incolla da altre app: Consenti" nelle
// Impostazioni di Cherry; altrimenti iOS lo chiede la prima volta.

struct AddToCherryIntent: AppIntent {
    // "iOS" nel nome: chi ha anche il comando del sito ("Add To Cherry", apre hellocherry.app) li distingue.
    static let title: LocalizedStringResource = "Add to Cherry iOS"
    static let description = IntentDescription("Save the TikTok or Instagram recipe you copied to your Cherry cookbook.")
    static let openAppWhenRun = false

    @Parameter(title: "Link")
    var link: URL?

    @MainActor
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let text = link?.absoluteString ?? UIPasteboard.general.string ?? ""
        guard let url = Kitchen.extractLink(text) else {
            return .result(dialog: "Copy a TikTok or Instagram link first, then try again.")
        }
        guard FirebaseBootstrap.isConfigured, Auth.auth().currentUser != nil else {
            return .result(dialog: "Open Cherry once to sign in, then try again.")
        }
        do {
            let r = try await WebAPI.importRecipe(url)
            return .result(dialog: r.existing ? "It's already in your cookbook." : "Saved to your cookbook. Cherry is reading the video.")
        } catch let e as ApiError where e.status == 402 {
            return .result(dialog: "Open Cherry to start your membership, then try again.")
        } catch let e as ApiError {
            return .result(dialog: IntentDialog(stringLiteral: e.message))
        }
    }
}

/// Le frasi per Siri e il nome nel menu dei comandi: pronte appena installata l'app, senza scaricare niente.
struct CherryShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddToCherryIntent(),
            phrases: ["Add to \(.applicationName)", "Save this recipe to \(.applicationName)"],
            shortTitle: "Add to Cherry iOS",
            systemImageName: "plus.circle.fill"
        )
    }
}
