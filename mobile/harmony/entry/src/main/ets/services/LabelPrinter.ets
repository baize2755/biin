import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit'
import { BusinessError } from '@kit.BasicServicesKit'
import { image } from '@kit.ImageKit'
import {
  LPAPI, DzLPAPIAlignment, DzLPAPIEccLevel, DzLPAPIFontStyle,
  DzLPAPIPrinterInfo, DzLPAPIWrapMode
} from 'dz-lpapi'
import { LabelLayout } from '../core/ContractLabels'

export type PrinterTransport = 'ble' | 'sle'

export interface LabelPrinterDevice {
  id: string
  name: string
}

export interface LabelPrintResult {
  completed: number
  message: string
}

const SCAN_MS: number = 10000
const CONNECT_MS: number = 18000
const PRINT_MS: number = 30000
export const LABEL_COPY_LIMIT: number = 5

export class LabelPrinter {
  private api?: LPAPI
  private connectedId: string = ''
  private connectionEpoch: number = 0
  private connecting: boolean = false
  private printing: boolean = false
  private cancelDiscovery?: () => void
  private observer?: (name: string) => void

  attach(context: common.UIAbilityContext): void {
    if (!this.api) {
      this.api = LPAPI.getInstance()
      this.api.setUIAbilityContext(context)
      this.api.setDebug(false)
      this.api.enableUSBModule(false)
    }
  }

  setObserver(listener?: (name: string) => void): void {
    this.observer = listener
  }

  get connected(): string {
    return this.api?.isPrinterOpened() ? this.api.getPrinterInfo()?.deviceName || '标签打印机' : ''
  }

  private sdk(): LPAPI {
    const current = this.api
    if (!current) throw new Error('打印服务还未就绪，请重新打开打印页面')
    return current
  }

  private async allowAccess(context: common.UIAbilityContext, transport: PrinterTransport): Promise<void> {
    const permission: Permissions = transport === 'ble'
      ? 'ohos.permission.ACCESS_BLUETOOTH' : 'ohos.permission.ACCESS_NEARLINK'
    const authority = abilityAccessCtrl.createAtManager()
    const outcome = await authority.requestPermissionsFromUser(context, [permission])
    if (outcome.authResults[0] !== abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED) {
      throw new Error(transport === 'ble' ? '允许蓝牙访问后即可搜索打印机' : '允许星闪访问后即可搜索打印机')
    }
  }

  async discover(context: common.UIAbilityContext, transport: PrinterTransport,
    onDevices: (devices: LabelPrinterDevice[]) => void): Promise<void> {
    if (this.printing || this.connecting) throw new Error('请等当前打印机操作完成')
    this.stopScan()
    this.attach(context)
    const api = this.sdk()

    return new Promise<void>((resolve, reject) => {
      const found: Map<string, LabelPrinterDevice> = new Map()
      let ended = false
      let started = false
      let timer: number = -1
      const finish = (error?: Error): void => {
        if (ended) return
        ended = true
        clearTimeout(timer)
        this.cancelDiscovery = undefined
        if (started) {
          try { api.stopScan() } catch (_) {}
        }
        if (error) reject(error)
        else resolve()
      }
      this.cancelDiscovery = () => { finish() }

      this.allowAccess(context, transport).then(() => {
        if (ended) return
        api.enableBLEModule(transport === 'ble')
        api.enableSLEModule(transport === 'sle')
        timer = setTimeout(() => { finish(new Error('搜索超时，请确认打印机已开机并重试')) }, SCAN_MS + 3500)
        api.readyEnvironment((error: BusinessError) => {
          if (ended) return
          if (error) {
            finish(new Error(transport === 'ble'
              ? '打开手机蓝牙和打印机后再搜索。' : '打开手机星闪和打印机后再搜索。'))
            return
          }
          try {
            started = true
            api.scanPrinters({
              scanTime: SCAN_MS,
              onScan: (devices: DzLPAPIPrinterInfo[]) => {
                if (ended) return
                for (const device of devices) {
                  if (device.deviceId) found.set(device.deviceId, {id:device.deviceId, name:device.deviceName || '标签打印机'})
                }
                onDevices(Array.from(found.values()))
              },
              onScanFinish: () => { finish() },
              onError: (_err: BusinessError) => { finish(new Error('搜索打印机失败，请靠近设备后重试')) }
            })
          } catch (_) {
            finish(new Error('当前设备暂时无法搜索打印机'))
          }
        })
      }).catch((error: Error) => { finish(error) })
    })
  }

  stopScan(): void {
    if (this.cancelDiscovery) this.cancelDiscovery()
  }

  async connect(device: LabelPrinterDevice): Promise<string> {
    if (this.printing || this.connecting) throw new Error('请等当前打印机操作完成')
    if (this.connectedId === device.id && this.connected) return this.connected
    const api = this.sdk()
    this.stopScan()
    this.connecting = true
    try {
      if (this.connected) await this.closePrinter()
      return await this.openPrinter(api, device)
    } finally {
      this.connecting = false
    }
  }

