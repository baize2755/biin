import Foundation

@main
enum EnrollmentChecks {
    static func main() throws {
        let token = UUID().uuidString
        let base: [String:Any] = [
            "platform":"ios", "channel":"apple", "id":"demo", "planId":"year", "amountCents":19900,
            "productId":"biin.year", "appAccountToken":token,
            "payload":["productId":"biin.year", "appAccountToken":token]
        ]
        let plan = EnrollmentPlan(id:"year", title:"年度", productId:"biin.year", months:12, priceCents:24900, amountCents:19900)
        func order(_ patch: [String:Any]) throws -> EnrollmentOrder {
            let data = try JSONSerialization.data(withJSONObject: base.merging(patch) { _, new in new })
            return try JSONDecoder().decode(EnrollmentOrder.self, from: data)
        }
        let valid = try order([:])
        precondition(valid.matches(plan))
        for patch: [String:Any] in [
            ["platform":"android"], ["channel":"alipay"], ["amountCents":19901], ["planId":"month"],
            ["productId":"biin.quarter"], ["appAccountToken":""], ["appAccountToken":UUID().uuidString],
            ["payload":["appAccountToken":token, "productId":"biin.quarter"]]
        ] {
            let candidate = try order(patch)
            precondition(!candidate.matches(plan))
        }
        let support = ContactChannels(email:"help@example.org", feishu:"https://example.feishu.cn/contact")
        precondition(support.mailURL?.scheme == "mailto" && support.feishuURL?.host == "example.feishu.cn")
        for bad in ["http://feishu.cn/", "https://feishu.cn.example.org", "https://foo@feishu.cn/", "javascript:alert(1)"] {
            let channels = ContactChannels(email:"help@example.org?body=unsafe", feishu:bad)
            precondition(channels.mailURL == nil && channels.feishuURL == nil)
        }
        precondition(NativeSnapshots.key("enroll",month:"",id:"") == nil)
        print("PASS iOS order binding, channel, price, public support link and cache checks")
    }
}
