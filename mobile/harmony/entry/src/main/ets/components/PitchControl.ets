import { FormDate, FormField, FormNote } from './FormFields';
import { DataRecord, formatMoney, text } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { SharePreview, sharePreview } from '../core/Studio';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';

@Component
struct PitchPeople {
  @Prop value: string = '';
  @Prop budget: string = '';
  @Prop selfCode: string = '';
  @Prop solo: boolean = false;
  change: (value: string) => void = (_v: string): void => {};

  private rows(): string[] {
    return this.value ? this.value.split('\n') : [];
  }

  private field(i: number, part: number): string {
    return (this.rows()[i] || '').split(' ')[part] || '';
  }

  private edit(i: number, code: string, percent: string): void {
    const rows = this.rows();
    if (i >= rows.length) return;
    rows[i] = code + ' ' + percent;
    this.change(rows.join('\n'));
  }

  private remove(i: number): void {
    const rows = this.rows();
    rows.splice(i, 1);
    this.change(rows.join('\n'));
  }

  private preview(): SharePreview {
    return sharePreview(this.value, this.budget, this.selfCode);
  }

  build() {
    Column({ space: 12 }) {
      Row({ space: 10 }) {
        Text('合伙人').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary')).layoutWeight(1)
        Button('添加伙伴').fontSize(15).constraintSize({ minHeight: 44 }).fontColor($r('app.color.accent'))
          .backgroundColor($r('app.color.accent_container')).enabled(this.rows().length < 12)
          .onClick(() => { this.change(this.rows().concat([' ']).join('\n')); })
      }.width('100%')
      ForEach(this.rows().map((_s: string, i: number): number => i), (i: number) => {
        Row({ space: 6 }) {
          TextInput({ text: this.field(i, 0), placeholder: '6 位柏应号' }).type(InputType.Number).maxLength(6)
            .height(50).layoutWeight(3).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface'))
            .fontSize(15).borderRadius(12).accessibilityText('伙伴 ' + String(i + 1) + ' 柏应号')
            .onChange((v: string) => { this.edit(i, v, this.field(i, 1)); })
          TextInput({ text: this.field(i, 1), placeholder: '比例' }).type(InputType.NUMBER_DECIMAL).maxLength(5)
            .height(50).layoutWeight(2).fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface'))
            .fontSize(15).borderRadius(12).accessibilityText('伙伴 ' + String(i + 1) + ' 承担百分比')
            .onChange((v: string) => { this.edit(i, this.field(i, 0), v); })
          Text('%').fontSize(15).fontColor($r('app.color.text_secondary'))
          Button('移除', { buttonStyle: ButtonStyleMode.TEXTUAL }).constraintSize({ minWidth: 46, minHeight: 48 })
            .fontSize(14).padding(5).fontColor($r('app.color.accent')).accessibilityText('移除伙伴 ' + String(i + 1))
            .onClick(() => { this.remove(i); })
        }.width('100%')
      }, (i: number): string => String(i))
      Column({ space: 7 }) {
        if (this.preview().error) {
          Text(this.preview().error).fontSize(15).lineHeight(23).fontColor($r('app.color.warning_text'))
        } else {
          ForEach(this.preview().codes, (code: string, i: number) => {
            Row({ space: 6 }) {
              Text(code + ' · ' + String(this.preview().bps[i] / 100) + '%').fontSize(15)
                .fontColor(i === 0 ? $r('app.color.accent') : $r('app.color.text_primary')).layoutWeight(1)
              if (this.preview().caps.length) {
                Text('¥' + formatMoney(this.preview().caps[i])).fontWeight(FontWeight.Medium)
                  .fontColor(i === 0 ? $r('app.color.accent') : $r('app.color.text_primary')).fontSize(17)
              }
            }.width('100%')
          }, (code: string): string => code)
          Text(!this.value ? '我方自行承担，可另行采购伙伴的服务。' :
            this.solo ? '以上为中选后上限。未中选或取消由我方独自承担' +
            (this.preview().budget ? '，上限 ¥' + formatMoney(this.preview().budget) : '') + '。' :
            '以上为承担上限。未中选也按比例共担，实际金额以验收为准。')
            .fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
        }
      }.width('100%').padding(14).borderRadius(16).alignItems(HorizontalAlign.Start)
        .backgroundColor($r('app.color.accent_container'))
    }.width('100%').margin({ bottom: 16 })
  }
}

