import Foundation

@main
enum WorkspaceAddressTests {
    static func main() throws {
        let valid = [
            ("studio.example.org", "https://studio.example.org"),
            (" https://STUDIO.Example.org:443/ ", "https://studio.example.org"),
            ("studio.example.org:8443", "https://studio.example.org:8443"),
            ("xn--bcher-kva.example", "https://xn--bcher-kva.example")
        ]
        for (input, expected) in valid {
            let address = try WorkspaceAddress(input)
            precondition(address.root.absoluteString == expected, input)
            precondition(address.accessPage.absoluteString == expected + "/ledger/access/", input)
        }

        let invalid = [
            "", "http://studio.example.org", "//studio.example.org", "localhost", "127.0.0.1",
            "0177.0000.0000.0001", "0x7f.0x00.0x00.0x01", "0x7f.1", "https://[::1]",
            "studio.example.org.", "studio..example.org", "-studio.example.org",
            "studio.example.org:0", "studio.example.org:65536", "studio.example.org:",
            "user:password@studio.example.org", "studio.example.org/path", "studio.example.org/#setup=test",
            "studio.example.org/?x=1", "studio.example.org\\redirect", "%73tudio.example.org", "studio.example.org//"
        ]
        for input in invalid {
            precondition((try? WorkspaceAddress(input)) == nil, input)
        }

        let address = try WorkspaceAddress("studio.example.org:8443")
        let allowed = [
            "https://studio.example.org:8443/ledger/access/",
            "https://studio.example.org:8443/ledger/#projects",
            "https://studio.example.org:8443/ledger/portal/"
        ]
        let forbidden = [
            "https://studio.example.org/ledger/",
            "https://studio.example.org.evil.example:8443/ledger/",
            "https://user@studio.example.org:8443/ledger/",
            "http://studio.example.org:8443/ledger/",
            "https://studio.example.org:8443/admin/",
            "https://studio.example.org:8443/ledger/internal/summary",
            "https://studio.example.org:8443/ledger/%2e%2e/admin/",
            "https://studio.example.org:8443/ledger/access/?next=example"
        ]
        for input in allowed {
            precondition(address.allowsDocument(URL(string: input)!), input)
        }
        for input in forbidden {
            precondition(!address.allowsDocument(URL(string: input)!), input)
        }
        precondition(address.isDownload(URL(string: "https://studio.example.org:8443/ledger/api/files/one")!))
        precondition(!address.isDownload(URL(string: "https://other.example.org:8443/ledger/api/files/one")!))
        precondition(address.isWorkspaceBlob(URL(string: "blob:https://studio.example.org:8443/f7eefc2a-5d7f-49b0-bfc0-fe93fc29b9d7")!))
        precondition(!address.isWorkspaceBlob(URL(string: "blob:https://other.example.org:8443/f7eefc2a-5d7f-49b0-bfc0-fe93fc29b9d7")!))
        print("PASS \(valid.count + invalid.count + allowed.count + forbidden.count + 4) iOS Foundation workspace address cases")
    }
}
