import { appController as app } from '../services/AppController';
import { nearbyCity } from '../services/WeatherLocation';
import { weatherPreferenceKey } from '../services/HomePreferences';
import { DataRecord, LedgerError } from '../core/LedgerCore';
import { chinaToday, scheduleDayLabel } from '../core/ProjectDisplay';
import {
  homeText, BRIEF_API, WEATHER_API, DailyBrief, LocalWeather, cityName, dailyBrief, localGreeting, localWeather, weatherCities, WeatherPlace, weatherPlaces
} from '../core/Today';
import { WeatherGlyph } from './WeatherGlyph';

const AUTO_CITY: string = '@nearby';

@Component
export struct TodayAssistant {
  @Prop masked: boolean = false;
  @Prop @Watch('sync') active: boolean = false;
  @Prop @Watch('sync') refreshKey: number = 0;
  @StorageLink('taxCalendarEpoch') private taxCalendarEpoch: number = 0;
  @StorageLink('locked') @Watch('sync') private locked: boolean = true;
  @StorageLink('appVisible') @Watch('sync') private visible: boolean = true;
  @State private today: string = chinaToday();
  @State private brief: DailyBrief | undefined = undefined;
  @State private asking: boolean = false;
  @State private briefError: string = '';
  @State private city: string = '';
  @State private automatic: boolean = false;
  @State private locating: boolean = false;
  private places: WeatherPlace[] = [];
  @State private draftCity: string = '';
  @State private choices: string[] = [];
  @State private weather: LocalWeather | undefined = undefined;
  @State private gettingWeather: boolean = false;
  @State private weatherError: string = '';
  @State private pickerOpen: boolean = false;
  @State private pickerError: string = '';
  @State private savingCity: boolean = false;
  private scope: string = '';
  private live: boolean = false;
  private briefRequest: number = 0;
  private briefTaxEpoch: number = -1;
  private weatherRequest: number = 0;
  private pickerRequest: number = 0;
  private lastWeather: number = 0;
  private attemptedFix: boolean = false;

  aboutToAppear(): void {
    this.live = true;
    this.sync();
  }

  aboutToDisappear(): void {
    this.live = false;
    this.clear();
  }

  private clear(): void {
    this.scope = '';
    this.briefRequest++;
    this.weatherRequest++;
    this.pickerRequest++;
    this.brief = undefined;
    this.briefError = '';
    this.asking = false;
    this.city = '';
    this.draftCity = '';
    this.choices = [];
    this.places = [];
    this.automatic = false;
    this.locating = false;
    this.weather = undefined;
    this.weatherError = '';
    this.gettingWeather = false;
    this.lastWeather = 0;
    this.attemptedFix = false;
    this.pickerOpen = false;
    this.pickerError = '';
    this.savingCity = false;
  }

  private current(): boolean {
    return !!this.scope && this.scope === app.scope && this.live && !this.locked && this.active && this.visible;
  }

  private sync(): void {
    if (!this.live) {
      return;
    }
    if (this.locked || !this.visible || !this.active || !app.scope || this.scope !== app.scope) {
      this.clear();
    }
    this.scope = app.scope;
    if (!this.current()) {
      return;
    }
    if (this.today !== chinaToday() || this.briefTaxEpoch !== this.taxCalendarEpoch) {
      this.briefTaxEpoch = this.taxCalendarEpoch;
      this.briefRequest++;
      this.briefError = '';
      this.today = chinaToday();
      this.brief = undefined;
      this.asking = false;
    }
    if (!this.asking) {
      this.loadBrief(false);
    }
    if (!this.gettingWeather && !this.pickerOpen && Date.now() - this.lastWeather > 15 * 60000) {
      this.loadWeather();
    }
  }