@Component
export struct PitchControl {
  @Prop budget: string = '';
  @Prop selfCode: string = '';
  @Prop solo: boolean = false;
  @Prop field: DataRecord = {};
  @Prop value: string = '';
  change: (value: string) => void = (_v: string): void => {};

  private choices(): SelectOption[] {
    return recordArray(this.field, 'options').map((a: DataRecord): SelectOption => {
      const choice: SelectOption = { value: text(a, 'label') };
      return choice;
    });
  }

  private currentLabel(): string {
    const row = recordArray(this.field, 'options').find((a: DataRecord): boolean => text(a, 'value') === this.value);
    return row ? text(row, 'label') : '请选择';
  }

  private chooseDay(): void {
    this.getUIContext().showDatePickerDialog({
      start: calendarStart(), end: calendarEnd(), selected: pickerDate(this.value),
      lunar: false, showTime: false, mode: DatePickerMode.DATE,
      onDateAccept: (date: Date): void => { this.change(pickedValue(date)); }
    });
  }

  build() {
    Column() {
      if (text(this.field, 'kind') === 'check') {
        Button({ type: ButtonType.Normal }) {
          Row({ space: 10 }) {
            Stack() {
              Circle().width(22).height(22).fill(this.value === 'true' ? $r('app.color.accent') : Color.Transparent)
                .stroke($r('app.color.accent')).strokeWidth(1.5)
              if (this.value === 'true') {
                SymbolGlyph($r('sys.symbol.checkmark')).fontSize(15).fontColor([$r('app.color.contract_on_action')])
              }
            }.accessibilityLevel('no')
            Text(text(this.field, 'label')).fontSize(16).fontColor($r('app.color.text_primary')).layoutWeight(1)
          }.width('100%')
        }.constraintSize({ minHeight: 50 }).padding(12).borderRadius(14).width('100%')
          .backgroundColor($r('app.color.accent_container'))
          .accessibilityText((this.value === 'true' ? '已勾选' : '未勾选') + '，' + text(this.field, 'label'))
          .onClick(() => { this.change(this.value === 'true' ? 'false' : 'true'); })
      } else if (text(this.field, 'key') === 'people') {
        PitchPeople({ value: this.value, budget: this.budget, selfCode: this.selfCode, solo: this.solo,
          change: (v: string): void => { this.change(v); } })
      } else if (text(this.field, 'kind') === 'long') {
        FormNote({ label: text(this.field, 'label'), value: this.value,
          placeholder: '请填写' + text(this.field, 'label'), onValueChange: (v: string): void => { this.change(v); } })
      } else if (text(this.field, 'kind') === 'date') {
        FormDate({ label: text(this.field, 'label'), value: this.value, optional: this.field['required'] !== true,
          onPick: () => { this.chooseDay(); }, onClear: () => { this.change(''); } })
      } else if (text(this.field, 'kind') === 'choice') {
        Text(text(this.field, 'label')).fontSize(14).fontColor($r('app.color.text_secondary')).width('100%')
        Select(this.choices()).value(this.currentLabel()).font({ size: 16 }).constraintSize({ minHeight: 50 })
          .width('100%').margin({ top: 8, bottom: 20 })
          .onSelect((i: number): void => {
            const row = recordArray(this.field, 'options')[i];
            if (row) this.change(text(row, 'value'));
          })
      } else {
        FormField({ label: text(this.field, 'label'), value: this.value,
          placeholder: this.field['required'] === true ? '请填写' : '选填',
          inputType: text(this.field, 'kind') === 'amount' ? InputType.NUMBER_DECIMAL :
            text(this.field, 'kind') === 'number' ? InputType.Number : InputType.Normal,
          onValueChange: (v: string): void => { this.change(v); } })
      }
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
