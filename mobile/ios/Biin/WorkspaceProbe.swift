import Foundation

final class WorkspaceProbe: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    static func verify(_ address: WorkspaceAddress) async throws {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 12
        configuration.timeoutIntervalForResource = 18
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        let session = URLSession(configuration: configuration, delegate: WorkspaceProbe(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }

        var request = URLRequest(url: address.accessPage, cachePolicy: .reloadIgnoringLocalCacheData)
        request.setValue("text/html", forHTTPHeaderField: "Accept")
        let (bytes, reply) = try await session.bytes(for: request)
        guard let response = reply as? HTTPURLResponse,
              response.statusCode == 200,
              response.mimeType?.lowercased() == "text/html",
              let final = response.url, address.isSameOrigin(final),
              WorkspaceAddress.path(of: final) == "/ledger/access/" else {
            throw WorkspaceConnectionError.accessPage
        }
        var content = Data()
        for try await byte in bytes {
            guard content.count < 200_000 else { throw WorkspaceConnectionError.accessPage }
            content.append(byte)
        }
        let page = String(decoding: content, as: UTF8.self)
        guard page.contains("access.js"), page.contains("name=\"username\""), page.contains("name=\"password\"") else {
            throw WorkspaceConnectionError.accessPage
        }
    }
}
