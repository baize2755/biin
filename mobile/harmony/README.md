# 柏应工作台 · HarmonyOS

鸿蒙工作台以用户提供的片场账本 2.2.3 原生工程为基础，使用 ArkTS、ArkUI 和 HarmonyOS API 26。项目、账务和协作使用同一个 OPC 工作室账号及账套。

## 工作台入口

| 入口 | 收录功能 |
| --- | --- |
| 总览与快记 | 工作室概览、快捷记账卡片、凭证录入、待同步草稿 |
| 项目 | 项目列表与编辑、排期、全周期、增项、报价和费用情况 |
| 流水与往来 | 业务流水、往来方、凭证附件和记账；由云端校验记录版本、月锁及权限 |
| 合同与打印 | 合同、模板、签署原件、合同标签编辑、二维码和德佟打印 |
| 报销与附件 | 报销单、外部填写链接、待核对、付款、核销和凭证识别；PDF、图片及 DOCX 预览、保存和工作台 PDF 导出 |
| 我的 | 柏应协作网络入口、完整工作台、主动退出、同步和本机应用锁 |

协作入口打开当前工作室内的柏应工作台协作页，可依已有权限访问成员、邀请、委托及项目共享。原生项目、合同和报销等功能直接复用工作台接口。界面使用靛蓝主题，配备深浅色、系统安全区与减少动态效果选项。

## 本机准备与构建

1. 准备 DevEco Studio 和 HarmonyOS API 26 SDK。使用仓库根目录作为以下命令的运行目录。
2. 从用户提供的 **FilmLedger-HarmonyOS-2.2.3-API26-Source.zip** 导入德佟打印 HAR。脚本核对源包中指定的条目和 SHA-256，并把它放进项目忽略的本机依赖目录。

```sh
python3 mobile/harmony/prepare_printer_sdk.py /path/to/FilmLedger-HarmonyOS-2.2.3-API26-Source.zip
```

3. 在 DevEco Studio 打开 `mobile/harmony`，选择 `entry / default`，同步依赖。按目标设备配置本机调试签名。
4. 在真机填写 OPC 工作室的 HTTPS 根地址和已开通账户。当前支持系统信任的 DNS 域名，可指定端口。用独立的测试工作室、合成凭证和实际打印机验收。

研发包名为 `com.biin.workspace`，正式分发的包名和签名主体待确认。已保存的会话使用系统安全存储，离线账套快照和草稿按工作台、账号及权限分区。项目使用新应用的加密数据库，旧片场账本设备中的本地草稿和登录信息需要另行确认迁移方案。外部模型识别使用 OPC 服务端已配置的模型。

## 可在 Cloud 复验

```sh
node mobile/harmony/scripts/test-parity.mjs
node --test mobile/harmony/tests/*.test.mjs
npm run typecheck
npm test
```

从仓库根目录安装 Node.js 锁定依赖后运行。真实服务端契约测试在回环 HTTPS 网关使用合成账号，需要 OpenSSL。原生 SDK 构建、设备上的 PDF 打印和蓝牙或星闪打印需要 DevEco 与实机。

GitHub 保存源码和评审记录。签名与设备验收完成后，按 [发布流程](../../docs/RELEASE_PROCESS.md) 生成相应的源码包、鸿蒙发行包、清单和 SHA-256 校验文件，再交由豆包 Work 同步至 Gitee。成员安装说明跟随已回读的具体发行版本。