  private async loadBrief(ask: boolean): Promise<void> {
    if (!this.current() || this.asking || (ask && (!this.brief?.canAsk || this.brief?.date !== chinaToday()))) {
      return;
    }
    const client = app.client;
    const ticket = ++this.briefRequest;
    const scope = this.scope;
    const request = app.sessionViews.begin(scope, 'brief');
    const taxEpoch = this.taxCalendarEpoch;
    const valid = (): boolean => this.current() && ticket === this.briefRequest && client === app.client &&
      taxEpoch === this.taxCalendarEpoch;
    this.asking = ask;
    this.briefError = '';
    try {
      if (!ask && !this.brief) {
        const previous = app.sessionViews.read(scope, 'brief');
        if (previous && previous['date'] === chinaToday() && previous['taxEpoch'] === this.taxCalendarEpoch) {
          this.brief = dailyBrief(previous);
        }
      }
      const response = ask ? await client.workspacePost(BRIEF_API, {}) : await client.workspaceGet(BRIEF_API);
      if (!valid() || !app.sessionViews.current(scope, 'brief', request)) {
        return;
      }
      const value = dailyBrief(response);
      if (ask && !value.ai) {
        this.briefError = 'AI 暂未生成简报，可稍后重试。';
        return;
      }
      this.today = value.date;
      this.brief = value;
      const safe: DataRecord = { 'date':value.date, 'greeting':value.greeting, 'summary':value.summary,
        'ai':value.ai, 'canAsk':value.canAsk, 'taxEpoch':this.taxCalendarEpoch };
      app.sessionViews.save(scope, 'brief', request, safe);
    } catch (error) {
      if (!app.sessionViews.current(scope, 'brief', request)) return;
      const status = (error as LedgerError).status;
      const denied = [401, 403, 404].includes(status);
      if (denied) app.sessionViews.forget(scope, 'brief');
      if (!valid()) return;
      if (denied) this.brief = undefined;
      if (status === 401) {
        app.lock();
        return;
      }
      this.briefError = status === 403 || status === 404 ? '当前工作台暂未提供今日简报。' :
        ask ? 'AI 暂未生成简报，可稍后重试。' : this.brief ? '暂未同步，当前显示上次的简报。' : '今日简报暂未同步。';
    } finally {
      if (valid()) {
        this.asking = false;
      }
    }
  }

  private async loadWeather(): Promise<void> {
    const client = app.client;
    const ticket = ++this.weatherRequest;
    const valid = (): boolean => this.current() && ticket === this.weatherRequest && client === app.client;
    this.gettingWeather = true;
    this.weatherError = '';
    try {
      const stored = await app.vault.read(weatherPreferenceKey(this.scope));
      if (!valid()) {
        return;
      }
      this.automatic = stored === AUTO_CITY;
      if (this.automatic && !this.city) {
        // Reopening a foreground overview can refresh an authorized position.
        // A timer must never keep asking the location service after a failed fix.
        if (this.attemptedFix) {
          this.weatherError = '手动选城市';
          this.lastWeather = Date.now();
          return;
        }
        this.attemptedFix = true;
        const found = await this.resolveCity(false, valid);
        if (!valid()) {
          return;
        }
        if (!found) {
          this.weatherError = '手动选城市';
          this.lastWeather = Date.now();
          return;
        }
        this.city = found;
      } else if (!this.automatic) {
        this.city = cityName(stored);
      }
      if (!this.city) {
        this.lastWeather = Date.now();
        return;
      }
      const response = await client.workspaceGet(WEATHER_API + '?city=' + encodeURIComponent(this.city));
      if (valid()) {
        this.weather = localWeather(response, this.city);
        this.lastWeather = Date.now();
      }
    } catch (error) {
      if (!valid()) {
        return;
      }
      if ((error as LedgerError).status === 401) {
        app.lock();
        return;
      }
      this.weather = undefined;
      this.weatherError = '暂不可用';
    } finally {
      if (valid()) {
        this.gettingWeather = false;
      }
    }
  }

  private async resolveCity(prompt: boolean, valid: () => boolean): Promise<string> {
    if (!this.places.length) {
      const response = await app.client.workspaceGet(WEATHER_API);
      if (!valid()) {
        return '';
      }
      this.places = weatherPlaces(response);
      this.choices = weatherCities(response);
    }
    const context = app.context;
    if (!context || !valid()) {
      return '';
    }
    return nearbyCity(context, this.places, prompt, valid);
  }

  private async editCity(): Promise<void> {
    if (!this.current() || this.savingCity) {
      return;
    }
    this.draftCity = this.city;
    this.pickerError = '';
    this.pickerOpen = true;
    if (this.choices.length) {
      return;
    }
    const ticket = ++this.pickerRequest;
    const client = app.client;
    try {
      const response = await client.workspaceGet(WEATHER_API);
      if (this.current() && ticket === this.pickerRequest && client === app.client) {
        this.choices = weatherCities(response);
        this.places = weatherPlaces(response);
      }
    } catch (error) {
      if (this.current() && ticket === this.pickerRequest && client === app.client &&
        (error as LedgerError).status === 401) {
        app.lock();
      }
    }
  }

