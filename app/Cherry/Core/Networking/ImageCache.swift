import SwiftUI
import CryptoKit

enum ImageCache {
    private static let memory: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 400
        return cache
    }()

    private static let directory: URL = {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent("cherry-images", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()

    private static func fileURL(for url: URL) -> URL {
        fileURL(forKey: url.absoluteString)
    }

    private static func fileURL(forKey key: String) -> URL {
        let hash = SHA256.hash(data: Data(key.utf8))
            .map { String(format: "%02x", $0) }.joined()
        return directory.appendingPathComponent(hash).appendingPathExtension("img")
    }

    /// Solo ciò che è già in memoria: per disegnare subito, senza attese, le foto già viste.
    static func memoryImage(_ url: URL) -> UIImage? {
        memory.object(forKey: url.absoluteString as NSString)
    }

    /// Memoria → disco → rete (con salvataggio su disco).
    static func load(_ url: URL?) async -> UIImage? {
        guard let url else { return nil }
        let key = url.absoluteString as NSString

        if let cached = memory.object(forKey: key) { return cached }

        let file = fileURL(for: url)
        if let data = try? Data(contentsOf: file), let image = UIImage(data: data) {
            memory.setObject(image, forKey: key)
            return image
        }

        guard let (data, response) = try? await URLSession.shared.data(from: url),
              (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) ?? true,
              let image = UIImage(data: data)
        else { return nil }

        try? data.write(to: file, options: .atomic)
        memory.setObject(image, forKey: key)
        return image
    }

    /// Mette in cache una foto che abbiamo già in mano (appena scattata
    /// e caricata): senza, la ricetta appena salvata mostrerebbe il
    /// placeholder finché la stessa immagine non ritorna dalla rete.
    static func store(_ image: UIImage, for url: URL) {
        store(image, forKey: url.absoluteString)
    }

    /// Stessa cache, chiave libera: path Storage o `local://…`.
    static func store(_ image: UIImage, forKey key: String) {
        memory.setObject(image, forKey: key as NSString)
        guard let data = image.jpegData(compressionQuality: 0.85) else { return }
        try? data.write(to: fileURL(forKey: key), options: .atomic)
    }

    /// HTTP, path Firebase Storage, o foto locale appena scritta.
    static func loadAny(_ ref: String?) async -> UIImage? {
        guard let ref, !ref.isEmpty else { return nil }
        if ref.hasPrefix("http"), let url = URL(string: ref) {
            return await load(url)
        }

        let key = ref as NSString
        if let cached = memory.object(forKey: key) { return cached }

        let file = fileURL(forKey: ref)
        if let data = try? Data(contentsOf: file), let image = UIImage(data: data) {
            memory.setObject(image, forKey: key)
            return image
        }

        if ref.hasPrefix("local://") { return nil }
        if let image = await StorageUploader.download(ref) {
            memory.setObject(image, forKey: key)
            if let data = image.jpegData(compressionQuality: 0.85) {
                try? data.write(to: file, options: .atomic)
            }
            return image
        }
        return nil
    }

    /// Controllo sincrono: l'immagine è già nel bundle, in memoria o su disco?
    static func isCached(_ url: URL?) -> Bool {
        guard let url else { return true }
        let key = url.absoluteString as NSString
        if memory.object(forKey: key) != nil { return true }
        return FileManager.default.fileExists(atPath: fileURL(for: url).path)
    }

    /// Scarica in parallelo tutte le URL mancanti (idempotente se già in cache).
    static func preload(_ urls: [URL]) async {
        let pending = urls.filter { !isCached($0) }
        guard !pending.isEmpty else { return }
        await withTaskGroup(of: Void.self) { group in
            for url in pending {
                group.addTask { _ = await load(url) }
            }
        }
    }
}