  private openPrinter(api: LPAPI, device: LabelPrinterDevice): Promise<string> {
    const epoch = ++this.connectionEpoch
    this.connectedId = device.id

    return new Promise<string>((resolve, reject) => {
      let finished: boolean = false
      const settle = (success: boolean): void => {
        if (finished) return
        finished = true
        clearTimeout(timer)
        if (success && api.isPrinterOpened()) {
          const name = this.connected || device.name
          this.observer?.(name)
          resolve(name)
        } else {
          this.connectedId = ''
          try { api.closePrinter() } catch (_) {}
          this.observer?.('')
          reject(new Error('连接没有完成，请确认打印机已开机并靠近手机'))
        }
      }
      const timer = setTimeout(() => { settle(false) }, CONNECT_MS)
      try {
        api.openPrinter({
          deviceId: device.id,
          onConnect: (success: boolean) => { settle(success) },
          onDisconnect: () => {
            if (this.connectionEpoch === epoch && this.connectedId === device.id) {
              this.connectedId = ''
              this.observer?.('')
            }
            if (!finished) settle(false)
          }
        })
      } catch (_) {
        settle(false)
      }
    })
  }

  async disconnect(): Promise<void> {
    if (this.printing || this.connecting) throw new Error('请等当前打印机操作完成')
    this.connecting = true
    try { await this.closePrinter() }
    finally { this.connecting = false }
  }

  private async closePrinter(): Promise<void> {
    const api=this.sdk()
    if (!api.isPrinterOpened()) return
    const epoch = this.connectionEpoch
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => { reject(new Error('连接还在关闭，请稍后再试')) }, 4000)
      try {
        api.closePrinter(() => {
          clearTimeout(timer)
          if (epoch === this.connectionEpoch) {
            this.connectedId = ''
            this.observer?.('')
          }
          resolve()
        })
      } catch (_) {
        clearTimeout(timer)
        reject(new Error('暂时无法断开打印机连接'))
      }
    })
  }

  private render(layout: LabelLayout, printMode: boolean): image.PixelMap {
    const api = this.sdk()
    const started = api.startDraw({
      labelWidth:layout.width, labelHeight:layout.height,
      printMode, orientation:0, color:'#000000', backgroundColor:'#FFFFFF'
    })
    if (!started) throw new Error('标签绘图初始化失败')
    let bitmap: image.PixelMap | undefined
    let qr: boolean = false
    let text: boolean = true
    try {
      qr = api.drawQRCode({
        text:layout.qrText, x:layout.qrX, y:layout.qrY, width:layout.qrSize, height:layout.qrSize,
        eccLevel:DzLPAPIEccLevel.Middle, color:'#000000', bgColor:'#FFFFFF'
      })
      for (const item of layout.text) {
        const drawn = api.drawText({
          text:item.text, x:item.x, y:item.y, width:item.width, height:item.height,
          fontHeight:item.fontHeight, fontStyle:item.bold ? DzLPAPIFontStyle.BOLD : DzLPAPIFontStyle.REGULAR,
          wrapMode:DzLPAPIWrapMode.NONE, autoShrink:true, horizontalAlignment:DzLPAPIAlignment.START,
          verticalAlignment:DzLPAPIAlignment.CENTER, color:'#000000'
        })
        text = text && drawn
      }
    } catch (_) {
      text = false
    } finally {
      bitmap = api.endDraw()
    }
    if (!bitmap || !qr || !text) {
      if (bitmap) bitmap.release()
      throw new Error('标签没有绘制完整，请重新打开预览')
    }
    return bitmap
  }

  preview(layout: LabelLayout): image.PixelMap {
    if (this.printing) throw new Error('打印中，稍后可重新预览')
    return this.render(layout, false)
  }

  private async send(pixelMap: image.PixelMap): Promise<void> {
    const api = this.sdk()
    await new Promise<void>((resolve, reject) => {
      let done = false
      const finish = (message: string): void => {
        if (done) return
        done = true
        clearTimeout(timer)
        if (message) reject(new Error(message))
        else resolve()
      }
      const timer = setTimeout(() => {
        finish('打印机没有回报结果，请核对出纸再补打')
        try { api.cancelPrint() } catch (_) {}
      }, PRINT_MS)
      try {
        api.printImageData({
          pixelMap,
          onSuccess: () => { finish('') },
          onFail: (message: string) => { finish(message || '请检查打印机纸仓和连接') }
        }).catch((_error: Error) => { finish('打印请求中断，请核对出纸再补打') })
      } catch (_) {
        finish('无法发送标签，请检查打印机连接')
      }
    })
  }

  async print(layout: LabelLayout, copies: number, canContinue: () => boolean): Promise<LabelPrintResult> {
    if (this.printing || this.connecting) throw new Error('请等当前打印机操作完成')
    if (!Number.isInteger(copies) || copies < 1 || copies > LABEL_COPY_LIMIT) {
      throw new Error('请选择 1–' + LABEL_COPY_LIMIT + ' 张标签')
    }
    if (!this.connected) throw new Error('请先连接标签打印机')
    this.stopScan()
    this.printing = true
    let bitmap: image.PixelMap | undefined
    let completed = 0
    try {
      bitmap = this.render(layout, true)
      while (completed < copies) {
        if (!canContinue()) return {completed, message:'打印已暂停，已确认 ' + completed + ' 张'}
        await this.send(bitmap)
        completed += 1
      }
      return {completed, message:'已打印 ' + completed + ' 张'}
    } catch (error) {
      const cause = (error as Error).message || '请检查打印机'
      const prefix = completed ? '已确认 ' + completed + ' 张，其余请核对' : '打印未确认完成'
      return {completed, message:prefix + '。' + cause}
    } finally {
      try { if (bitmap) await bitmap.release() } catch (_) {}
      this.printing = false
    }
  }

}

export const labelPrinter: LabelPrinter = new LabelPrinter()
