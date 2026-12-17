import { DataRecord, LedgerError, text } from './LedgerCore';

export const LABEL_WIDTH_MM: number = 40;
export const LABEL_HEIGHT_MM: number = 30;
const PREFIX: string = 'PCZB:';
const EDGE: number = 1.8;
const QR_SIZE: number = 15.5;
const QR_X: number = LABEL_WIDTH_MM - 2.0 - QR_SIZE;
const QR_Y: number = LABEL_HEIGHT_MM - 2.0 - QR_SIZE;
const QR_CLEARANCE: number = 2.1;
const FULL_WIDTH: number = LABEL_WIDTH_MM - 2 * EDGE;
const SIDE_WIDTH: number = QR_X - QR_CLEARANCE - EDGE;
const WIDTH_ALLOWANCE: number = 0.65;

export interface ContractLabelContent {
  title: string;
  project: string;
  number: string;
  ledgerNumber: string;
  qrText: string;
}

export interface ContractLabelParams { id: string; }

export interface LabelText {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontHeight: number;
  bold: boolean;
}

export interface LabelLayout {
  width: number;
  height: number;
  qrText: string;
  qrX: number;
  qrY: number;
  qrSize: number;
  text: LabelText[];
}

export type LabelTextMeasure = (value: string, fontHeight: number, bold: boolean) => number;

interface LabelFonts {
  title: number;
  project: number;
  number: number;
  ledgerNumber: number;
}

const FONT_SIZES: LabelFonts[] = [
  { title: 2.7, project: 2.15, number: 2.45, ledgerNumber: 1.9 },
  { title: 2.45, project: 2.05, number: 2.25, ledgerNumber: 1.85 },
  { title: 2.2, project: 1.95, number: 2.05, ledgerNumber: 1.8 },
  { title: 2.0, project: 1.8, number: 1.9, ledgerNumber: 1.75 },
  { title: 1.8, project: 1.7, number: 1.75, ledgerNumber: 1.7 }
];

function validContractId(id: string): boolean { return /^[A-Za-z0-9_-]{1,100}$/.test(id); }

export function parseContractLabel(value: string): string {
  const raw = value.trim();
  if (!raw.startsWith(PREFIX)) return '';
  const id = raw.slice(PREFIX.length);
  return validContractId(id) ? id : '';
}

export function contractForLabel(records: DataRecord[], id: string): DataRecord | undefined {
  if (!validContractId(id)) return undefined;
  return records.find((row: DataRecord) => text(row, 'kind') === 'contract' && text(row, 'id') === id);
}

function printText(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, ' ').trim();
}

export function readContractLabel(records: DataRecord[], id: string): ContractLabelContent {
  const contract = contractForLabel(records, id);
  if (!contract) throw new LedgerError('当前账本里没有找到这份合同');
  const projectId = text(contract, 'projectId');
  const project = projectId ? records.find((row: DataRecord) => text(row, 'kind') === 'project' && text(row, 'id') === projectId) : undefined;
  const title = printText(text(contract, 'name'));
  const projectName = printText(text(project || {}, 'name'));
  const code = printText(text(contract, 'code'));
  const sourceNumber = printText(text(contract, 'bodyNumber'));
  if (!title || !(sourceNumber || code)) throw new LedgerError('请先保存合同名称和编号，再打印标签');
  if (!projectName) throw new LedgerError('请先在合同详情里关联项目，再打印标签');
  return {
    title: title,
    project: projectName,
    number: sourceNumber || code,
    ledgerNumber: sourceNumber && sourceNumber !== code ? code : '',
    qrText: PREFIX + id
  };
}

function singleLineFont(value: string, preferred: number, width: number, bold: boolean, measure: LabelTextMeasure): number {
  const measured = measure(value, preferred, bold);
  if (measured <= width - WIDTH_ALLOWANCE) return preferred;
  return Math.floor(preferred * (width - WIDTH_ALLOWANCE - 0.1) / measured * 100) / 100;
}

function addLines(rows: LabelText[], value: string, y: number, fontHeight: number, bold: boolean,
  measure: LabelTextMeasure): number {
  if (y < 0) return -1;
  const characters = Array.from(value);
  const height = Math.max(fontHeight + 0.55, fontHeight * 1.25);
  let offset = 0;
  while (offset < characters.length) {
    if (y + height > LABEL_HEIGHT_MM - EDGE) return -1;
    const width = y + height <= QR_Y - QR_CLEARANCE ? FULL_WIDTH : SIDE_WIDTH;
    let line = '';
    while (offset < characters.length) {
      const candidate = line + characters[offset];
      if (measure(candidate, fontHeight, bold) > width - WIDTH_ALLOWANCE) break;
      line = candidate;
      offset++;
    }
    if (!line) return -1;
    rows.push({text: line, x: EDGE, y: y, width: width, height: height, fontHeight: fontHeight, bold: bold});
    y += height;
  }
  return y;
}

export function makeContractLabel(content: ContractLabelContent, measure: LabelTextMeasure): LabelLayout {
  for (const sizes of FONT_SIZES) {
    const rows: LabelText[] = [];
    const oneLineTitle = singleLineFont(content.title, sizes.title, FULL_WIDTH, true, measure);
    const titleHeight = oneLineTitle >= 2.3 ? oneLineTitle : sizes.title;
    let end = addLines(rows, content.title, EDGE, titleHeight, true, measure);
    if (end < 0) continue;
    end = addLines(rows, '项目  ' + content.project, end + 0.55, sizes.project, false, measure);
    if (end < 0) continue;
    const numberHeight = Math.max(1.65, singleLineFont(content.number, sizes.number, SIDE_WIDTH, true, measure));
    end = addLines(rows, '合同编号', Math.max(QR_Y - 0.2, end + 0.85), 1.45, false, measure);
    end = addLines(rows, content.number, end, numberHeight, true, measure);
    if (end >= 0 && content.ledgerNumber) {
      const ledgerHeight = Math.max(1.65, singleLineFont(content.ledgerNumber, sizes.ledgerNumber, SIDE_WIDTH, false, measure));
      end = addLines(rows, '台账编号', end + 0.9, 1.45, false, measure);
      end = addLines(rows, content.ledgerNumber, end, ledgerHeight, false, measure);
    }
    if (end >= 0) return {width: LABEL_WIDTH_MM, height: LABEL_HEIGHT_MM, qrText: content.qrText,
      qrX: QR_X, qrY: QR_Y, qrSize: QR_SIZE, text: rows};
  }
  throw new LedgerError('名称或编号太长，40 × 30 mm 标签无法清晰排下完整内容');
}
