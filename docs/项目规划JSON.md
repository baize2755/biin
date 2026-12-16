# 组队方案的数据格式

## 豆包返回的 JSON

3.4.2 在 lib/partner-plan.mjs 按本次勾选的伙伴生成 baice.assignment.v2 结构。顶层只有 schemaVersion、summary、steps、gaps、assignments。assignments 的键必须与候选代号完全相同。每个键下只允许空数组或一份委托，多项服务合并到该委托的 lines 中。示例中未给第二家分配工作。

```json
{"schemaVersion":"baice.assignment.v2","summary":"拍摄产品主镜头","steps":["确认通告"],"gaps":[],"assignments":{"P01":[{"title":"产品拍摄","scope":"完成主要镜头","reason":"档期匹配","start":"2026-12-18","end":"2026-12-18","lines":[{"id":"P01-S01","qty":1}]}],"P02":[]}}
```

编号只在本次请求有效。服务代号带伙伴前缀，重复键、跨伙伴代号或无效数量都不能直接入单。可纠正的模型格式错误最多自动修正一次。仍失败则保留待处理草稿，由用户重试。接口不支持严格模式时仍在原 Agent Plan 通道请求 JSON，工作台继续执行结构与业务校验。工作台从伙伴报价计算金额，外发前需要人工确认。

## 工作台内的草稿

经校验后再转换为 lib/plan-schema.mjs 的 baice.plan.v1，以兼容既有草稿和费用计算。

| JSON 字段 | 用途 |
| --- | --- |
| schemaVersion | 固定为 baice.plan.v1 |
| summary | 内部执行方案 |
| steps、gaps | 内部步骤、需补能力与外采建议，分别为字符串数组 |
| orders[].code | 本轮候选人的代号，在工作台映射回伙伴 |
| orders[].title、scope | 委托名与工作说明，可在发送前编辑 |
| orders[].reason | 内部选择依据 |
| orders[].start、end | 任务开始和结束日期 |
| orders[].lines[].id、qty | 候选服务代号和正整数数量 |

编号 P01 和 S01 只在当前请求及其所选伙伴范围内有效。工作台按原始公开报价相乘再求和，不采用模型定价。对外发送前仍校验实际伙伴及服务。该格式可为将来的向量检索提供有边界的文本字段，当前不会另行生成向量或将资料传给其他模型。
