"""Configure the public Huawei IAP Client ID in an unmodified local release project."""
import json
from pathlib import Path
import re


def configure(path: Path, client_id: str) -> bool:
    if not re.fullmatch(r"[0-9]{6,32}", client_id):
        raise ValueError("请从华为开发者中心复制数字 Client ID，切勿使用密钥或签名密码。")
    source = path.read_bytes().decode("utf-8")
    manifest = json.loads(source)
    metadata = manifest["module"]["metadata"]
    entries = [item for item in metadata if item.get("name") == "client_id"]
    if entries:
        if len(entries) != 1 or entries[0].get("value") != client_id:
            raise ValueError("本地工程已配置其他 Client ID，请先核对华为应用身份。未改动文件。")
        return False
    anchor = '"name": "ohos.arkui.UIMaterial.state"'
    if source.count(anchor) != 1:
        raise ValueError("本地配置与柏应发行模板不同，请按 README 手工合并，未改动文件。")
    newline = "\r\n" if "\r\n" in source else "\n"
    block = newline.join(['"name": "client_id",', f'        "value": "{client_id}"', "      },", "      {", "        "])
    updated = source.replace(anchor, block + anchor)
    metadata.insert(0, {"name": "client_id", "value": client_id})
    if json.loads(updated) != manifest:
        raise ValueError("配置核对失败，未改动文件。")
    path.write_bytes(updated.encode("utf-8"))
    return True


if __name__ == "__main__":
    try:
        changed = configure(Path(__file__).resolve().parent / "entry/src/main/module.json5",
                            input("粘贴华为应用的 Client ID（公开数字编号，请勿输入密钥或密码）\n").strip())
        print("已写入本地工程，请在 DevEco Studio 中重新构建。" if changed else "本地配置已一致。")
    except (ValueError, KeyError, OSError) as error:
        raise SystemExit(str(error)) from error