  private async chooseCity(remove: boolean, automatic: boolean = false): Promise<void> {
    if (!this.current() || !this.pickerOpen || this.savingCity) {
      return;
    }
    let chosen = remove ? '' : cityName(this.draftCity);
    if (!remove && !automatic && (!chosen || (this.choices.length && !this.choices.includes(chosen)))) {
      this.pickerError = '请从支持的城市中选择。';
      return;
    }
    const client = app.client;
    const ticket = ++this.weatherRequest;
    const valid = (): boolean => this.current() && ticket === this.weatherRequest && client === app.client;
    this.savingCity = true;
    this.locating = automatic;
    this.gettingWeather = false;
    this.pickerError = '';
    try {
      if (automatic) {
        chosen = await this.resolveCity(true, (): boolean => valid() && this.pickerOpen);
        if (!valid() || !this.pickerOpen) {
          return;
        }
        if (!chosen) {
          this.pickerError = '未能匹配附近城市。请检查定位开关和权限，或手动选择城市。';
          return;
        }
      }
      // The catalog is sufficient to validate a manual choice. Stop automatic
      // location even when the external forecast provider is unavailable.
      const manual = !remove && !automatic && this.choices.includes(chosen);
      const next = remove || manual ? undefined : localWeather(
        await client.workspaceGet(WEATHER_API + '?city=' + encodeURIComponent(chosen)), chosen);
      if (!valid() || !this.pickerOpen) {
        return;
      }
      const key = weatherPreferenceKey(this.scope);
      if (remove) {
        await app.vault.remove(key);
      } else {
        await app.vault.write(key, automatic ? AUTO_CITY : chosen);
      }
      if (!valid()) {
        return;
      }
      this.lastWeather = Date.now();
      this.weather = next;
      this.automatic = automatic;
      this.attemptedFix = automatic;
      this.city = chosen;
      this.weatherError = '';
      this.pickerOpen = false;
      if (manual) {
        this.savingCity = false;
        await this.loadWeather();
      }
    } catch (error) {
      if (!valid()) {
        return;
      }
      const status = (error as LedgerError).status;
      if (status === 401) {
        app.lock();
      } else if (status === 403 || status === 404) {
        this.pickerError = '请核对工作台版本及天气权限。';
      } else {
        this.pickerError = remove ? '未能清除本机城市，请重试。' : '暂时无法添加天气，请核对城市或稍后重试。';
      }
    } finally {
      if (valid()) {
        this.savingCity = false;
        this.locating = false;
      }
    }
  }

  private cityMatches(): string[] {
    const prefix = this.draftCity.trim().replace(/市$/, '');
    return this.choices.filter((item: string) => item.includes(prefix)).slice(0, 12);
  }

  private weatherTitle(): string {
    if (this.weather) {
      return this.weather.temperature + '° ' + this.weather.label;
    }
    return this.weatherError || (this.gettingWeather ? '读取中…' : '添加天气');
  }

