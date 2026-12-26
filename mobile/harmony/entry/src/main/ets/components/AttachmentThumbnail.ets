import { appController as app } from '../services/AppController';
import { text } from '../core/LedgerCore';

// Only a visible attachment can request a small derivative. Original files stay
// behind the existing explicit preview action, even against an older server.
@Component
export struct AttachmentThumbnail {
  @Prop @Watch('resetPreview') fileId: string = '';
  @Prop fileName: string = '';
  @Prop compact: boolean = false;
  @StorageLink('locked') @Watch('resetPreview') locked: boolean = true;
  @StorageLink('appVisible') @Watch('resetPreview') foreground: boolean = true;
  @State picture: string = '';
  @State excerpt: string = '';
  @State unavailable: boolean = false;
  private inView: boolean = false;
  private sequence: number = 0;
  private delayId: number = -1;

  aboutToDisappear(): void {
    this.inView = false;
    this.resetPreview();
  }

  resetPreview(): void {
    this.sequence++;
    if (this.delayId !== -1) clearTimeout(this.delayId);
    this.delayId = -1;
    this.picture = '';
    this.excerpt = '';
    this.unavailable = false;
    if (!this.inView || this.locked || !this.foreground || !this.fileId || !app.scope) return;
    const ticket = this.sequence;
    this.delayId = setTimeout(() => {
      this.delayId = -1;
      this.fetchPreview(ticket);
    }, 140);
  }

  async fetchPreview(ticket: number): Promise<void> {
    if (ticket !== this.sequence || this.locked || !this.foreground || !this.inView) return;
    const scope = app.scope;
    const client = app.client;
    const id = this.fileId;
    try {
      const value = await client.attachmentThumbnail(id);
      if (ticket !== this.sequence || scope !== app.scope || client !== app.client || id !== this.fileId ||
        this.locked || !this.foreground || !this.inView) return;
      const image = text(value, 'base64');
      if (text(value, 'previewKind') === 'image' && text(value, 'mime') === 'image/jpeg' && image && image.length <= 350000) {
        this.picture = 'data:image/jpeg;base64,' + image;
      } else if (text(value, 'previewKind') === 'text' && text(value, 'text')) {
        this.excerpt = text(value, 'text').slice(0, 420);
      } else {
        this.unavailable = true;
      }
    } catch {
      if (ticket === this.sequence) this.unavailable = true;
    }
  }

  build() {
    Column() {
      if (this.picture) {
        Image(this.picture).width('100%').height('100%').objectFit(ImageFit.Contain)
          .backgroundColor(Color.White).accessibilityText(this.fileName + '，附件预览')
      } else if (this.excerpt) {
        Text(this.excerpt).width('100%').fontColor($r('app.color.text_primary')).fontSize(this.compact ? 11 : 13)
          .lineHeight(this.compact ? 16 : 21).maxLines(this.compact ? 3 : 6).textOverflow({ overflow: TextOverflow.Ellipsis })
          .padding(this.compact ? 4 : 14)
      } else {
        SymbolGlyph($r('sys.symbol.doc_text')).fontSize(22).fontColor([$r('app.color.text_secondary')]).accessibilityLevel('no')
        if (!this.compact) {
          Text(this.unavailable ? '点开查看原件' : '附件预览').fontColor($r('app.color.text_secondary')).fontSize(12).margin({ top: 5 })
        }
      }
    }
    .width(this.compact ? 88 : '100%').height(this.compact ? 64 : (this.unavailable ? 74 : 174))
    .justifyContent(FlexAlign.Center).backgroundColor($r('app.color.input_surface')).borderRadius(12).clip(true)
    .onVisibleAreaChange([0.0], (shown: boolean, ratio: number) => {
      const visible = shown && ratio > 0;
      if (visible === this.inView) return;
      this.inView = visible;
      this.resetPreview();
    })
  }
}
