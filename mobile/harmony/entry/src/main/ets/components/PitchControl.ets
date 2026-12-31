import { FormDate, FormField, FormNote } from './FormFields';
import { DataRecord, text } from '../core/LedgerCore';
import { recordArray } from '../core/ContractForms';
import { shareHint } from '../core/Studio';
import { calendarStart, calendarEnd, pickerDate, pickedValue } from '../core/DateFields';

@Component
export struct PitchControl {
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
      } else if (text(this.field, 'kind') === 'long') {
        if (text(this.field, 'key') === 'people') {
          Text(shareHint(this.value)).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
            .width('100%').margin({ bottom: 10 })
        }
        FormNote({ label: text(this.field, 'label'), value: this.value,
          placeholder: text(this.field, 'key') === 'people' ? '123456 10\n234567 30' : '请填写' + text(this.field, 'label'),
          onValueChange: (v: string): void => { this.change(v); } })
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
