import Foundation
import FirebaseFirestore

// Le poche scritture che l'app fa fuori da WebStore (Web/Data.swift): campi del documento utente.
enum FirestoreService {
    static var db: Firestore { Firestore.firestore(database: AppConfig.firestoreDatabaseID) }

    static func setUserFields(_ uid: String, _ fields: [String: Any]) {
        guard FirebaseBootstrap.isConfigured else { return }
        db.document("users/\(uid)").setData(fields, merge: true)
    }
}
