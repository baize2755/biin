// Compile with Biin/WorkspaceModule.swift and Biin/NativeWorkspace.swift.
import Foundation

@main
struct NativeDeskChecks {
    static func main() throws {
        typealias Partner = PitchAllocation.Partner
        let north = Partner(code: "123456", proportion: "10")
        let qing = Partner(code: "654321", proportion: "30")
        let owner = "567890"
        let shares = try PitchAllocation.preview([north, qing], owner: owner, budget: "10000")
        precondition(shares.limits == [600000, 100000, 300000])
        precondition(shares.percentages == [6000,1000,3000])
        let cent = try PitchAllocation.preview([Partner(code: "123456", proportion: "50")], owner: owner, budget: "0.01")
        precondition(cent.limits == [1,0])
        let split = try PitchAllocation.preview([Partner(code: "123456", proportion: "33.33"), qing], owner: owner, budget: "8000.27")
        precondition(split.limits.reduce(0, +) == 800027)
        for pair in [[north,north],[Partner(code: owner, proportion: "1")],
                     [Partner(code: "111111", proportion: "90"),north],
                     [Partner(code: "123456", proportion: "0.001")],
                     [Partner(code: "12345", proportion: "70")],
                     (100000...100012).map({ Partner(code: String($0), proportion: "1") })] {
            precondition((try? PitchAllocation.preview(pair, owner: owner, budget: "99")) == nil)
        }
        for invalid in ["-1","0","1000000000","NaN","2.125","2e3"] {
            precondition((try? PitchAllocation.preview([], owner: owner, budget: invalid)) == nil)
        }
        let page = try JSONDecoder().decode(WorkspaceReply.self, from: Data(#"""
        {"ok":true,"status":200,"error":"","title":"线索","subtitle":"","revision":2,"canWrite":true,
         "metrics":[],"items":[],"taskRevision":3,"participants":[{"id":"1","name":"成员"}],
         "lead":{"id":"101","title":"文案","phase":"quote","status":"open",
                 "timeline":[{"id":"2","title":"跟进","stamp":"2026-08-06","note":"稿件审核"}]},
         "pitch":{"code":"local","item":{"id":"201","owner":"local","source":"101","title":"受邀","version":4},
                  "forms":[{"kind":"entry","label":"交付","hint":"","section":"资金","subject":"结算",
                    "fields":[{"key":"amount","label":"金额","kind":"amount","value":"2000","required":true,"options":[]}],
                    "extra":{"loss":"shared","invitees":[],"task":"301","entry":"401","to":"302","type":"service"}}]},
         "raw":{"me":{"code":"123456"},"revision":"network_1","orders":[
            {"id":"a","from":"654321","to":"123456","status":"invited"},
            {"id":"b","from":"654321","to":"123456","status":"accepted","projectId":"p","projectView":{"allowCost":true}},
            {"id":"c","from":"654321","to":"123456","status":"approved"},
            {"id":"d","from":"654321","to":"123456","status":"paid"}]},
         "paid":false,"closed":true}
        """#.utf8))
        guard let pitch = page.pitch, let action = pitch.forms?.first, let state = page.raw else { fatalError() }
        precondition(page.taskRevision == 3 && page.participants?.first?.id == "1")
        precondition(page.lead?.stage == "quote" && page.lead?.events.first?.note == "稿件审核")
        let fields = ["amount":"2000","owner":"wrong"]
        let command = try action.command(result:pitch, audience:"local", origin:"", values:fields, requestID:UUID().uuidString)
        precondition(command["leadId"] as? String == "101" && command["id"] as? String == "201")
        precondition(command["version"] as? Int == 4 && command["loss"] as? String == "shared")
        precondition(command["values"] as? [String:String] == ["amount":"2000"])
        precondition(command["task"] as? String == "301" && command["entry"] as? String == "401")
        precondition((try? action.command(result:pitch,audience:"network",origin:"",values:[:],requestID:"")) == nil)
        precondition(JSONSerialization.isValidJSONObject(command))
        precondition(state.code == north.code && state.revision == "network_1")
        let orders = state["orders"].rows
        precondition(orders[0].orderActions(for:north.code).contains("quote"))
        precondition(!orders[0].orderActions(for:qing.code).contains("quote"))
        precondition(orders[1].orderActions(for:north.code).contains("costSubmit"))
        precondition(orders[1].orderActions(for:owner).isEmpty)
        precondition(orders[2].orderActions(for:qing.code).contains("pay"))
        precondition(orders[3].orderActions(for:north.code).contains("receipt"))
        let id = String(repeating:"a",count:32)
        for (p,c) in [("ios","apple"),("harmony","huawei"),("ios","wechat"),("web","apple")] {
            precondition(PendingMerchantOrder(id:id,channel:c,platform:p,wechatH5:false) == nil)
        }
        precondition(PendingMerchantOrder(id:"bad",channel:"wechat",platform:"web",wechatH5:true) == nil)
        let web = PendingMerchantOrder(id:id,channel:"wechat",platform:"web",wechatH5:true)!
        precondition(web.wechatH5 && web.payload["originalPlatform"] as? String == "web")
        precondition(web.payload["confirmed"] as? Bool == true && web.outcome(page).contains("已关闭"))
        let android = PendingMerchantOrder(id:id,channel:"alipay",platform:"android",wechatH5:true)!
        precondition(!android.wechatH5)
        let cache = try JSONEncoder().encode(LastPage(page, at: Date()))
        let contents = String(decoding:cache, as:UTF8.self)
        precondition(!contents.contains("network_1") && !contents.contains("稿件审核") && !contents.contains("invitees"))
        print("PASS iOS native lead timeline, pitch allocation and actions, network roles, merchant cancellation, cache isolation")
    }
}