  @Builder
  cityPicker() {
    Scroll() {
      Column({ space: 16 }) {
        Text('天气城市').fontSize(22).fontWeight(FontWeight.Medium).fontColor($r('app.color.text_primary'))
        Text('自动模式仅在打开总览时读取大致位置，在本机匹配附近城市。只向工作台发送城市名，坐标不保存、不上传。也可手动选城市。')
          .width('100%').fontSize(14).lineHeight(22).fontColor($r('app.color.text_secondary'))
        Button(this.locating ? '正在匹配城市…' : '使用当前位置')
          .width('100%').constraintSize({ minHeight: 48 }).fontSize(16)
          .fontColor($r('app.color.accent')).backgroundColor($r('app.color.accent_container'))
          .enabled(!this.savingCity).onClick(() => { this.chooseCity(false, true); })
        if (this.automatic) {
          Text(this.city ? '当前自动匹配 · ' + this.city : '自动匹配暂不可用，请检查位置权限或手动选择城市。')
            .width('100%').fontSize(14).fontColor($r('app.color.text_secondary'))
        }
        TextInput({ text: this.draftCity, placeholder: '输入城市，如杭州' }).width('100%').height(52).borderRadius(12)
          .fontColor($r('app.color.text_primary')).backgroundColor($r('app.color.input_surface'))
          .placeholderColor($r('app.color.text_secondary')).maxLength(17).enabled(!this.savingCity)
          .accessibilityText('天气城市').onChange((value: string) => {
            this.draftCity = value;
            this.pickerError = '';
          })
        if (this.cityMatches().length) {
          Scroll() {
            Row({ space: 8 }) {
              ForEach(this.cityMatches(), (item: string) => {
                Button(item).constraintSize({ minHeight: 44 }).fontSize(14).fontColor($r('app.color.accent'))
                  .backgroundColor($r('app.color.accent_container')).enabled(!this.savingCity).onClick(() => {
                    this.draftCity = item;
                    this.pickerError = '';
                  })
              }, (item: string) => item)
            }
          }.width('100%').scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off)
        }
        if (this.pickerError) {
          Text(this.pickerError).width('100%').fontSize(14).fontColor($r('app.color.contract_danger'))
        }
        Button(this.savingCity ? '处理中…' : this.automatic ? '切换到手动城市' : '显示天气').width('100%').constraintSize({ minHeight: 48 })
          .fontColor($r('app.color.contract_on_action')).backgroundColor($r('app.color.contract_action'))
          .enabled(!this.savingCity && !!this.draftCity.trim()).onClick(() => { this.chooseCity(false); })
        if (this.city || this.automatic) {
          Button('清除城市并关闭天气').width('100%').constraintSize({ minHeight: 44 }).fontSize(15)
            .backgroundColor(Color.Transparent).fontColor($r('app.color.accent'))
            .enabled(!this.savingCity).onClick(() => { this.chooseCity(true); })
        }
        if (this.weather) {
          Text(this.city + ' · ' + this.weatherTitle() + ' · ' +
            new Date(Date.parse(this.weather.asOf) + 8 * 3600000).toISOString().slice(5, 16).replace('T', ' ') + ' 北京时间')
            .fontSize(13).fontColor($r('app.color.text_primary'))
        }
        Text('MET Norway · CC BY 4.0\n气温取整、天气简译\nhttps://creativecommons.org/licenses/by/4.0/')
          .fontSize(13).lineHeight(21).fontColor($r('app.color.text_secondary')).copyOption(CopyOptions.LocalDevice)
      }.width('100%').alignItems(HorizontalAlign.Start).padding({ top: 16, left: 20, right: 20, bottom: 40 })
    }.width('100%').height('100%').align(Alignment.Top)
  }

  build() {
    Column({ space: 16 }) {
      Row({ space: 18 }) {
        Column({ space: 5 }) {
          Text(scheduleDayLabel(this.today)).fontSize(13).fontColor($r('app.color.text_secondary'))
          Text(this.brief?.greeting || localGreeting()).maxLines(1).minFontSize('17vp').maxFontSize(23).fontWeight(FontWeight.Medium)
            .fontColor($r('app.color.text_primary'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Button({ type: ButtonType.Normal }) {
          Row({ space: 4 }) {
            WeatherGlyph({ active: this.active, condition: this.weather?.condition || '' })
            Column({ space: 3 }) {
              Text(this.weatherTitle()).fontSize(this.weather ? 15 : 13).fontWeight(FontWeight.Medium)
                .fontColor($r('app.color.accent'))
              if (this.city) {
                Text(this.city).fontSize(12).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).fontColor($r('app.color.text_secondary'))
              }
            }.constraintSize({ maxWidth: 90 }).alignItems(HorizontalAlign.End)
          }
        }.padding(0).backgroundColor(Color.Transparent).constraintSize({ minHeight: 48 })
          .accessibilityText(this.city + this.weatherTitle() + '，选择天气城市').onClick(() => { this.editCity(); })
          .bindSheet($$this.pickerOpen, this.cityPicker, { height: SheetSize.LARGE, backgroundColor: $r('app.color.canvas') })
      }.width('100%')
      Row({ space: 8 }) {
        if (!this.brief?.canAsk) {
          SymbolGlyph($r('sys.symbol.star_fill')).fontSize(15).margin({ top: 3 }).fontColor([$r('app.color.home_star')]).accessibilityLevel('no')
        }
        Text(homeText(this.brief?.summary || this.briefError || '正在整理今天的安排…', this.masked))
          .fontSize(13).lineHeight(21).layoutWeight(1).fontColor($r('app.color.text_secondary'))
      }.width('100%').alignItems(VerticalAlign.Top)
      if (this.brief?.canAsk || this.brief?.ai) {
        Row({ space: 8 }) {
          if (this.brief?.ai) {
            Text('AI 生成 · 仅供参考').fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1)
          } else {
            Text('仅使用汇总，可能消耗额度').fontSize(12).fontColor($r('app.color.text_secondary')).layoutWeight(1)
          }
          if (this.brief?.canAsk) {
            Button() {
              Row({ space: 5 }) {
                SymbolGlyph($r('sys.symbol.star_fill')).fontSize(20).fontColor([$r('app.color.home_star')]).accessibilityLevel('no')
                Text(this.asking ? '正在整理…' : this.brief?.ai ? 'AI 更新' : 'AI 简报')
                  .fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.accent'))
              }
            }.constraintSize({ minHeight: 44 }).padding({ left: 14, right: 14 })
              .backgroundColor($r('app.color.surface')).enabled(!this.asking).onClick(() => { this.loadBrief(true); })
              .accessibilityText(this.asking ? '正在整理' : '请 AI 根据今日汇总生成建议，可能消耗额度')
          }
        }.width('100%')
        if (this.briefError) {
          Text(this.briefError).fontSize(13).fontColor($r('app.color.warning_text'))
        }
      } else if (this.brief && this.briefError) {
        Text(this.briefError).fontSize(13).fontColor($r('app.color.warning_text'))
      } else if (!this.brief && this.briefError) {
        Button('重新读取').constraintSize({ minHeight: 44 }).fontSize(14).fontColor($r('app.color.accent'))
          .backgroundColor(Color.Transparent).onClick(() => { this.loadBrief(false); })
      }
    }.alignItems(HorizontalAlign.Start).width('100%').margin({ top: 6, bottom: 26 })
  }
}
